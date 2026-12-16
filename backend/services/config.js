/**
 * Cấu hình trung tâm cho phần Backend của Phong (W18, W19-Phong, W21)
 */
const path = require('path');
try {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
} catch (_) {
  try { require('dotenv').config(); } catch (_) {}
}

module.exports = {
  groupId: process.env.GROUP_ID || 'G21_24C11',
  deviceId: process.env.DEVICE_ID || 'esp32_01',

  mqtt: {
    brokerUrl: process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883',
    username: process.env.MQTT_USERNAME || '',
    password: process.env.MQTT_PASSWORD || '',
    topicPrefix: `aerodry/g21/${process.env.DEVICE_ID || 'esp32_01'}`,
  },

  firestore: {
    serviceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './serviceAccountKey.json',
    projectId: process.env.FIREBASE_PROJECT_ID || 'aerodry-iot',
    // Mục 3.7: Mẫu cảm biến lưu định kỳ dự kiến mỗi 60 giây (60000 ms), độc lập với chu kỳ 2.5s của web
    sampleSaveIntervalMs: Number(process.env.SENSOR_SAMPLE_SAVE_INTERVAL_MS || 60000),
    // Chu kỳ đồng bộ nhịp tim trạng thái devices/{deviceId} khi không có thay đổi actuator (mặc định 5 phút)
    deviceSyncIntervalMs: Number(process.env.DEVICE_SYNC_INTERVAL_MS || 5 * 60 * 1000),
    // Chính sách lưu trữ tự động (TTL/Retention) cho chuỗi mẫu telemetry (mặc định 30 ngày)
    telemetryRetentionDays: Math.max(1, Number(process.env.TELEMETRY_RETENTION_DAYS || 30)),
    // Chu kỳ tối thiểu giữa 2 lần tự dọn mẫu telemetry quá hạn ở nền (mặc định 6 giờ)
    telemetryCleanupIntervalMs: Number(process.env.TELEMETRY_CLEANUP_INTERVAL_MS || 6 * 3600 * 1000),
    collections: {
      users: 'users',
      devices: 'devices',
      telemetry: 'telemetry',
      sensorSamples: 'telemetry',
      batches: 'batches',
      dryingSessions: 'drying_sessions',
      events: 'events',
    },
  },

  pushsafer: {
    apiUrl: 'https://www.pushsafer.com/api',
    privateKey: process.env.PUSHSAFER_PRIVATE_KEY || '',
    guestId: process.env.PUSHSAFER_GUEST_ID || process.env.PUSHSAFER_GUEST_KEY || '',
    deviceId: process.env.PUSHSAFER_DEVICE_ID || 'a',
    icon: process.env.PUSHSAFER_ICON || '11',
    sound: process.env.PUSHSAFER_SOUND || '10',
    vibration: process.env.PUSHSAFER_VIBRATION || '2',
  },

  smtp: {
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    recipientEmail: process.env.ALERT_RECIPIENT_EMAIL || '',
  },

  alerts: {
    // Mục 3.8: Thời gian chờ giữa các cảnh báo cùng loại để hạn chế gửi trùng (mặc định 15 phút)
    cooldownMs: Number(process.env.ALERT_COOLDOWN_MS || 15 * 60 * 1000),
    // Mục 3.8: Gửi lỗi được ghi nhận và thử lại có giới hạn (mặc định tối đa 3 lần)
    maxRetries: Number(process.env.NOTIFY_MAX_RETRIES || 3),
    retryDelayMs: Number(process.env.NOTIFY_RETRY_DELAY_MS || 2000),
  },

  thingspeak: {
    apiBaseUrl: process.env.THINGSPEAK_API_BASE_URL || 'https://api.thingspeak.com',
    webBaseUrl: process.env.THINGSPEAK_WEB_BASE_URL || 'https://thingspeak.com',
    channelId: String(process.env.THINGSPEAK_CHANNEL_ID || '').trim(),
    writeApiKey: String(process.env.THINGSPEAK_WRITE_API_KEY || '').trim(),
    readApiKey: String(process.env.THINGSPEAK_READ_API_KEY || '').trim(),
    // Giới hạn ThingSpeak Free là 15 giây/lần ghi -> mặc định 16000ms để an toàn không bị drop
    pushIntervalMs: Math.max(15000, Number(process.env.THINGSPEAK_PUSH_INTERVAL_MS || 16000)),
    pollIntervalSec: 15,
    allowSimulation: String(process.env.THINGSPEAK_ALLOW_SIM || 'false').toLowerCase() === 'true',
  },
};
