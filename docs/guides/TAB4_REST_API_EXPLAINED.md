# Đặc Tả Chi Tiết Tab 4 Node-RED: `4. REST API Backend`

> **ID Tab:** `tab_rest_api`  
> **Vai trò:** Cung cấp toàn bộ **10 cổng HTTP REST API** cho trình duyệt Web Dashboard (`frontend/components/control.js`) gọi theo mô hình **Request–Response (`fetch`)** — gồm quên mật khẩu OTP, truy vấn lịch sử 24h từ Cloud Firestore, đọc biểu đồ ThingSpeak Cloud, Cổng quản trị Admin (cấp phát tài khoản/thiết bị), đồng bộ trạng thái chấp hành, tạo mã QR PushSafer và gửi cảnh báo Demo.  
> **Tổng số node:** 31 node (4 Group `4A`, `4B`, `4C`, `4D` + 27 node chức năng theo mô hình chuẩn 3 bước **`http in` → `function` → `http response`**).  
> **Mã nguồn xử lý:** `backend/tab4_api/authApi.js`, `analyticsApi.js`, `adminApi.js`, `deviceApi.js` (nạp qua `global.get("aeroDryTab4")` trong `nodered_data/settings.js:577, 612`).

---

## 1. Tổng Quan 4 Nhóm API (10 Endpoints)

| Nhóm | Method & URL | Node Input (`http in`) | Node Xử lý (`function`) | File & Hàm Backend | Node Output (`http response`) |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **4A** | `POST /api/auth/request-otp` | `http_in_auth_request_otp` | `fn_auth_request_otp` | `backend/tab4_api/authApi.js` → `requestOtp` | `http_out_auth_response` *(dùng chung)* |
| **4A** | `POST /api/auth/reset-password` | `http_in_auth_reset_password` | `fn_auth_reset_password` | `backend/tab4_api/authApi.js` → `resetPassword` | `http_out_auth_response` *(dùng chung)* |
| **4B** | `GET /api/history/24h` | `http_in_history_24h` | `fn_w19_query_history_24h` | `backend/tab4_api/analyticsApi.js` → `queryHistory24h` | `http_out_history_24h` |
| **4B** | `GET /api/thingspeak/feeds` | `http_in_thingspeak_feeds` | `fn_thingspeak_feeds` | `backend/tab4_api/analyticsApi.js` → `getThingSpeakFeeds` | `http_out_thingspeak_feeds` |
| **4C** | `GET /api/admin/overview` | `http_in_admin_overview` | `fn_admin_overview` | `backend/tab4_api/adminApi.js` → `getAdminOverview` | `http_out_admin_response` *(dùng chung)* |
| **4C** | `POST /api/admin/lookup` | `http_in_admin_lookup` | `fn_admin_lookup` | `backend/tab4_api/adminApi.js` → `lookupAdminUser` | `http_out_admin_response` *(dùng chung)* |
| **4C** | `POST /api/admin/provision` | `http_in_admin_provision` | `fn_admin_provision` | `backend/tab4_api/adminApi.js` → `provisionAdminUser` | `http_out_admin_response` *(dùng chung)* |
| **4D** | `POST /api/device/actuators` | `http_in_device_actuators` | `fn_device_actuators` | `backend/tab4_api/deviceApi.js` → `updateDeviceActuators` | `http_out_device_actuators` |
| **4D** | `POST /api/alert/demo` | `http_in_alert_demo` | `fn_alert_demo` | `backend/tab4_api/deviceApi.js` → `triggerAlertDemo` | `http_out_alert_demo` |
| **4D** | `GET /api/pushsafer/qr` | `http_in_pushsafer_qr` | `fn_pushsafer_qr` | `backend/tab4_api/deviceApi.js` → `getPushSaferQr` | `http_out_pushsafer_qr` |

> **Cơ chế chung của HTTP In/Response trên Node-RED:** Node `http in` mở endpoint Express trên cổng `http://localhost:1880` (cấu hình `uiPort` tại `settings.js:175`). Khi trình duyệt gửi `GET`/`POST`, Node-RED gắn `msg.req` (query/body/headers) và `msg.res` (đối tượng response), chuyển sang `function` xử lý. Với tác vụ bất đồng bộ (`Promise`), hàm gọi `node.send(msg); node.done();` để đẩy sang `http response` đóng kết nối HTTP và trả JSON về cho trình duyệt.

---

## 2. Group 4A: Xác thực & Quên mật khẩu qua OTP (`grp_api_auth`) — 5 Node

### Luồng 4A.1: Yêu cầu gửi mã OTP (`POST /api/auth/request-otp`)

1. **Input — `POST /api/auth/request-otp` (`http_in_auth_request_otp`):**
   - **Cấu hình:** `type: "http in"` · `method: "post"` · `url: "/api/auth/request-otp"` · `upload: false`.
   - **Đầu vào JSON Body (`msg.payload` / `msg.req.body`):**
     ```json
     { "email": "tranminhtriet2406@gmail.com" }
     ```
2. **Xử lý — `Xử lý yêu cầu gửi OTP (AuthService)` (`fn_auth_request_otp`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").requestOtp(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/authApi.js:5-27` (`requestOtp`) → gọi **`AuthService.requestOtp(email)`** (`backend/auth/auth-service.js:246-344`).
   - **Logic xử lý chi tiết:**
     - Kiểm tra `aeroDryAuth` sẵn sàng (nếu không → HTTP `500`).
     - Kiểm tra `email` hợp lệ và có tồn tại trong danh sách đã đăng ký (`control.local.json` / `.env` / admin demo). Không tồn tại → HTTP `404` (`EMAIL_NOT_FOUND`).
     - Chống spam rate-limit: tối đa **1 lần / 60 giây** cho mỗi email (`OTP_RATE_LIMIT`, HTTP `400`).
     - Sinh ngẫu nhiên mã **OTP 6 chữ số**, lưu vào RAM `otpStore` kèm thời hạn **5 phút** (`300.000 ms`) và bộ đếm số lần nhập sai (`attempts: 0`).
     - Gửi email HTML chứa mã OTP qua **SMTP Nodemailer** (dùng `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` trong `.env`).
     - Trả kết quả bất đồng bộ qua `node.send(msg); node.done();` (HTTP `200` nếu gửi thành công, `400`/`404` nếu lỗi nghiệp vụ, `500` nếu lỗi máy chủ).
3. **Output — `Trả về JSON Kết quả Auth (HTTP)` (`http_out_auth_response` — dùng chung cho 4A.1 & 4A.2):**
   - **Cấu hình:** `type: "http response"` · `statusCode: ""` *(lấy động từ `msg.statusCode`)* · Headers: `Content-Type: application/json; charset=utf-8`, `Access-Control-Allow-Origin: *`.
   - **Ví dụ JSON trả về (`HTTP 200`):**
     ```json
     {
       "ok": true,
       "reason": "OTP_SENT",
       "message": "Mã xác thực OTP gồm 6 chữ số đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư."
     }
     ```

---

### Luồng 4A.2: Xác thực OTP & Đặt lại mật khẩu (`POST /api/auth/reset-password`)

1. **Input — `POST /api/auth/reset-password` (`http_in_auth_reset_password`):**
   - **Cấu hình:** `type: "http in"` · `method: "post"` · `url: "/api/auth/reset-password"` · `upload: false`.
   - **Đầu vào JSON Body:**
     ```json
     {
       "email": "tranminhtriet2406@gmail.com",
       "otp": "482910",
       "newPassword": "NewStrongPassword@2026"
     }
     ```
2. **Xử lý — `Xác thực OTP & Đổi mật khẩu` (`fn_auth_reset_password`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").resetPassword(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/authApi.js:29-43` (`resetPassword`) → gọi **`AuthService.resetPassword(email, otp, newPassword)`** (`backend/auth/auth-service.js:346-401`).
   - **Logic xử lý chi tiết:**
     - Kiểm tra đủ 3 trường `email`, `otp`, `newPassword` (`MISSING_FIELDS`).
     - Kiểm tra độ mạnh mật khẩu: bắt buộc dài **12 đến 256 ký tự** (`WEAK_PASSWORD`).
     - Kiểm tra OTP còn trong `otpStore` và chưa quá hạn 5 phút (`OTP_EXPIRED`).
     - So khớp OTP: nhập sai quá **4 lần** sẽ tự hủy mã OTP buộc yêu cầu lại (`OTP_MAX_ATTEMPTS` / `INVALID_OTP`).
     - Khi khớp: sinh salt ngẫu nhiên 16 byte, băm mật khẩu mới bằng **`crypto.scryptSync(newPassword, salt, 64)`**, lưu xuống `nodered_data/control.local.json` (`auth.saveUser`) và xóa OTP khỏi RAM.
     - Trả đồng bộ `msg` (`statusCode = 200` nếu thành công, `400` nếu lỗi).
3. **Output — `http_out_auth_response`:**
   - **Ví dụ JSON trả về (`HTTP 200`):**
     ```json
     {
       "ok": true,
       "reason": "PASSWORD_RESET_SUCCESS",
       "message": "Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới."
     }
     ```

---

## 3. Group 4B: Lịch sử 24h (Firestore) & ThingSpeak Cloud (`grp_api_analytics`) — 6 Node

### Luồng 4B.1: Truy vấn Lịch sử 24 giờ từ Firestore (`GET /api/history/24h`)

1. **Input — `GET /api/history/24h` (`http_in_history_24h`):**
   - **Cấu hình:** `type: "http in"` · `method: "get"` · `url: "/api/history/24h"` · `upload: false`.
   - **Đầu vào Query String (`msg.req.query`):**
     - `device_id` *(tùy chọn, mặc định `"esp32_01"`)* — mã thiết bị cần xem lịch sử.
     - `hours` *(tùy chọn, mặc định `24`)* — số giờ lùi về trước.
     - Ví dụ: `GET /api/history/24h?device_id=esp32_01&hours=24`
2. **Xử lý — `Truy vấn & Đóng gói Lịch sử 24h` (`fn_w19_query_history_24h`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").queryHistory24h(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/analyticsApi.js:5-77` (`queryHistory24h`) → gọi `backend.getHistory24h({ deviceId, hours, nowMs })` → **`HistoryQueryService.getHistoryLast24Hours()`** (`backend/services/historyQueryService.js:70-188`).
   - **Logic xử lý chi tiết:**
     - Truy vấn song song (`Promise.all`) 3 collection trên Cloud Firestore (có giới hạn số bản ghi: tối đa `1440` mẫu `telemetry`, `100` `drying_sessions`, `100` `events`), có **tự động fallback sang single-field index** nếu dự án Firebase chưa deploy composite index và fallback cuối sang RAM cache nếu mất kết nối Cloud.
     - **Phát hiện khoảng trống mất mạng (`_buildChartSeriesWithGaps`, `L196-245`):** nếu 2 mẫu `telemetry` liên tiếp cách nhau **> 180 giây** (`3 × 60s`), tự chèn điểm ngắt đoạn `is_gap_marker: true` (`temperature_c: null`, `humidity_pct: null`, `light_percent: null`) để Chart.js ngắt nét vẽ thay vì nối thẳng giả tạo.
     - **Tính động các trường phái sinh lúc đọc:** `iso_time`, `start_time_iso`, `end_time_iso`, `duration_hms`, `batch_total_hms`, `wet_label` (`DRY`/`TRANSITION`/`WET`/`HEAVY_WET`), `retract_reason_vi`, `title_vi`, trả đầy đủ `light_percent` trong từng điểm và tự suy `drying_summary.active_batch` từ `drying_sessions` (không truy vấn Cloud `batches`).
     - Đóng gói `msg.payload` kèm `source: "FIRESTORE_DATABASE"` (hoặc `"MEMORY_CACHE_FALLBACK"` nếu lỗi mạng) rồi gọi `node.send(msg); node.done();`.
3. **Output — `Trả về JSON Lịch sử 24h (HTTP 200)` (`http_out_history_24h`):**
   - **Cấu hình:** `type: "http response"` · `statusCode: "200"` · Headers: `Content-Type: application/json; charset=utf-8`, `Access-Control-Allow-Origin: *`.
   - **Ví dụ JSON trả về (`HTTP 200`):**
     ```json
     {
       "ok": true,
       "device_id": "esp32_01",
       "has_data": true,
       "chart_24h": {
         "sample_count": 220,
         "points": [
           {
             "timestamp_ms": 1796199763000,
             "iso_time": "2026-12-02T08:22:43.000Z",
             "dht_valid": true,
             "temperature_c": 31.5,
             "humidity_pct": 64,
             "wet_percent": 5,
             "wet_label": "DRY",
             "light_percent": 82,
             "rod_state": "EXTENDED",
             "is_gap_marker": false
           }
         ],
         "detected_gaps": []
       },
       "session_logs": [ ... ],
       "event_logs": [ ... ],
       "drying_summary": {
         "active_batch": { "batch_id": "BATCH_1796803937_14", "total_duration_sec": 58, "formatted_total": "00:00:58" },
         "sessions_in_24h_count": 3,
         "total_drying_sec_in_24h": 1200,
         "formatted_total_in_24h": "00:20:00"
       },
       "source": "FIRESTORE_DATABASE"
     }
     ```

---

### Luồng 4B.2: Đọc dữ liệu ThingSpeak Cloud (`GET /api/thingspeak/feeds`)

1. **Input — `GET /api/thingspeak/feeds` (`http_in_thingspeak_feeds`):**
   - **Cấu hình:** `type: "http in"` · `method: "get"` · `url: "/api/thingspeak/feeds"` · `upload: false`.
   - **Đầu vào Query String (`msg.req.query`):**
     - `results` *(tùy chọn, mặc định `60`, giới hạn `1..8000`)* — số bản ghi gần nhất lấy từ ThingSpeak.
     - Ví dụ: `GET /api/thingspeak/feeds?results=60`
2. **Xử lý — `Đọc dữ liệu ThingSpeak Cloud (5 Fields)` (`fn_thingspeak_feeds`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").getThingSpeakFeeds(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/analyticsApi.js:79-101` (`getThingSpeakFeeds`) → gọi `backend.getThingSpeakFeeds({ results })` → **`ThingSpeakService.fetchFeeds()`** (`backend/services/thingspeakService.js:204-347`).
   - **Logic xử lý chi tiết:**
     - Đọc cấu hình `.env` (`THINGSPEAK_CHANNEL_ID`, `THINGSPEAK_READ_API_KEY`). Nếu chưa cấu hình → trả `{ ok: false, configured: false }`.
     - Gọi HTTP GET tới `https://api.thingspeak.com/channels/{channelId}/feeds.json?results=...&status=true&api_key=...` (giữ bí mật `readApiKey` ở server, không lộ lên trình duyệt).
     - Chuẩn hóa 5 fields (`field1`: Nhiệt độ, `field2`: Độ ẩm, `field3`: Mức ướt, `field4`: Ánh sáng, `field5`: Thời gian phơi phút), tạo 5 đường dẫn `chart_urls` iframe và đính kèm `sync_status` (trạng thái lần đẩy gần nhất).
     - Trả về qua `node.send(msg); node.done();` (HTTP `200`, `503` nếu service chưa sẵn sàng, `500` nếu lỗi mạng).
3. **Output — `Trả về JSON ThingSpeak (HTTP 200)` (`http_out_thingspeak_feeds`):**
   - **Cấu hình:** `type: "http response"` · `statusCode: ""` *(từ `msg.statusCode`)* · Headers: `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`, `Access-Control-Allow-Origin: *`.
   - **Ví dụ JSON trả về (`HTTP 200`):**
     ```json
     {
       "ok": true,
       "configured": true,
       "source": "THINGSPEAK_CLOUD",
       "channel": { "id": 3610219, "name": "AeroDry IoT", "fields": [ ... ] },
       "feed_count": 60,
       "feeds": [ { "entry_id": 102, "field1": 31.5, "field2": 64, "field3": 5, "field4": 82, "field5": 20, "status": "NANG_RAO | AUTO | EXTENDED" } ],
       "chart_urls": [ ... ]
     }
     ```

---

## 4. Group 4C: Cổng Quản Trị Hệ Thống (`grp_api_admin`) — 7 Node

### Luồng 4C.1: Danh sách tổng quan Người dùng & Thiết bị (`GET /api/admin/overview`)

1. **Input — `GET /api/admin/overview` (`http_in_admin_overview`):**
   - **Cấu hình:** `type: "http in"` · `method: "get"` · `url: "/api/admin/overview"` · `upload: false` (không cần tham số).
2. **Xử lý — `Danh sách người dùng & Thiết bị (Admin)` (`fn_admin_overview`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").getAdminOverview(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/adminApi.js:5-40` (`getAdminOverview`) → gọi **`AuthService.getAllUsers()`** (từ `control.local.json`, **lược bỏ `passwordHash`** trước khi trả) và **`FirestoreService.getAllDevices()`** (đọc danh sách toàn bộ document trong collection `devices` trên Cloud Firestore).
   - **Công dụng:** Cung cấp dữ liệu bảng danh sách thiết bị + chủ sở hữu trong trang **Cổng Quản Trị Admin** trên Web `/ui`.
3. **Output — `Trả về JSON Admin (HTTP)` (`http_out_admin_response` — dùng chung cho 4C.1, 4C.2, 4C.3):**
   - **Cấu hình:** `type: "http response"` · `statusCode: ""` · Header: `Content-Type: application/json; charset=utf-8`.
   - **Ví dụ JSON trả về (`HTTP 200`):**
     ```json
     {
       "ok": true,
       "users": [
         { "email": "tranminhtriet2406@gmail.com", "fullName": "Trần Minh Triết", "role": "owner", "deviceId": "esp32_01", "assigned_devices": ["esp32_01"], "pushsafer_device_id": "gs6213" }
       ],
       "devices": [
         { "device_id": "esp32_01", "owner_email": "tranminhtriet2406@gmail.com", "status": "ONLINE", "pushsafer_device_id": "gs6213" }
       ]
     }
     ```

---

### Luồng 4C.2: Tra cứu tài khoản theo Email (`POST /api/admin/lookup`)

1. **Input — `POST /api/admin/lookup` (`http_in_admin_lookup`):**
   - **Cấu hình:** `type: "http in"` · `method: "post"` · `url: "/api/admin/lookup"` · `upload: false`.
   - **Đầu vào JSON Body:** `{ "email": "binhphongta993@gmail.com" }`
2. **Xử lý — `Tra cứu thông tin tài khoản (Admin)` (`fn_admin_lookup`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").lookupAdminUser(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/adminApi.js:42-71` (`lookupAdminUser`) → gọi **`AuthService.getUser(email)`**.
   - **Công dụng:** Khi Admin nhập email vào biểu mẫu cấp phát, API tự kiểm tra email đã tồn tại hay chưa (`exists: true/false`) để tự điền sẵn tên, vai trò, danh sách thiết bị và PushSafer Group ID cũ lên form.
3. **Output — `http_out_admin_response`:** Trả `HTTP 200` với `{ ok: true, exists: true, user: { ... } }` (hoặc `exists: false`; `HTTP 400` nếu thiếu email).

---

### Luồng 4C.3: Cấp phát tài khoản & Gán thiết bị (`POST /api/admin/provision`)

1. **Input — `POST /api/admin/provision` (`http_in_admin_provision`):**
   - **Cấu hình:** `type: "http in"` · `method: "post"` · `url: "/api/admin/provision"` · `upload: false`.
   - **Đầu vào JSON Body:**
     ```json
     {
       "email": "khachhang@gmail.com",
       "fullName": "Anh Hoàng (Quận 3)",
       "role": "customer",
       "assigned_devices": ["esp32_02"],
       "pushsafer_device_id": "gs6215",
       "password": "TempPassword@2026",
       "keepExistingPassword": true,
       "sendEmail": true
     }
     ```
2. **Xử lý — `Cấp phát & Đồng bộ thiết bị (Admin)` (`fn_admin_provision`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").provisionAdminUser(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/adminApi.js:73-162` (`provisionAdminUser`).
   - **Logic xử lý chi tiết (4 bước đồng bộ):**
     1. Kiểm tra định dạng email (`HTTP 400` nếu không hợp lệ) và chuẩn hóa danh sách `assigned_devices`.
     2. Gọi **`AuthService.saveUser(...)`** (`backend/auth/auth-service.js:121-185`): băm mật khẩu `scrypt` (hoặc giữ nguyên mật khẩu cũ nếu `keepExistingPassword: true`) và lưu cục bộ vào `nodered_data/control.local.json`.
     3. **Đồng bộ Cloud Firestore tối giản:**
        - Gọi **`firestore.setUserProfile(userId, { email, full_name, role, assigned_devices })`** (`firestoreService.js:527-542`) ghi vào collection **`users`** (không lưu `password_hash`, `device_id` hay `pushsafer_device_id`).
        - Lặp qua từng thiết bị trong `assigned_devices`, gọi **`firestore._saveDoc('devices', dev, { owner_email, status: 'ONLINE', pushsafer_device_id, updated_at_ms }, true)`** ghi vào collection **`devices`**.
     4. Nếu `sendEmail === true`: gọi **`AuthService.sendOnboardingEmail(...)`** gửi biên bản bàn giao tài khoản & thiết bị qua SMTP.
3. **Output — `http_out_admin_response`:** Trả `HTTP 200` với `{ ok: true, message: "Đã lưu và cấp phát thành công...", user: { ... } }` (hoặc `HTTP 500` nếu lỗi).

---

## 5. Group 4D: Device Shadow, PushSafer QR & Demo Alert (`grp_api_device`) — 9 Node

### Luồng 4D.1: Cập nhật trạng thái chấp hành vào Shadow & Firestore (`POST /api/device/actuators`)

1. **Input — `POST /api/device/actuators` (`http_in_device_actuators`):**
   - **Cấu hình:** `type: "http in"` · `method: "post"` · `url: "/api/device/actuators"` · `upload: false`.
   - **Đầu vào JSON Body:**
     ```json
     {
       "device_id": "esp32_01",
       "fan_state": "ON",
       "rod_state": "RETRACTED",
       "light_state": "OFF",
       "control_mode": "MANUAL",
       "light_mode": "AUTO",
       "drying_seconds": 1200,
       "fan_timer_sec": 600
     }
     ```
2. **Xử lý — `Cập nhật trạng thái chấp hành vào Firestore & Shadow` (`fn_device_actuators`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").updateDeviceActuators(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/deviceApi.js:29-83` (`updateDeviceActuators`).
   - **Logic xử lý chi tiết:**
     - Cập nhật RAM Shadow bằng `gw.updateShadow(deviceId, patch, nowMs, { persist: false })` (không ghi trùng).
     - Gọi **`backend.firestoreService.saveDeviceActuators(deviceId, actuators, { total_drying_sec }, nowMs)`** (`firestoreService.js:547-565`) để lưu đúng 1 lần xuống Cloud Firestore `devices/{deviceId}`, sau đó trả kết quả qua `node.send(msg); node.done();`.
3. **Output — `HTTP Response` (`http_out_device_actuators`):**
   - **Cấu hình:** `type: "http response"` · `statusCode: ""` · `headers: {}`.
   - **Ví dụ JSON trả về (`HTTP 200`):** `{ "ok": true, "device_id": "esp32_01", "updated_at_ms": 1797336365857 }`.

---

### Luồng 4D.2: Gửi Email / PushSafer cảnh báo Demo từ Web (`POST /api/alert/demo`)

1. **Input — `POST /api/alert/demo` (`http_in_alert_demo`):**
   - **Cấu hình:** `type: "http in"` · `method: "post"` · `url: "/api/alert/demo"` · `upload: false`.
   - **Đầu vào JSON Body:**
     ```json
     {
       "device_id": "esp32_01",
       "event_code": "AUTO_RAIN_RETRACT",
       "temp": 28.0,
       "hum": 88,
       "rain_pct": 35
     }
     ```
2. **Xử lý — `Gửi Email cảnh báo Demo Web` (`fn_alert_demo`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").triggerAlertDemo(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/deviceApi.js:85-128` (`triggerAlertDemo`) → gọi **`backend.notificationService.processAlertEvent(alert, nowMs)`** (`backend/services/notificationService.js:186-288`).
   - **Công dụng:** Cho phép trình diễn trực tiếp tính năng gửi Email SMTP & PushSafer theo đúng chủ thiết bị ngay trên Web Dashboard khi bảo vệ đồ án mà không cần xịt nước thật lên cảm biến mưa (và **không ghi rác** vào collection `events` trên Firestore).
3. **Output — `Trả về JSON Demo Alert (HTTP)` (`http_out_alert_demo`):**
   - **Cấu hình:** `type: "http response"` · `statusCode: ""` · Header: `Content-Type: application/json; charset=utf-8`.
   - **Ví dụ JSON trả về (`HTTP 200`):** `{ "ok": true, "message": "Đã gửi email cảnh báo demo thành công!" }`.

---

### Luồng 4D.3: Tạo mã QR đăng ký nhanh PushSafer Guest Device (`GET /api/pushsafer/qr`)

1. **Input — `GET /api/pushsafer/qr` (`http_in_pushsafer_qr`):**
   - **Cấu hình:** `type: "http in"` · `method: "get"` · `url: "/api/pushsafer/qr"` · `upload: false`.
   - **Đầu vào Query String (`msg.req.query`):** `device_id` (mặc định `"esp32_01"`). Ví dụ: `GET /api/pushsafer/qr?device_id=esp32_01`.
2. **Xử lý — `Tạo thông tin QR PushSafer theo thiết bị` (`fn_pushsafer_qr`):**
   - **Mã trong Node-RED:** `return global.get("aeroDryTab4").getPushSaferQr(msg, flow, global, node);`
   - **File & hàm gọi:** `backend/tab4_api/deviceApi.js:5-27` (`getPushSaferQr`) → gọi `backend.getPushSaferQrInfo(deviceId)` → **`NotificationService.getPushSaferQrInfo()`** (`backend/services/notificationService.js:126-178`).
   - **Logic xử lý chi tiết:**
     - Đọc `PUSHSAFER_GUEST_ID` từ `.env` và tra `pushsafer_device_id` (Group ID, ví dụ `gs6213`) từ `devices/{deviceId}` trên Firestore.
     - Nếu đủ cấu hình: tạo chuỗi chuẩn cho app PushSafer `qr_payload = "<GUEST_ID>|AeroDry_<deviceId>|<GroupID>"` và deep-link `pushsafer://guest+<qr_payload>` để trình duyệt vẽ ảnh QR (bằng thư viện `qrcode-generator`) cho khách hàng quét 1 chạm là nhận cảnh báo riêng của máy mình.
3. **Output — `Trả về JSON PushSafer QR (HTTP)` (`http_out_pushsafer_qr`):**
   - **Cấu hình:** `type: "http response"` · `statusCode: ""` · Headers: `Content-Type: application/json; charset=utf-8`, `Cache-Control: no-store`.
   - **Ví dụ JSON trả về (`HTTP 200`):**
     ```json
     {
       "ok": true,
       "configured": true,
       "device_id": "esp32_01",
       "pushsafer_group_id": "gs6213",
       "guest_id": "...",
       "guest_name": "AeroDry_esp32_01",
       "qr_payload": "<GUEST_ID>|AeroDry_esp32_01|gs6213",
       "guest_url": "pushsafer://guest+<GUEST_ID>|AeroDry_esp32_01|gs6213",
       "message": "Mở app PushSafer → bấm Quét QR trên màn hình đăng nhập để tự vào nhóm gs6213 của esp32_01."
     }
     ```
