# Đặc Tả Cơ Sở Dữ Liệu Cloud Firestore — AeroDry IoT (SmartBreeze Pro)

> **Nhóm 21 – Lớp 24C11 | Học phần: Vật lý cho Công nghệ Thông tin (PHY00007)**  
> **Nguyên tắc thiết kế:** Database chỉ lưu **dữ liệu gốc tối thiểu** (`timestamp_ms`, `duration_sec`, mã trạng thái/nguyên nhân). Mọi trường phái sinh phục vụ hiển thị (chuỗi ngày giờ ISO, định dạng `HH:MM:SS`, nhãn mức ướt `DRY`/`WET`, mô tả tiếng Việt) được tính toán động tại tầng đọc (`backend/services/historyQueryService.js`).

---

## Tổng Quan 5 Collection Cốt Lõi

| # | Collection | Document ID | Tần suất ghi | Mục đích chính |
| :---: | :--- | :--- | :--- | :--- |
| 1 | `users` | `{userId}` | Khi admin cấp phát / cập nhật | Quản lý tài khoản, phân quyền & định tuyến Email/PushSafer |
| 2 | `devices` | `{deviceId}` | Cập nhật realtime / khi điều khiển | Lưu trạng thái mới nhất (Device Shadow) của giàn phơi |
| 3 | `telemetry` | `SMP_{deviceId}_{timestamp_ms}` | Lọc chu kỳ **60 giây/mẫu** | Lưu chuỗi cảm biến 24h & phát hiện khoảng trống mất mạng (> 180s) |
| 4 | `drying_sessions` | `{batchId}_S{nnn}` | Khi mở/thu sào hoặc reset mẻ | Nhật ký phiên phơi & tổng thời gian cộng dồn theo mẻ |
| 5 | `events` | `{eventId}` | Khi có cảnh báo mưa/ẩm/lỗi | Lịch sử cảnh báo & kết quả gửi PushSafer/Email SMTP |

> **Lưu ý an toàn dữ liệu:** Toàn bộ dữ liệu từ **Chế độ Mô phỏng (`is_simulation: true`)** đều bị chặn trước tầng ghi Firestore (`firestoreService.js`), đảm bảo không lẫn vào dữ liệu lịch sử thật.

---

## 1. Collection `users` — Hồ sơ người dùng & phân quyền
- **Document ID:** `{userId}` (ví dụ: `tranminhtriet2406_gmail_com`)
- **File ghi:** `backend/tab4_api/adminApi.js`, `backend/services/firestoreService.js` (`setUserProfile`)

| Trường | Kiểu | Ý nghĩa | Ví dụ |
| :--- | :---: | :--- | :--- |
| `email` | string | Email đăng nhập & nhận cảnh báo SMTP | `"tranminhtriet2406@gmail.com"` |
| `full_name` | string | Họ tên hiển thị trên Web & Admin Portal | `"Trần Minh Triết"` |
| `role` | string | Vai trò phân quyền (`admin` / `customer`) | `"customer"` |
| `device_id` | string | Mã thiết bị chính gắn với tài khoản | `"esp32_01"` |
| `assigned_devices` | array\<string\> | Danh sách tất cả thiết bị user được phép điều khiển | `["esp32_01"]` |
| `pushsafer_device_id` | string | Mã thiết bị PushSafer trên điện thoại (tùy chọn) | `"56789"` |
| `updated_at_ms` | number | Thời điểm cập nhật hồ sơ gần nhất (Unix ms) | `1797335819090` |

---

## 2. Collection `devices` — Trạng thái mới nhất của thiết bị (Device Shadow)
- **Document ID:** `{deviceId}` (ví dụ: `esp32_01`)
- **File ghi:** `backend/services/firestoreService.js` (`handleTelemetry`, `saveDeviceActuators`), `backend/tab4_api/adminApi.js`

| Trường | Kiểu | Ý nghĩa | Ví dụ |
| :--- | :---: | :--- | :--- |
| `owner_email` | string | Email chủ sở hữu thiết bị | `"tranminhtriet2406@gmail.com"` |
| `status` | string | Trạng thái cấp phát/kết nối (`ONLINE` / `OFFLINE`) | `"ONLINE"` |
| `pushsafer_device_id` | string | Mã nhận PushSafer gắn riêng cho thiết bị (tùy chọn) | `"56789"` |
| `last_seen_ms` | number | Mốc nhận bản tin telemetry gần nhất (Unix ms) | `1797335819090` |
| `updated_at_ms` | number | Mốc cập nhật shadow/cấp phát gần nhất (Unix ms) | `1797335819090` |
| `wifi.rssi` | number | Cường độ sóng Wi-Fi của ESP32 (dBm) | `-55` |
| `wifi.ip` | string | Địa chỉ IP nội bộ của ESP32 | `"192.168.1.108"` |
| `sensors.dht_valid` | boolean | Cảm biến DHT11 có đọc hợp lệ không | `true` |
| `sensors.temperature_c` | number \| null | Nhiệt độ hiện tại (°C), `null` nếu DHT11 lỗi | `31.5` |
| `sensors.humidity_pct` | number \| null | Độ ẩm hiện tại (%), `null` nếu DHT11 lỗi | `64` |
| `sensors.wet_percent` | number | Mức ướt cảm biến mưa (0–100%) | `5` |
| `sensors.light_percent` | number | Cường độ ánh sáng LDR (0–100%) | `82` |
| `sensors.is_dark` | boolean | Trạng thái trời tối (`true`) / trời sáng (`false`) | `false` |
| `actuators.control_mode` | string | Chế độ điều khiển sào (`AUTO` / `MANUAL`) | `"AUTO"` |
| `actuators.rod_state` | string | Vị trí sào phơi (`EXTENDED` / `RETRACTED`) | `"EXTENDED"` |
| `actuators.fan_state` | string | Trạng thái quạt sấy (`ON` / `OFF`) | `"OFF"` |
| `actuators.light_mode` | string | Chế độ điều khiển đèn (`AUTO` / `MANUAL`) | `"AUTO"` |
| `actuators.light_state` | string | Trạng thái đèn mái hiên (`ON` / `OFF`) | `"OFF"` |
| `drying.batch_id` | string \| null | Mã mẻ đồ đang phơi | `"BATCH_001"` |
| `drying.total_drying_sec` | number | Tổng thời gian phơi tích lũy của mẻ hiện tại (giây) | `1200` |

### Ví dụ Document `devices/esp32_01`
```json
{
  "last_seen_ms": 1797335819090,
  "wifi": { "rssi": -55, "ip": "192.168.1.108" },
  "sensors": {
    "dht_valid": true,
    "temperature_c": 31.5,
    "humidity_pct": 64,
    "wet_percent": 5,
    "light_percent": 82,
    "is_dark": false
  },
  "actuators": {
    "control_mode": "AUTO",
    "rod_state": "EXTENDED",
    "fan_state": "OFF",
    "light_mode": "AUTO",
    "light_state": "OFF"
  },
  "drying": {
    "batch_id": "BATCH_001",
    "total_drying_sec": 1200
  }
}
```

---

## 3. Collection `telemetry` — Lịch sử mẫu cảm biến (60s/mẫu)
- **Document ID:** `SMP_{deviceId}_{timestamp_ms}` (ví dụ: `SMP_esp32_01_1797335819090`)
- **Composite Index:** `(device_id ASC, timestamp_ms ASC)`
- **File ghi:** `backend/services/firestoreService.js` (`handleTelemetry`)

| Trường | Kiểu | Ý nghĩa | Ví dụ |
| :--- | :---: | :--- | :--- |
| `device_id` | string | Mã thiết bị phát mẫu đo | `"esp32_01"` |
| `timestamp_ms` | number | Mốc thời gian lấy mẫu (Unix ms) | `1797335819090` |
| `dht_valid` | boolean | Cờ hợp lệ DHT11 (`false` $\rightarrow$ nhiệt/ẩm giữ `null`, không bịa số) | `true` |
| `temperature_c` | number \| null | Nhiệt độ môi trường (°C) | `31.5` |
| `humidity_pct` | number \| null | Độ ẩm không khí (%) | `64` |
| `wet_percent` | number | Mức độ ướt / mưa (0–100%) | `5` |
| `light_percent` | number | Mức độ ánh sáng (0–100%) | `82` |
| `rod_state` | string | Trạng thái sào tại thời điểm đo (`EXTENDED` / `RETRACTED`) | `"EXTENDED"` |
| `control_mode` | string | Chế độ vận hành (`AUTO` / `MANUAL`) | `"AUTO"` |
| `total_drying_sec` | number | Tổng giây phơi cộng dồn tại thời điểm đo | `1200` |

### Ví dụ Document `telemetry/SMP_esp32_01_1797335819090`
```json
{
  "device_id": "esp32_01",
  "timestamp_ms": 1797335819090,
  "dht_valid": true,
  "temperature_c": 31.5,
  "humidity_pct": 64,
  "wet_percent": 5,
  "light_percent": 82,
  "rod_state": "EXTENDED",
  "control_mode": "AUTO",
  "total_drying_sec": 1200
}
```

---

## 4. Collection `drying_sessions` — Nhật ký phiên phơi & mẻ đồ
- **Document ID:** `{batchId}_S{nnn}` (ví dụ: `BATCH_001_S001`)
- **Composite Index:** `(device_id ASC, updated_at_ms DESC)`
- **File ghi:** `backend/services/firestoreService.js` (`handleSessionPacket`)

| Trường | Kiểu | Ý nghĩa | Ví dụ |
| :--- | :---: | :--- | :--- |
| `device_id` | string | Mã thiết bị | `"esp32_01"` |
| `batch_id` | string | Mã mẻ đồ (1 mẻ có thể gồm nhiều phiên phơi) | `"BATCH_001"` |
| `session_id` | number | Số thứ tự phiên phơi trong mẻ | `1` |
| `status` | string | Trạng thái phiên (`OPEN` / `CLOSED` / `INTERRUPTED_POWER`) | `"CLOSED"` |
| `start_time_ms` | number | Thời điểm bắt đầu đẩy sào ra phơi (Unix ms) | `1797334619000` |
| `end_time_ms` | number \| null | Thời điểm thu sào kết thúc phiên (`null` nếu đang `OPEN`) | `1797335819000` |
| `duration_sec` | number | Thời lượng phơi của riêng phiên này (giây) | `1200` |
| `batch_total_drying_sec` | number | Tổng thời lượng cộng dồn của cả mẻ tính đến phiên này (giây) | `1200` |
| `trigger_mode` | string | Chế độ kích hoạt đóng phiên (`AUTO` / `MANUAL`) | `"AUTO"` |
| `retract_reason` | string | Mã nguyên nhân thu sào (`RAIN`, `HIGH_HUMIDITY`, `DARKNESS`, `MANUAL_WEB`, `MANUAL_BTN`, `NONE`) | `"RAIN"` |
| `interrupted` | boolean | Phiên có bị gián đoạn bất thường (mất điện/mưa đột ngột) không | `false` |
| `updated_at_ms` | number | Mốc cập nhật bản ghi gần nhất để sắp xếp/truy vấn 24h (Unix ms) | `1797335819090` |

### Ví dụ Document `drying_sessions/BATCH_001_S001`
```json
{
  "device_id": "esp32_01",
  "batch_id": "BATCH_001",
  "session_id": 1,
  "status": "CLOSED",
  "start_time_ms": 1797334619000,
  "end_time_ms": 1797335819000,
  "duration_sec": 1200,
  "batch_total_drying_sec": 1200,
  "trigger_mode": "AUTO",
  "retract_reason": "RAIN",
  "interrupted": false,
  "updated_at_ms": 1797335819090
}
```

---

## 5. Collection `events` — Nhật ký sự kiện cảnh báo
- **Document ID:** `{eventId}` (ví dụ: `EVT_esp32_01_1797335819090`)
- **Composite Index:** `(device_id ASC, timestamp_ms DESC)`
- **File ghi:** `backend/services/firestoreService.js` (`handleAlertEvent`)

| Trường | Kiểu | Ý nghĩa | Ví dụ |
| :--- | :---: | :--- | :--- |
| `device_id` | string | Mã thiết bị phát sinh cảnh báo | `"esp32_01"` |
| `timestamp_ms` | number | Thời điểm xảy ra sự kiện (Unix ms) | `1797335819090` |
| `event_code` | string | Mã loại sự kiện (`AUTO_RAIN_RETRACT`, `MANUAL_RAIN_WARNING`, `HIGH_HUMIDITY_PROLONGED`, `DHT_SENSOR_ERROR`) | `"AUTO_RAIN_RETRACT"` |
| `message_vi` | string | Nội dung mô tả cảnh báo ngắn | `"Phát hiện mưa! Đã tự động thu sào."` |
| `batch_id` | string \| null | Mã mẻ đồ đang phơi lúc xảy ra sự kiện | `"BATCH_001"` |
| `total_drying_sec` | number | Tổng giây đã phơi lúc xảy ra cảnh báo | `1200` |
| `rod_state` | string | Vị trí sào sau khi xử lý sự kiện (`EXTENDED` / `RETRACTED`) | `"RETRACTED"` |
| `notification_status.status` | string | Trạng thái gửi cảnh báo (`SENT` / `SKIPPED` / `NOT_REQUIRED`) | `"SENT"` |
| `notification_status.push_ok` | boolean | Gửi thông báo đẩy PushSafer thành công hay không | `true` |
| `notification_status.email_ok` | boolean | Gửi Email SMTP thành công hay không | `true` |

### Ví dụ Document `events/EVT_esp32_01_1797335819090`
```json
{
  "device_id": "esp32_01",
  "timestamp_ms": 1797335819090,
  "event_code": "AUTO_RAIN_RETRACT",
  "message_vi": "Phát hiện mưa! Đã tự động thu sào.",
  "batch_id": "BATCH_001",
  "total_drying_sec": 1200,
  "rod_state": "RETRACTED",
  "notification_status": {
    "status": "SENT",
    "push_ok": true,
    "email_ok": true
  }
}
```

---

## 6. Composite Indexes (`nodered_data/firestore.indexes.json`)

| Collection | Trường sắp xếp / lọc | Phục vụ truy vấn |
| :--- | :--- | :--- |
| `telemetry` | `device_id` (ASC), `timestamp_ms` (ASC) | Biểu đồ 24h & phát hiện khoảng trống mất mạng |
| `drying_sessions` | `device_id` (ASC), `updated_at_ms` (DESC) | Nhật ký phiên phơi mới nhất trong 24h |
| `events` | `device_id` (ASC), `timestamp_ms` (DESC) | Nhật ký cảnh báo mới nhất trong 24h |

---

## 7. Các trường phái sinh được tính toán lúc đọc (`historyQueryService.js`)

Thay vì lưu dư trong Firestore, tầng đọc tự tính khi trả REST API `GET /api/history/24h`:
- `iso_time`, `start_time_iso`, `end_time_iso`, `created_at_iso` $\leftarrow$ tính từ `*_ms` bằng `new Date(ms).toISOString()`.
- `duration_hms`, `batch_total_hms`, `formatted_time` $\leftarrow$ tính từ `*_sec` bằng `formatDurationHMS()`.
- `wet_label` (`DRY` / `TRANSITION` / `WET` / `HEAVY_WET`) $\leftarrow$ suy ra từ `wet_percent`.
- `retract_reason_vi`, `title_vi` $\leftarrow$ ánh xạ từ mã code `retract_reason`, `event_code`.
- `sample_id`, `doc_id`, `event_id` $\leftarrow$ lấy trực tiếp từ Firestore Document ID (`doc.id`).
