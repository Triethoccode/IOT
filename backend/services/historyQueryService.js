const defaultConfig = require('./config');

function formatDurationHMS(totalSec) {
  const sec = Math.max(0, Math.floor(Number(totalSec || 0)));
  const h = String(Math.floor(sec / 3600)).padStart(2, '0');
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function deriveWetLabel(wetPercent) {
  const wetPct = Number(wetPercent ?? 0);
  if (wetPct >= 50) return 'HEAVY_WET';
  if (wetPct >= 30) return 'WET';
  if (wetPct >= 15) return 'TRANSITION';
  return 'DRY';
}

const RETRACT_REASON_VI_MAP = {
  RAIN: 'Thu sào tự động do phát hiện mưa',
  AUTO_RAIN_RETRACT: 'Thu sào tự động do phát hiện mưa',
  HIGH_HUMIDITY: 'Thu sào tự động do độ ẩm cao',
  HIGH_HUMIDITY_PROLONGED: 'Thu sào do độ ẩm cao kéo dài',
  DARKNESS: 'Thu sào tự động do trời tối',
  MANUAL_WEB: 'Thu sào thủ công qua Web',
  MANUAL_BTN: 'Thu sào thủ công bằng nút nhấn',
  BATCH_RESET: 'Đặt lại mẻ phơi mới',
  POWER_LOSS: 'Gián đoạn do mất điện',
  NONE: 'Không có',
};

function formatRetractReasonVi(code) {
  return RETRACT_REASON_VI_MAP[code] || code || '';
}

const EVENT_TITLE_VI_MAP = {
  AUTO_RAIN_RETRACT: 'Cảnh báo mưa — Đã thu sào tự động',
  MANUAL_RAIN_WARNING: 'Cảnh báo mưa khi đang ở chế độ Thủ công',
  HIGH_HUMIDITY_PROLONGED: 'Cảnh báo độ ẩm cao kéo dài',
  DHT_SENSOR_ERROR: 'Lỗi cảm biến nhiệt độ/độ ẩm DHT11',
};

function formatEventTitleVi(code) {
  return EVENT_TITLE_VI_MAP[code] || 'Sự kiện hệ thống';
}

class HistoryQueryService {
  constructor(firestoreService, customConfig = {}) {
    this.firestoreService = firestoreService;
    this.config = {
      ...defaultConfig,
      ...customConfig,
      firestore: {
        ...defaultConfig.firestore,
        ...(customConfig.firestore || {}),
        collections: {
          ...defaultConfig.firestore.collections,
          ...((customConfig.firestore && customConfig.firestore.collections) || {}),
        },
      },
    };
  }

  /**
   * [W19 - Phong] Truy vấn toàn bộ dữ liệu lịch sử 24 giờ gần nhất cho Dashboard của Triết:
   * 1. Chuỗi mẫu nhiệt độ & độ ẩm 24h (kèm phát hiện khoảng trống mất mạng, không tự tạo dữ liệu bù)
   * 2. Danh sách phiên phơi trong 24h, tổng thời gian phơi và nguyên nhân thu sào
   * 3. Danh sách sự kiện cảnh báo / thu sào do mưa hoặc thao tác người dùng
   */
  async getHistoryLast24Hours(options = {}) {
    const deviceId = options.deviceId || this.config.deviceId;
    const nowMs = options.nowMs || Date.now();
    const hours = Number(options.hours || 24);
    const sinceMs = nowMs - hours * 3600 * 1000;

    // Giới hạn số bản ghi truy vấn (Mục 3.7: "Truy vấn được giới hạn số bản ghi")
    const maxSamples = Number(options.maxSamples || 1440); // 24h * 60 mẫu/giờ
    const maxSessions = Number(options.maxSessions || 100);
    const maxEvents = Number(options.maxEvents || 100);
    // Khoảng cách giữa 2 mẫu vượt quá 3 lần chu kỳ 60s (> 180s) được đánh dấu là khoảng trống mất mạng
    const gapThresholdMs = Number(
      options.gapThresholdMs || this.config.firestore.sampleSaveIntervalMs * 3
    );

    const [samples, sessions, events, batches] = await Promise.all([
      this._querySensorSamples(deviceId, sinceMs, nowMs, maxSamples),
      this._queryDryingSessions(deviceId, sinceMs, nowMs, maxSessions),
      this._queryEvents(deviceId, sinceMs, nowMs, maxEvents),
      this._queryBatches(deviceId),
    ]);

    // Phát hiện các khoảng trống dữ liệu (Offline gaps) và gắn điểm ngắt đoạn (null) cho biểu đồ
    // Tuyệt đối không nội suy / tự bịa dữ liệu bù (Mục 3.7)
    const { chartPoints, detectedGaps } = this._buildChartSeriesWithGaps(samples, gapThresholdMs);

    // Tính tổng thời gian phơi trong 24h và tổng của mẻ hiện hành (tự suy từ drying_sessions nếu RAM trống sau restart)
    const totalDryingSec24h = sessions.reduce((acc, s) => acc + Number(s.duration_sec || 0), 0);
    let activeBatch = batches.length > 0 ? batches[0] : null;
    if (!activeBatch && sessions.length > 0) {
      const latestSession = sessions[0];
      activeBatch = {
        batch_id: latestSession.batch_id,
        status: latestSession.status === 'OPEN' ? 'ACTIVE_DRYING' : 'PAUSED_RETRACTED',
        total_duration_sec: Number(latestSession.batch_total_drying_sec ?? latestSession.duration_sec ?? 0),
        last_session_id: Number(latestSession.session_id || 0),
      };
    }

    // Chuẩn hóa danh sách nhật ký phiên phơi & nguyên nhân thu sào cho UI (tính các trường hiển thị lúc đọc)
    const sessionLogs = sessions.map((s) => ({
      doc_id: s.doc_id || `${s.batch_id}_S${String(s.session_id || 0).padStart(3, '0')}`,
      batch_id: s.batch_id,
      session_id: s.session_id,
      status: s.status,
      start_time_ms: s.start_time_ms,
      end_time_ms: s.end_time_ms,
      start_time_iso: s.start_time_iso || (s.start_time_ms ? new Date(s.start_time_ms).toISOString() : null),
      end_time_iso: s.end_time_iso || (s.end_time_ms ? new Date(s.end_time_ms).toISOString() : null),
      duration_sec: s.duration_sec,
      duration_hms: formatDurationHMS(s.duration_sec),
      batch_total_drying_sec: s.batch_total_drying_sec,
      batch_total_hms: s.formatted_batch_total || formatDurationHMS(s.batch_total_drying_sec),
      trigger_mode: s.trigger_mode,
      retract_reason: s.retract_reason,
      retract_reason_vi: s.retract_reason_vi || formatRetractReasonVi(s.retract_reason),
      interrupted: Boolean(s.interrupted),
    }));

    const eventLogs = events.map((e) => ({
      event_id: e.event_id,
      timestamp_ms: e.timestamp_ms,
      created_at_iso: e.created_at_iso || (e.timestamp_ms ? new Date(e.timestamp_ms).toISOString() : null),
      event_code: e.event_code,
      title_vi: e.title_vi || formatEventTitleVi(e.event_code),
      message_vi: e.message_vi,
      batch_id: e.batch_id,
      total_drying_sec: e.total_drying_sec,
      formatted_time: e.formatted_time || formatDurationHMS(e.total_drying_sec),
      rod_state: e.rod_state,
      notification_status: e.notification_status,
    }));

    const hasData = samples.length > 0 || sessionLogs.length > 0 || eventLogs.length > 0;

    return {
      ok: true,
      device_id: deviceId,
      window: {
        hours,
        from_ms: sinceMs,
        to_ms: nowMs,
        from_iso: new Date(sinceMs).toISOString(),
        to_iso: new Date(nowMs).toISOString(),
      },
      // Xử lý rõ trường hợp chưa có dữ liệu (Bảng 5.4 - W19)
      has_data: hasData,
      empty_state_message_vi: hasData
        ? null
        : 'Chưa có dữ liệu lịch sử trong 24 giờ gần nhất.',

      // Dữ liệu biểu đồ nhiệt độ & độ ẩm 24h cho Triết
      chart_24h: {
        sample_count: samples.length,
        gap_count: detectedGaps.length,
        gaps: detectedGaps,
        points: chartPoints,
      },

      // Tổng hợp mẻ đồ & phiên phơi trong 24h cho Triết
      drying_summary: {
        active_batch: activeBatch
          ? {
              batch_id: activeBatch.batch_id,
              status: activeBatch.status,
              total_duration_sec: activeBatch.total_duration_sec,
              formatted_total:
                activeBatch.formatted_total || formatDurationHMS(activeBatch.total_duration_sec),
              last_session_id: activeBatch.last_session_id,
            }
          : null,
        sessions_in_24h_count: sessionLogs.length,
        total_drying_sec_in_24h: totalDryingSec24h,
        formatted_total_in_24h: formatDurationHMS(totalDryingSec24h),
      },

      // Danh sách phiên phơi & sự kiện thu sào cho bảng nhật ký của Triết
      session_logs: sessionLogs,
      event_logs: eventLogs,
    };
  }

  /**
   * Phát hiện khoảng trống do mất mạng / mất điện giữa các mẫu 60s.
   * Khi phát hiện khoảng trống > gapThresholdMs, chèn một điểm marker có temperature_c = null,
   * humidity_pct = null, is_gap_marker = true để biểu đồ của Triết tự ngắt nét vẽ (spanGaps: false)
   * thay vì nối thẳng giả tạo qua khoảng thời gian mất mạng (Mục 3.7).
   */
  _buildChartSeriesWithGaps(samples, gapThresholdMs) {
    const chartPoints = [];
    const detectedGaps = [];

    for (let i = 0; i < samples.length; i++) {
      const curr = samples[i];
      if (i > 0) {
        const prev = samples[i - 1];
        const deltaMs = curr.timestamp_ms - prev.timestamp_ms;
        if (deltaMs > gapThresholdMs) {
          const gapMidMs = Math.floor((prev.timestamp_ms + curr.timestamp_ms) / 2);
          detectedGaps.push({
            from_ms: prev.timestamp_ms,
            to_ms: curr.timestamp_ms,
            from_iso: new Date(prev.timestamp_ms).toISOString(),
            to_iso: new Date(curr.timestamp_ms).toISOString(),
            duration_sec: Math.round(deltaMs / 1000),
          });
          // Chèn điểm null để ngắt đường biểu đồ đúng thực tế, không tự tạo dữ liệu bù
          chartPoints.push({
            timestamp_ms: gapMidMs,
            iso_time: new Date(gapMidMs).toISOString(),
            dht_valid: false,
            temperature_c: null,
            humidity_pct: null,
            wet_percent: null,
            light_percent: null,
            is_gap_marker: true,
          });
        }
      }

      chartPoints.push({
        timestamp_ms: curr.timestamp_ms,
        iso_time: curr.recorded_at_iso || new Date(curr.timestamp_ms).toISOString(),
        dht_valid: Boolean(curr.dht_valid),
        // Nếu mẫu tại thời điểm đó bị lỗi DHT11 (dht_valid == false), giữ nguyên null
        temperature_c: curr.dht_valid ? curr.temperature_c : null,
        humidity_pct: curr.dht_valid ? curr.humidity_pct : null,
        wet_percent: curr.wet_percent,
        wet_label: curr.wet_label || deriveWetLabel(curr.wet_percent),
        light_percent: curr.light_percent !== undefined ? curr.light_percent : null,
        rod_state: curr.rod_state,
        is_gap_marker: false,
      });
    }

    return { chartPoints, detectedGaps };
  }

  async _querySensorSamples(deviceId, sinceMs, nowMs, limit) {
    this.firestoreService.initFirebase();
    const db = this.firestoreService.db;
    const col = this.config.firestore.collections.sensorSamples;

    if (db) {
      try {
        const snap = await db
          .collection(col)
          .where('device_id', '==', deviceId)
          .where('timestamp_ms', '>=', sinceMs)
          .where('timestamp_ms', '<=', nowMs)
          .orderBy('timestamp_ms', 'asc')
          .limit(limit)
          .get();
        return snap.docs.map((d) => ({ sample_id: d.id, ...d.data() })).filter((d) => !d.is_simulation);
      } catch (err) {
        // Fallback sang single-field index (timestamp_ms) nếu dự án Firebase chưa deploy composite index
        try {
          const snap = await db
            .collection(col)
            .where('timestamp_ms', '>=', sinceMs)
            .where('timestamp_ms', '<=', nowMs)
            .orderBy('timestamp_ms', 'asc')
            .limit(Math.min(limit * 2, 2000))
            .get();
          return snap.docs
            .map((d) => ({ sample_id: d.id, ...d.data() }))
            .filter((d) => d.device_id === deviceId && !d.is_simulation)
            .slice(-limit);
        } catch (_) {
          // Fallback sang memoryStore nếu mất kết nối Cloud
        }
      }
    }

    return this.firestoreService.memoryStore.sensor_samples
      .filter(
        (s) =>
          s.device_id === deviceId &&
          !s.is_simulation &&
          s.timestamp_ms >= sinceMs &&
          s.timestamp_ms <= nowMs
      )
      .sort((a, b) => a.timestamp_ms - b.timestamp_ms)
      .slice(-limit);
  }

  async _queryDryingSessions(deviceId, sinceMs, nowMs, limit) {
    this.firestoreService.initFirebase();
    const db = this.firestoreService.db;
    const col = this.config.firestore.collections.dryingSessions;

    if (db) {
      try {
        const snap = await db
          .collection(col)
          .where('device_id', '==', deviceId)
          .where('updated_at_ms', '>=', sinceMs)
          .orderBy('updated_at_ms', 'desc')
          .limit(limit)
          .get();
        if (snap.size > 0) {
          return snap.docs.map((d) => ({ doc_id: d.id, ...d.data() })).filter((d) => !d.is_simulation);
        }
      } catch (err) {
        // Fallback sang single-field index (updated_at_ms) nếu chưa deploy composite index
        try {
          const snap = await db
            .collection(col)
            .where('updated_at_ms', '>=', sinceMs)
            .orderBy('updated_at_ms', 'desc')
            .limit(Math.min(limit * 2, 500))
            .get();
          const filtered = snap.docs
            .map((d) => ({ doc_id: d.id, ...d.data() }))
            .filter((d) => d.device_id === deviceId && !d.is_simulation)
            .slice(0, limit);
          if (filtered.length > 0) return filtered;
        } catch (_) {
          // Fallback sang memoryStore
        }
      }
    }

    return this.firestoreService.memoryStore.drying_sessions
      .filter(
        (s) =>
          s.device_id === deviceId &&
          !s.is_simulation &&
          (s.updated_at_ms || s.start_time_ms) >= sinceMs &&
          (s.start_time_ms || 0) <= nowMs
      )
      .sort((a, b) => (b.updated_at_ms || b.start_time_ms) - (a.updated_at_ms || a.start_time_ms))
      .slice(0, limit);
  }

  async _queryEvents(deviceId, sinceMs, nowMs, limit) {
    this.firestoreService.initFirebase();
    const db = this.firestoreService.db;
    const col = this.config.firestore.collections.events;

    if (db) {
      try {
        const snap = await db
          .collection(col)
          .where('device_id', '==', deviceId)
          .where('timestamp_ms', '>=', sinceMs)
          .where('timestamp_ms', '<=', nowMs)
          .orderBy('timestamp_ms', 'desc')
          .limit(limit)
          .get();
        if (snap.size > 0) {
          return snap.docs.map((d) => ({ event_id: d.id, ...d.data() })).filter((d) => !d.is_simulation);
        }
      } catch (err) {
        // Fallback sang single-field index (timestamp_ms) nếu chưa deploy composite index
        try {
          const snap = await db
            .collection(col)
            .where('timestamp_ms', '>=', sinceMs)
            .where('timestamp_ms', '<=', nowMs)
            .orderBy('timestamp_ms', 'desc')
            .limit(Math.min(limit * 2, 500))
            .get();
          const filtered = snap.docs
            .map((d) => ({ event_id: d.id, ...d.data() }))
            .filter((d) => d.device_id === deviceId && !d.is_simulation)
            .slice(0, limit);
          if (filtered.length > 0) return filtered;
        } catch (_) {
          // Fallback sang memoryStore
        }
      }
    }

    return this.firestoreService.memoryStore.events
      .filter(
        (e) =>
          e.device_id === deviceId &&
          !e.is_simulation &&
          e.timestamp_ms >= sinceMs &&
          e.timestamp_ms <= nowMs
      )
      .sort((a, b) => b.timestamp_ms - a.timestamp_ms)
      .slice(0, limit);
  }

  async _queryBatches(deviceId) {
    // Không truy vấn collection `batches` đã loại bỏ trên Cloud Firestore; chỉ lấy tổng hợp RAM (nếu có)
    return Array.from(this.firestoreService.memoryStore.batches.values())
      .filter((b) => b.device_id === deviceId && !b.is_simulation)
      .sort((a, b) => (b.updated_at_ms || 0) - (a.updated_at_ms || 0));
  }
}

module.exports = { HistoryQueryService, formatDurationHMS };
