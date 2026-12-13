'use strict';
/**
 * Tab 4 — REST API Backend (Nhóm 4B): Truy vấn Lịch sử 24 giờ (Firestore) & ThingSpeak Cloud.
 */
function queryHistory24h(msg, flow, global, node) {
    const nowMs = Date.now();
    const deviceId = msg.req?.query?.device_id || "esp32_01";
    const hours = Number(msg.req?.query?.hours || 24);

    const backend = global.get("aeroDryBackend");

    if (backend && typeof backend.getHistory24h === "function") {
        backend.getHistory24h({ deviceId, hours, nowMs })
            .then(data => {
                const samples = (data.chart_24h && data.chart_24h.points) ? data.chart_24h.points : [];
                const sessions = data.session_logs || [];
                const events = data.event_logs || [];

                msg.payload = {
                    ok: true,
                    device_id: deviceId,
                    has_data: data.has_data !== undefined ? data.has_data : (samples.length > 0 || sessions.length > 0 || events.length > 0),
                    chart_24h: {
                        sample_count: (data.summary && data.summary.sample_count) || samples.length,
                        points: samples,
                        detected_gaps: (data.chart_24h && (data.chart_24h.gaps || data.chart_24h.detected_gaps)) || []
                    },
                    session_logs: sessions,
                    event_logs: events,
                    summary: data.summary || data.drying_summary || null,
                    drying_summary: data.drying_summary || null,
                    server_time_iso: data.server_time_iso || new Date(nowMs).toISOString(),
                    source: "FIRESTORE_DATABASE"
                };
                node.send(msg);
                node.done();
            })
            .catch(err => {
                node.warn("[HISTORY-24H] Lỗi truy vấn Firestore: " + err.message + ", fallback về RAM cache");
                const sinceMs = nowMs - hours * 3600 * 1000;
                const samples = (flow.get("firestore_sensor_samples") || []).filter(s => s.timestamp_ms >= sinceMs);
                const sessions = (flow.get("firestore_drying_sessions") || []).filter(s => s.timestamp_ms >= sinceMs);
                const events = (flow.get("firestore_events") || []).filter(e => e.timestamp_ms >= sinceMs);
                msg.payload = {
                    ok: true,
                    device_id: deviceId,
                    has_data: samples.length > 0 || sessions.length > 0 || events.length > 0,
                    chart_24h: { sample_count: samples.length, points: samples },
                    session_logs: sessions,
                    event_logs: events,
                    server_time_iso: new Date(nowMs).toISOString(),
                    source: "MEMORY_CACHE_FALLBACK",
                    warning: err.message
                };
                node.send(msg);
                node.done();
            });
        return;
    }

    const sinceMs = nowMs - hours * 3600 * 1000;
    const samples = (flow.get("firestore_sensor_samples") || []).filter(s => s.timestamp_ms >= sinceMs);
    const sessions = (flow.get("firestore_drying_sessions") || []).filter(s => s.timestamp_ms >= sinceMs);
    const events = (flow.get("firestore_events") || []).filter(e => e.timestamp_ms >= sinceMs);

    msg.payload = {
        ok: true,
        device_id: deviceId,
        has_data: samples.length > 0 || sessions.length > 0 || events.length > 0,
        chart_24h: { sample_count: samples.length, points: samples },
        session_logs: sessions,
        event_logs: events,
        server_time_iso: new Date(nowMs).toISOString(),
        source: "MEMORY_LOCAL"
    };
    return msg;
}

function getThingSpeakFeeds(msg, flow, global, node) {
    const results = Number(msg.req?.query?.results || 60);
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
    return;
}

module.exports = {
    queryHistory24h,
    getThingSpeakFeeds,
};
