# MÔ TẢ CHI TIẾT TAB 1 NODE-RED: `1. Uplink & Telemetry`

> **ID Tab:** `tab_uplink_telemetry`  
> **Vai trò:** Đảm nhiệm toàn bộ luồng dữ liệu đi lên (**Uplink**) từ mạch cứng **ESP32 → Node-RED → Web Dashboard / Cloud Firestore / ThingSpeak**.  
> **Cấu trúc:** Gồm **2 Group**, **2 Function Node** hoạt động độc lập (tổng cộng 19 node, **không có node `inject`** — mọi luồng đều kích hoạt tự động theo sự kiện MQTT).

```text
[ESP32 Firmware]
   ├── (Mỗi 2.5s)  aerodry/g21/esp32_01/telemetry ──► mqtt_in_telemetry ──► fn_process_telemetry
   │                                                                           ├── Port 12 ──► Web UI (Tab 2) + Debug
   │                                                                           ├── (60s)   ──► Firestore (telemetry, devices)
   │                                                                           ├── (16s)   ──► ThingSpeak (5 Fields)
   │                                                                           └── Port 0..11 ► Legacy Widgets (Tab 5)
   │
   └── (Sự kiện)   aerodry/g21/esp32_01/session   ──► mqtt_in_session   ──► fn_process_session
                                                                               ├── Lưu RAM (flow context)
                                                                               ├── Lưu Firestore (drying_sessions, batches)
                                                                               └── Port 0 ──► Debug (debug_session_record)
```

---

## 1. LUỒNG 1A: `fn_process_telemetry` — Xử lý Telemetry, Bộ lọc 60s Firestore & ThingSpeak

### 1.1. Node đầu vào & Kích hoạt
- **Node đầu vào:** `mqtt_in_telemetry` (loại `mqtt in` — tên hiển thị: `MQTT In (smartdry/sensor/telemetry)`).
- **Cấu hình chi tiết:**
  - **MQTT Broker (`mqtt_broker_hivemq`):**
    - Host: `${AERODRY_MQTT_HOST}` (mặc định `broker.hivemq.com`)
    - Port: `${AERODRY_MQTT_PORT}` (mặc định `1883`)
    - Keepalive: `15` giây · Clean Session: `true`
  - **Topic đăng ký (Subscribe):** `aerodry/g21/esp32_01/telemetry`
  - **QoS:** `0` *(ưu tiên độ trễ thấp vì bản tin được phát lặp lại mỗi 2.5 giây)*.
  - **Datatype:** `auto-detect` *(tự nhận dạng chuỗi JSON / string)*.
- **Nguyên lý hoạt động:** Node duy trì kết nối TCP tới MQTT Broker theo mô hình **Publish/Subscribe**. Khi có bất kỳ bản tin nào được Publish vào topic `aerodry/g21/esp32_01/telemetry`, Broker lập tức đẩy gói tin về Node-RED → node đưa nội dung vào `msg.payload` và chuyển thẳng sang `fn_process_telemetry`.
- **Cách kích hoạt:**
  - **Tự động (khi chạy mạch thật):** Firmware ESP32 (`esp32_aerodry/esp32_aerodry.ino`) tự đọc cảm biến DHT11, mưa, quang trở LDR và publish JSON lên topic này **mỗi 2.5 giây**.
  - **Thủ công (khi test không có mạch):** Dùng MQTT Explorer hoặc HiveMQ Web Client publish 1 gói JSON có `"device_id": "esp32_01"` và `"is_simulation": false` vào topic `aerodry/g21/esp32_01/telemetry`.

---

### 1.2. Xử lý bên trong `fn_process_telemetry`
Trong Node-RED, node này chỉ chứa 1 dòng gọi hàm bridge đã nạp qua `settings.js`:
```js
return global.get("aeroDryTelemetry")(msg, flow, global, node);
```
Toàn bộ mã xử lý nằm tại `nodered_data/lib/fn1_telemetry/processTelemetry.js`, giải quyết **6 bài toán trọng tâm**:

1. **Lọc gói tin lỗi & Cách ly tuyệt đối dữ liệu Mô phỏng (Mục 3.9):**
   - Parse JSON an toàn (nếu JSON hỏng → trả `null`, không làm treo Node-RED).
   - Nếu thiếu `device_id` hoặc `data.is_simulation === true` → **trả `null` ngay lập tức**, ngăn 100% dữ liệu Simulation Mode lọt vào Firestore, ThingSpeak hoặc lịch sử 24h thật.
2. **Đồng bộ Device Shadow:**
   - Gọi `aeroDryControl.updateShadow(device_id, data, nowMs)` để cập nhật trạng thái thiết bị mới nhất trong RAM (giúp khi người dùng đăng nhập lại hoặc F5 trình duyệt, Dashboard khôi phục đúng trạng thái sào, quạt, đèn và bộ đếm).
3. **Bảo vệ dữ liệu khi cảm biến DHT11 lỗi (Không gán số giả):**
   - Kiểm tra `dht_valid` (hoặc kiểm tra `temp` có hợp lệ không). Nếu DHT11 đọc lỗi → gán `temperature = null`, `humidity = null` và chuyển nhãn thời tiết sang cảnh báo lỗi DHT11 (tuyệt đối không gán `0°C` gây sai lệch biểu đồ).
4. **Ghi nhận mốc giờ Mở/Thu sào & tự chốt phiên dự phòng:**
   - So sánh `data.rack_state` hiện tại với `flow.get("prev_rack_state")`:
     - Khi sào chuyển `0 → 1` *(vừa đẩy ra phơi)*: lưu mốc `extend_timestamp` vào cả `flow` và `global` (`aerodry_extend_timestamp`, để Tab 3 đọc được khi gửi Email cảnh báo), lưu `current_session_start_ms`, cập nhật `current_session_id` và `current_batch_id`.
     - Khi sào chuyển `1 → 0` *(vừa thu vào mái hiên)*: lưu `retract_timestamp`, tính `durSec`, ghi nhận vào `firestore_drying_sessions` trong `flow` và gọi `backend.firestoreService.handleSessionPacket(...)`.
5. **Bộ lọc đa tầng tốc độ ghi Cloud (Độc lập với nhịp 2.5s của Web):**
   - **Web Dashboard (`2.5 giây/lần`):** Đẩy thẳng `formattedPayload` xuống UI để kim đo và trạng thái nhảy mượt theo thời gian thực.
   - **Cloud Firestore (`60 giây/lần` — W18):** Kiểm tra `nowMs - last_sample_saved_ms >= 60000`. Khi đủ 60 giây mới lưu mẫu vào `firestore_sensor_samples` (giữ tối đa 24h = 1.440 mẫu trong `flow`) và gọi `backend.firestoreService.handleTelemetry(data, nowMs)` (`nodered_data/lib/services/firestoreService.js`) để:
     - Cập nhật snapshot hiện hành vào collection `devices/{device_id}`.
     - Ghi mẫu cảm biến định kỳ vào collection `telemetry`.
   - **ThingSpeak Cloud (`>= 16 giây/lần`):** Gọi bất đồng bộ `backend.thingspeakService.pushTelemetry(data, nowMs)` (`nodered_data/lib/services/thingspeakService.js`). Service tự kiểm tra rate-limit `>= 16s` (an toàn trên mức giới hạn 15s của ThingSpeak Free) rồi gửi 5 Field:
     - `field1`: Nhiệt độ (°C)
     - `field2`: Độ ẩm (%)
     - `field3`: Mức mưa (%)
     - `field4`: Ánh sáng (%)
     - `field5`: Thời gian phơi tích lũy (phút)
     - `status`: `<weather_type> | <control_mode> | <rod_state>`
6. **Tạo khuyến nghị sấy thông minh (`dryerAdvice`):**
   - Phân tích tình trạng DHT11, quạt, vị trí sào, thời gian phơi và độ ẩm để đưa ra lời khuyên phù hợp (ví dụ: sào đang trong mái hiên, mới phơi < 120 phút và độ ẩm ≥ 75% → nhắc *"NÊN BẬT QUẠT SẤY"*).

---

### 1.3. Chi tiết 13 Đầu ra (Outputs) của `fn_process_telemetry`

| Cổng (Port) | Dữ liệu xuất ra (`msg.payload`) | Node trung gian trên Tab 1 | Đích nhận thực tế |
| :---: | :--- | :--- | :--- |
| **Port 0** | `wifi_rssi` (dBm) | `link_out_legacy_0` | **Tab 5** → `ui_gauge_rssi` *(Đồng hồ WiFi cũ)* |
| **Port 1** | `device_ip` (IP ESP32) | `link_out_legacy_1` | **Tab 5** → `ui_text_ip` *(Địa chỉ IP cũ)* |
| **Port 2** | `null` *(Online quyết định bởi Heartbeat W17)* | `link_out_legacy_2` | **Tab 5** → `ui_text_online` *(không đẩy từ telemetry)* |
| **Port 3** | `temperature` (°C) *(null nếu DHT lỗi)* | `link_out_legacy_3` | **Tab 5** → `ui_gauge_temp` + `ui_chart_temp_hum` |
| **Port 4** | `humidity` (%) *(null nếu DHT lỗi)* | `link_out_legacy_4` | **Tab 5** → `ui_gauge_hum` + `ui_chart_temp_hum` |
| **Port 5** | `rain_percent` (%) | `link_out_legacy_5` | **Tab 5** → `ui_gauge_rain` |
| **Port 6** | `weather_label` (VD: `☀️ NẮNG RÁO...`) | `link_out_legacy_6` | **Tab 5** → `ui_text_weather` |
| **Port 7** | `rack_status_text` (`0°` / `90°`) | `link_out_legacy_7` | **Tab 5** → `ui_text_rack_status` |
| **Port 8** | `extended_at` (giờ mở sào) | `link_out_legacy_8` | **Tab 5** → `ui_text_extended_at` |
| **Port 9** | `retracted_at` (giờ thu sào) | `link_out_legacy_9` | **Tab 5** → `ui_text_retracted_at` |
| **Port 10** | `drying_time_formatted` (`HH:MM:SS`) | `link_out_legacy_10` | **Tab 5** → `ui_text_drying_total` |
| **Port 11** | `dryerAdvice` (gợi ý sấy) | `link_out_legacy_11` | **Tab 5** → `ui_text_dryer_advice` |
| **Port 12** *(Chính)* | `formattedPayload` *(Object đầy đủ: temp, hum, rain, light, is_dark, dht_valid, batch_id, session_id, drying_seconds, rack/fan/light/mode, firestore_saved_60s...)* | 1. `link_out_telemetry_to_ui`<br>2. `debug_firestore_record` | 1. **Tab 2** → `link_in_ui_from_telemetry` → **`ui_stitch_webapp`** *(Cập nhật toàn bộ Web Dashboard hiện đại `/ui`)*<br>2. **Tab 1** → In log ra thanh Debug Node-RED |

---

## 2. LUỒNG 1B: `fn_process_session` — Ghi nhận Phiên phơi & Mẻ đồ (Session MQTT)

### 2.1. Node đầu vào & Kích hoạt
- **Node đầu vào:** `mqtt_in_session` (loại `mqtt in` — tên hiển thị: `MQTT In: Phiên phơi ESP32 (smartdry/drying/session)`).
- **Cấu hình chi tiết:**
  - **MQTT Broker:** dùng chung `mqtt_broker_hivemq` (`broker.hivemq.com:1883`).
  - **Topic Subscribe:** `aerodry/g21/esp32_01/session`
  - **QoS:** `0` · **Datatype:** `auto-detect`.
- **Nguyên lý & Cách kích hoạt:**
  - Không chạy theo chu kỳ cố định mà **kích hoạt theo sự kiện** mỗi khi module `drying_tracker.h` trên ESP32 chốt xong 1 phiên phơi hoặc mẻ đồ:
    1. Sào thu từ ngoài trời vào mái hiên (`SESSION_CLOSED`).
    2. Người dùng đặt lại bộ đếm / tạo mẻ mới (`BATCH_RESET`).
    3. ESP32 khởi động lại sau khi bị mất điện lúc đang phơi (`interrupted: true`).
    4. ESP32 kết nối lại Wi-Fi và gửi bù các bản tin phiên phơi đã lưu tạm trong **Offline Queue** (RAM) lúc mất mạng.

---

### 2.2. Xử lý bên trong `fn_process_session`
Giải quyết bài toán **không làm mất dữ liệu phiên phơi khi rớt mạng hoặc mất điện** thông qua 4 bước:

1. **Xác thực gói tin & cách ly mô phỏng:**
   - Parse JSON an toàn, kiểm tra đúng `device_id === "esp32_01"`.
   - Nếu `is_simulation === true` → bỏ qua không lưu vào bộ nhớ thật và Firestore.
2. **Chuẩn hóa mốc thời gian phiên phơi:**
   - Nếu ESP32 đã đồng bộ giờ NTP (`start_epoch > 1700000000`): dùng đúng `start_epoch * 1000` và `end_epoch * 1000`.
   - Nếu chưa có NTP: tự suy ra `startMs = nowMs - durSec * 1000`.
3. **Cập nhật bộ nhớ RAM cục bộ (`flow` context):**
   - Tạo bản ghi chuẩn gồm `doc_id` (`BATCH_xxx_S001`), `batch_id`, `session_id`, `start_time`, `end_time`, `duration_sec`, `duration_min`, `retract_reason` (`RAIN`, `HIGH_HUMIDITY`, `MANUAL`...), `retract_reason_vi`, `interrupted`.
   - Chèn vào đầu mảng `flow.get("firestore_drying_sessions")` (giới hạn 100 phiên gần nhất).
4. **Lưu bền vững lên Google Cloud Firestore (W18):**
   - Gọi `backend.firestoreService.handleSessionPacket(data, nowMs)` để ghi vào 2 collection:
     - `drying_sessions`: chi tiết từng đợt phơi (dùng để vẽ **Biểu đồ cột Thời lượng các đợt phơi** trên Web qua API `GET /api/history/24h` ở Tab 4).
     - `batches`: cập nhật tổng thời gian phơi tích lũy của cả mẻ đồ.

---

### 2.3. Đầu ra (Output) của `fn_process_session`
- **Số cổng ra:** `1` cổng duy nhất.
- **Dữ liệu trả ra (`msg.payload`):**
  ```json
  {
    "event": "SESSION_RECORDED",
    "session_id": 1,
    "batch_id": "BATCH_LOCAL_00001",
    "is_simulation": false
  }
  ```
- **Node đích nhận:** `debug_session_record` (`Bản tin Phiên phơi Firestore`, loại `debug`) — hiển thị log xác nhận trong thanh Debug của Node-RED mỗi khi chốt thành công 1 phiên phơi.

---

## 3. Tóm tắt nhanh các Node kích hoạt trên Tab 1

| Node kích hoạt | Loại | Topic MQTT | Nhịp / Điều kiện kích hoạt |
| :--- | :--- | :--- | :--- |
| `mqtt_in_telemetry` | `mqtt in` | `aerodry/g21/esp32_01/telemetry` | Tự động mỗi **2.5 giây** khi ESP32 bật & nối MQTT |
| `mqtt_in_session` | `mqtt in` | `aerodry/g21/esp32_01/session` | Khi ESP32 **thu sào / reset mẻ / phục hồi sau mất điện / xả Offline Queue** |

> **Lưu ý:** Toàn bộ các node `link out` ở Tab 1 (`link_out_telemetry_to_ui`, `link_out_legacy_0..11`) đóng vai trò là **cầu nối vô hình liên Tab**, giúp truyền `msg` sang Tab 2 và Tab 5 mà không làm rối dây nối trên giao diện Node-RED.
