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

    if (!data || !data.device_id) return null;

    const nowMs = Date.now();
    const isSim = Boolean(data.is_simulation);

    // Cập nhật phiên vào Flow context để phục vụ hiển thị Live UI ngay lập tức (chống trùng theo doc_id)
    if (!isSim) {
        const sessions = flow.get("firestore_drying_sessions") || [];
        const durSec = Number(data.session_duration_sec || 0);
        const startEpoch = Number(data.start_epoch || 0);
        const endEpoch = Number(data.end_epoch || 0);
        const startMs = startEpoch > 1700000000 ? startEpoch * 1000 : (nowMs - durSec * 1000);
        const endMs = endEpoch > 1700000000 ? endEpoch * 1000 : nowMs;
        const batchId = data.batch_id || flow.get("current_batch_id") || "BATCH_001";
        const sessionIdNum = Number(data.session_id || sessions.length + 1);
        const docId = batchId + "_S" + String(sessionIdNum).padStart(3, "0");

        const entry = {
            doc_id: docId,
            batch_id: batchId,
            session_id: sessionIdNum,
            start_time_ms: startMs,
            end_time_ms: endMs,
            duration_sec: durSec,
            retract_reason: data.reason || "MANUAL_OR_AUTO",
            interrupted: Boolean(data.interrupted),
            timestamp_ms: nowMs
        };
        const existingIdx = sessions.findIndex(s => s && s.doc_id === docId);
        if (existingIdx >= 0) {
            sessions[existingIdx] = entry;
        } else {
            sessions.unshift(entry);
        }
        flow.set("firestore_drying_sessions", sessions.slice(0, 100));

        // Ghi nhận duy nhất vào Firestore collection drying_sessions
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
