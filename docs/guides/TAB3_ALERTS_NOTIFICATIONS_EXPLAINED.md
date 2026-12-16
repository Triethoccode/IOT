# Đặc Tả Chi Tiết Tab 3 Node-RED: `3. Cảnh báo & Thông báo`

> **ID Tab:** `tab_alerts_w21`  
> **Vai trò:** Tiếp nhận các sự kiện bất thường / khẩn cấp từ ESP32 (mưa rào, mưa ở chế độ Manual, độ ẩm cao kéo dài, lỗi cảm biến DHT11), chống gửi trùng (Deduplication + Cooldown 15 phút), lưu lịch sử vào Cloud Firestore (`events`) và gửi cảnh báo đa kênh (**PushSafer API**, **Email SMTP**, **Web Dashboard `/ui`**).  
> **Tổng số node:** 7 node (1 Group `grp_alerts_w21` + 6 node chức năng; đã bỏ widget `ui_toast_emergency` cũ vì Web `/ui` tự hiển thị Toast & Dialog qua `link_out_alert_to_ui`).  
> **Mã nguồn xử lý:** `backend/tab3_alerts/processEmergencyAlert.js`, `backend/tab3_alerts/triggerSimAlert.js`, `backend/services/notificationService.js`, `backend/services/firestoreService.js`.

---

## 1. Sơ Đồ Luồng Tổng Quan Tab 3

```text
[ESP32 Firmware: mưa/ẩm/lỗi] ──► mqtt_in_alert (aerodry/g21/esp32_01/event) ──┐
                                                                               ├──► fn_emergency_alert (processEmergencyAlert.js)
[Test mô phỏng]              ──► fn_trigger_sim_alert (triggerSimAlert.js)  ──┘       │
                                                                                      ├── (Nếu sự kiện thật):
                                                                                      │    • Firestore: firestoreService.handleAlertEvent() ──► Cloud `events`
                                                                                      │    • Notify:    notificationService.processAlertEvent()
                                                                                      │                  ├── PushSafer HTTPS API (retry 3 lần, theo thiết bị)
                                                                                      │                  └── Email SMTP Nodemailer (retry 3 lần, theo chủ thiết bị)
                                                                                      │
                                                                                      ├── Port 0 ──► debug_pushsafer + link_out_alert_to_ui (→ Tab 2 Web UI /ui)
                                                                                      ├── Port 1 ──► debug_smtp_email
                                                                                      └── Port 2 ──► (không nối — dự phòng tương thích test simToast)
```

---

## 2. Chi Tiết Từng Node Trong Group 3A (`grp_alerts_w21`)

### 2.1. Các Node Đầu vào (Inputs)

#### Node 1: `MQTT In: Sự kiện cảnh báo` (`mqtt_in_alert`)
- **Loại node:** `mqtt in` · Broker dùng chung `mqtt_broker_hivemq` (`broker.hivemq.com:1883`, MQTT v3.1.1, Keep Alive `15` giây).
- **Cấu hình:**
  - **Topic đăng ký (Subscribe):** **`aerodry/g21/esp32_01/event`**
  - **QoS:** `0` · **Datatype:** `auto-detect` (đưa chuỗi JSON sự kiện vào `msg.payload`).
- **Điều kiện kích hoạt:** Chỉ phát khi máy trạng thái trên ESP32 (`firmware/state_machine.h`) gặp sự kiện quan trọng:
  - `AUTO_RAIN_RETRACT`: Đang phơi ở Auto gặp mưa (`wet_percent >= 30%`) → tự thu sào & cảnh báo.
  - `MANUAL_RAIN_WARNING`: Đang phơi ngoài trời ở chế độ Manual mà trời mưa → cảnh báo khẩn cho người dùng chủ động thu.
  - `HIGH_HUMIDITY_PROLONGED`: Độ ẩm cao kéo dài → gửi Email nhắc kiểm tra đồ và bật quạt sấy.
  - `SENSOR_DHT_ERROR` / `AUTO_HUMIDITY_RETRACT` / `AUTO_DARK_RETRACT` / `AUTO_DRY_EXTEND` / `POWER_INTERRUPTED`: sự kiện hệ thống (lưu log `events`, không spam PushSafer/Email).
- **Cấu trúc JSON ESP32 gửi lên (`firmware/mqtt_contract.h:284-379`):**
  ```json
  {
    "schema_ver": "1.0",
    "event_id": "EVT_esp32_01_1796804000_1",
    "group_id": "G21_24C11",
    "device_id": "esp32_01",
    "is_simulation": false,
    "timestamp": 1796804000,
    "time_synced": true,
    "type": "AUTO_RAIN_RETRACT",
    "message": "Phát hiện mưa (mức ướt 45%). Sào đã được thu tự động vào mái che. Thời gian đã phơi của mẻ: 00:20:00.",
    "drying_time_str": "00:20:00",
    "drying_minutes": 20,
    "event_code": "AUTO_RAIN_RETRACT",
    "title_vi": "Cảnh báo mưa - Đã tự động thu sào",
    "message_vi": "Phát hiện mưa (mức ướt 45%). Sào đã được thu tự động vào mái che. Thời gian đã phơi của mẻ: 00:20:00.",
    "batch_id": "BATCH_1796803937_14",
    "session_id": 2,
    "total_drying_sec": 1200,
    "formatted_time": "00:20:00",
    "rod_state": "RETRACTED",
    "control_mode": "AUTO",
    "sensors": {
      "dht_valid": true,
      "temperature_c": 27.5,
      "humidity_pct": 86.0,
      "wet_percent": 45,
      "is_dark": false
    },
    "channels": ["PUSHSAFER", "EMAIL"]
  }
  ```

#### Node 2: `Tạo gói tin Alert giả lập` (`fn_trigger_sim_alert`)
- **Loại node:** `function` (`outputs: 1`, nối thẳng vào `fn_emergency_alert`).
- **Mã trong Node-RED:** `return global.get("aeroDryTab3").triggerSimAlert(msg);`
- **File xử lý:** **`backend/tab3_alerts/triggerSimAlert.js`** (`triggerSimAlert`, dòng **6–16**).
- **Công dụng:** Tạo nhanh một gói cảnh báo mưa giả lập có gắn cờ **`is_simulation: true`** (`type: "RAIN_DETECTED"`, `event_code: "AUTO_RAIN_RETRACT"`, `drying_time_str: "00:25:00"`) dùng để kiểm thử quy tắc cách ly mô phỏng — khi đi vào `fn_emergency_alert`, nó **chỉ hiện Toast mô phỏng trên Web**, tuyệt đối không gửi PushSafer/Email thật và không ghi Firestore.

---

### 2.2. Node Xử Lý Trung Tâm — `Xử lý Cảnh báo Đa kênh` (`fn_emergency_alert`)

- **Loại node:** `function` (`outputs: 3`).
- **Mã trong Node-RED:**
  ```js
  return global.get("aeroDryTab3").processEmergencyAlert(msg, flow, global, node);
  ```
- **File xử lý:** **`backend/tab3_alerts/processEmergencyAlert.js`** (`processEmergencyAlert`, dòng **6–120**).

#### 7 bước xử lý chi tiết theo từng dòng code

| Bước | Vị trí code | Hàm / Tác vụ | Chức năng & logic xử lý |
| :---: | :--- | :--- | :--- |
| **1** | `processEmergencyAlert.js:7-13` | `JSON.parse(msg.payload)` | Parse an toàn; nếu JSON hỏng hoặc không phải object → trả `[null, null, null]`. |
| **2** | `processEmergencyAlert.js:15-21` | Chuẩn hóa siêu dữ liệu sự kiện | Trích xuất `deviceId`, `eventCode` (`event_code \|\| type`), `eventId`, `msgText`, `dryStr`, `isSim = Boolean(alert.is_simulation)`. |
| **3** | `processEmergencyAlert.js:23-31` | **Cách ly Simulation Mode** | Nếu `isSim === true` → lập tức trả **`[null, null, simToast]`**: Port 0 (PushSafer/Alert UI) = `null`, Port 1 (Email) = `null`, chỉ xuất Port 2 là popup có nhãn `🧪 [MÔ PHỎNG]`. Không chạm tới Firestore hay SMTP/PushSafer. |
| **4** | `processEmergencyAlert.js:33-47` | **Chống gửi trùng theo `event_id`** | Lưu `Set` trong `flow.get("processed_event_ids")` (giới hạn 300 mã gần nhất). Nếu `eventId` đã xuất hiện → ghi `node.warn` và trả `[null, null, null]` ngay (chặn trường hợp broker/mạng gửi lặp cùng 1 sự kiện). |
| **5** | `processEmergencyAlert.js:49-58` | **Chống spam Cooldown 15 phút** | Lưu mốc `flow.get("alert_cooldown_" + eventCode)`. Nếu cùng loại sự kiện lặp lại trong vòng **15 phút (`900.000 ms`)** → bỏ qua (`[null, null, null]`) để tránh làm phiền điện thoại/email người dùng khi trời mưa rả rích. |
| **6A** | `processEmergencyAlert.js:60-82` | **Lưu RAM & Ghi Cloud Firestore `events`** | Lưu vào mảng RAM `flow.firestore_events` (tối đa 100 bản ghi) và gọi **`backend.firestoreService.handleAlertEvent(alert, null, nowMs)`** (`backend/services/firestoreService.js:288-321`) → lọc whitelist đúng **8 trường** (`device_id`, `timestamp_ms`, `event_code`, `message_vi`, `batch_id`, `total_drying_sec`, `rod_state`, `notification_status`) rồi ghi qua `_saveDoc('events', eventId, eventDoc, true)` (`L412`) lên Cloud Firestore. |
| **6B** | `processEmergencyAlert.js:84-92` | **Gửi PushSafer + Email SMTP tập trung** | Gọi **`backend.notificationService.processAlertEvent(alert, nowMs)`** (`backend/services/notificationService.js:186-288`):<br>• **Chống trùng 2 lớp** (`processedEventIds` + `cooldownMs = 15 phút`).<br>• **Định tuyến Email theo chủ thiết bị:** gọi `firestoreService.getUserEmailsByDeviceId(deviceId)` (truy vấn `users` theo `assigned_devices array-contains deviceId`, fallback `control.local.json` / `.env`).<br>• **Định tuyến PushSafer riêng theo từng thiết bị:** gọi `getPushSaferTargetByDeviceId(deviceId)` (đọc `devices/{deviceId}.pushsafer_device_id` để chỉ báo đúng điện thoại chủ máy đó, không broadcast sang máy khách khác).<br>• **Phân kênh theo mức độ:** `AUTO_RAIN_RETRACT` & `MANUAL_RAIN_WARNING` → gửi **PushSafer + Email**; `HIGH_HUMIDITY_PROLONGED` → gửi **Email**; các mã khác → `LOG_ONLY_NO_NOTIFICATION`.<br>• **Thử lại có giới hạn (Bounded Retry — `L377-413`):** mỗi kênh tự retry tối đa **3 lần** (`maxRetries = 3`, nghỉ 2 giây) khi mạng chập chờn và ghi log lỗi vào `errorLogs`, không làm treo luồng điều khiển. |
| **7** | `processEmergencyAlert.js:94-119` | `return [pushMsg, emailMsg, toastMsg]` | Xuất 3 gói tin ra 3 cổng đầu ra của node. |

---

### 2.3. Chi Tiết 3 Đầu Ra (Outputs) của `fn_emergency_alert`

> **Lưu ý về cơ chế gửi thực tế:** Tương tự việc ghi Firestore ở Tab 1, việc gọi HTTPS tới **PushSafer API** (`https://www.pushsafer.com/api`) và gửi **Email SMTP** (`nodemailer`) được thực thi **trực tiếp bên trong `NotificationService` ở Bước 6B** (để có retry 3 lần và định tuyến đa thiết bị). Các node `debug_pushsafer` và `debug_smtp_email` ở Port 0 & Port 1 dùng để **kiểm tra log**, tránh gửi trùng 2 đường!

#### Port 0 — `Bản tin gửi PushSafer API` (`debug_pushsafer`) & `→ Web UI (Alert)` (`link_out_alert_to_ui`)
- **Code:** `processEmergencyAlert.js:96-106` → `{ payload: { kind: "device_alert", status: "DISPATCHED_VIA_BACKEND_SERVICE", humidity_pct, event_id, event_code, device_id, text } }`.
- **Nối song song 2 node:**
  1. **`debug_pushsafer` (`debug`):** In trạng thái gửi PushSafer (`DISPATCHED_VIA_BACKEND_SERVICE`) và nội dung sự kiện ra cửa sổ Debug sidebar.
  2. **`link_out_alert_to_ui` (`link out`) → `link_in_ui_from_alerts` (Tab 2) → `ui_stitch_webapp`:** Đẩy gói `kind: "device_alert"` sang Web Dashboard `/ui` ([control.js:2222-2236](file:///D:/III_HK1/VL/Project/frontend/components/control.js#L2222-L2236)) để hiện trực tiếp Toast cảnh báo mưa (`AUTO_RAIN_RETRACT`, `MANUAL_RAIN_WARNING`) và hộp thoại gợi ý bật quạt sấy (`HIGH_HUMIDITY_PROLONGED`).

#### Port 1 — `Nội dung Email cảnh báo SMTP` (`debug_smtp_email`)
- **Code:** `processEmergencyAlert.js:108-111` → `{ topic: "[AeroDry IoT - G21_24C11] [Thiết bị: ...] Đã tự động thu sào ...", payload: "..." }`.
- **Loại node & cấu hình:** `debug` (`complete: "true"`, `targetType: "full"` — in đầy đủ cả `msg.topic` tiêu đề lẫn `msg.payload` nội dung email ra Debug sidebar để kiểm chứng).

#### Port 2 — *(Không nối node — dự phòng kiểm thử Simulation Toast)*
- **Code:** `processEmergencyAlert.js:26-30, 114-117` vẫn giữ mảng 3 cổng (`toastMsg` / `simToast`) để tương thích kiểm thử tự động (`cloud_flow_verification.test.js`), còn trên sơ đồ đã bỏ node `ui_toast_emergency` cũ bị che khuất vì Web `/ui` tự hiển thị Toast hiện đại qua Port 0 (`link_out_alert_to_ui`).
