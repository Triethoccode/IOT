'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { applyFiveTabLayout } = require('./apply-flow-layout');
const root = path.resolve(__dirname, '..');
const target = path.join(root, 'nodered_data/flows.json');
let nodes = JSON.parse(fs.readFileSync(target, 'utf8'));
const find = id => nodes.find(n => n.id === id);
const tab = 'tab_aerodry_flow';
const gatewayId = 'fn_linh_control_gateway';
// Remove the optimistic feedback, old bypass router, sample injection, and mock login.
const removed = new Set(['fn_local_control_feedback','fn_stitch_downlink_router','inject_startup_seed','fn_seed_dashboard',
  'fn_store_credentials','ui_input_email','ui_input_password','ui_btn_login','ui_text_auth_status',
  'ui_text_login_banner','ui_control_redirect','ui_tab_login','ui_group_login']);
nodes = nodes.filter(n => !removed.has(n.id));
for (const n of nodes) if (n.wires) n.wires = n.wires.map(w => w.filter(id => !removed.has(id)));
function upsert(node) {
  nodes = nodes.filter(n => n.id !== node.id);
  nodes.push({ z: tab, ...node });
}
for (const id of ['ui_btn_extend','ui_btn_retract','ui_btn_reset_timer','ui_switch_mode','ui_switch_fan','ui_switch_light','ui_switch_sim',
  'ui_btn_sim_sunny','ui_btn_sim_shower','ui_btn_sim_heavy_rain']) {
  const n = find(id); n.wires = [[gatewayId]];
  if (n.topic?.startsWith('smartdry/sensor/')) n.topic = 'aerodry/g21/sim/esp32_01/telemetry';
  if (n.id === 'ui_btn_reset_timer') { n.payload = JSON.stringify({action:'RESET_COUNTER',confirmed:false}); n.tooltip = 'Dùng nút Reset trong giao diện chính để xác nhận mẻ mới'; }
}
find('mqtt_in_telemetry').topic = 'aerodry/g21/esp32_01/telemetry';
find('mqtt_in_alert').topic = 'aerodry/g21/esp32_01/event';
find('mqtt_out_rack').topic = 'aerodry/g21/esp32_01/cmd';
find('mqtt_out_rack').name = 'W17: MQTT command (QoS 0, no retain)';
find('mqtt_out_rack').retain = 'false'; find('mqtt_out_rack').qos = '0';
nodes = nodes.filter(n => n.id !== 'mqtt_out_dryer');
const broker = find('mqtt_broker_hivemq');
broker.name = 'AeroDry broker (configure credentials in editor)';
broker.broker = '${AERODRY_MQTT_HOST}'; broker.port = '${AERODRY_MQTT_PORT}';
broker.keepalive = '15';
const telemetry = find('fn_process_telemetry');
if (!telemetry.func.includes('IGNORE_SIMULATION_AT_REAL_INPUT')) {
  telemetry.func = telemetry.func.replace('const data = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload;',
    'let data; try { data = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload; } catch { return null; }\n// IGNORE_SIMULATION_AT_REAL_INPUT\nif (!data || data.device_id !== "esp32_01" || data.is_simulation === true) return null;');
  telemetry.func = telemetry.func.replace('online_status: isSim ? "🧪 SIMULATION MODE (Cách ly dữ liệu thật)" : "🟢 ONLINE (MQTT Connected)",',
    'online_status: "Xem trạng thái heartbeat",\n    light_mode: data.light_mode || data.actuators?.light_mode || "AUTO",\n    demo_fast_dry: !!data.drying?.demo_fast_dry,');
  telemetry.func = telemetry.func.replace('{ payload: formattedPayload.online_status },', 'null,');
  telemetry.func = telemetry.func.replace('let extendTimeStr = flow.get("extend_timestamp") || "08:15:00";', 'let extendTimeStr = flow.get("extend_timestamp") || "—";')
    .replace('let retractTimeStr = flow.get("retract_timestamp") || "14:20:35";', 'let retractTimeStr = flow.get("retract_timestamp") || "—";');
  telemetry.func = telemetry.func.replace('data.temp ?? 31.5','data.temp ?? null').replace('data.hum ?? 64','data.hum ?? null')
    .replace('data.rain_pct ?? 5','data.rain_pct ?? 0').replace('data.drying_sec ?? 5420','data.drying_sec ?? 0')
    .replace('data.drying_min ?? 90','data.drying_min ?? 0').replace('data.drying_time_str || "01:30:20"','data.drying_time_str || "00:00:00"')
    .replace('data.rack_state ?? 1','data.rack_state ?? 0').replace('data.rssi ?? -58','data.rssi ?? null')
    .replace('data.ip || "192.168.1.108"','data.ip || "—"');
}
const alertNode = find('fn_emergency_alert');
if (alertNode) {
  if (!alertNode.func.includes('aerodry_extend_timestamp')) {
    alertNode.func = alertNode.func.replace(
      'const extendAt = flow.get("extend_timestamp") || "08:15:00";',
      'const extendAt = flow.get("extend_timestamp") || (global && typeof global.get === "function" ? global.get("aerodry_extend_timestamp") : null) || "—";'
    );
  }
  if (!alertNode.func.includes('kind: "device_alert"')) {
    alertNode.func = alertNode.func.replace(
      'status: notificationHandledByBackend ? "DISPATCHED_VIA_BACKEND_SERVICE" : "STANDALONE_READY",',
      'kind: "device_alert",\n        status: notificationHandledByBackend ? "DISPATCHED_VIA_BACKEND_SERVICE" : "STANDALONE_READY",\n        humidity_pct: alert.sensors && alert.sensors.humidity_pct !== undefined ? alert.sensors.humidity_pct : null,'
    );
  }
}
const ui = find('ui_stitch_webapp');
ui.wires = [[gatewayId]]; ui.resendOnRefresh = false;
let html = ui.format.replace(/<script>[\s\S]*?<\/script>\s*$/, '');
if (!html.includes('id="ad-command-status"')) {
  html = html.replace('<span class="ad-badge ad-badge-ok">Đang kết nối</span>', '<span id="ad-connection" class="ad-badge ad-badge-info">OFFLINE</span>')
    .replace('<span class="ad-badge ad-badge-ok">Ổn định</span>', '<span id="ad-last-seen" class="ad-badge">Chưa nhận heartbeat</span>')
    .replace('>Rất tốt</span>', '>RSSI từ thiết bị</span>');
  html = html.replace(/onclick="window\.(adControlRack\([^\"]*\)|adToggleFan\(\)|adToggleLight\(\)|adToggleAutoMode\(\))"/g, '$& data-device-control');
  html = html.replace('<!-- Concise Status Hint -->', `<div id="ad-command-status" role="status" aria-live="polite">Chưa gửi lệnh</div>
    <button type="button" class="ad-btn-secondary" data-device-control onclick="window.adSetLightAuto()">Đèn: chuyển về Auto</button>
    <button type="button" class="ad-btn-secondary" data-device-control onclick="window.adToggleFastDry()"><span id="ad-fast-dry-label">Chuẩn: chờ khô 180 giây</span></button>
    <!-- Concise Status Hint -->`);
  // SVG charts in the design are placeholders, not historical device data.
  html = html.replace(/(<svg viewBox="0 0 500[\s\S]*?<\/svg>)/g, '<p>Lịch sử: chờ kết nối dữ liệu W19 từ backend.</p>');
}
// 1. Ensure Tech Google Fonts (Space Grotesk + Be Vietnam Pro + JetBrains Mono) & Chart.js CDN
const techFontLink = '<link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet" />';
html = html.replace(/<link href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter[^"]*" rel="stylesheet" \/>/, techFontLink);
if (!html.includes('Space+Grotesk')) {
  html = html.replace('<style>', techFontLink + '\n<style>');
}
if (!html.includes('chart.umd.min.js')) {
  html = html.replace('<style>', '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>\n\n<style>');
}
if (!html.includes('qrcode-generator')) {
  html = html.replace('<style>', '<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js"></script>\n\n<style>');
}
// 1b. Inject Tech Typography, larger legible font scale & Chart Skeleton styles (no logic change)
const techThemeCss = `/* AERODRY_TECH_THEME_START */
  #aerodry-stitch-app {
    font-family: 'Be Vietnam Pro', 'Space Grotesk', -apple-system, BlinkMacSystemFont, sans-serif !important;
    font-size: 15px;
    line-height: 1.5;
  }
  #aerodry-stitch-app h1,
  #aerodry-stitch-app h2,
  #aerodry-stitch-app h3,
  #aerodry-stitch-app .ad-brand-name,
  #aerodry-stitch-app .ad-card-title {
    font-family: 'Space Grotesk', 'Be Vietnam Pro', sans-serif !important;
    letter-spacing: -0.02em;
  }
  #aerodry-stitch-app .ad-brand-name { font-size: 19px !important; }
  #aerodry-stitch-app .ad-card-title { font-size: 16.5px !important; }
  #aerodry-stitch-app .ad-header-inner {
    max-width: 100% !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 10px 28px !important;
    height: auto !important;
    min-height: 66px !important;
    gap: 18px !important;
    flex-wrap: wrap !important;
  }
  #aerodry-stitch-app .ad-brand {
    flex-shrink: 0 !important;
  }
  #aerodry-stitch-app .ad-header-actions {
    flex: 1 1 auto !important;
    justify-content: flex-end !important;
    flex-wrap: wrap !important;
    gap: 10px !important;
  }
  #aerodry-stitch-app .ad-header-actions .ad-btn-chip {
    white-space: nowrap !important;
  }
  @media (min-width: 1120px) {
    #aerodry-stitch-app #ad-nav-pushsafer-qr {
      margin-right: auto !important;
    }
  }
  #aerodry-stitch-app .ad-btn-chip { font-size: 13.5px !important; padding: 8px 14px !important; }
  #aerodry-stitch-app .ad-badge { font-size: 12.5px !important; padding: 5px 11px !important; }
  #aerodry-stitch-app .ad-info-row { font-size: 14px !important; }
  #aerodry-stitch-app .ad-btn-primary,
  #aerodry-stitch-app .ad-btn-secondary { font-size: 15px !important; }
  #aerodry-stitch-app .ad-sim-btn { font-size: 13px !important; padding: 11px 8px !important; }
  #aerodry-stitch-app .ad-switch-row > div > div > div:first-child { font-size: 14.5px !important; }
  #aerodry-stitch-app .ad-switch-row > div > div > div:last-child { font-size: 12.5px !important; }
  #aerodry-stitch-app .ad-chart-skeleton {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 5px;
    padding: 10px 12px 8px;
    background: var(--bg-card);
    border-radius: 14px;
    z-index: 2;
  }
  #aerodry-stitch-app .ad-skel-plot {
    flex: 1;
    display: flex;
    align-items: stretch;
    gap: 8px;
    min-height: 0;
  }
  #aerodry-stitch-app .ad-skel-yaxis {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    font-family: 'JetBrains Mono', monospace !important;
    font-size: 11px;
    font-weight: 600;
    line-height: 1;
    color: var(--text-muted) !important;
    min-width: 42px;
    text-align: right;
    padding: 2px 0;
    user-select: none;
  }
  #aerodry-stitch-app .ad-skel-yaxis.right {
    text-align: left;
  }
  #aerodry-stitch-app .ad-skel-grid {
    flex: 1;
    position: relative;
    display: flex;
    align-items: flex-end;
    gap: 10px;
    padding: 0;
    border-left: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    overflow: hidden;
  }
  #aerodry-stitch-app .ad-skel-grid.bars {
    padding: 12px 14px 0;
    background-image: repeating-linear-gradient(
      to bottom,
      var(--border) 0px,
      var(--border) 1px,
      transparent 1px,
      transparent 16.66%
    );
  }
  #aerodry-stitch-app .ad-skel-grid .ad-skeleton-bar {
    flex: 1;
    background: var(--accent-soft) !important;
    border-radius: 6px 6px 2px 2px;
    border-top: 3px solid var(--accent);
  }
  #aerodry-stitch-app .ad-skel-svg {
    width: 100%;
    height: 100%;
    display: block;
    animation: ad-pulse 2.2s ease-in-out infinite;
  }
  #aerodry-stitch-app .ad-skel-xaxis {
    display: flex;
    justify-content: space-between;
    padding: 0 50px;
    font-family: 'JetBrains Mono', monospace !important;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--text-muted) !important;
    user-select: none;
  }
  #aerodry-stitch-app .ad-skel-label {
    position: absolute;
    top: 10px;
    right: 10px;
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--bg-well) !important;
    border: 1px solid var(--border);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text-secondary) !important;
    white-space: nowrap;
  }
  /* AERODRY_TECH_THEME_END */`;
if (html.includes('/* AERODRY_TECH_THEME_START */')) {
  html = html.replace(/\/\* AERODRY_TECH_THEME_START \*\/[\s\S]*?\/\* AERODRY_TECH_THEME_END \*\//, techThemeCss);
} else {
  html = html.replace('</style>', '\n  ' + techThemeCss + '\n</style>');
}
// 1c. Trim verbose/config-heavy static copy on dashboard cards (preserve all IDs & logic)
html = html
  .replace('>RSSI từ thiết bị</span>', '>WiFi</span>')
  .replace('>Chưa nhận heartbeat</span>', '>Offline</span>')
  .replace('>Tự động theo thời tiết</div>', '>Chế độ tự động</div>')
  .replace('>Thử nghiệm thời tiết</div>', '>Chế độ mô phỏng</div>')
  .replace('>Đẩy sào ra phơi</div>', '>Mở sào</div>')
  .replace('>Thu sào vào mái hiên</div>', '>Thu sào</div>');
// 1d. Inject Session Name header at top of Digital Timer Card
const sessionHeaderHtml = `<!-- AERODRY_SESSION_HEADER_START -->
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 10px; margin-bottom: 10px; border-bottom: 1px solid #1e293b;">
              <span style="display: inline-flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: #38bdf8 !important; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">
                <span class="material-symbols-outlined" style="font-size: 16px; color: #38bdf8 !important; flex-shrink: 0;">dry_cleaning</span>
                <span id="ad-session-name" style="color: #f8fafc !important; overflow: hidden; text-overflow: ellipsis;">Chưa bắt đầu phiên phơi</span>
              </span>
              <span id="ad-session-batch" class="mono" style="font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background-color: rgba(56, 189, 248, 0.14) !important; color: #38bdf8 !important; border: 1px solid rgba(56, 189, 248, 0.3); white-space: nowrap; flex-shrink: 0;">Mẻ #1</span>
            </div>
            <!-- AERODRY_SESSION_HEADER_END -->`;
if (html.includes('<!-- AERODRY_SESSION_HEADER_START -->')) {
  html = html.replace(/<!-- AERODRY_SESSION_HEADER_START -->[\s\S]*?<!-- AERODRY_SESSION_HEADER_END -->/, sessionHeaderHtml);
} else {
  const timerCardAnchor = /(<!-- Digital Timer Card -->\s*<div[^>]*>\s*)/;
  if (!timerCardAnchor.test(html)) {
    throw new Error('Build aborted: could not locate Digital Timer Card in ui_stitch_webapp');
  }
  html = html.replace(timerCardAnchor, '$1' + sessionHeaderHtml + '\n            ');
}
// 2. Ensure Header Navigation buttons (chỉ hiện cho khách hàng, ẩn với Admin)
const headerNavHtml = `<!-- AERODRY_HEADER_NAV_START -->
          <button type="button" id="ad-nav-dashboard" class="ad-btn-chip" onclick="window.adSwitchView('dashboard')" style="background-color: var(--accent-soft) !important; color: var(--accent) !important; border-color: var(--accent); font-weight: 700;">
            <span class="material-symbols-outlined" style="font-size: 18px; color: var(--accent) !important;">dashboard</span>
            <span class="hide-sm">Điều khiển</span>
          </button>
          <button type="button" id="ad-nav-thingspeak" class="ad-btn-chip" onclick="window.adSwitchView('thingspeak')" style="font-weight: 600;">
            <span class="material-symbols-outlined" style="font-size: 18px;">monitoring</span>
            <span class="hide-sm">ThingSpeak</span>
          </button>
          <button type="button" id="ad-nav-pushsafer-qr" class="ad-btn-chip" onclick="window.adOpenPushSaferQrDialog()" title="Quét QR nhận cảnh báo PushSafer trên điện thoại" style="font-weight: 600;">
            <span class="material-symbols-outlined" style="font-size: 18px; color: #0284c7 !important;">qr_code_2</span>
            <span class="hide-sm">Cảnh báo ĐT</span>
          </button>
          <!-- AERODRY_HEADER_NAV_END -->`;
if (html.includes('<!-- AERODRY_HEADER_NAV_START -->')) {
  html = html.replace(/<!-- AERODRY_HEADER_NAV_START -->[\s\S]*?<!-- AERODRY_HEADER_NAV_END -->/, headerNavHtml);
} else {
  html = html.replace('<div class="ad-header-actions">', '<div class="ad-header-actions">\n          ' + headerNavHtml);
}
// 3. Inject Firestore Dashboard Charts section ONLY inside the Bottom Section (giữ nguyên 100% phần trên)
const dashboardChartsHtml = fs.readFileSync(path.join(root, 'nodered_data/ui/dashboard-charts.html'), 'utf8').trim();
if (html.includes('<!-- AERODRY_DASHBOARD_CHARTS_START -->')) {
  html = html.replace(/<!-- AERODRY_DASHBOARD_CHARTS_START -->[\s\S]*?<!-- AERODRY_DASHBOARD_CHARTS_END -->/, dashboardChartsHtml);
} else {
  const bottomAnchor = /(<!-- BOTTOM SECTION: BIỂU ĐỒ 24 GIỜ[^\n]*-->\s*<!-- =+ -->\s*)<section class="ad-card">[\s\S]*?<\/section>/;
  if (!bottomAnchor.test(html)) {
    throw new Error('Build aborted: could not locate BOTTOM SECTION chart block in ui_stitch_webapp');
  }
  html = html.replace(bottomAnchor, '$1' + dashboardChartsHtml);
}
// 4. Inject dedicated ThingSpeak 15s Detail View (#view-thingspeak)
const thingspeakViewHtml = fs.readFileSync(path.join(root, 'nodered_data/ui/thingspeak-view.html'), 'utf8').trim();
if (html.includes('<!-- AERODRY_THINGSPEAK_VIEW_START -->')) {
  html = html.replace(/<!-- AERODRY_THINGSPEAK_VIEW_START -->[\s\S]*?<!-- AERODRY_THINGSPEAK_VIEW_END -->/, thingspeakViewHtml);
} else {
  html = html.replace('<!-- Humidity Prolonged Fan Offer Dialog -->', thingspeakViewHtml + '\n\n  <!-- Humidity Prolonged Fan Offer Dialog -->');
}
// 5. Inject reusable Action Confirmation Dialog (#ad-confirm-dialog)
const confirmDialogHtml = fs.readFileSync(path.join(root, 'nodered_data/ui/confirm-dialog.html'), 'utf8').trim();
if (html.includes('<!-- AERODRY_CONFIRM_DIALOG_START -->')) {
  html = html.replace(/<!-- AERODRY_CONFIRM_DIALOG_START -->[\s\S]*?<!-- AERODRY_CONFIRM_DIALOG_END -->/, confirmDialogHtml);
} else {
  html = html.replace('<!-- Humidity Prolonged Fan Offer Dialog -->', confirmDialogHtml + '\n\n  <!-- Humidity Prolonged Fan Offer Dialog -->');
}
// 6. Inject PushSafer QR Registration Dialog (#ad-pushsafer-qr-dialog)
const pushsaferQrHtml = fs.readFileSync(path.join(root, 'nodered_data/ui/pushsafer-qr-dialog.html'), 'utf8').trim();
if (html.includes('<!-- AERODRY_PUSHSAFER_QR_START -->')) {
  html = html.replace(/<!-- AERODRY_PUSHSAFER_QR_START -->[\s\S]*?<!-- AERODRY_PUSHSAFER_QR_END -->/, pushsaferQrHtml);
} else {
  html = html.replace('<!-- Humidity Prolonged Fan Offer Dialog -->', pushsaferQrHtml + '\n\n  <!-- Humidity Prolonged Fan Offer Dialog -->');
}
// 7. Inject PushSafer Group ID field into Admin Provision Form
const adminPushsaferFieldHtml = `<!-- AERODRY_ADMIN_PUSHSAFER_START -->
          <div style="border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; background-color: var(--bg-well);">
            <label for="ad-prov-pushsafer-id" style="display: block; font-size: 13px; font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">
              PushSafer Group / Device ID (Dùng cho cảnh báo ĐT &amp; Mã QR)
            </label>
            <input type="text" id="ad-prov-pushsafer-id" placeholder="Ví dụ: gs6212 (lấy từ Device Groups trên pushsafer.com)"
              style="width: 100%; max-width: 360px; padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border); background-color: var(--bg-card) !important; color: var(--text-primary) !important; font-size: 13px; font-family: 'JetBrains Mono', monospace; outline: none;" />
            <div style="font-size: 12px; color: var(--text-muted); margin-top: 6px;">
              Mỗi mạch ESP32 nên gắn 1 mã Group riêng (vd: <code>gs6212</code>) để Web tự sinh mã QR đăng ký điện thoại cho riêng hộ gia đình đó.
            </div>
          </div>
          <!-- AERODRY_ADMIN_PUSHSAFER_END -->`;
if (html.includes('<!-- AERODRY_ADMIN_PUSHSAFER_START -->')) {
  html = html.replace(/<!-- AERODRY_ADMIN_PUSHSAFER_START -->[\s\S]*?<!-- AERODRY_ADMIN_PUSHSAFER_END -->/, adminPushsaferFieldHtml);
} else if (html.includes('<!-- Step 3: Password & Security -->')) {
  html = html.replace('<!-- Step 3: Password & Security -->', adminPushsaferFieldHtml + '\n\n          <!-- Step 3: Password & Security -->');
}
// Safety guard: verify original dashboard controls AND new chart sections are all intact in HTML
for (const requiredId of ['id="ad-sw-fan"', 'id="ad-sw-light"', 'id="ad-sw-auto"', 'id="ad-temp-val"', 'id="ad-sim-panel"', 'id="ad-timer-clock"', 'id="ad-session-name"', 'id="ad-chart-db-temphum"', 'id="view-thingspeak"', 'id="ad-confirm-dialog"', 'id="ad-pushsafer-qr-dialog"', 'id="ad-prov-pushsafer-id"']) {
  if (!html.includes(requiredId)) {
    throw new Error(`Build aborted: missing required UI element ${requiredId}`);
  }
}
ui.format = html + '<script>\n' + fs.readFileSync(path.join(root,'nodered_data/ui/control.js'),'utf8') + '\n</script>\n';
// Ensure W19 history endpoint also exposes gaps and drying_summary cleanly
const histNode = find('fn_w19_query_history_24h');
if (histNode && !histNode.func.includes('drying_summary:')) {
  histNode.func = histNode.func
    .replace('detected_gaps: (data.chart_24h && data.chart_24h.detected_gaps) || []', 'detected_gaps: (data.chart_24h && (data.chart_24h.gaps || data.chart_24h.detected_gaps)) || []')
    .replace('summary: data.summary || null,', 'summary: data.summary || data.drying_summary || null,\n                drying_summary: data.drying_summary || null,');
}
// Upsert ThingSpeak Node-RED API endpoints (GET /api/thingspeak/feeds)
upsert({
  id: 'http_in_thingspeak_feeds',
  type: 'http in',
  name: 'GET /api/thingspeak/feeds',
  url: '/api/thingspeak/feeds',
  method: 'get',
  upload: false,
  swaggerDoc: '',
  x: 180,
  y: 2500,
  wires: [['fn_thingspeak_feeds']]
});
upsert({
  id: 'fn_thingspeak_feeds',
  type: 'function',
  name: 'Đọc dữ liệu ThingSpeak Cloud (5 Fields)',
  outputs: 1,
  func: `const results = Number(msg.req?.query?.results || 60);
const backend = global.get("aeroDryBackend");
if (!backend || typeof backend.getThingSpeakFeeds !== "function") {
    msg.statusCode = 503;
    msg.payload = { ok: false, configured: false, message: "ThingSpeak backend chưa sẵn sàng." };
    return msg;
}
backend.getThingSpeakFeeds({ results })
    .then(data => {
        msg.statusCode = 200;
        msg.payload = data;
        node.send(msg);
        node.done();
    })
    .catch(err => {
        msg.statusCode = 500;
        msg.payload = { ok: false, configured: true, message: err.message, feeds: [] };
        node.send(msg);
        node.done();
    });
return;`,
  x: 490,
  y: 2500,
  wires: [['http_out_thingspeak_feeds']]
});
upsert({
  id: 'http_out_thingspeak_feeds',
  type: 'http response',
  name: 'Trả về JSON ThingSpeak (HTTP 200)',
  statusCode: '',
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*'
  },
  x: 830,
  y: 2500,
  wires: []
});
// Upsert PushSafer QR API endpoint (GET /api/pushsafer/qr?device_id=...)
upsert({
  id: 'http_in_pushsafer_qr',
  type: 'http in',
  name: 'GET /api/pushsafer/qr',
  url: '/api/pushsafer/qr',
  method: 'get',
  upload: false,
  swaggerDoc: '',
  x: 190,
  y: 790,
  wires: [['fn_pushsafer_qr']]
});
upsert({
  id: 'fn_pushsafer_qr',
  type: 'function',
  name: 'Tạo thông tin QR PushSafer theo thiết bị',
  outputs: 1,
  func: `const deviceId = String(msg.req?.query?.device_id || 'esp32_01').trim();
const backend = global.get("aeroDryBackend");
if (!backend || typeof backend.getPushSaferQrInfo !== "function") {
    msg.statusCode = 503;
    msg.payload = { ok: false, configured: false, device_id: deviceId, message: "Dịch vụ PushSafer chưa sẵn sàng." };
    return msg;
}
backend.getPushSaferQrInfo(deviceId)
    .then(data => {
        msg.statusCode = 200;
        msg.payload = data;
        node.send(msg);
        node.done();
    })
    .catch(err => {
        msg.statusCode = 500;
        msg.payload = { ok: false, configured: false, device_id: deviceId, message: err.message };
        node.send(msg);
        node.done();
    });
return;`,
  x: 540,
  y: 790,
  wires: [['http_out_pushsafer_qr']]
});
upsert({
  id: 'http_out_pushsafer_qr',
  type: 'http response',
  name: 'Trả về JSON PushSafer QR (HTTP)',
  statusCode: '',
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  },
  x: 910,
  y: 790,
  wires: []
});
// Ensure Admin Provision & Lookup support pushsafer_device_id cleanly
const adminProvNode = find('fn_admin_provision');
if (adminProvNode && !adminProvNode.func.includes('pushsafer_device_id')) {
  adminProvNode.func = adminProvNode.func
    .replace(
      'const sendEmail = body.sendEmail === true;',
      'const sendEmail = body.sendEmail === true;\nconst pushsaferDeviceId = body.pushsafer_device_id !== undefined ? String(body.pushsafer_device_id).trim() : (body.pushsaferDeviceId !== undefined ? String(body.pushsaferDeviceId).trim() : undefined);'
    )
    .replace(
      '        keepExistingPassword\n    });',
      '        keepExistingPassword,\n        pushsafer_device_id: pushsaferDeviceId\n    });'
    )
    .replace(
      "            device_id: primaryDevice\n        })",
      "            device_id: primaryDevice,\n            ...(pushsaferDeviceId ? { pushsafer_device_id: pushsaferDeviceId } : {})\n        })"
    )
    .replace(
      "                updated_at_ms: Date.now()\n            }, true)",
      "                ...(pushsaferDeviceId ? { pushsafer_device_id: pushsaferDeviceId } : {}),\n                updated_at_ms: Date.now()\n            }, true)"
    )
    .replace(
      '            deviceId: saved.deviceId\n        }',
      '            deviceId: saved.deviceId,\n            pushsafer_device_id: saved.pushsafer_device_id || pushsaferDeviceId || \'\'\n        }'
    );
}
const adminLookupNode = find('fn_admin_lookup');
if (adminLookupNode && !adminLookupNode.func.includes('pushsafer_device_id')) {
  adminLookupNode.func = adminLookupNode.func.replace(
    '        assigned_devices: user.assigned_devices || [user.deviceId]\n    }',
    '        assigned_devices: user.assigned_devices || [user.deviceId],\n        pushsafer_device_id: user.pushsafer_device_id || \'\'\n    }'
  );
}
const adminOverviewNode = find('fn_admin_overview');
if (adminOverviewNode && !adminOverviewNode.func.includes('pushsafer_device_id')) {
  adminOverviewNode.func = adminOverviewNode.func.replace(
    '        assigned_devices: u.assigned_devices || [u.deviceId]\n    });',
    '        assigned_devices: u.assigned_devices || [u.deviceId],\n        pushsafer_device_id: u.pushsafer_device_id || \'\'\n    });'
  );
}
upsert({ id: gatewayId, type:'function', name:'Linh W17: command / matchAck / heartbeat', outputs:4,
  func:'return global.get("aeroDryRoute")(global.get("aeroDryControl"), msg);',
  initialize:'global.get("aeroDryControl").reset();', finalize:'global.get("aeroDryControl").reset();',
  x:510,y:700,wires:[['mqtt_out_rack'],['ui_stitch_webapp','ui_command_result'],['ui_stitch_webapp','fn_linh_connection_ui'],['ui_stitch_webapp']] });
for (const [suffix,topic] of [['heartbeat','heartbeat'],['ack','ack']]) upsert({ id:'mqtt_linh_'+suffix,type:'mqtt in',
  name:'W17 '+suffix,topic:`aerodry/g21/esp32_01/${topic}`,qos:'0',datatype:'json',broker:broker.id,
  nl:false,rap:true,rh:0,inputs:0,x:180,y:suffix==='ack'?900:950,wires:[[gatewayId]] });
upsert({ id:'linh_tick',type:'inject',name:'W17: timeout / offline (1s)',props:[{p:'topic',vt:'str'}],topic:'$tick',
  repeat:'1',once:true,onceDelay:'0.2',x:180,y:1000,wires:[[gatewayId]] });
upsert({ id:'linh_broker_status',type:'status',name:'W17: broker connection',scope:['mqtt_linh_heartbeat'],x:180,y:1050,wires:[['fn_linh_broker_status']] });
upsert({ id:'fn_linh_broker_status',type:'function',name:'Broker event',outputs:1,func:'msg.topic="$broker"; return msg;',x:380,y:1050,wires:[[gatewayId]] });
upsert({ id:'fn_linh_connection_ui',type:'function',name:'Connection status for dashboard',outputs:1,
  func:'msg.payload=msg.payload.online ? "ONLINE" : "OFFLINE / dữ liệu cũ"; return msg;',x:760,y:1000,wires:[['ui_text_online']] });
upsert({ id:'ui_command_result',type:'ui_text',group:'ui_group_col3_actuator',order:8,width:6,height:1,label:'Phản hồi thiết bị',
  format:'{{msg.payload.status}} {{msg.payload.reason}}',layout:'row-spread',x:970,y:700,wires:[] });
nodes = applyFiveTabLayout(nodes);
fs.writeFileSync(target,JSON.stringify(nodes,null,4)+'\n');
console.log(`Updated ${nodes.length} nodes in nodered_data/flows.json`);
