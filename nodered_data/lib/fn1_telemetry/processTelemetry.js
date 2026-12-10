'use strict';

/**
 * Function Node 1: Xử lý Telemetry, Bộ lọc 60s Firestore & Lịch sử 24h
 * 
 * @param {Object} msg - Bản tin MQTT đến
 * @param {Object} flow - Context flow của Node-RED (flow.get / flow.set)
 * @param {Object} global - Context global của Node-RED (global.get)
 * @param {Object} [node] - Node instance để log/warn (tùy chọn)
 * @param {number} [nowMs] - Mốc thời gian xử lý (mặc định Date.now())
 * @returns {Array|null} Mảng 13 cổng outputs cho Node-RED Dashboard UI
 */
function processTelemetry(msg, flow, global, node, nowMs = Date.now()) {
  // Nhận payload từ node MQTT In (topic: aerodry/g21/esp32_01/telemetry)
  let data;
  try {
    data = typeof msg.payload === 'string' ? JSON.parse(msg.payload) : msg.payload;
  } catch {
    return null;
  }

  // IGNORE_SIMULATION_AT_REAL_INPUT
  if (!data || !data.device_id || data.is_simulation === true) return null;

  try {
    const gw = global.get('aeroDryControl');
    if (gw && gw.updateShadow) gw.updateShadow(data.device_id, data, nowMs);
  } catch (_) {}

  const isSim = Boolean(data.is_simulation);
  const dhtValid = data.dht_valid !== undefined ? Boolean(data.dht_valid) : (data.temp !== null && data.temp !== undefined && !Number.isNaN(Number(data.temp)));

  const rackStatusMap = ['ĐÃ THU VÀO MÁI HIÊN (0 độ)', 'ĐANG PHƠI NGOÀI TRỜI (90 độ)'];
  const weatherMap = {
    'NANG_RAO': '☀️ NẮNG RÁO (Đang phơi tốt)',
    'MUA_BONG_MAY': '🌦️ MƯA BÓNG MÂY (Đã thu sào tạm thời)',
    'DO_AM_CAO': '💧 ĐỘ ẨM CAO KÉO DÀI (Khuyến nghị bật quạt sấy)',
    'MUA_RAO_LON': '⛈️ MƯA RÀO LỚN (Khóa an toàn ẩm)',
    'BAN_DEM': '🌙 BAN ĐÊM / SƯƠNG ĐÊM (Đã thu sào)'
  };

  // Lưu vết mốc giờ xoay sào ra (extend_timestamp) và thu sào vào (retract_timestamp) trong Flow Context
  const prevState = flow ? flow.get('prev_rack_state') : null;
  let extendTimeStr = (flow && flow.get('extend_timestamp')) || '—';
  let retractTimeStr = (flow && flow.get('retract_timestamp')) || '—';
  let sessionStartMs = (flow && flow.get('current_session_start_ms')) || nowMs;
  const nowStr = new Date(nowMs).toLocaleTimeString('vi-VN');

  if (data.rack_state === 1 && prevState !== 1) {
    extendTimeStr = nowStr;
    sessionStartMs = nowMs;
    if (flow) {
      flow.set('extend_timestamp', extendTimeStr);
      flow.set('current_session_start_ms', sessionStartMs);
      const nextSess = (data.drying && data.drying.session_id != null)
        ? Number(data.drying.session_id)
        : (Number(flow.get('current_session_id') || 0) + 1);
      flow.set('current_session_id', nextSess);
      if (data.drying && data.drying.batch_id) flow.set('current_batch_id', data.drying.batch_id);
    }
    if (global && typeof global.set === 'function') {
      global.set('aerodry_extend_timestamp', extendTimeStr);
    }
  } else if (data.rack_state === 0 && prevState === 1) {
    retractTimeStr = nowStr;
    if (flow) {
      flow.set('retract_timestamp', retractTimeStr);
    }
    // [W18] Ghi nhận phiên phơi vừa đóng vào lịch sử 24h (bỏ qua nếu là Simulation Mode)
    if (!isSim) {
      const durSec = Math.max(1, Math.round((nowMs - sessionStartMs) / 1000));
      const sessions = (flow && flow.get('firestore_drying_sessions')) || [];
      const batchId = (data.drying && data.drying.batch_id) || (flow && flow.get('current_batch_id')) || 'BATCH_001';
      const reason = Number(data.rain_pct) >= 30 ? 'RAIN' : (Number(data.hum) >= 85 ? 'HIGH_HUMIDITY' : 'MANUAL_OR_DARK');
      sessions.unshift({
        batch_id: batchId,
        session_id: sessions.length + 1,
        start_time: extendTimeStr,
        end_time: retractTimeStr,
        duration_sec: durSec,
        duration_min: Math.round(durSec / 60),
        retract_reason: reason,
        timestamp_ms: nowMs
      });
      if (flow) {
        flow.set('firestore_drying_sessions', sessions.slice(0, 100));
      }
      try {
        const backend = global.get('aeroDryBackend');
        if (backend && backend.firestoreService) {
          backend.firestoreService.handleSessionPacket({
            group_id: 'G21_24C11',
            device_id: data.device_id || 'esp32_01',
            batch_id: batchId,
            session_id: sessions.length,
            event_type: 'SESSION_CLOSED',
            session_duration_sec: durSec,
            batch_total_drying_sec: Number(data.drying_sec || durSec),
            formatted_batch_total: data.drying_time_str || '00:00:00',
            reason: reason,
            time_synced: false,
            is_simulation: false
          }, nowMs);
        }
      } catch (_) {}
    }
  }
  if (flow) {
    flow.set('prev_rack_state', data.rack_state);
  }

  // [W18] Bộ lọc chu kỳ 60 giây cho sensor_samples (Mục 3.7: độc lập chu kỳ 2.5s của web)
  let firestoreSample = null;
  if (!isSim) {
    const lastSavedMs = (flow && flow.get('last_sample_saved_ms')) || 0;
    if (nowMs - lastSavedMs >= 60000 || lastSavedMs === 0) {
      if (flow) {
        flow.set('last_sample_saved_ms', nowMs);
      }
      firestoreSample = {
        sample_id: 'SMP_esp32_01_' + nowMs,
        device_id: data.device_id || 'esp32_01',
        timestamp_ms: nowMs,
        dht_valid: dhtValid,
        temperature_c: dhtValid ? Number(data.temp) : null,
        humidity_pct: dhtValid ? Number(data.hum) : null,
        wet_percent: Number(data.rain_pct ?? 0),
        rack_state: Number(data.rack_state ?? 0),
        drying_sec: Number(data.drying_sec ?? 0)
      };
      const samples24h = (flow && flow.get('firestore_sensor_samples')) || [];
      samples24h.push(firestoreSample);
      const cutoff24h = nowMs - 24 * 3600 * 1000;
      if (flow) {
        flow.set('firestore_sensor_samples', samples24h.filter(s => s.timestamp_ms >= cutoff24h).slice(-1440));
      }
      try {
        const backend = global.get('aeroDryBackend');
        if (backend && backend.firestoreService) {
          backend.firestoreService.handleTelemetry(data, nowMs);
        }
      } catch (_) {}
    }

    // [ThingSpeak] Đẩy 5 fields lên ThingSpeak Cloud theo chu kỳ riêng (mặc định 16s >= giới hạn 15s Free)
    try {
      const backend = global && global.get ? global.get('aeroDryBackend') : null;
      if (backend && backend.thingspeakService && typeof backend.thingspeakService.pushTelemetry === 'function') {
        Promise.resolve(backend.thingspeakService.pushTelemetry(data, nowMs)).catch(() => {});
      }
    } catch (_) {}
  }

  const formattedPayload = {
    device_id: data.device_id || 'esp32_01',
    dht_valid: dhtValid,
    temperature: dhtValid ? Number(data.temp ?? null) : null,
    humidity: dhtValid ? Number(data.hum ?? null) : null,
    rain_percent: Number(data.rain_pct ?? 0),
    ldr_adc: data.sensors?.ldr_adc ?? data.ldr_raw ?? null,
    light_percent: data.sensors?.light_percent !== undefined ? Number(data.sensors.light_percent) : null,
    is_dark: data.sensors?.is_dark !== undefined ? Boolean(data.sensors.is_dark) : (data.weather_type === 'BAN_DEM'),
    weather_type: data.weather_type || 'NANG_RAO',
    weather_label: !dhtValid ? '⚠️ LỖI CẢM BIẾN DHT11 (Khóa mở tự động)' : (weatherMap[data.weather_type] || data.weather_type || '☀️ NẮNG RÁO'),
    drying_seconds: Number(data.drying_sec ?? 0),
    drying_minutes: Number(data.drying_min ?? 0),
    drying_time_formatted: data.drying_time_str || '00:00:00',
    batch_id: (data.drying && data.drying.batch_id) || (flow && flow.get('current_batch_id')) || null,
    session_id: (data.drying && data.drying.session_id != null) ? Number(data.drying.session_id) : ((flow && flow.get('current_session_id')) || 0),
    extended_at: extendTimeStr,
    retracted_at: retractTimeStr,
    fan_active: Boolean(data.fan),
    light_active: Boolean(data.light),
    control_mode: data.mode || (data.actuators && data.actuators.control_mode) || 'AUTO',
    rack_state: Number(data.rack_state ?? 1),
    rack_status_text: rackStatusMap[data.rack_state] || 'ĐANG PHƠI NGOÀI TRỜI (90 độ)',
    wifi_rssi: Number(data.rssi ?? null),
    device_ip: data.ip || '—',
    online_status: 'Xem trạng thái heartbeat',
    light_mode: data.light_mode || data.actuators?.light_mode || 'AUTO',
    demo_fast_dry: !!data.drying?.demo_fast_dry,
    is_simulation: isSim,
    firestore_saved_60s: Boolean(firestoreSample),
    firestore_sample: firestoreSample,
    timestamp: new Date(nowMs).toISOString()
  };

  // Khuyến nghị bật quạt sấy dựa trên thời gian đã phơi và độ ẩm (NC8)
  let dryerAdvice = 'Quần áo đang phơi nắng tự nhiên ngoài trời.';
  if (!dhtValid) {
    dryerAdvice = '⚠️ Cảm biến DHT11 đang báo lỗi dữ liệu. Hệ thống tạm khóa mở sào tự động.';
  } else if (formattedPayload.fan_active) {
    dryerAdvice = '🌀 Quạt sấy đối lưu đang hoạt động hỗ trợ làm khô quần áo.';
  } else if (formattedPayload.rack_state === 0) {
    if (formattedPayload.drying_minutes < 120 && formattedPayload.humidity >= 75) {
      dryerAdvice = '⚠️ Đồ mới phơi ' + formattedPayload.drying_minutes + ' phút & Độ ẩm cao (' + formattedPayload.humidity + '%) -> NÊN BẬT QUẠT SẤY!';
    } else {
      dryerAdvice = '✅ Sào đã thu vào mái hiên. Có thể bật quạt sấy nếu đồ còn ẩm.';
    }
  }

  return [
    { payload: formattedPayload.wifi_rssi },
    { payload: formattedPayload.device_ip },
    null,
    dhtValid ? { payload: formattedPayload.temperature, topic: 'Nhiệt độ (°C)' } : null,
    dhtValid ? { payload: formattedPayload.humidity, topic: 'Độ ẩm (%)' } : null,
    { payload: formattedPayload.rain_percent },
    { payload: formattedPayload.weather_label },
    { payload: formattedPayload.rack_status_text },
    { payload: formattedPayload.extended_at },
    { payload: formattedPayload.retracted_at },
    { payload: formattedPayload.drying_time_formatted },
    { payload: dryerAdvice },
    { payload: formattedPayload }
  ];
}

module.exports = { processTelemetry };
