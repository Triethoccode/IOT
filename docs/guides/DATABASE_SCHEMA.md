# Đặc Tả Cơ Sở Dữ Liệu Cloud Firestore — AeroDry IoT (SmartBreeze Pro)

> **Nhóm 21 – Lớp 24C11 | Học phần: Vật lý cho Công nghệ Thông tin (PHY00007)**  
> **Project Firebase:** `aerodry-iot` (Cloud Firestore — 5 collection cốt lõi)

---

## 1. Kiến Trúc Tách Tầng & Nguyên Tắc Thiết Kế

Hệ thống tách rõ **tầng hiển thị thời gian thực (2.5 giây)** khỏi **tầng lưu trữ đám mây (Cloud Firestore)** để vừa mượt trên Web Dashboard, vừa tiết kiệm lượt ghi (Write Quota) và tránh nhân đôi dữ liệu:

| Tầng dữ liệu | Chu kỳ cập nhật | Lưu gì | Vai trò |
| :--- | :--- | :--- | :--- |
| **MQTT + RAM Shadow** (`ControlGateway.shadows`) | **Liên tục 2.5 giây** (giữ nguyên) | Đủ 4 cảm biến (`temperature`, `humidity`, `rain_percent`, `light_percent`, `is_dark`) + trạng thái chấp hành + bộ đếm phơi | Đẩy số đo realtime lên Web Dashboard và khôi phục tức thì khi người dùng F5 / đăng nhập |
| **Cloud Firestore `devices`** | Khi có **ACK lệnh điều khiển thật**, khi trạng thái chấp hành/mẻ đổi (**dirty-check**), hoặc heartbeat **5 phút** | Chủ sở hữu, trạng thái, PushSafer Group ID, Wi-Fi, chấp hành, tiến độ mẻ (**không lặp `sensors`**) | Quản trị thiết bị (Admin Portal), định tuyến PushSafer, khôi phục trạng thái chấp hành khi restart server |
| **Cloud Firestore `telemetry`** | **60 giây / mẫu** (giữ nguyên) | Đủ 4 cảm biến cốt lõi (`temperature_c`, `humidity_pct`, `wet_percent`, `light_percent`) + `rod_state` + `expire_at` (TTL 30 ngày) | Biểu đồ lịch sử 24h, phát hiện khoảng trống mất mạng (> 180s), xuất CSV |
| **Cloud Firestore `drying_sessions`** | Khi đóng/mở phiên hoặc reset mẻ (duy nhất qua MQTT `/session`) | Mẻ đồ, số thứ tự phiên, mốc bắt đầu/kết thúc, thời lượng, nguyên nhân thu | Nhật ký phiên phơi & cộng dồn tổng thời gian mẻ |
| **Cloud Firestore `events`** | Khi phát sinh cảnh báo mưa / ẩm cao / lỗi cảm biến | Mã sự kiện, thông điệp, ngữ cảnh sào & kết quả gửi PushSafer/Email | Nhật ký cảnh báo & kiểm toán gửi thông báo |

### Nguyên tắc tối giản & an toàn dữ liệu
1. **Không lưu trùng:** Bỏ `sensors` khỏi `devices`; bỏ `device_id`, `pushsafer_device_id`, `password_hash` khỏi `users`; bỏ `control_mode`, `total_drying_sec` khỏi `telemetry`.
2. **Không lưu trường phái sinh:** Mọi chuỗi hiển thị (`*_iso`, `HH:MM:SS`, nhãn mức ướt `DRY`/`WET`, mô tả tiếng Việt) được tính động tại tầng đọc (`backend/services/historyQueryService.js`).
3. **Cách ly tuyệt đối Simulation Mode:** Bản tin có `is_simulation: true` chỉ cập nhật RAM Shadow cục bộ (`persist: false`), không bao giờ ghi lên Firestore hay gửi PushSafer/Email thật.
4. **Kiểm soát Write Quota:** Tổng lượt ghi Cloud ổn định khoảng **~1.730 writes/ngày/thiết bị** (~1.440 từ `telemetry` + ~288 từ heartbeat `devices`), an toàn tuyệt đối trong giới hạn **20.000 writes/ngày** của Firestore Free Tier.

### Quan hệ giữa 5 Collection
```mermaid
erDiagram
    users ||--o{ devices : "assigned_devices -> device_id"
    devices ||--o{ telemetry : "device_id (60s/mau, TTL 30 ngay)"
    devices ||--o{ drying_sessions : "device_id (MQTT /session)"
    devices ||--o{ events : "device_id (Canh bao)"
```

---

## 2. Chi Tiết 5 Collection, Giải Thích Trường & Ví Dụ

### 2.1. Collection `users` — Hồ sơ người dùng & phân quyền
- **Document ID:** `{userId}` (ví dụ: `minhtriet`, `binhphongta993_gmail_com`)
- **Tần suất ghi:** Chỉ khi Admin tạo / cập nhật tài khoản qua Admin Portal hoặc script cấp phát.
- **File ghi / đọc:** `backend/tab4_api/adminApi.js`, `scripts/provision-customer.js`, `backend/services/firestoreService.js` (`setUserProfile`, `getUserEmailsByDeviceId`, `getUserByDeviceId`).
- **Lưu ý bảo mật:** Mật khẩu băm (`scrypt`) chỉ lưu cục bộ trong `nodered_data/control.local.json`, **không** lưu `password_hash` lên Cloud Firestore.

| Trường | Kiểu | Bắt buộc | Ý nghĩa | Ví dụ |
| :--- | :---: | :---: | :--- | :--- |
| `email` | `string` | Có | Email đăng nhập (chuẩn hóa chữ thường) và là địa chỉ nhận Email cảnh báo SMTP | `"tranminhtriet2406@gmail.com"` |
| `full_name` | `string` | Có | Họ tên hoặc vị trí lắp đặt hiển thị trên Web Dashboard & Admin Portal | `"Trần Minh Triết"` |
| `role` | `string` | Có | Vai trò phân quyền: `owner` (chủ sở hữu chính), `admin` (quản trị viên), `customer` (khách hàng) | `"owner"` |
| `assigned_devices` | `array<string>` | Có | Danh sách mã thiết bị user được phép điều khiển (phần tử đầu là thiết bị chính). Dùng với truy vấn `array-contains` để định tuyến Email cảnh báo cho nhiều thiết bị | `["esp32_01"]` |
| `updated_at_ms` | `number` | Có | Mốc thời gian cập nhật hồ sơ gần nhất theo Unix timestamp (mili-giây) | `1796020594406` |

#### Ví dụ Document `users/minhtriet`
```json
{
  "email": "tranminhtriet2406@gmail.com",
  "full_name": "Trần Minh Triết",
  "role": "owner",
  "assigned_devices": [
    "esp32_01"
  ],
  "updated_at_ms": 1796020594406
}
```

#### Ví dụ Document `users/binhphongta993_gmail_com`
```json
{
  "email": "binhphongta993@gmail.com",
  "full_name": "Tạ Bỉnh Phong (Quận 11)",
  "role": "customer",
  "assigned_devices": [
    "esp32_03"
  ],
  "updated_at_ms": 1796179011165
}
```

---

### 2.2. Collection `devices` — Cấu hình & Trạng thái Chấp hành (Device Shadow)
- **Document ID:** `{deviceId}` (ví dụ: `esp32_01`, `esp32_02`, `esp32_03`, `esp32_04`)
- **Tần suất ghi Cloud:**
  - Ngay lập tức khi nhận **ACK lệnh điều khiển thật** (`ControlGateway.ack()` với `persist: true`).
  - Khi Admin cấp phát / cập nhật chủ sở hữu hoặc mã PushSafer.
  - Theo chu kỳ telemetry 60s **chỉ khi trạng thái chấp hành / mẻ / IP thay đổi** (hoặc RSSI lệch ≥ 10 dBm), tối đa 1 lần heartbeat mỗi **5 phút** (`deviceSyncIntervalMs = 300000`).
- **File ghi / đọc:** `backend/services/firestoreService.js` (`handleTelemetry`, `saveDeviceActuators`, `getDevice`, `getAllDevices`), `backend/services/notificationService.js`, `backend/tab4_api/adminApi.js`, `nodered_data/settings.js`.
- **Không lưu trùng:** Không chứa `sensors` (đã có ở RAM Shadow 2.5s và `telemetry` 60s). `pushsafer_device_id` chỉ lưu duy nhất tại đây.

| Trường | Kiểu | Bắt buộc | Ý nghĩa | Ví dụ |
| :--- | :---: | :---: | :--- | :--- |
| `owner_email` | `string` | Có | Email chủ sở hữu thiết bị (liên kết logic tới `users.email`) | `"tranminhtriet2406@gmail.com"` |
| `status` | `string` | Có | Trạng thái hoạt động/cấp phát của thiết bị: `ONLINE` hoặc `OFFLINE` | `"ONLINE"` |
| `pushsafer_device_id` | `string` | Tùy chọn | Mã Group ID / Device ID trên PushSafer dùng để gửi đẩy cảnh báo riêng cho điện thoại chủ thiết bị và tạo mã QR Guest | `"gs6213"` |
| `wifi` | `object` | Khi đã nối mạng | Thông tin kết nối Wi-Fi gần nhất của ESP32 | `{ "rssi": -53, "ip": "192.168.1.146" }` |
| `wifi.rssi` | `number` | Trong `wifi` | Cường độ sóng Wi-Fi đo bằng dBm (càng gần `0` sóng càng mạnh, ví dụ `-53` là rất tốt) | `-53` |
| `wifi.ip` | `string` | Trong `wifi` | Địa chỉ IP cục bộ (LAN) mà ESP32 đang sử dụng | `"192.168.1.146"` |
| `actuators` | `object` | Khi đã vận hành | Trạng thái mới nhất của các cơ cấu chấp hành (dùng để khôi phục khi restart server) | *(xem chi tiết bên dưới)* |
| `actuators.control_mode` | `string` | Trong `actuators` | Chế độ vận hành sào: `AUTO` (tự động theo cảm biến) hoặc `MANUAL` (điều khiển tay) | `"AUTO"` |
| `actuators.rod_state` | `string` | Trong `actuators` | Vị trí hiện tại của thanh sào: `EXTENDED` (đang phơi ngoài trời 90°) hoặc `RETRACTED` (đã thu dưới mái hiên 0°) | `"RETRACTED"` |
| `actuators.fan_state` | `string` | Trong `actuators` | Trạng thái quạt sấy đối lưu: `ON` hoặc `OFF` | `"OFF"` |
| `actuators.light_mode` | `string` | Trong `actuators` | Chế độ điều khiển đèn mái hiên: `AUTO` (tự bật khi tối) hoặc `MANUAL` | `"AUTO"` |
| `actuators.light_state` | `string` | Trong `actuators` | Trạng thái đèn mái hiên hiện tại: `ON` hoặc `OFF` | `"ON"` |
| `drying` | `object` | Khi đã vận hành | Tiến độ phơi tích lũy của mẻ đồ hiện hành | `{ "batch_id": "BATCH_...", "total_drying_sec": 0 }` |
| `drying.batch_id` | `string \| null` | Trong `drying` | Mã mẻ đồ đang phơi (sinh mới mỗi khi người dùng bấm Reset bộ đếm) | `"BATCH_1796803937_14"` |
| `drying.total_drying_sec` | `number` | Trong `drying` | Tổng số giây đã phơi cộng dồn của mẻ hiện hành | `1200` |
| `last_seen_ms` | `number` | Khi có telemetry | Mốc nhận bản tin telemetry thật gần nhất từ ESP32 (Unix ms) | `1796803994231` |
| `updated_at_ms` | `number` | Có | Mốc cập nhật document gần nhất (ACK, cấp phát hoặc đồng bộ heartbeat, Unix ms) | `1797336365857` |

#### Ví dụ Document `devices/esp32_01` (thiết bị đang vận hành thực tế)
```json
{
  "owner_email": "tranminhtriet2406@gmail.com",
  "status": "ONLINE",
  "pushsafer_device_id": "gs6213",
  "wifi": {
    "rssi": -53,
    "ip": "192.168.1.146"
  },
  "actuators": {
    "control_mode": "AUTO",
    "rod_state": "RETRACTED",
    "fan_state": "OFF",
    "light_mode": "AUTO",
    "light_state": "ON"
  },
  "drying": {
    "batch_id": "BATCH_1796803937_14",
    "total_drying_sec": 0
  },
  "last_seen_ms": 1796803994231,
  "updated_at_ms": 1797336365857
}
```

#### Ví dụ Document `devices/esp32_02` (thiết bị mới cấp phát, chưa gửi telemetry)
```json
{
  "owner_email": "tmtriet2406@clc.fitus.edu.vn",
  "status": "ONLINE",
  "updated_at_ms": 1796022339977
}
```

---

### 2.3. Collection `telemetry` — Lịch sử chuỗi cảm biến (60 giây/mẫu + TTL)
- **Document ID:** `SMP_{deviceId}_{timestamp_ms}` (ví dụ: `SMP_esp32_01_1796199763000`)
- **Tần suất ghi:** **60 giây / mẫu** (`SENSOR_SAMPLE_SAVE_INTERVAL_MS=60000`), độc lập hoàn toàn với nhịp 2.5s đẩy ra Web.
- **Chính sách tự dọn (TTL / Retention):** Mặc định giữ **30 ngày** (`TELEMETRY_RETENTION_DAYS=30`). Trường `expire_at` dùng cho **Firestore Native TTL Policy**, đồng thời backend tự chạy `cleanupExpiredTelemetry()` tối đa 1 lần / 6 giờ để xóa mẫu quá hạn.
- **File ghi / đọc:** `backend/services/firestoreService.js` (`handleTelemetry`, `cleanupExpiredTelemetry`), `backend/services/historyQueryService.js` (`_querySensorSamples`).

| Trường | Kiểu | Bắt buộc | Ý nghĩa | Ví dụ |
| :--- | :---: | :---: | :--- | :--- |
| `device_id` | `string` | Có | Mã thiết bị phát sinh mẫu đo | `"esp32_01"` |
| `timestamp_ms` | `number` | Có | Mốc thời gian lấy mẫu (Unix ms; ưu tiên giờ NTP từ ESP32 nếu đã đồng bộ, ngược lại dùng giờ server). Dùng để sắp xếp chuỗi 24h và phát hiện khoảng trống mất mạng (> 180s) | `1796199763000` |
| `dht_valid` | `boolean` | Có | Trạng thái hợp lệ của cảm biến DHT11/DHT22. Nếu `false`, hệ thống giữ `temperature_c = null` và `humidity_pct = null` (tuyệt đối không nội suy/bịa số) | `true` |
| `temperature_c` | `number \| null` | Có | Nhiệt độ môi trường (°C); bằng `null` khi `dht_valid = false` | `31.5` |
| `humidity_pct` | `number \| null` | Có | Độ ẩm tương đối của không khí (%); bằng `null` khi `dht_valid = false` | `64` |
| `wet_percent` | `number` | Có | Mức độ ướt của cảm biến mưa (0–100%). Ngưỡng chuẩn: `<15%` khô, `15–29%` chuyển tiếp, `>=30%` mưa/ướt, `>=50%` ướt nhiều | `5` |
| `light_percent` | `number` | Có | Cường độ ánh sáng đo từ quang trở LDR quy đổi về phần trăm (0–100%: giá trị càng cao trời càng sáng) | `82` |
| `rod_state` | `string` | Có | Vị trí sào phơi tại thời điểm ghi mẫu: `EXTENDED` hoặc `RETRACTED` | `"EXTENDED"` |
| `expire_at` | `Timestamp` | Có | Thời điểm hết hạn tự hủy dữ liệu (`timestamp_ms + 30 ngày`) phục vụ Firestore TTL Policy | `2027-01-01T08:22:43.000Z` |

#### Ví dụ Document `telemetry/SMP_esp32_01_1796803900000` (cảm biến hoạt động bình thường)
```json
{
  "device_id": "esp32_01",
  "timestamp_ms": 1796803900000,
  "dht_valid": true,
  "temperature_c": 31.5,
  "humidity_pct": 64,
  "wet_percent": 5,
  "light_percent": 82,
  "rod_state": "EXTENDED",
  "expire_at": "2027-01-08T08:11:40.000Z"
}
```

#### Ví dụ Document `telemetry/SMP_esp32_01_1796199763000` (khi cảm biến DHT11 lỗi — giữ `null`)
```json
{
  "device_id": "esp32_01",
  "timestamp_ms": 1796199763000,
  "dht_valid": false,
  "temperature_c": null,
  "humidity_pct": null,
  "wet_percent": 100,
  "light_percent": 92,
  "rod_state": "RETRACTED",
  "expire_at": "2027-01-01T08:22:43.000Z"
}
```

---

### 2.4. Collection `drying_sessions` — Nhật ký phiên phơi & mẻ đồ
- **Document ID:** `{batchId}_S{nnn}` với `nnn` là số thứ tự phiên 3 chữ số (ví dụ: `BATCH_1796203901_2_S002`)
- **Tần suất ghi:** Chỉ ghi khi firmware gửi bản tin MQTT `aerodry/g21/{deviceId}/session` (mở phiên `SESSION_OPENED`, đóng phiên `SESSION_CLOSED`, gián đoạn mất điện `SESSION_INTERRUPTED_POWER`). Không ghi trùng từ luồng telemetry 2.5s.
- **File ghi / đọc:** `backend/tab1_uplink/processSession.js` → `backend/services/firestoreService.js` (`handleSessionPacket`), `backend/services/historyQueryService.js` (`_queryDryingSessions`).

| Trường | Kiểu | Bắt buộc | Ý nghĩa | Ví dụ |
| :--- | :---: | :---: | :--- | :--- |
| `device_id` | `string` | Có | Mã thiết bị thực hiện phiên phơi | `"esp32_01"` |
| `batch_id` | `string` | Có | Mã mẻ quần áo (1 mẻ có thể gồm nhiều phiên phơi nối tiếp nhau cho đến khi bấm Reset) | `"BATCH_1796203901_2"` |
| `session_id` | `number` | Có | Số thứ tự phiên phơi trong mẻ hiện tại (`1, 2, 3, ...`) | `2` |
| `status` | `string` | Có | Trạng thái phiên: `OPEN` (đang phơi), `CLOSED` (đã thu sào đóng phiên), `INTERRUPTED_POWER` (gián đoạn do mất điện) | `"CLOSED"` |
| `start_time_ms` | `number` | Có | Thời điểm đẩy sào ra bắt đầu phiên phơi (Unix ms) | `1796206985329` |
| `end_time_ms` | `number \| null` | Có | Thời điểm thu sào kết thúc phiên (Unix ms); bằng `null` khi `status = "OPEN"` | `1796207186329` |
| `duration_sec` | `number` | Có | Thời lượng phơi thực tế của riêng phiên này tính bằng giây | `201` |
| `batch_total_drying_sec` | `number` | Có | Tổng thời gian phơi cộng dồn của cả mẻ đồ tính đến hết phiên này (giây) | `1739` |
| `trigger_mode` | `string` | Có | Chế độ vận hành tại thời điểm đóng/mở phiên: `AUTO` hoặc `MANUAL` | `"AUTO"` |
| `retract_reason` | `string` | Có | Mã nguyên nhân kết thúc phiên: `RAIN`, `HIGH_HUMIDITY`, `DARKNESS`, `MANUAL_WEB`, `MANUAL_BTN`, `BATCH_RESET`, `POWER_LOSS`, `NONE` | `"RAIN"` |
| `interrupted` | `boolean` | Có | Cờ đánh dấu phiên bị gián đoạn bất thường (ví dụ mất điện đột ngột) | `false` |
| `updated_at_ms` | `number` | Có | Mốc cập nhật bản ghi gần nhất để lọc và sắp xếp lịch sử 24h (Unix ms) | `1796207186329` |

#### Ví dụ Document `drying_sessions/BATCH_1796203901_2_S002` (phiên đóng bình thường)
```json
{
  "device_id": "esp32_01",
  "batch_id": "BATCH_1796203901_2",
  "session_id": 2,
  "status": "CLOSED",
  "start_time_ms": 1796206985329,
  "end_time_ms": 1796207186329,
  "duration_sec": 201,
  "batch_total_drying_sec": 1739,
  "trigger_mode": "AUTO",
  "retract_reason": "RAIN",
  "interrupted": false,
  "updated_at_ms": 1796207186329
}
```

#### Ví dụ Document `drying_sessions/BATCH_1796203901_2_S001` (phiên gián đoạn mất điện)
```json
{
  "device_id": "esp32_01",
  "batch_id": "BATCH_1796203901_2",
  "session_id": 1,
  "status": "INTERRUPTED_POWER",
  "start_time_ms": 1796203901000,
  "end_time_ms": 1796203912843,
  "duration_sec": 0,
  "batch_total_drying_sec": 0,
  "trigger_mode": "AUTO",
  "retract_reason": "POWER_LOSS",
  "interrupted": true,
  "updated_at_ms": 1796203912843
}
```

---

### 2.5. Collection `events` — Nhật ký sự kiện cảnh báo
- **Document ID:** `{eventId}` (do ESP32 sinh hoặc theo mẫu `EVT_{deviceId}_{timestamp_ms}`)
- **Tần suất ghi:** Chỉ khi phát sinh sự kiện cảnh báo thực (thu sào do mưa, cảnh báo mưa ở chế độ Manual, độ ẩm cao kéo dài, lỗi cảm biến DHT11).
- **File ghi / đọc:** `backend/tab3_alerts/processEmergencyAlert.js` / `backend/services/mqttWorker.js` → `backend/services/firestoreService.js` (`handleAlertEvent`), `backend/services/historyQueryService.js` (`_queryEvents`).

| Trường | Kiểu | Bắt buộc | Ý nghĩa | Ví dụ |
| :--- | :---: | :---: | :--- | :--- |
| `device_id` | `string` | Có | Mã thiết bị phát sinh sự kiện | `"esp32_01"` |
| `timestamp_ms` | `number` | Có | Thời điểm xảy ra sự kiện (Unix ms) | `1796207193000` |
| `event_code` | `string` | Có | Mã phân loại sự kiện: `AUTO_RAIN_RETRACT`, `MANUAL_RAIN_WARNING`, `HIGH_HUMIDITY_PROLONGED`, `SENSOR_DHT_ERROR` / `DHT_SENSOR_ERROR` | `"AUTO_RAIN_RETRACT"` |
| `message_vi` | `string` | Có | Nội dung thông báo tiếng Việt hiển thị trực tiếp trên nhật ký và toast | `"Phát hiện mưa! Đã tự động thu sào."` |
| `batch_id` | `string \| null` | Có | Mã mẻ đồ đang phơi tại thời điểm xảy ra sự kiện (`null` nếu chưa mở mẻ) | `"BATCH_1796203901_2"` |
| `total_drying_sec` | `number` | Có | Tổng thời gian đã phơi của mẻ lúc xảy ra sự kiện (giây) | `1739` |
| `rod_state` | `string` | Có | Vị trí sào phơi sau khi xử lý sự kiện (`EXTENDED` hoặc `RETRACTED`) | `"RETRACTED"` |
| `notification_status` | `object` | Có | Kết quả gửi cảnh báo đa kênh (rút gọn) | `{ "status": "SENT", "push_ok": true, "email_ok": true }` |
| `notification_status.status` | `string` | Trong `notification_status` | Trạng thái tổng quan: `SENT` (đã gửi), `SKIPPED` (bỏ qua do cooldown/chưa cấu hình), `NOT_REQUIRED` (chỉ ghi log, không gửi push/email) | `"SENT"` |
| `notification_status.push_ok` | `boolean` | Khi `status != NOT_REQUIRED` | Kết quả gửi thông báo đẩy qua PushSafer (`true` = thành công) | `true` |
| `notification_status.email_ok` | `boolean` | Khi `status != NOT_REQUIRED` | Kết quả gửi Email cảnh báo qua SMTP (`true` = thành công) | `true` |

#### Ví dụ Document `events/EVT_esp32_01_1797335819090` (cảnh báo mưa có gửi PushSafer + Email)
```json
{
  "device_id": "esp32_01",
  "timestamp_ms": 1797335819090,
  "event_code": "AUTO_RAIN_RETRACT",
  "message_vi": "Phát hiện mưa! Đã tự động thu sào.",
  "batch_id": "BATCH_1796203901_2",
  "total_drying_sec": 1739,
  "rod_state": "RETRACTED",
  "notification_status": {
    "status": "SENT",
    "push_ok": true,
    "email_ok": true
  }
}
```

#### Ví dụ Document `events/EVT_esp32_01_11170_2` (sự kiện chỉ ghi log, không gửi thông báo)
```json
{
  "device_id": "esp32_01",
  "timestamp_ms": 1796207193000,
  "event_code": "SENSOR_DHT_ERROR",
  "message_vi": "Không đọc được dữ liệu hợp lệ từ DHT11. Hệ thống tạm khóa mở sào tự động để đảm bảo an toàn.",
  "batch_id": "BATCH_1796203901_2",
  "total_drying_sec": 1739,
  "rod_state": "RETRACTED",
  "notification_status": {
    "status": "NOT_REQUIRED"
  }
}
```

---

## 3. Các Trường Phái Sinh Tính Động Lúc Đọc (`historyQueryService.js`)

Thay vì lưu dư trong Firestore, API `GET /api/history/24h` tự động tính toán và bổ sung các trường hiển thị sau khi đọc dữ liệu:

| Trường phái sinh | Nguồn tính toán | Ý nghĩa |
| :--- | :--- | :--- |
| `iso_time`, `start_time_iso`, `end_time_iso`, `created_at_iso` | `new Date(*_ms).toISOString()` | Chuỗi thời gian chuẩn ISO-8601 cho biểu đồ và xuất CSV |
| `duration_hms`, `batch_total_hms`, `formatted_time` | `formatDurationHMS(*_sec)` | Chuỗi thời lượng dạng `HH:MM:SS` (ví dụ `00:28:59`) |
| `wet_label` | `deriveWetLabel(wet_percent)` | Phân mức ướt: `DRY` (<15), `TRANSITION` (15–29), `WET` (30–49), `HEAVY_WET` (≥50) |
| `retract_reason_vi`, `title_vi` | Bảng ánh xạ từ `retract_reason` / `event_code` | Tiêu đề và nguyên nhân thu sào bằng tiếng Việt |
| `drying_summary.active_batch` | Suy ra từ `memoryStore.batches` hoặc phiên mới nhất trong `drying_sessions` | Thông tin mẻ đang hoạt động (không cần collection `batches` trên Cloud) |
| `sample_id`, `doc_id`, `event_id` | Lấy trực tiếp từ Firestore Document ID (`doc.id`) | Mã định danh bản ghi trả về cho giao diện |

---

## 4. Chỉ Mục (Indexes), Chính Sách TTL & Công Cụ Bảo Trì

### 4.1. Chỉ mục truy vấn (`nodered_data/firestore.indexes.json`)
| Collection | Composite Index (tùy chọn tăng tốc) | Fallback tự động trong code |
| :--- | :--- | :--- |
| `telemetry` | `device_id` (ASC), `timestamp_ms` (ASC) | Tự động chuyển sang single-field `timestamp_ms` nếu chưa deploy composite index |
| `drying_sessions` | `device_id` (ASC), `updated_at_ms` (DESC) | Tự động chuyển sang single-field `updated_at_ms` |
| `events` | `device_id` (ASC), `timestamp_ms` (DESC) | Tự động chuyển sang single-field `timestamp_ms` |

### 4.2. Chính sách lưu trữ & tự dọn (Retention / TTL)
- Biến môi trường `.env` (có giá trị mặc định trong `backend/services/config.js`):
  - `SENSOR_SAMPLE_SAVE_INTERVAL_MS=60000` (60 giây/mẫu `telemetry`).
  - `DEVICE_SYNC_INTERVAL_MS=300000` (5 phút/lần heartbeat `devices` khi không đổi trạng thái).
  - `TELEMETRY_RETENTION_DAYS=30` (tự động hết hạn mẫu `telemetry` sau 30 ngày).
  - `TELEMETRY_CLEANUP_INTERVAL_MS=21600000` (tự dọn nền tối đa 1 lần / 6 giờ).
- **Khuyến nghị bật TTL gốc trên Firebase Console:** vào *Firestore Database → Time-to-live (TTL)* → tạo policy cho collection `telemetry`, trường `expire_at`.

### 4.3. Lệnh kiểm tra & dọn dẹp dữ liệu Cloud Firestore
```bash
# Xem trước số document/trường thừa (dry-run, không ghi DB)
npm run db:cleanup

# Thực thi xóa doc rác/test và chuẩn hóa toàn bộ schema trên Cloud
node scripts/cleanup-firestore.js --apply
```
