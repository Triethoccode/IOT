const fs = require('fs');
const path = require('path');
const defaultConfig = require('./config');

class FirestoreService {
  constructor(customConfig = {}, customDb = null) {
    this.config = {
      ...defaultConfig,
      ...customConfig,
      firestore: { ...defaultConfig.firestore, ...(customConfig.firestore || {}) },
    };
    this.db = customDb;
    this.lastSampleSavedAtByDevice = new Map();

    // Bộ nhớ dự phòng cục bộ (dùng khi kiểm thử W06 hoặc khi chưa nạp file serviceAccountKey.json)
    this.memoryStore = {
      users: new Map(),
      devices: new Map(),
      sensor_samples: [],
      batches: new Map(),
      drying_sessions: [],
      events: [],
    };
  }

  /**
   * Khởi tạo kết nối Firebase Admin SDK (nếu có file khóa dịch vụ)
   */
  initFirebase() {
    if (process.env.NODE_ENV === 'test') return false;
    if (this.db) return true;
    try {
      const admin = require('firebase-admin');
      const candidatePaths = [
        this.config.firestore.serviceAccountPath,
        this.config.firestore.serviceAccountPath ? path.resolve(this.config.firestore.serviceAccountPath) : null,
        path.resolve(__dirname, '../serviceAccountKey.json'),
        path.resolve(__dirname, '../../serviceAccountKey.json'),
        path.resolve(__dirname, '../../nodered_data/firebase_key.json'),
        path.resolve(__dirname, '../../firebase_key.json'),
        path.resolve('nodered_data/firebase_key.json'),
        path.resolve('serviceAccountKey.json'),
        path.resolve('backend_cloud_notify/serviceAccountKey.json'),
      ];
      const resolvedKeyPath = candidatePaths.find(p => p && fs.existsSync(p));
      if (resolvedKeyPath) {
        const serviceAccount = JSON.parse(fs.readFileSync(resolvedKeyPath, 'utf8'));
        if (!admin.getApps().length) {
          const certFn = admin.cert || (admin.credential && admin.credential.cert);
          admin.initializeApp({
            credential: certFn ? certFn(serviceAccount) : undefined,
            projectId: serviceAccount.project_id || this.config.firestore.projectId,
          });
        }
        const { getFirestore } = require('firebase-admin/firestore');
        this.db = typeof admin.firestore === 'function' ? admin.firestore() : getFirestore();
        return true;
      }
    } catch (err) {
      // Chuyển sang chế độ lưu trữ bộ nhớ cục bộ nếu chưa cấu hình khóa Firebase
    }
    return false;
  }

  /**
   * Chuyển đổi timestamp từ ESP32:
   * Nếu ESP32 đã đồng bộ NTP (time_synced = true, timestamp > 1700000000), dùng mốc đó;
   * nếu chưa đồng bộ NTP, dùng giờ máy chủ nhận bản tin và gắn cờ time_synced = false.
   */
  resolveTimestampMs(payload, nowMs = Date.now()) {
    const rawTs = Number(payload.timestamp || payload.end_epoch || payload.start_epoch || 0);
    if (payload.time_synced && rawTs > 1700000000) {
      return rawTs * 1000;
    }
    if (rawTs > 1700000000000) {
      return rawTs;
    }
    return nowMs;
  }

  /**
   * [W18 - F19] Xử lý bản tin Telemetry mỗi 2.5s từ ESP32:
   * - Luôn cập nhật trạng thái mới nhất vào `devices/{deviceId}`
   * - Chỉ ghi vào `sensor_samples` mỗi 60 giây (60000 ms) để kiểm soát lượng ghi Firestore
   * - Tuyệt đối bỏ qua bản tin Simulation Mode (`is_simulation == true`)
   */
  async handleTelemetry(payload, nowMs = Date.now()) {
    if (!payload || typeof payload !== 'object') {
      return { savedSample: false, reason: 'INVALID_PAYLOAD' };
    }
    // Mục 3.9: Không đưa số liệu giả lập từ Simulation Mode vào lịch sử thật
    if (payload.is_simulation === true) {
      return { savedSample: false, reason: 'SIMULATION_MODE_IGNORED' };
    }

    const deviceId = payload.device_id || this.config.deviceId;
    const timestampMs = this.resolveTimestampMs(payload, nowMs);
    const sensors = payload.sensors || {};
    const actuators = payload.actuators || {};
    const drying = payload.drying || {};

    const dhtValid =
      sensors.dht_valid !== undefined
        ? Boolean(sensors.dht_valid)
        : payload.dht_valid !== undefined
        ? Boolean(payload.dht_valid)
        : payload.temp !== null && payload.temp !== undefined && !Number.isNaN(Number(payload.temp));

    const tempVal = dhtValid
      ? Number(sensors.temperature_c ?? payload.temp ?? 0)
      : null;
    const humVal = dhtValid
      ? Number(sensors.humidity_pct ?? payload.hum ?? 0)
      : null;
    const wetPct = Number(sensors.wet_percent ?? payload.rain_pct ?? 0);
    const rodState =
      actuators.rod_state ||
      (payload.rack_state === 1 ? 'EXTENDED' : 'RETRACTED');
    const controlMode = actuators.control_mode || payload.mode || 'AUTO';
    const totalDryingSec = Number(drying.total_drying_sec ?? payload.drying_sec ?? 0);

    // 1. Cập nhật snapshot thiết bị hiện hành (chỉ lưu dữ liệu gốc tối giản)
    const deviceDoc = {
      last_seen_ms: nowMs,
      wifi: {
        rssi: Number(payload.wifi?.rssi ?? payload.rssi ?? 0),
        ip: payload.wifi?.ip || payload.ip || '',
      },
      sensors: {
        dht_valid: dhtValid,
        temperature_c: tempVal,
        humidity_pct: humVal,
        wet_percent: wetPct,
        light_percent: Number(sensors.light_percent ?? 0),
        is_dark: Boolean(sensors.is_dark),
      },
      actuators: {
        control_mode: controlMode,
        rod_state: rodState,
        fan_state: actuators.fan_state || (payload.fan ? 'ON' : 'OFF'),
        light_mode: actuators.light_mode || payload.light_mode || 'AUTO',
        light_state: actuators.light_state || (payload.light ? 'ON' : 'OFF'),
      },
      drying: {
        batch_id: drying.batch_id || payload.batch_id || null,
        total_drying_sec: totalDryingSec,
      },
    };

    await this._saveDoc(this.config.firestore.collections.devices, deviceId, deviceDoc, true);

    // 2. Kiểm tra chu kỳ 60 giây trước khi ghi mẫu vào `telemetry` (Mục 3.7)
    const lastSavedMs = this.lastSampleSavedAtByDevice.get(deviceId) || 0;
    const intervalMs = this.config.firestore.sampleSaveIntervalMs;

    if (lastSavedMs > 0 && nowMs - lastSavedMs < intervalMs) {
      return {
        savedSample: false,
        reason: 'THROTTLED_60S_INTERVAL',
        nextSaveInMs: intervalMs - (nowMs - lastSavedMs),
      };
    }

    this.lastSampleSavedAtByDevice.set(deviceId, nowMs);

    const sampleId = `SMP_${deviceId}_${timestampMs}`;
    // Chỉ lưu các trường đo gốc; nhãn hiển thị & chuỗi ISO được tính lúc đọc (HistoryQueryService)
    const sampleDoc = {
      device_id: deviceId,
      timestamp_ms: timestampMs,
      dht_valid: dhtValid,
      temperature_c: tempVal,
      humidity_pct: humVal,
      wet_percent: wetPct,
      light_percent: Number(sensors.light_percent ?? 0),
      rod_state: rodState,
      control_mode: controlMode,
      total_drying_sec: totalDryingSec,
    };

    await this._saveDoc(this.config.firestore.collections.sensorSamples, sampleId, sampleDoc, false);
    return { savedSample: true, sampleId, sampleDoc };
  }

  /**
   * [W18 - F09, F10, F19] Lưu thông tin Mẻ đồ (`batches`) và Phiên phơi (`drying_sessions`)
   * Mỗi phiên có: mã mẻ, mốc bắt đầu, mốc kết thúc, thời lượng và nguyên nhân thu.
   * Khi Reset mẻ mới, lịch sử mẻ cũ trên Cloud vẫn được giữ nguyên (Mục 3.4).
   */
  async handleSessionPacket(payload, nowMs = Date.now()) {
    if (!payload || typeof payload !== 'object') {
      return { saved: false, reason: 'INVALID_PAYLOAD' };
    }
    if (payload.is_simulation === true) {
      return { saved: false, reason: 'SIMULATION_MODE_IGNORED' };
    }

    const deviceId = payload.device_id || this.config.deviceId;
    const batchId = payload.batch_id || 'BATCH_UNKNOWN';
    const sessionIdNum = Number(payload.session_id || 0);
    const eventType = payload.event_type || 'SESSION_CLOSED';

    const startEpochSec = Number(payload.start_epoch || 0);
    const endEpochSec = Number(payload.end_epoch || 0);
    const startMs = startEpochSec > 1700000000 ? startEpochSec * 1000 : nowMs - Number(payload.session_duration_sec || 0) * 1000;
    const endMs = endEpochSec > 1700000000 ? endEpochSec * 1000 : nowMs;

    // 1. Cập nhật thông tin Mẻ đồ trong memoryStore (tổng hợp nội bộ, không ghi trùng collection lên Cloud)
    const existingBatch = await this._getBatch(batchId);
    const batchDoc = {
      batch_id: batchId,
      device_id: deviceId,
      started_at_ms: existingBatch ? existingBatch.started_at_ms : startMs,
      updated_at_ms: nowMs,
      ended_at_ms: eventType === 'BATCH_RESET' ? endMs : (existingBatch ? existingBatch.ended_at_ms : null),
      total_duration_sec: Number(payload.batch_total_drying_sec ?? (existingBatch ? existingBatch.total_duration_sec : 0)),
      last_session_id: Math.max(sessionIdNum, existingBatch ? existingBatch.last_session_id || 0 : 0),
      status: eventType === 'BATCH_RESET' ? 'COMPLETED_RESET' : (eventType === 'SESSION_OPENED' ? 'ACTIVE_DRYING' : 'PAUSED_RETRACTED'),
    };
    await this._saveDoc(this.config.firestore.collections.batches, batchId, batchDoc, true);

    // 2. Lưu bản ghi phiên phơi tối giản vào `drying_sessions` (chuỗi ISO, HMS & tiếng Việt tính lúc đọc)
    if (eventType === 'SESSION_CLOSED' || eventType === 'SESSION_INTERRUPTED_POWER' || eventType === 'SESSION_OPENED') {
      const docId = `${batchId}_S${String(sessionIdNum).padStart(3, '0')}`;
      const sessionDoc = {
        device_id: deviceId,
        batch_id: batchId,
        session_id: sessionIdNum,
        status: eventType === 'SESSION_OPENED' ? 'OPEN' : (payload.interrupted ? 'INTERRUPTED_POWER' : 'CLOSED'),
        start_time_ms: startMs,
        end_time_ms: eventType === 'SESSION_OPENED' ? null : endMs,
        duration_sec: Number(payload.session_duration_sec || 0),
        batch_total_drying_sec: Number(payload.batch_total_drying_sec || 0),
        trigger_mode: payload.trigger_mode || 'AUTO',
        retract_reason: payload.reason || 'NONE',
        interrupted: Boolean(payload.interrupted),
        updated_at_ms: nowMs,
      };

      await this._saveDoc(this.config.firestore.collections.dryingSessions, docId, sessionDoc, true);
      return { saved: true, batchDoc, sessionDoc };
    }

    return { saved: true, batchDoc, sessionDoc: null };
  }

  /**
   * [W18 - F19] Lưu sự kiện đổi trạng thái và cảnh báo tối giản vào collection `events`
   */
  async handleAlertEvent(payload, notificationResult = null, nowMs = Date.now()) {
    if (!payload || typeof payload !== 'object') {
      return { saved: false, reason: 'INVALID_PAYLOAD' };
    }
    if (payload.is_simulation === true) {
      return { saved: false, reason: 'SIMULATION_MODE_IGNORED' };
    }

    const deviceId = payload.device_id || this.config.deviceId;
    const timestampMs = this.resolveTimestampMs(payload, nowMs);
    const eventId = payload.event_id || `EVT_${deviceId}_${timestampMs}`;

    const compactNotify = notificationResult
      ? {
          status: notificationResult.status || (notificationResult.sent ? 'SENT' : 'SKIPPED'),
          push_ok: Boolean(notificationResult.push?.ok ?? notificationResult.sent),
          email_ok: Boolean(notificationResult.email?.ok ?? notificationResult.sent),
        }
      : { status: 'NOT_REQUIRED' };

    const eventDoc = {
      device_id: deviceId,
      timestamp_ms: timestampMs,
      event_code: payload.event_code || 'UNKNOWN',
      message_vi: payload.message_vi || '',
      batch_id: payload.batch_id || null,
      total_drying_sec: Number(payload.total_drying_sec || 0),
      rod_state: payload.rod_state || 'RETRACTED',
      notification_status: compactNotify,
    };

    await this._saveDoc(this.config.firestore.collections.events, eventId, eventDoc, true);
    return { saved: true, eventId, eventDoc };
  }

  // ==========================================================================
  // CÁC HÀM NỘI BỘ HỖ TRỢ CẢ FIRESTORE THẬT LẪN BỘ NHỚ CỤC BỘ
  // ==========================================================================
  async _getBatch(batchId) {
    this.initFirebase();
    if (this.db) {
      const snap = await this.db.collection(this.config.firestore.collections.batches).doc(batchId).get();
      return snap.exists ? snap.data() : null;
    }
    return this.memoryStore.batches.get(batchId) || null;
  }

  async _saveDoc(collectionName, docId, data, merge = true) {
    // 1. Cập nhật ngay vào memoryStore để đồng bộ tức thì cho các tác vụ cục bộ và kiểm thử
    if (collectionName === this.config.firestore.collections.devices) {
      const prev = this.memoryStore.devices.get(docId) || {};
      this.memoryStore.devices.set(docId, merge ? { ...prev, ...data, device_id: docId } : { ...data, device_id: docId });
    } else if (collectionName === this.config.firestore.collections.batches) {
      const prev = this.memoryStore.batches.get(docId) || {};
      this.memoryStore.batches.set(docId, merge ? { ...prev, ...data } : data);
    } else if (collectionName === this.config.firestore.collections.sensorSamples) {
      this.memoryStore.sensor_samples.push({ sample_id: docId, ...data });
    } else if (collectionName === this.config.firestore.collections.dryingSessions) {
      const idx = this.memoryStore.drying_sessions.findIndex((s) => s.doc_id === docId);
      if (idx >= 0) {
        this.memoryStore.drying_sessions[idx] = merge
          ? { ...this.memoryStore.drying_sessions[idx], ...data, doc_id: docId }
          : { doc_id: docId, ...data };
      } else {
        this.memoryStore.drying_sessions.push({ doc_id: docId, ...data });
      }
    } else if (collectionName === this.config.firestore.collections.events) {
      const idx = this.memoryStore.events.findIndex((e) => e.event_id === docId);
      if (idx >= 0) {
        this.memoryStore.events[idx] = merge
          ? { ...this.memoryStore.events[idx], ...data, event_id: docId }
          : { event_id: docId, ...data };
      } else {
        this.memoryStore.events.push({ event_id: docId, ...data });
      }
    } else if (collectionName === (this.config.firestore.collections.users || 'users')) {
      const prev = this.memoryStore.users.get(docId) || {};
      this.memoryStore.users.set(docId, merge ? { ...prev, ...data, user_id: docId } : { ...data, user_id: docId });
    }

    // 2. Ghi bất đồng bộ lên Cloud Firestore (CHỈ GHI VÀO 5 BẢNG CỐT LÕI: users, devices, telemetry, drying_sessions, events)
    if (collectionName === 'batches' || collectionName === 'sensor_samples') {
      return; // Dữ liệu mẻ đồ đã nằm trong drying_sessions; cảm biến ghi vào telemetry
    }

    this.initFirebase();
    if (this.db) {
      try {
        await this.db.collection(collectionName).doc(docId).set(data, { merge });
      } catch (err) {
        // Ghi nhận lỗi nhưng không làm gián đoạn luồng
      }
    }
  }

  /**
   * Truy vấn danh sách email của người dùng sở hữu device_id cụ thể từ Firestore
   * Dùng để gửi email cảnh báo đúng người dùng sở hữu thiết bị đó.
   */
  async getUserEmailsByDeviceId(deviceId) {
    if (!deviceId) return [];

    // 1. Kiểm tra nhanh trong memoryStore
    const memoryEmails = [];
    for (const [_, u] of this.memoryStore.users.entries()) {
      if (u && (u.device_id === deviceId || (Array.isArray(u.assigned_devices) && u.assigned_devices.includes(deviceId))) && u.email) {
        memoryEmails.push(u.email.trim());
      }
    }
    if (memoryEmails.length > 0) return [...new Set(memoryEmails)];

    // 2. Tra cứu Cloud Firestore
    this.initFirebase();
    if (this.db) {
      try {
        const usersCol = this.config.firestore.collections.users || 'users';
        const snap = await this.db.collection(usersCol).where('device_id', '==', deviceId).get();
        const emails = [];
        snap.forEach((doc) => {
          const u = doc.data();
          if (u && u.email && typeof u.email === 'string') {
            emails.push(u.email.trim());
          }
        });
        if (emails.length > 0) return [...new Set(emails)];
      } catch (err) {
        // Fallback sang memoryStore nếu lỗi truy vấn Firestore
      }
    }

    return [];
  }

  /**
   * Lấy profile người dùng theo device_id (dùng để tìm pushsafer_device_id, email, full_name)
   */
  async getUserByDeviceId(deviceId) {
    if (!deviceId) return null;
    for (const [_, u] of this.memoryStore.users.entries()) {
      if (u && (u.device_id === deviceId || (Array.isArray(u.assigned_devices) && u.assigned_devices.includes(deviceId)))) {
        return u;
      }
    }
    this.initFirebase();
    if (this.db) {
      try {
        const usersCol = this.config.firestore.collections.users || 'users';
        const snap = await this.db.collection(usersCol).where('device_id', '==', deviceId).limit(1).get();
        if (!snap.empty) {
          const doc = snap.docs[0];
          return { user_id: doc.id, ...doc.data() };
        }
      } catch (_) {}
    }
    return null;
  }

  /**
   * Lấy danh sách toàn bộ thiết bị (Cloud Firestore với fallback MemoryStore)
   */
  async getAllDevices() {
    this.initFirebase();
    if (this.db) {
      try {
        const snap = await this.db.collection(this.config.firestore.collections.devices || 'devices').get();
        const devices = [];
        snap.forEach(doc => devices.push({ device_id: doc.id, ...doc.data() }));
        if (devices.length > 0) return devices;
      } catch (err) {
        // Fallback sang memoryStore
      }
    }
    return Array.from(this.memoryStore.devices.values());
  }

  /**
   * Lấy danh sách toàn bộ người dùng (Cloud Firestore với fallback MemoryStore)
   */
  async getAllUsers() {
    this.initFirebase();
    if (this.db) {
      try {
        const snap = await this.db.collection(this.config.firestore.collections.users || 'users').get();
        const users = [];
        snap.forEach(doc => users.push({ user_id: doc.id, ...doc.data() }));
        if (users.length > 0) return users;
      } catch (err) {
        // Fallback sang memoryStore
      }
    }
    return Array.from(this.memoryStore.users.values());
  }

  /**
   * Lưu hoặc cập nhật thông tin người dùng tối giản vào collection `users`
   */
  async setUserProfile(userId, userData) {
    if (!userId || !userData) return;
    const usersCol = this.config.firestore.collections.users || 'users';
    const { user_id: _ignoredId, ...cleanData } = userData;
    await this._saveDoc(usersCol, userId, {
      ...cleanData,
      updated_at_ms: Date.now(),
    });
  }

  /**
   * Lưu trạng thái điều khiển chấp hành tối giản vào collection `devices`
   */
  async saveDeviceActuators(deviceId, actuators = {}, drying = {}, nowMs = Date.now()) {
    if (!deviceId) return null;
    this.initFirebase();
    const docData = {
      updated_at_ms: nowMs,
    };
    if (actuators && typeof actuators === 'object' && Object.keys(actuators).length > 0) {
      docData.actuators = actuators;
    }
    if (drying && typeof drying === 'object' && Object.keys(drying).length > 0) {
      const totalSec = Number(drying.total_drying_sec ?? drying.drying_seconds ?? 0);
      docData.drying = {
        ...(drying.batch_id !== undefined ? { batch_id: drying.batch_id } : {}),
        total_drying_sec: totalSec,
      };
    }
    await this._saveDoc(this.config.firestore.collections.devices || 'devices', deviceId, docData, true);
    return docData;
  }

  /**
   * Lấy thông tin 1 thiết bị theo device_id
   */
  async getDevice(deviceId) {
    if (!deviceId) return null;
    this.initFirebase();
    if (this.db) {
      try {
        const snap = await this.db.collection(this.config.firestore.collections.devices || 'devices').doc(deviceId).get();
        if (snap.exists) return { device_id: snap.id, ...snap.data() };
      } catch (_) {}
    }
    return this.memoryStore.devices.get(deviceId) || null;
  }
}

module.exports = { FirestoreService };
