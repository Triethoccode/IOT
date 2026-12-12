'use strict';
/**
 * Tab 3 — Cảnh báo & Thông báo: Tạo bản tin cảnh báo giả lập (Simulation Mode).
 * Được gọi từ Function Node `fn_trigger_sim_alert` trên Node-RED.
 */
function triggerSimAlert(msg) {
    msg.payload = {
        type: "RAIN_DETECTED",
        event_code: "AUTO_RAIN_RETRACT",
        message: "Mưa rào lớn bất chợt! Đã tự động xoay Servo thu sào về góc 0 độ.",
        drying_time_str: "00:25:00",
        drying_minutes: 25,
        is_simulation: true
    };
    return msg;
}

module.exports = { triggerSimAlert };
