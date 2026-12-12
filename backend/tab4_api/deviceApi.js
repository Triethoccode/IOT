'use strict';
/**
 * Tab 4 — REST API Backend (Nhóm 4D): Mã QR PushSafer, Device Shadow & Demo Alert.
 */
function getPushSaferQr(msg, flow, global, node) {
    const deviceId = String(msg.req?.query?.device_id || 'esp32_01').trim();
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
    return;
}

function updateDeviceActuators(msg, flow, global, node) {
    const gw = global.get("aeroDryControl");
    const backend = global.get("aeroDryBackend");
    const body = msg.payload || msg.req?.body || {};
    const deviceId = body.device_id || "esp32_01";
    const nowMs = Date.now();

    const patch = {};
    if (body.fan_state !== undefined) {
        patch.fan_state = body.fan_state;
        patch.fan_active = body.fan_state === "ON";
    }
    if (body.rod_state !== undefined) {
        patch.rod_state = body.rod_state;
        patch.rack_state = body.rod_state === "EXTENDED" ? 1 : 0;
    }
    if (body.light_state !== undefined) {
        patch.light_state = body.light_state;
        patch.light_active = body.light_state === "ON";
    }
    if (body.control_mode !== undefined) patch.control_mode = body.control_mode;
    if (body.light_mode !== undefined) patch.light_mode = body.light_mode;
    if (body.drying_seconds !== undefined) patch.drying_seconds = Number(body.drying_seconds);
    if (body.fan_timer_sec !== undefined) patch.fan_timer_sec = Number(body.fan_timer_sec);

    if (gw && typeof gw.updateShadow === "function") {
        gw.updateShadow(deviceId, patch, nowMs);
    }

    if (backend && backend.firestoreService && typeof backend.firestoreService.saveDeviceActuators === "function") {
        backend.firestoreService.saveDeviceActuators(deviceId, {
            fan_state: body.fan_state || (patch.fan_active ? "ON" : "OFF"),
            rod_state: body.rod_state || (patch.rack_state === 1 ? "EXTENDED" : "RETRACTED"),
            light_state: body.light_state || (patch.light_active ? "ON" : "OFF"),
            control_mode: body.control_mode || patch.control_mode || "AUTO",
            light_mode: body.light_mode || patch.light_mode || "AUTO"
        }, {
            total_drying_sec: Number(body.drying_seconds || 0),
            drying_seconds: Number(body.drying_seconds || 0)
        }, nowMs).then(() => {
            msg.payload = { ok: true, device_id: deviceId, updated_at_ms: nowMs };
            msg.statusCode = 200;
            node.send(msg);
            node.done();
        }).catch(err => {
            msg.payload = { ok: false, error: err.message };
            msg.statusCode = 500;
            node.send(msg);
            node.done();
        });
        return;
    }
    msg.payload = { ok: true, device_id: deviceId, in_memory_only: true };
    msg.statusCode = 200;
    return msg;
}

function triggerAlertDemo(msg, flow, global, node) {
    const backend = global.get("aeroDryBackend");
    const body = msg.payload || msg.req?.body || {};
    const deviceId = body.device_id || 'esp32_01';
    const eventCode = body.event_code || 'AUTO_RAIN_RETRACT';
    const msgText = body.message_vi || (eventCode === 'HIGH_HUMIDITY_PROLONGED'
        ? 'Độ ẩm môi trường cao kéo dài (Demo Web)!'
        : 'Phát hiện trời mưa lớn (Demo Web)! Đã tự động thu sào.');
    const nowMs = Date.now();

    const alert = {
        event_id: 'EVT_DEMO_' + nowMs,
        device_id: deviceId,
        event_code: eventCode,
        message_vi: msgText,
        sensors: {
            temperature_c: body.temp ?? 28.0,
            humidity_pct: body.hum ?? 88,
            wet_percent: body.rain_pct ?? (eventCode === 'HIGH_HUMIDITY_PROLONGED' ? 0 : 35)
        },
        formatted_time: '00:15:00',
        is_simulation: false
    };

    if (backend && backend.notificationService) {
        backend.notificationService.processAlertEvent(alert, nowMs)
            .then(() => {
                msg.payload = { ok: true, message: 'Đã gửi email cảnh báo demo thành công!' };
                msg.statusCode = 200;
                node.send(msg);
                node.done();
            })
            .catch(err => {
                msg.payload = { ok: false, message: err.message };
                msg.statusCode = 500;
                node.send(msg);
                node.done();
            });
        return;
    }
    msg.payload = { ok: false, message: 'NotificationService chưa sẵn sàng' };
    msg.statusCode = 500;
    return msg;
}

module.exports = {
    getPushSaferQr,
    updateDeviceActuators,
    triggerAlertDemo,
};
