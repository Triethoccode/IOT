'use strict';

/**
 * MODULE TÍCH HỢP THINGSPEAK CLOUD (5 FIELDS)
 * - Field 1: Nhiệt độ (°C)
 * - Field 2: Độ ẩm (%)
 * - Field 3: Mức mưa / ướt (%)
 * - Field 4: Ánh sáng (%)
 * - Field 5: Thời gian phơi tích lũy (phút)
 * - Status:  Ngữ cảnh trạng thái (weather_type | mode | rod_state)
 */
const defaultConfig = require('./config');

const DEFAULT_FIELD_SCHEMA = [
  { key: 'field1', index: 1, defaultName: 'Nhiệt độ (°C)', unit: '°C', sourceKey: 'temperature_c' },
  { key: 'field2', index: 2, defaultName: 'Độ ẩm (%)', unit: '%', sourceKey: 'humidity_pct' },
  { key: 'field3', index: 3, defaultName: 'Mức ướt đầu dò (%)', unit: '%', sourceKey: 'wet_percent' },
  { key: 'field4', index: 4, defaultName: 'Ánh sáng (%)', unit: '%', sourceKey: 'light_percent' },
  { key: 'field5', index: 5, defaultName: 'Thời gian phơi (phút)', unit: 'phút', sourceKey: 'drying_minutes' },
];

function parseNumericOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

class ThingSpeakService {
  constructor(customConfig = {}, customDeps = {}) {
    this.config = {
      ...defaultConfig.thingspeak,
      ...(customConfig.thingspeak || customConfig || {}),
    };
    this.fetchFn = customDeps.fetchFn || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    this.hasCustomFetch = Boolean(customDeps.fetchFn);
    this.lastPushAtByDevice = new Map();
    this.syncStatus = {
      last_push_at_ms: null,
      last_entry_id: null,
      last_push_status: 'IDLE',
      last_error: null,
      total_pushed: 0,
    };
  }

  getRuntimeConfig() {
    return {
      apiBaseUrl: this.config.apiBaseUrl || process.env.THINGSPEAK_API_BASE_URL || 'https://api.thingspeak.com',
      webBaseUrl: this.config.webBaseUrl || process.env.THINGSPEAK_WEB_BASE_URL || 'https://thingspeak.com',
      channelId: String(this.config.channelId || process.env.THINGSPEAK_CHANNEL_ID || '').trim(),
      writeApiKey: String(this.config.writeApiKey || process.env.THINGSPEAK_WRITE_API_KEY || '').trim(),
      readApiKey: String(this.config.readApiKey || process.env.THINGSPEAK_READ_API_KEY || '').trim(),
      pushIntervalMs: Math.max(
        15000,
        Number(this.config.pushIntervalMs || process.env.THINGSPEAK_PUSH_INTERVAL_MS || 16000)
      ),
      pollIntervalSec: Number(this.config.pollIntervalSec || 15),
      allowSimulation:
        this.config.allowSimulation !== undefined
          ? Boolean(this.config.allowSimulation)
          : String(process.env.THINGSPEAK_ALLOW_SIM || 'false').toLowerCase() === 'true',
    };
  }

  /**
   * Chuẩn hóa gói telemetry từ ESP32/Node-RED sang 5 field của ThingSpeak
   */
  extractFields(payload = {}) {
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
      ? parseNumericOrNull(sensors.temperature_c ?? payload.temp ?? payload.temperature)
      : null;
    const humVal = dhtValid
      ? parseNumericOrNull(sensors.humidity_pct ?? payload.hum ?? payload.humidity)
      : null;
    const rainPct = parseNumericOrNull(sensors.wet_percent ?? payload.rain_pct ?? payload.rain_percent);
    const lightPct = parseNumericOrNull(sensors.light_percent ?? payload.light_percent);

    let dryingMin = parseNumericOrNull(payload.drying_min ?? payload.drying_minutes);
    if (dryingMin === null) {
      const dryingSec = parseNumericOrNull(drying.total_drying_sec ?? payload.drying_sec ?? payload.drying_seconds);
      if (dryingSec !== null) {
        dryingMin = Math.round((dryingSec / 60) * 10) / 10;
      }
    }

    const weatherType = payload.weather_type || 'NANG_RAO';
    const controlMode = actuators.control_mode || payload.mode || payload.control_mode || 'AUTO';
    const rodState =
      actuators.rod_state ||
      (payload.rack_state === 1 ? 'EXTENDED' : payload.rack_state === 0 ? 'RETRACTED' : 'UNKNOWN');

    return {
      field1: tempVal,
      field2: humVal,
      field3: rainPct,
      field4: lightPct,
      field5: dryingMin,
      status: `${weatherType} | ${controlMode} | ${rodState}`,
    };
  }

  /**
   * Đẩy 1 bản ghi Telemetry lên ThingSpeak (giới hạn >= 15s theo quy định ThingSpeak Free)
   */
  async pushTelemetry(payload, nowMs = Date.now()) {
    if (!payload || typeof payload !== 'object') {
      return { pushed: false, reason: 'INVALID_PAYLOAD' };
    }
    // Trong môi trường test tự động không gửi HTTP thật trừ khi truyền mock fetchFn
    if (process.env.NODE_ENV === 'test' && !this.hasCustomFetch) {
      return { pushed: false, reason: 'TEST_ENV_SKIPPED' };
    }

    const cfg = this.getRuntimeConfig();
    if (!cfg.writeApiKey) {
      return { pushed: false, reason: 'NOT_CONFIGURED' };
    }
    if (payload.is_simulation === true && !cfg.allowSimulation) {
      return { pushed: false, reason: 'SIMULATION_IGNORED' };
    }

    const deviceId = payload.device_id || 'esp32_01';
    const lastPush = this.lastPushAtByDevice.get(deviceId) || 0;
    if (lastPush > 0 && nowMs - lastPush < cfg.pushIntervalMs) {
      return {
        pushed: false,
        reason: 'THROTTLED_RATE_LIMIT',
        nextPushInMs: cfg.pushIntervalMs - (nowMs - lastPush),
      };
    }

    if (!this.fetchFn) {
      return { pushed: false, reason: 'FETCH_UNAVAILABLE' };
    }

    const fields = this.extractFields(payload);
    const params = new URLSearchParams();
    params.set('api_key', cfg.writeApiKey);
    if (fields.field1 !== null) params.set('field1', String(fields.field1));
    if (fields.field2 !== null) params.set('field2', String(fields.field2));
    if (fields.field3 !== null) params.set('field3', String(fields.field3));
    if (fields.field4 !== null) params.set('field4', String(fields.field4));
    if (fields.field5 !== null) params.set('field5', String(fields.field5));
    if (fields.status) params.set('status', fields.status);

    this.lastPushAtByDevice.set(deviceId, nowMs);

    try {
      const response = await this.fetchFn(`${cfg.apiBaseUrl}/update.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });

      const body = await response.json().catch(() => null);
      if (!response.ok || !body || Number(body.entry_id || 0) <= 0) {
        this.syncStatus = {
          ...this.syncStatus,
          last_push_at_ms: nowMs,
          last_push_status: 'REJECTED',
          last_error: `HTTP ${response.status} (entry_id=${body?.entry_id ?? '0'})`,
        };
        return { pushed: false, reason: 'THINGSPEAK_REJECTED', status: response.status, body };
      }

      this.syncStatus = {
        last_push_at_ms: nowMs,
        last_entry_id: Number(body.entry_id),
        last_push_status: 'OK',
        last_error: null,
        total_pushed: this.syncStatus.total_pushed + 1,
      };
      return {
        pushed: true,
        entry_id: Number(body.entry_id),
        created_at: body.created_at || new Date(nowMs).toISOString(),
        fields,
      };
    } catch (err) {
      this.syncStatus = {
        ...this.syncStatus,
        last_push_at_ms: nowMs,
        last_push_status: 'ERROR',
        last_error: err.message,
      };
      return { pushed: false, reason: 'NETWORK_ERROR', error: err.message };
    }
  }

  /**
   * Đọc danh sách bản ghi và thông tin Channel từ ThingSpeak Read API
   */
  async fetchFeeds(options = {}) {
    const cfg = this.getRuntimeConfig();
    const results = Math.max(1, Math.min(8000, Number(options.results || 60)));

    if (!cfg.channelId) {
      return {
        ok: false,
        configured: false,
        reason: 'MISSING_CHANNEL_ID',
        message: 'Chưa cấu hình THINGSPEAK_CHANNEL_ID trong file .env.',
        poll_interval_sec: cfg.pollIntervalSec,
        push_interval_ms: cfg.pushIntervalMs,
        channel: null,
        feeds: [],
        chart_urls: [],
        sync_status: { ...this.syncStatus, allow_simulation: cfg.allowSimulation },
      };
    }

    if (!this.fetchFn) {
      return {
        ok: false,
        configured: true,
        reason: 'FETCH_UNAVAILABLE',
        message: 'Môi trường Node.js không hỗ trợ fetch.',
        channel: null,
        feeds: [],
        chart_urls: [],
      };
    }

    const query = new URLSearchParams();
    query.set('results', String(results));
    query.set('status', 'true');
    if (cfg.readApiKey) query.set('api_key', cfg.readApiKey);

    const apiUrl = `${cfg.apiBaseUrl}/channels/${encodeURIComponent(cfg.channelId)}/feeds.json?${query.toString()}`;

    try {
      const response = await this.fetchFn(apiUrl, { method: 'GET' });
      if (!response.ok) {
        return {
          ok: false,
          configured: true,
          reason: 'THINGSPEAK_HTTP_ERROR',
          status: response.status,
          message: `ThingSpeak trả về lỗi HTTP ${response.status}. Kiểm tra lại Channel ID / Read API Key.`,
          poll_interval_sec: cfg.pollIntervalSec,
          push_interval_ms: cfg.pushIntervalMs,
          channel: null,
          feeds: [],
          chart_urls: [],
          sync_status: { ...this.syncStatus, allow_simulation: cfg.allowSimulation },
        };
      }

      const raw = await response.json();
      const rawChannel = raw.channel || {};
      const rawFeeds = Array.isArray(raw.feeds) ? raw.feeds : [];

      const fieldsMeta = DEFAULT_FIELD_SCHEMA.map((f) => ({
        key: f.key,
        index: f.index,
        name: rawChannel[f.key] || f.defaultName,
        unit: f.unit,
        source_key: f.sourceKey,
      }));

      const feeds = rawFeeds.map((item) => {
        const tsMs = item.created_at ? Date.parse(item.created_at) : null;
        return {
          entry_id: Number(item.entry_id),
          created_at: item.created_at || null,
          timestamp_ms: Number.isFinite(tsMs) ? tsMs : null,
          field1: parseNumericOrNull(item.field1),
          field2: parseNumericOrNull(item.field2),
          field3: parseNumericOrNull(item.field3),
          field4: parseNumericOrNull(item.field4),
          field5: parseNumericOrNull(item.field5),
          status: item.status || null,
        };
      });

      const chartUrls = fieldsMeta.map((f) => {
        const qp = new URLSearchParams({
          bgcolor: '#ffffff',
          color: '#0284c7',
          dynamic: 'true',
          results: String(Math.min(results, 200)),
          type: 'line',
          title: f.name,
        });
        return {
          field: f.key,
          index: f.index,
          title: f.name,
          unit: f.unit,
          iframe_url: `${cfg.webBaseUrl}/channels/${encodeURIComponent(cfg.channelId)}/charts/${f.index}?${qp.toString()}`,
        };
      });

      return {
        ok: true,
        configured: true,
        source: 'THINGSPEAK_CLOUD',
        fetched_at_iso: new Date().toISOString(),
        poll_interval_sec: cfg.pollIntervalSec,
        push_interval_ms: cfg.pushIntervalMs,
        channel_url: `${cfg.webBaseUrl}/channels/${encodeURIComponent(cfg.channelId)}`,
        channel: {
          id: rawChannel.id || Number(cfg.channelId) || cfg.channelId,
          name: rawChannel.name || `Channel #${cfg.channelId}`,
          description: rawChannel.description || '',
          created_at: rawChannel.created_at || null,
          updated_at: rawChannel.updated_at || null,
          last_entry_id: rawChannel.last_entry_id ?? null,
          fields: fieldsMeta,
        },
        feed_count: feeds.length,
        feeds,
        latest: feeds.length > 0 ? feeds[feeds.length - 1] : null,
        chart_urls: chartUrls,
        sync_status: {
          ...this.syncStatus,
          allow_simulation: cfg.allowSimulation,
          write_configured: Boolean(cfg.writeApiKey),
          read_configured: Boolean(cfg.readApiKey),
        },
      };
    } catch (err) {
      return {
        ok: false,
        configured: true,
        reason: 'NETWORK_ERROR',
        message: 'Không thể kết nối tới ThingSpeak Cloud: ' + err.message,
        poll_interval_sec: cfg.pollIntervalSec,
        push_interval_ms: cfg.pushIntervalMs,
        channel: null,
        feeds: [],
        chart_urls: [],
        sync_status: { ...this.syncStatus, allow_simulation: cfg.allowSimulation },
      };
    }
  }
}

module.exports = { ThingSpeakService, DEFAULT_FIELD_SCHEMA };
