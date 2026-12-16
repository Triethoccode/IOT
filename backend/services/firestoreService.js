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
    this.lastDeviceSyncedAtByDevice = new Map();
    this.lastDeviceStateByDevice = new Map();
    this.lastCleanupAtMs = 0;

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
   * [W18 - F19] Xử lý bản tin Telemetry từ ESP32 (chu kỳ gửi web 2.5s):
   * - Luôn cập nhật trạng thái chấp hành/Wi-Fi trong memoryStore (RAM, không tốn lượt ghi Cloud)
   * - Giữ nguyên chu kỳ lọc 60 giây (60000 ms) để ghi 1 mẫu tối giản vào `telemetry` (gồm cả light_percent + expire_at TTL)
   * - Chỉ đồng bộ `devices/{deviceId}` lên Cloud khi qua nhịp 60s VÀ trạng thái thay đổi (dirty-check) hoặc hết chu kỳ heartbeat (mặc định 5 phút); KHÔNG lưu lặp `sensors` vào `devices`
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
    const lightPct = Number(sensors.light_percent ?? payload.light_percent ?? 0);
    const rodState =
      actuators.rod_state ||
      (payload.rack_state === 1 ? 'EXTENDED' : 'RETRACTED');
    const controlMode = actuators.control_mode || payload.mode || 'AUTO';
    const fanState = actuators.fan_state || (payload.fan ? 'ON' : 'OFF');
    const lightMode = actuators.light_mode || payload.light_mode || 'AUTO';
    const lightState = actuators.light_state || (payload.light ? 'ON' : 'OFF');
    const batchId = drying.batch_id || payload.batch_id || null;
    const totalDryingSec = Number(drying.total_drying_sec ?? payload.drying_sec ?? 0);
    const wifiRssi = Number(payload.wifi?.rssi ?? payload.rssi ?? 0);
    const wifiIp = payload.wifi?.ip || payload.ip || '';

    // 1. Luôn giữ snapshot thiết bị tối giản trong RAM (KHÔNG lặp trường sensors đã có ở telemetry & RAM Shadow)
    const deviceDoc = {
      last_seen_ms: nowMs,
      wifi: {
        rssi: wifiRssi,
        ip: wifiIp,
      },
      actuators: {
        control_mode: controlMode,
        rod_state: rodState,
        fan_state: fanState,
        light_mode: lightMode,
        light_state: lightState,
      },
      drying: {
        batch_id: batchId,
        total_drying_sec: totalDryingSec,
      },
      updated_at_ms: nowMs,
    };

    const prevRamDevice = this.memoryStore.devices.get(deviceId) || {};
    this.memoryStore.devices.set(deviceId, { ...prevRamDevice, ...deviceDoc, device_id: deviceId });

    // 2. Kiểm tra chu kỳ 60 giây trước khi ghi lên Cloud Firestore (Mục 3.7)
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

    const retentionDays = Math.max(1, Number(this.config.firestore.telemetryRetentionDays || 30));
    const sampleId = `SMP_${deviceId}_${timestampMs}`;
    // Lưu đúng các trường đo cốt lõi (giữ light_percent theo yêu cầu, bỏ control_mode & total_drying_sec trùng lặp)
    const sampleDoc = {
      device_id: deviceId,
      timestamp_ms: timestampMs,
      dht_valid: dhtValid,
      temperature_c: tempVal,
      humidity_pct: humVal,
      wet_percent: wetPct,
      light_percent: lightPct,
      rod_state: rodState,
      expire_at: new Date(timestampMs + retentionDays * 86400 * 1000),
    };

    await this._saveDoc(this.config.firestore.collections.sensorSamples, sampleId, sampleDoc, false);

    // 3. Đồng bộ `devices/{deviceId}` lên Cloud có kiểm soát: chỉ ghi khi trạng thái thay đổi hoặc hết chu kỳ heartbeat (mặc định 5 phút)
    const stateSignature = JSON.stringify({
      actuators: deviceDoc.actuators,
      batch_id: batchId,
      total_drying_sec: totalDryingSec,
      ip: wifiIp,
    });
    const prevState = this.lastDeviceStateByDevice.get(deviceId);
    const lastDeviceSyncMs = this.lastDeviceSyncedAtByDevice.get(deviceId) || 0;
    const deviceSyncIntervalMs = Number(this.config.firestore.deviceSyncIntervalMs || 5 * 60 * 1000);
    const rssiChangedSignificantly = !prevState || Math.abs(wifiRssi - prevState.rssi) >= 10;
    const shouldSyncDeviceCloud =
      !prevState ||
      prevState.signature !== stateSignature ||
      rssiChangedSignificantly ||
      nowMs - lastDeviceSyncMs >= deviceSyncIntervalMs;

    let syncedDevice = false;
    if (shouldSyncDeviceCloud) {
      this.lastDeviceStateByDevice.set(deviceId, { signature: stateSignature, rssi: wifiRssi });
      this.lastDeviceSyncedAtByDevice.set(deviceId, nowMs);
      await this._saveDoc(this.config.firestore.collections.devices, deviceId, deviceDoc, true);
      syncedDevice = true;
    }

    // 4. Tự động dọn mẫu telemetry quá hạn ở nền (tối đa 1 lần / 6 giờ, không chặn luồng chính)
    const cleanupIntervalMs = Number(this.config.firestore.telemetryCleanupIntervalMs || 6 * 3600 * 1000);
    if (process.env.NODE_ENV !== 'test' && nowMs - this.lastCleanupAtMs >= cleanupIntervalMs) {
      this.lastCleanupAtMs = nowMs;
      this.cleanupExpiredTelemetry(nowMs).catch(() => {});
    }

    return { savedSample: true, syncedDevice, sampleId, sampleDoc };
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
    // Collection `batches` không lưu trên Cloud Firestore (đã tổng hợp qua `drying_sessions`), chỉ tra cứu RAM
    return this.memoryStore.batches.get(batchId) || null;
  }

  /**
   * Dọn tự động các mẫu `telemetry` quá hạn lưu trữ (mặc định > 30 ngày) để tránh phình DB.
   * Kết hợp cùng trường `expire_at` (hỗ trợ Firestore Native TTL Policy).
   */
  async cleanupExpiredTelemetry(nowMs = Date.now(), batchLimit = 200) {
    const retentionDays = Math.max(1, Number(this.config.firestore.telemetryRetentionDays || 30));
    const cutoffMs = nowMs - retentionDays * 86400 * 1000;

    // 1. Dọn trên memoryStore
    const beforeMem = this.memoryStore.sensor_samples.length;
    this.memoryStore.sensor_samples = this.memoryStore.sensor_samples.filter(
      (s) => Number(s.timestamp_ms || 0) >= cutoffMs
    );
    const deletedMemory = beforeMem - this.memoryStore.sensor_samples.length;

    // 2. Dọn trên Cloud Firestore (giới hạn batchLimit mỗi lượt để không đột biến quota)
    let deletedCloud = 0;
    this.initFirebase();
    if (this.db) {
      try {
        const col = this.config.firestore.collections.sensorSamples || 'telemetry';
        const snap = await this.db
          .collection(col)
          .where('timestamp_ms', '<', cutoffMs)
          .limit(Math.max(1, Math.min(450, Number(batchLimit || 200))))
          .get();
        if (!snap.empty) {
          const batch = this.db.batch();
          snap.docs.forEach((doc) => batch.delete(doc.ref));
          await batch.commit();
          deletedCloud = snap.size;
        }
      } catch (_) {
        // Không làm gián đoạn luồng chính nếu lỗi quyền/mạng
      }
    }

    return { cutoffMs, retentionDays, deletedMemory, deletedCloud };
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

    // 2. Tra cứu Cloud Firestore theo `assigned_devices` (fallback `device_id` nếu còn doc cũ)
    this.initFirebase();
    if (this.db) {
      try {
        const usersCol = this.config.firestore.collections.users || 'users';
        let snap = await this.db.collection(usersCol).where('assigned_devices', 'array-contains', deviceId).get();
        if (snap.empty) {
          snap = await this.db.collection(usersCol).where('device_id', '==', deviceId).get();
        }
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
   * Lấy profile người dùng theo device_id (dùng để tìm email, full_name, pushsafer_device_id fallback)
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
        let snap = await this.db.collection(usersCol).where('assigned_devices', 'array-contains', deviceId).limit(1).get();
        if (snap.empty) {
          snap = await this.db.collection(usersCol).where('device_id', '==', deviceId).limit(1).get();
        }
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
   * (Bỏ trùng device_id vì đã có assigned_devices; bỏ pushsafer_device_id vì lưu duy nhất ở devices; bỏ password_hash)
   */
  async setUserProfile(userId, userData) {
    if (!userId || !userData) return;
    const usersCol = this.config.firestore.collections.users || 'users';
    const assignedDevices = Array.isArray(userData.assigned_devices) && userData.assigned_devices.length > 0
      ? [...new Set(userData.assigned_devices.map((d) => String(d).trim()).filter(Boolean))]
      : (userData.device_id ? [String(userData.device_id).trim()] : []);

    const minimalUser = {
      ...(userData.email ? { email: String(userData.email).trim().toLowerCase() } : {}),
      ...(userData.full_name || userData.fullName ? { full_name: String(userData.full_name || userData.fullName).trim() } : {}),
      ...(userData.role ? { role: String(userData.role).trim() } : {}),
      ...(assignedDevices.length > 0 ? { assigned_devices: assignedDevices } : {}),
      updated_at_ms: Date.now(),
    };
    await this._saveDoc(usersCol, userId, minimalUser, true);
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
