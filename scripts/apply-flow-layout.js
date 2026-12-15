'use strict';

/**
 * Organizes nodered_data/flows.json into 4 clean functional tabs with visual
 * Node-RED Group frames, aligned coordinates, and minimal cross-tab links.
 *
 * Tabs:
 *   1. tab_uplink_telemetry  - 1. Uplink & Telemetry (gồm các widget hiển thị trực tiếp)
 *   2. tab_aerodry_flow      - 2. Control Gateway & Web UI
 *   3. tab_alerts_w21        - 3. Cảnh báo & Thông báo
 *   4. tab_rest_api          - 4. REST API Backend
 */
function applyFiveTabLayout(inputNodes) {
  let nodes = inputNodes.filter(n =>
    n.type !== 'tab' &&
    n.type !== 'group' &&
    n.type !== 'comment' &&
    !String(n.id || '').startsWith('link_out_') &&
    !String(n.id || '').startsWith('link_in_') &&
    n.id !== 'http_out_admin_response' &&
    n.id !== 'http_out_alert_demo'
  );

  // Strip stale group references before re-assigning
  for (const n of nodes) {
    delete n.g;
  }

  const byId = id => nodes.find(n => n.id === id);
  const addNode = node => {
    nodes = nodes.filter(n => n.id !== node.id);
    nodes.push(node);
    return node;
  };

  // 1. Define the 4 functional tabs in display order
  const tabs = [
    { id: 'tab_uplink_telemetry', type: 'tab', label: '1. Uplink & Telemetry', disabled: false, info: 'Thu thập telemetry ESP32 (2.5s), hiển thị đồng hồ/biểu đồ trực tiếp, lưu Firestore (60s), đẩy ThingSpeak (16s) và ghi nhận phiên phơi (session).' },
    { id: 'tab_aerodry_flow', type: 'tab', label: '2. Control Gateway & Web UI', disabled: false, info: 'Giao diện Web Dashboard (ui_stitch_webapp) và cổng điều khiển tập trung (xác thực, lệnh MQTT, ACK, heartbeat, watchdog).' },
    { id: 'tab_alerts_w21', type: 'tab', label: '3. Cảnh báo & Thông báo', disabled: false, info: 'Xử lý sự kiện cảnh báo mưa / độ ẩm cao, chống gửi trùng, gửi PushSafer + Email SMTP và bật Popup cảnh báo Web.' },
    { id: 'tab_rest_api', type: 'tab', label: '4. REST API Backend', disabled: false, info: 'Các cổng HTTP API phục vụ Web Dashboard: Auth OTP, Lịch sử 24h, ThingSpeak, Admin Portal, Device Shadow.' },
  ];

  // 2. Add dedicated HTTP response nodes for clean zero-crossing API groups
  addNode({
    id: 'http_out_admin_response',
    type: 'http response',
    z: 'tab_rest_api',
    name: 'Trả về JSON Admin (HTTP)',
    statusCode: '',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    x: 910,
    y: 500,
    wires: []
  });
  addNode({
    id: 'http_out_alert_demo',
    type: 'http response',
    z: 'tab_rest_api',
    name: 'Trả về JSON Demo Alert (HTTP)',
    statusCode: '',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    x: 910,
    y: 730,
    wires: []
  });

  // 3. Create cross-tab link out / link in bridges
  const addLinkPair = ({ outId, inId, outTab, inTab, outName, inName, outX, outY, inX, inY, inWires }) => {
    addNode({
      id: outId,
      type: 'link out',
      z: outTab,
      name: outName,
      mode: 'link',
      links: [inId],
      x: outX,
      y: outY,
      wires: []
    });
    addNode({
      id: inId,
      type: 'link in',
      z: inTab,
      name: inName,
      links: [outId],
      x: inX,
      y: inY,
      wires: inWires
    });
  };

  // Telemetry -> Web UI (Tab 1 -> Tab 2)
  addLinkPair({
    outId: 'link_out_telemetry_to_ui',
    inId: 'link_in_ui_from_telemetry',
    outTab: 'tab_uplink_telemetry',
    inTab: 'tab_aerodry_flow',
    outName: '→ Web UI (Telemetry)',
    inName: '← Telemetry (Tab 1)',
    outX: 905, outY: 685,
    inX: 115, inY: 115,
    inWires: [['ui_stitch_webapp']]
  });

  // Alerts -> Web UI (Tab 3 -> Tab 2)
  addLinkPair({
    outId: 'link_out_alert_to_ui',
    inId: 'link_in_ui_from_alerts',
    outTab: 'tab_alerts_w21',
    inTab: 'tab_aerodry_flow',
    outName: '→ Web UI (Alert)',
    inName: '← Alert (Tab 3)',
    outX: 905, outY: 165,
    inX: 115, inY: 175,
    inWires: [['ui_stitch_webapp']]
  });

  // Connection status -> Online Text (Tab 2 -> Tab 1)
  addLinkPair({
    outId: 'link_out_conn_online',
    inId: 'link_in_conn_online',
    outTab: 'tab_aerodry_flow',
    inTab: 'tab_uplink_telemetry',
    outName: '→ Online Status (Tab 1)',
    inName: '← Online Status (Tab 2)',
    outX: 1335, outY: 410,
    inX: 760, inY: 180,
    inWires: [['ui_text_online']]
  });

  // 4. Re-wire outputs directly without intermediate legacy links
  const telemetryFn = byId('fn_process_telemetry');
  if (telemetryFn) {
    telemetryFn.wires = [
      ['ui_gauge_rssi'],
      ['ui_text_ip'],
      ['ui_text_online'],
      ['ui_gauge_temp', 'ui_chart_temp_hum'],
      ['ui_gauge_hum', 'ui_chart_temp_hum'],
      ['ui_gauge_rain'],
      ['ui_text_weather'],
      ['ui_text_rack_status'],
      ['ui_text_extended_at'],
      ['ui_text_retracted_at'],
      ['ui_text_drying_total'],
      ['ui_text_dryer_advice'],
      ['debug_firestore_record', 'link_out_telemetry_to_ui']
    ];
  }

  const alertFn = byId('fn_emergency_alert');
  if (alertFn) {
    alertFn.wires = [
      ['debug_pushsafer', 'link_out_alert_to_ui'],
      ['debug_smtp_email'],
      ['ui_toast_emergency']
    ];
  }

  const connUiFn = byId('fn_linh_connection_ui');
  if (connUiFn) {
    connUiFn.wires = [['link_out_conn_online']];
  }

  // Route Admin & Demo Alert API functions to their own clean HTTP response nodes
  for (const id of ['fn_admin_overview', 'fn_admin_lookup', 'fn_admin_provision']) {
    if (byId(id)) byId(id).wires = [['http_out_admin_response']];
  }
  if (byId('fn_alert_demo')) {
    byId('fn_alert_demo').wires = [['http_out_alert_demo']];
  }

  // 5. Place every node on its target tab & aligned (x, y) coordinates
  const placement = {
    // --- TAB 1: UPLINK & TELEMETRY (kèm các đồng hồ/nhãn hiển thị trực tiếp) ---
    mqtt_in_telemetry:      { z: 'tab_uplink_telemetry', x: 180, y: 370 },
    fn_process_telemetry:   { z: 'tab_uplink_telemetry', x: 510, y: 370 },
    ui_gauge_rssi:          { z: 'tab_uplink_telemetry', x: 960, y: 90 },
    ui_text_ip:             { z: 'tab_uplink_telemetry', x: 960, y: 135 },
    ui_text_online:         { z: 'tab_uplink_telemetry', x: 960, y: 180 },
    ui_gauge_temp:          { z: 'tab_uplink_telemetry', x: 960, y: 225 },
    ui_gauge_hum:           { z: 'tab_uplink_telemetry', x: 960, y: 270 },
    ui_gauge_rain:          { z: 'tab_uplink_telemetry', x: 960, y: 315 },
    ui_text_weather:        { z: 'tab_uplink_telemetry', x: 960, y: 360 },
    ui_text_rack_status:    { z: 'tab_uplink_telemetry', x: 960, y: 405 },
    ui_text_extended_at:    { z: 'tab_uplink_telemetry', x: 960, y: 450 },
    ui_text_retracted_at:   { z: 'tab_uplink_telemetry', x: 960, y: 495 },
    ui_text_drying_total:   { z: 'tab_uplink_telemetry', x: 960, y: 540 },
    ui_text_dryer_advice:   { z: 'tab_uplink_telemetry', x: 960, y: 585 },
    debug_firestore_record: { z: 'tab_uplink_telemetry', x: 960, y: 635 },
    ui_chart_temp_hum:      { z: 'tab_uplink_telemetry', x: 1290, y: 248 },
    ui_chart_sessions:      { z: 'tab_uplink_telemetry', x: 1290, y: 335 },

    mqtt_in_session:        { z: 'tab_uplink_telemetry', x: 180, y: 785 },
    fn_process_session:     { z: 'tab_uplink_telemetry', x: 510, y: 785 },
    debug_session_record:   { z: 'tab_uplink_telemetry', x: 960, y: 785 },

    // --- TAB 2: CONTROL GATEWAY & WEB UI ---
    ui_stitch_webapp:       { z: 'tab_aerodry_flow', x: 430, y: 145 },
    mqtt_linh_ack:          { z: 'tab_aerodry_flow', x: 170, y: 290 },
    mqtt_linh_heartbeat:    { z: 'tab_aerodry_flow', x: 170, y: 350 },
    linh_tick:              { z: 'tab_aerodry_flow', x: 170, y: 410 },
    linh_broker_status:     { z: 'tab_aerodry_flow', x: 170, y: 470 },
    fn_linh_broker_status:  { z: 'tab_aerodry_flow', x: 410, y: 470 },
    fn_linh_control_gateway:{ z: 'tab_aerodry_flow', x: 740, y: 360 },
    mqtt_out_rack:          { z: 'tab_aerodry_flow', x: 1120, y: 290 },
    ui_command_result:      { z: 'tab_aerodry_flow', x: 1120, y: 350 },
    fn_linh_connection_ui:  { z: 'tab_aerodry_flow', x: 1120, y: 410 },
    ui_btn_extend:          { z: 'tab_aerodry_flow', x: 180, y: 600 },
    ui_btn_retract:         { z: 'tab_aerodry_flow', x: 180, y: 650 },
    ui_btn_reset_timer:     { z: 'tab_aerodry_flow', x: 180, y: 700 },
    ui_switch_mode:         { z: 'tab_aerodry_flow', x: 180, y: 750 },
    ui_switch_fan:          { z: 'tab_aerodry_flow', x: 180, y: 800 },
    ui_switch_light:        { z: 'tab_aerodry_flow', x: 180, y: 850 },
    ui_switch_sim:          { z: 'tab_aerodry_flow', x: 440, y: 625 },
    ui_btn_sim_sunny:       { z: 'tab_aerodry_flow', x: 440, y: 685 },
    ui_btn_sim_shower:      { z: 'tab_aerodry_flow', x: 440, y: 745 },
    ui_btn_sim_heavy_rain:  { z: 'tab_aerodry_flow', x: 440, y: 805 },

    // --- TAB 3: ALERTS & NOTIFICATIONS (W21) ---
    mqtt_in_alert:          { z: 'tab_alerts_w21', x: 200, y: 140 },
    fn_trigger_sim_alert:   { z: 'tab_alerts_w21', x: 200, y: 220 },
    fn_emergency_alert:     { z: 'tab_alerts_w21', x: 540, y: 180 },
    debug_pushsafer:        { z: 'tab_alerts_w21', x: 960, y: 115 },
    debug_smtp_email:       { z: 'tab_alerts_w21', x: 960, y: 215 },
    ui_toast_emergency:     { z: 'tab_alerts_w21', x: 960, y: 265 },

    // --- TAB 4: REST API BACKEND ---
    http_in_auth_request_otp:    { z: 'tab_rest_api', x: 190, y: 100 },
    fn_auth_request_otp:         { z: 'tab_rest_api', x: 540, y: 100 },
    http_in_auth_reset_password: { z: 'tab_rest_api', x: 190, y: 160 },
    fn_auth_reset_password:      { z: 'tab_rest_api', x: 540, y: 160 },
    http_out_auth_response:      { z: 'tab_rest_api', x: 910, y: 130 },

    http_in_history_24h:         { z: 'tab_rest_api', x: 190, y: 270 },
    fn_w19_query_history_24h:    { z: 'tab_rest_api', x: 540, y: 270 },
    http_out_history_24h:        { z: 'tab_rest_api', x: 910, y: 270 },
    http_in_thingspeak_feeds:    { z: 'tab_rest_api', x: 190, y: 330 },
    fn_thingspeak_feeds:         { z: 'tab_rest_api', x: 540, y: 330 },
    http_out_thingspeak_feeds:   { z: 'tab_rest_api', x: 910, y: 330 },

    http_in_admin_overview:      { z: 'tab_rest_api', x: 190, y: 440 },
    fn_admin_overview:           { z: 'tab_rest_api', x: 540, y: 440 },
    http_in_admin_lookup:        { z: 'tab_rest_api', x: 190, y: 500 },
    fn_admin_lookup:             { z: 'tab_rest_api', x: 540, y: 500 },
    http_in_admin_provision:     { z: 'tab_rest_api', x: 190, y: 560 },
    fn_admin_provision:          { z: 'tab_rest_api', x: 540, y: 560 },

    http_in_device_actuators:    { z: 'tab_rest_api', x: 190, y: 670 },
    fn_device_actuators:         { z: 'tab_rest_api', x: 540, y: 670 },
    http_out_device_actuators:   { z: 'tab_rest_api', x: 910, y: 670 },
    http_in_alert_demo:          { z: 'tab_rest_api', x: 190, y: 730 },
    fn_alert_demo:               { z: 'tab_rest_api', x: 540, y: 730 },
    http_in_pushsafer_qr:        { z: 'tab_rest_api', x: 190, y: 790 },
    fn_pushsafer_qr:             { z: 'tab_rest_api', x: 540, y: 790 },
    http_out_pushsafer_qr:       { z: 'tab_rest_api', x: 910, y: 790 },
  };

  for (const [id, pos] of Object.entries(placement)) {
    const n = byId(id);
    if (n) {
      n.z = pos.z;
      n.x = pos.x;
      n.y = pos.y;
    }
  }

  // 6. Build visual Node-RED Groups with bounding boxes & color coding
  const groupDefs = [
    // Tab 1
    {
      id: 'grp_uplink_telemetry',
      z: 'tab_uplink_telemetry',
      name: '1A. Telemetry cảm biến (2.5s) → Đồng hồ/Biểu đồ, Firestore (60s) & ThingSpeak (16s)',
      color: '#0284c7',
      x: 54, y: 49, w: 1380, h: 677,
      members: [
        'mqtt_in_telemetry', 'fn_process_telemetry', 'link_in_conn_online',
        'ui_gauge_rssi', 'ui_text_ip', 'ui_text_online',
        'ui_gauge_temp', 'ui_gauge_hum', 'ui_gauge_rain', 'ui_text_weather',
        'ui_text_rack_status', 'ui_text_extended_at', 'ui_text_retracted_at',
        'ui_text_drying_total', 'ui_text_dryer_advice',
        'ui_chart_temp_hum', 'ui_chart_sessions',
        'debug_firestore_record', 'link_out_telemetry_to_ui'
      ]
    },
    {
      id: 'grp_uplink_session',
      z: 'tab_uplink_telemetry',
      name: '1B. Phiên phơi & Mẻ đồ (Session MQTT → Firestore)',
      color: '#0d9488',
      x: 54, y: 744, w: 1380, h: 82,
      members: ['mqtt_in_session', 'fn_process_session', 'debug_session_record']
    },

    // Tab 2
    {
      id: 'grp_control_ui',
      z: 'tab_aerodry_flow',
      name: '2A. Giao diện Web Dashboard (Điều khiển, ThingSpeak, Admin)',
      color: '#4f46e5',
      x: 54, y: 69, w: 612, h: 147,
      members: ['link_in_ui_from_telemetry', 'link_in_ui_from_alerts', 'ui_stitch_webapp']
    },
    {
      id: 'grp_control_w17',
      z: 'tab_aerodry_flow',
      name: '2B. Cổng Điều Khiển (Auth, Lệnh MQTT, ACK, Heartbeat, Watchdog)',
      color: '#059669',
      x: 54, y: 249, w: 1332, h: 262,
      members: [
        'mqtt_linh_ack', 'mqtt_linh_heartbeat', 'linh_tick', 'linh_broker_status', 'fn_linh_broker_status',
        'fn_linh_control_gateway', 'mqtt_out_rack', 'ui_command_result', 'fn_linh_connection_ui', 'link_out_conn_online'
      ]
    },
    {
      id: 'grp_control_legacy',
      z: 'tab_aerodry_flow',
      name: '2C. Điều khiển Dashboard nền (Legacy Controls)',
      color: '#64748b',
      x: 54, y: 559, w: 552, h: 332,
      members: [
        'ui_btn_extend', 'ui_btn_retract', 'ui_btn_reset_timer', 'ui_switch_mode', 'ui_switch_fan', 'ui_switch_light',
        'ui_switch_sim', 'ui_btn_sim_sunny', 'ui_btn_sim_shower', 'ui_btn_sim_heavy_rain'
      ]
    },

    // Tab 3
    {
      id: 'grp_alerts_w21',
      z: 'tab_alerts_w21',
      name: '3A. Cảnh báo khẩn cấp (PushSafer API + Email SMTP + Popup Web)',
      color: '#e11d48',
      x: 54, y: 69, w: 1072, h: 242,
      members: [
        'mqtt_in_alert', 'fn_trigger_sim_alert', 'fn_emergency_alert',
        'debug_pushsafer', 'debug_smtp_email', 'link_out_alert_to_ui', 'ui_toast_emergency'
      ]
    },

    // Tab 4
    {
      id: 'grp_api_auth',
      z: 'tab_rest_api',
      name: '4A. Xác thực & Quên mật khẩu (OTP)',
      color: '#2563eb',
      x: 54, y: 59, w: 1012, h: 142,
      members: ['http_in_auth_request_otp', 'fn_auth_request_otp', 'http_in_auth_reset_password', 'fn_auth_reset_password', 'http_out_auth_response']
    },
    {
      id: 'grp_api_analytics',
      z: 'tab_rest_api',
      name: '4B. Lịch sử 24h (Firestore) & ThingSpeak Cloud',
      color: '#059669',
      x: 54, y: 229, w: 1012, h: 142,
      members: ['http_in_history_24h', 'fn_w19_query_history_24h', 'http_out_history_24h', 'http_in_thingspeak_feeds', 'fn_thingspeak_feeds', 'http_out_thingspeak_feeds']
    },
    {
      id: 'grp_api_admin',
      z: 'tab_rest_api',
      name: '4C. Cổng Quản Trị (Admin Portal)',
      color: '#d97706',
      x: 54, y: 399, w: 1012, h: 202,
      members: ['http_in_admin_overview', 'fn_admin_overview', 'http_in_admin_lookup', 'fn_admin_lookup', 'http_in_admin_provision', 'fn_admin_provision', 'http_out_admin_response']
    },
    {
      id: 'grp_api_device',
      z: 'tab_rest_api',
      name: '4D. Device Shadow, PushSafer QR & Demo Alert',
      color: '#7c3aed',
      x: 54, y: 629, w: 1012, h: 202,
      members: [
        'http_in_device_actuators', 'fn_device_actuators', 'http_out_device_actuators',
        'http_in_alert_demo', 'fn_alert_demo', 'http_out_alert_demo',
        'http_in_pushsafer_qr', 'fn_pushsafer_qr', 'http_out_pushsafer_qr'
      ]
    },
  ];

  const groupNodes = [];
  for (const g of groupDefs) {
    const existingMembers = g.members.filter(id => Boolean(byId(id)));
    for (const id of existingMembers) {
      byId(id).g = g.id;
    }
    groupNodes.push({
      id: g.id,
      type: 'group',
      z: g.z,
      name: g.name,
      style: {
        stroke: g.color,
        fill: g.color,
        'fill-opacity': '0.07',
        label: true,
        'label-position': 'nw',
        color: g.color
      },
      nodes: existingMembers,
      x: g.x,
      y: g.y,
      w: g.w,
      h: g.h
    });
  }

  // Return tabs first, then groups, then all flow + config nodes
  return [...tabs, ...groupNodes, ...nodes];
}

module.exports = { applyFiveTabLayout };
