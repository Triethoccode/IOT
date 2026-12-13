'use strict';
/**
 * Tab 3 — Cảnh báo & Thông báo: Xử lý cảnh báo khẩn cấp đa kênh (Firestore, PushSafer, Email SMTP, Web UI).
 * Được gọi từ Function Node `fn_emergency_alert` trên Node-RED.
 */
function processEmergencyAlert(msg, flow, global, node) {
    let alert;
    try {
        alert = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload;
    } catch (e) {
        return [null, null, null];
    }
    if (!alert || typeof alert !== "object") return [null, null, null];

    const nowMs = Date.now();
    const isSim = Boolean(alert.is_simulation);
    const deviceId = alert.device_id || "esp32_01";
    const eventCode = alert.event_code || alert.type || "AUTO_RAIN_RETRACT";
    const eventId = alert.event_id || ("EVT_" + deviceId + "_" + nowMs);
    const msgText = alert.message_vi || alert.message || "Phát hiện mưa! Đã tự động thu sào.";
    const dryStr = alert.formatted_time || alert.drying_time_str || "00:25:00";

    // NẾU LÀ DỮ LIỆU MÔ PHỎNG (SIMULATION MODE):
    // Tuyệt đối KHÔNG gửi PushSafer, KHÔNG gửi Email SMTP, KHÔNG ghi vào Firestore thật!
    if (isSim) {
        const simToast = {
            topic: "🧪 [MÔ PHỎNG] CẢNH BÁO MƯA (SIMULATION)",
            payload: "[Sim] " + msgText + " | Thời gian: " + dryStr + " (Không gửi PushSafer/Email thật)"
        };
        return [null, null, simToast];
    }

    // CHỐNG GỬI TRÙNG CÙNG MÃ SỰ KIỆN (EVENT_ID DEDUPLICATION)
    let processedIds = flow.get("processed_event_ids");
    if (!processedIds || !(processedIds instanceof Set)) {
        processedIds = new Set();
        flow.set("processed_event_ids", processedIds);
    }
    if (processedIds.has(eventId)) {
        node.warn("[ALERT-DEDUP] Đã chặn gửi trùng cùng event_id: " + eventId);
        return [null, null, null];
    }
    processedIds.add(eventId);
    if (processedIds.size > 300) {
        const oldestKey = processedIds.values().next().value;
        processedIds.delete(oldestKey);
    }

    // CHỐNG GỬI LẶP THEO KHOẢNG THỜI GIAN CHỜ (COOLDOWN - 15 PHÚT GIỮA CÁC CẢNH BÁO CÙNG LOẠI)
    const cooldownKey = "alert_cooldown_" + eventCode;
    const lastSentMs = flow.get(cooldownKey) || 0;
    const cooldownMs = 15 * 60 * 1000;
    if (lastSentMs > 0 && (nowMs - lastSentMs < cooldownMs)) {
        const remainSec = Math.round((cooldownMs - (nowMs - lastSentMs)) / 1000);
        node.warn("[ALERT-COOLDOWN] Đã chặn gửi trùng theo cooldown cho " + eventCode + " (còn " + remainSec + "s)");
        return [null, null, null];
    }
    flow.set(cooldownKey, nowMs);

    // GHI SỰ KIỆN VÀO FIRESTORE & RAM (Lịch sử 24h)
    const events = flow.get("firestore_events") || [];
    events.unshift({
        event_id: eventId,
        event_code: eventCode,
        message: msgText,
        drying_time_str: dryStr,
        timestamp_ms: nowMs
    });
    flow.set("firestore_events", events.slice(0, 100));

    const backend = global.get("aeroDryBackend");
    let notificationHandledByBackend = false;

    if (backend) {
        // 1. Ghi nhận sự kiện vào Firestore collection events
        if (backend.firestoreService) {
            try {
                backend.firestoreService.handleAlertEvent(alert, null, nowMs);
            } catch (err) {
                node.warn("[ALERT-FIRESTORE] Lỗi ghi event vào Firestore: " + err.message);
            }
        }
        // 2. Gửi cảnh báo tập trung qua Backend NotificationService (có retry, có định tuyến email & Group ID)
        if (backend.notificationService) {
            try {
                backend.notificationService.processAlertEvent(alert, nowMs);
                notificationHandledByBackend = true;
            } catch (err) {
                node.warn("[ALERT-NOTIFY] Lỗi gửi qua notificationService: " + err.message);
            }
        }
    }

    // TRÁNH GỬI TRÙNG 2 ĐƯỜNG PUSHSAFER:
    // Nếu Backend NotificationService đã gửi PushSafer/Email thì nhánh 1 và nhánh 2 chỉ gửi bản tin debug/log
    const pushMsg = {
        payload: {
            kind: "device_alert",
            status: notificationHandledByBackend ? "DISPATCHED_VIA_BACKEND_SERVICE" : "STANDALONE_READY",
            humidity_pct: alert.sensors && alert.sensors.humidity_pct !== undefined ? alert.sensors.humidity_pct : null,
            event_id: eventId,
            event_code: eventCode,
            device_id: deviceId,
            text: msgText
        }
    };

    const emailMsg = {
        topic: "[AeroDry IoT - G21_24C11] [Thiết bị: " + deviceId + "] Đã tự động thu sào (Thời gian đã phơi: " + dryStr + ")",
        payload: "Hệ thống giàn phơi thông minh AeroDry IoT phát hiện sự kiện: " + msgText + "\nThời gian đã phơi: " + dryStr
    };

    // Nhánh 3: Hiển thị thông báo khẩn cấp ngay trên Web Dashboard
    const toastMsg = {
        topic: "⛈️ CẢNH BÁO MƯA KHẨN CẤP - ĐÃ THU SÀO (0°)",
        payload: msgText + " Tổng thời gian đã phơi: " + dryStr + ". Bạn có muốn bật Quạt sấy đối lưu?"
    };

    return [pushMsg, emailMsg, toastMsg];
}

module.exports = { processEmergencyAlert };
