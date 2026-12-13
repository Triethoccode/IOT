'use strict';
/**
 * Tab 1 — Uplink & Telemetry: Ghi nhận Phiên phơi & Mẻ đồ (MQTT topic: aerodry/g21/esp32_01/session)
 * Được gọi từ Function Node `fn_process_session` trên Node-RED.
 */
function processSession(msg, flow, global, node) {
    let data;
    try {
        data = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload;
    } catch (e) {
        return null;
    }

    if (!data || data.device_id !== "esp32_01") return null;

    const nowMs = Date.now();
    const isSim = Boolean(data.is_simulation);

    // Cập nhật phiên vào Flow context để phục vụ hiển thị Live UI ngay lập tức
    if (!isSim) {
        const sessions = flow.get("firestore_drying_sessions") || [];
        const durSec = Number(data.session_duration_sec || 0);
        const startEpoch = Number(data.start_epoch || 0);
        const endEpoch = Number(data.end_epoch || 0);
        const startMs = startEpoch > 1700000000 ? startEpoch * 1000 : (nowMs - durSec * 1000);
        const endMs = endEpoch > 1700000000 ? endEpoch * 1000 : nowMs;

        sessions.unshift({
            doc_id: (data.batch_id || "BATCH_001") + "_S" + String(data.session_id || sessions.length + 1).padStart(3, "0"),
            batch_id: data.batch_id || flow.get("current_batch_id") || "BATCH_001",
            session_id: Number(data.session_id || sessions.length + 1),
            start_time: new Date(startMs).toLocaleTimeString("vi-VN"),
            end_time: new Date(endMs).toLocaleTimeString("vi-VN"),
            start_time_iso: new Date(startMs).toISOString(),
            end_time_iso: new Date(endMs).toISOString(),
            start_time_ms: startMs,
            end_time_ms: endMs,
            duration_sec: durSec,
            duration_min: Math.round(durSec / 60),
            retract_reason: data.reason || "MANUAL_OR_AUTO",
            retract_reason_vi: data.reason_vi || "",
            interrupted: Boolean(data.interrupted),
            timestamp_ms: nowMs
        });
        flow.set("firestore_drying_sessions", sessions.slice(0, 100));

        // Ghi nhận trực tiếp vào Firestore collection drying_sessions & batches
        try {
            const backend = global.get("aeroDryBackend");
            if (backend && backend.firestoreService) {
                backend.firestoreService.handleSessionPacket(data, nowMs);
            }
        } catch (err) {
            node.warn("[SESSION] Lỗi ghi Firestore session: " + err.message);
        }
    }

    msg.payload = {
        event: "SESSION_RECORDED",
        session_id: data.session_id,
        batch_id: data.batch_id,
        is_simulation: isSim
    };
    return msg;
}

module.exports = { processSession };
