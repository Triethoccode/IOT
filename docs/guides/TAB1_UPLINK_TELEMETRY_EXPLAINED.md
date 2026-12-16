# Đặc Tả Chi Tiết Tab 1 Node-RED: `1. Uplink & Telemetry`

> **ID Tab:** `tab_uplink_telemetry`  
> **Vai trò:** Tiếp nhận và xử lý toàn bộ dữ liệu đi lên (**Uplink**) từ mạch cứng **ESP32 → MQTT Broker → Node-RED → Web Dashboard (2.5s) / Cloud Firestore (60s & sự kiện phiên) / ThingSpeak (16s)**.  
> **Mã nguồn xử lý:** `backend/tab1_uplink/processTelemetry.js` (Luồng 1) và `backend/tab1_uplink/processSession.js` (Luồng 2), kết nối xuống tầng Database `backend/services/firestoreService.js` (được nạp sẵn vào `global.get("aeroDryTab1")` và `global.get("aeroDryBackend")` tại `nodered_data/settings.js:574-619`).

---

## 1. Ý Nghĩa Tổng Quan Tab 1

Tab 1 gồm **2 luồng xử lý độc lập**, đều kích hoạt tự động theo sự kiện MQTT (không dùng `inject`):

1. **Luồng 1 — `telemetry` (Định kỳ 2.5 giây):**
   - ESP32 gửi liên tục số đo 4 cảm biến (nhiệt độ, độ ẩm, mức ướt/mưa, ánh sáng LDR), Wi-Fi, cơ cấu chấp hành và bộ đếm phơi mỗi **2.5 giây**.
   - Node-RED xử lý và đẩy ngay ra **Web Dashboard mỗi 2.5 giây** (RAM Shadow + WebSocket), đồng thời lọc ghi **Cloud Firestore `telemetry` mỗi 60 giây/mẫu** (+ đồng bộ `devices` theo dirty-check / heartbeat 5 phút) và đẩy **ThingSpeak Cloud mỗi ≥ 16 giây/lần**.
2. **Luồng 2 — `session` (Theo sự kiện đóng/mở phiên):**
   - ESP32 gửi khi mở phiên phơi, thu sào đóng phiên, reset mẻ mới, phục hồi sau mất điện hoặc xả hàng đợi Offline Queue.
   - Node-RED xử lý và ghi duy nhất vào collection **`drying_sessions`** trên Cloud Firestore.

```text
[ESP32 Firmware - firmware/mqtt_contract.h]
   ├── (Mỗi 2.5s, QoS 0) aerodry/g21/esp32_01/telemetry
   │       └──► mqtt_in_telemetry ──► fn_process_telemetry (processTelemetry.js)
   │                                     ├── RAM Shadow (2.5s, persist: false)    ──► ControlGateway
   │                                     ├── Cloud Firestore (60s + dirty-check)  ──► firestoreService.handleTelemetry()
   │                                     │                                             └──► Cloud: telemetry, devices
   │                                     ├── ThingSpeak Cloud (>= 16s)            ──► thingspeakService.pushTelemetry()
   │                                     ├── Port 0..11 ──► 12 widget Node-RED Dashboard cơ bản (Fallback UI)
   │                                     └── Port 12    ──► debug_firestore_record + link_out_telemetry_to_ui
   │                                                                                  └──► Tab 2 (ui_stitch_webapp /ui)
   │
   └── (Theo sự kiện, QoS 0) aerodry/g21/esp32_01/session
           └──► mqtt_in_session   ──► fn_process_session (processSession.js)
                                         ├── RAM cache (flow.firestore_drying_sessions, chống trùng doc_id)
                                         ├── Cloud Firestore (drying_sessions)    ──► firestoreService.handleSessionPacket()
                                         └── Port 0 ──► debug_session_record
```

---

## 2. Chi Tiết Luồng 1: `telemetry`

### 2.1. Đầu vào (Input) — Node `MQTT In: Telemetry (2.5s)` (`mqtt_in_telemetry`)

- **Loại node:** `mqtt in` (group `grp_uplink_telemetry`, Tab `tab_uplink_telemetry`).
- **Cấu hình chi tiết:**
  - **MQTT Broker kế thừa (`mqtt_broker_hivemq`):**
    - **Server / Host:** `${AERODRY_MQTT_HOST}` — mặc định **`broker.hivemq.com`** *(khai báo fallback tại `nodered_data/settings.js:46`)*.
    - **Port:** `${AERODRY_MQTT_PORT}` — mặc định **`1883`** *(MQTT TCP không TLS, `usetls: false`)*.
    - **Protocol:** MQTT v3.1.1 (`protocolVersion: "4"`), `cleansession: true`, `autoConnect: true`.
    - **Keep Alive = `15` giây:** Là cơ chế **kiểm tra "còn sống"** của kết nối TCP giữa Node-RED và Broker. Nếu trong 15 giây không có gói dữ liệu nào đi qua, Node-RED tự gửi gói `PINGREQ` và chờ Broker trả `PINGRESP`. Nếu quá **1.5 × 15s = 22.5 giây** không có phản hồi, kết nối bị coi là đứt để Node-RED ngắt và tự reconnect ngay (đồng thời báo mất broker sang Tab 2). Đặt 15s (thay vì mặc định 60s) giúp phát hiện rớt mạng nhanh hơn.
  - **Topic đăng ký (Subscribe):** **`aerodry/g21/esp32_01/telemetry`** *(cấu trúc `aerodry/g21/{device_id}/telemetry`)*.
  - **QoS:** **`0`** *(At most once — gửi tối đa 1 lần, không chờ PUBACK)*. Chọn QoS 0 vì nhẹ, nhanh, tối ưu cho dữ liệu cảm biến gửi liên tục mỗi **2.5 giây** — lỡ rớt 1 gói thì 2.5 giây sau đã có gói mới thay thế.
  - **Datatype (Output):** `auto-detect` — Node-RED nhận chuỗi UTF-8 JSON từ ESP32, đặt vào `msg.payload` (dạng `string` hoặc `object`) rồi chuyển thẳng cho `fn_process_telemetry`.
- **Công dụng:** Nhận bản tin JSON cảm biến từ ESP32 mỗi 2.5 giây và kích hoạt hàm `processTelemetry`.

#### Cấu trúc JSON ESP32 gửi lên (`firmware/mqtt_contract.h:82-164`)
```json
{
  "schema_ver": "1.0",
  "group_id": "G21_24C11",
  "device_id": "esp32_01",
  "is_simulation": false,
  "timestamp": 1796803995,
  "time_synced": true,
  "uptime_sec": 3600,

  "dht_valid": true,
  "temp": 31.5,
  "hum": 64.0,
  "rain_pct": 5,
  "weather_type": "NANG_RAO",
  "ldr_raw": 867,
  "drying_sec": 1200,
  "drying_min": 20,
  "drying_time_str": "00:20:00",
  "is_drying": true,
  "fan": false,
  "light": false,
  "light_mode": "AUTO",
  "mode": "AUTO",
  "rssi": -53,
  "ip": "192.168.1.146",
  "rack_state": 1,

  "wifi": { "rssi": -53, "ip": "192.168.1.146" },
  "sensors": {
    "dht_valid": true,
    "temperature_c": 31.5,
    "humidity_pct": 64.0,
    "rain_adc": 120,
    "wet_percent": 5,
    "wet_label": "DRY",
    "wet_text_vi": "Khô",
    "ldr_adc": 867,
    "light_percent": 82,
    "is_dark": false
  },
  "actuators": {
    "control_mode": "AUTO",
    "rod_state": "EXTENDED",
    "servo_target_deg": 90,
    "fan_state": "OFF",
    "light_mode": "AUTO",
    "light_state": "OFF"
  },
  "drying": {
    "batch_id": "BATCH_1796803937_14",
    "session_id": 2,
    "is_session_open": true,
    "session_start_epoch": 1796802795,
    "last_retract_epoch": 1796802000,
    "current_session_sec": 600,
    "accumulated_sec": 600,
    "total_drying_sec": 1200,
    "formatted_time": "00:20:00",
    "dry_confirm_elapsed_sec": 0,
    "dry_confirm_target_sec": 180,
    "demo_fast_dry": false
  }
}
```
> **Khi DHT11 đọc lỗi:** `dht_valid = false`, `temp`, `hum`, `sensors.temperature_c`, `sensors.humidity_pct` là `null` (không gán `0` giả).

---

### 2.2. Xử lý trung tâm — Node `Xử lý Telemetry` (`fn_process_telemetry`)

- **Loại node:** `function` (`outputs: 13`).
- **Mã trong Node-RED (`nodered_data/flows.json`):**
  ```js
  return global.get("aeroDryTab1").processTelemetry(msg, flow, global, node);
  ```
- **File xử lý:** **`backend/tab1_uplink/processTelemetry.js`** — hàm `processTelemetry(msg, flow, global, node, nowMs = Date.now())`.

#### 9 bước xử lý chi tiết theo từng dòng code

| Bước | Vị trí code | Hàm / Tác vụ được gọi | Chức năng & logic xử lý |
| :---: | :--- | :--- | :--- |
| **1** | `processTelemetry.js:15-20` | `JSON.parse(msg.payload)` | Parse an toàn nếu `msg.payload` là chuỗi JSON; lỗi cú pháp → `return null` để không treo Node-RED. |
| **2** | `processTelemetry.js:22-23` | `IGNORE_SIMULATION_AT_REAL_INPUT` | Nếu thiếu `device_id` hoặc `data.is_simulation === true` → `return null` ngay lập tức (cách ly tuyệt đối Simulation Mode). |
| **3** | `processTelemetry.js:25-29` | `gw.updateShadow(data.device_id, data, nowMs, { persist: false })`<br>*(`backend/tab2_control/controlGateway.js:107-185`)* | Cập nhật **RAM Shadow** mỗi 2.5s (đủ nhiệt độ, độ ẩm, mưa, `light_percent`, `is_dark`, chấp hành, bộ đếm) để F5/đăng nhập khôi phục ngay. Cờ **`persist: false`** chặn không cho ghi spam Firestore mỗi 2.5s. |
| **4** | `processTelemetry.js:31-41` | Tính `dhtValid` & bảng `rackStatusMap`, `weatherMap` | Kiểm tra hợp lệ DHT11; chuẩn bị bảng ánh xạ tiếng Việt cho vị trí sào (`0°` / `90°`) và 5 kịch bản thời tiết. |
| **5** | `processTelemetry.js:43-75` | Theo dõi `prev_rack_state` trong `flow` context | • `0 → 1`: lưu `extend_timestamp`, `current_session_start_ms`, `current_session_id`, `current_batch_id` (và `global.aerodry_extend_timestamp`).<br>• `1 → 0`: lưu `retract_timestamp` *(không ghi `drying_sessions` ở đây để tránh trùng với Luồng 2)*.<br>• Lưu `prev_rack_state = data.rack_state`. |
| **6A** | `processTelemetry.js:77-108` | **Bộ lọc 60s** → `backend.firestoreService.handleTelemetry(data, nowMs)` | Khi `nowMs - lastSavedMs >= 60000 \|\| lastSavedMs === 0`: lưu mẫu rút gọn vào cache RAM 24h `flow.firestore_sensor_samples` (tối đa 1.440 mẫu) và gọi tầng ghi **Cloud Firestore** *(chi tiết ở Mục 2.3 bên dưới)*. |
| **6B** | `processTelemetry.js:110-116` | `backend.thingspeakService.pushTelemetry(data, nowMs)`<br>*(`backend/services/thingspeakService.js:116-199`)* | Chạy bất đồng bộ: tự kiểm tra rate-limit **≥ 16 giây** rồi đẩy 5 fields (nhiệt độ, độ ẩm, mức ướt, ánh sáng, thời gian phơi phút) + `status` lên ThingSpeak Cloud. |
| **7** | `processTelemetry.js:119-151` | Đóng gói `formattedPayload` | Tổng hợp 31 trường chuẩn hóa gửi sang Web UI `/ui` (khi `!dhtValid` giữ `temperature: null`, `humidity: null` và đổi nhãn cảnh báo lỗi DHT11). |
| **8** | `processTelemetry.js:153-165` | Tính `dryerAdvice` | Tạo khuyến nghị sấy: ưu tiên cảnh báo lỗi DHT11 → báo quạt đang bật → nếu sào thu vào mái hiên mà `drying_minutes < 120` và `humidity >= 75%` thì nhắc bật quạt sấy. |
| **9** | `processTelemetry.js:167-181` | `return [ out0, ..., out12 ]` | Trả về mảng 13 phần tử ứng với 13 cổng ra (`Port 0` → `Port 12`). |

---

### 2.3. Cơ chế Ghi Dữ Liệu Lên Cloud Firestore Trong Luồng 1

> **Lưu ý quan trọng:** Trên sơ đồ Node-RED **không có node Firestore riêng**; node màu xanh `debug_firestore_record` ở Port 12 chỉ là node **`debug`** để xem log. Toàn bộ thao tác ghi Cloud chạy ngầm bằng **Firebase Admin SDK** ngay trong lời gọi hàm ở Bước 6A:

1. **Điểm kích hoạt — `backend/tab1_uplink/processTelemetry.js:78-108`:**
   - Giữ mốc `last_sample_saved_ms` trong `flow`. Trong 57.5 giây đầu (23 gói 2.5s), nhánh này **không chạy** → không tốn lượt ghi Firestore.
   - Đủ 60 giây (`nowMs - lastSavedMs >= 60000`) → gọi `backend.firestoreService.handleTelemetry(data, nowMs)` (dòng **105**).
2. **Lọc trường tối giản (Whitelist) & kiểm soát quota — `backend/services/firestoreService.js:89-221` (`handleTelemetry`):**
   - Chặn `is_simulation === true` (dòng **94**) và kiểm tra lại chu kỳ 60s `sampleSaveIntervalMs` (dòng **149-157**).
   - **Không đổ nguyên JSON thô của ESP32 vào DB** mà chỉ nhặt đúng các trường chuẩn:
     - **Collection `telemetry`** (dòng **163-175**): tạo `sampleDoc` đúng **9 trường** (`device_id`, `timestamp_ms`, `dht_valid`, `temperature_c`, `humidity_pct`, `wet_percent`, `light_percent`, `rod_state`, `expire_at = timestamp + 30 ngày TTL`) rồi gọi `this._saveDoc('telemetry', sampleId, sampleDoc, false)` (dòng **174**).
     - **Collection `devices`** (dòng **129-147, 178-206**): tạo `deviceDoc` chỉ gồm `wifi`, `actuators`, `drying` (`batch_id`, `total_drying_sec`), `last_seen_ms`, `updated_at_ms` (**bỏ `sensors`**). Áp dụng **dirty-check + heartbeat 5 phút**: chỉ ghi lên Cloud (`this._saveDoc('devices', deviceId, deviceDoc, true)` ở dòng **204**) khi trạng thái chấp hành/mẻ/IP thay đổi, RSSI lệch ≥ 10 dBm, hoặc đã quá 5 phút.
   - **Tự dọn mẫu cũ ở nền** (dòng **210-217**): tối đa 1 lần mỗi 6 giờ gọi `cleanupExpiredTelemetry(nowMs)` (`L334-369`) xóa các mẫu `telemetry` quá 30 ngày.
3. **Lệnh ghi vật lý lên Google Cloud — `backend/services/firestoreService.js:371-417` (`_saveDoc`):**
   - Cập nhật `this.memoryStore` (RAM dự phòng).
   - Gọi `this.initFirebase()` (`L31-65`) nạp khóa dịch vụ `nodered_data/firebase_key.json` qua `firebase-admin`.
   - Thực thi lệnh ghi thật lên Cloud Firestore (`aerodry-iot`) tại dòng **412**:
     ```js
     await this.db.collection(collectionName).doc(docId).set(data, { merge });
     ```

---

### 2.4. Chi tiết 13 Đầu ra (Outputs) của `fn_process_telemetry`

> **Bản chất của Port 0–11 vs Port 12:**
> - **Port 0 → Port 11** cung cấp giá trị đơn lẻ (số/chuỗi) cho **12 widget mặc định của `node-red-dashboard`** (vì các node `ui_gauge`, `ui_text`, `ui_chart` chuẩn chỉ đọc giá trị đơn, không tự parse JSON object). Đây là **giao diện Dashboard cơ bản / Fallback UI** — bình thường bị `ui_stitch_webapp` (`position: fixed; z-index: 999999`) che phía trên; nếu tắt `ui_stitch_webapp` để kiểm thử thuần Node-RED Dashboard thì 12 widget này lập tức hiện ra hoạt động bình thường.
> - **Port 12** là **cổng chính** đẩy trọn gói 1 JSON `formattedPayload` sang **Custom Web App (`/ui`)** ở Tab 2 để cập nhật đồng bộ toàn bộ giao diện hiện đại mỗi 2.5 giây.

#### Port 0 — `Cường độ sóng WiFi RSSI` (`ui_gauge_rssi`)
- **Code:** `processTelemetry.js:168` → `{ payload: formattedPayload.wifi_rssi }`
- **Cấu hình:** `ui_gauge` · dải `-100` → `-30` · đơn vị `dBm` · nhóm `ui_group_col1_device`.
- **Công dụng:** Hiển thị chất lượng sóng Wi-Fi ESP32 (`-53 dBm` mạnh, `< -80 dBm` yếu) phục vụ chẩn đoán kết nối.

#### Port 1 — `Địa chỉ IP ESP32` (`ui_text_ip`)
- **Code:** `processTelemetry.js:169` → `{ payload: formattedPayload.device_ip }`
- **Cấu hình:** `ui_text` · nhãn `🌐 Địa chỉ IP của ESP32:` · nhóm `ui_group_col1_device`.
- **Công dụng:** Hiển thị IP mạng LAN mà router cấp cho ESP32 (ví dụ `192.168.1.146`).

#### Port 2 — `Trạng thái kết nối` (`ui_text_online`) — *Cố ý trả `null`*
- **Code:** `processTelemetry.js:170` → `null`
- **Cấu hình:** `ui_text` · nhãn `📡 Trạng thái thiết bị:` · nhận dữ liệu thực từ `link_in_conn_online` (Tab 2).
- **Công dụng & lý do trả `null`:** Trạng thái ONLINE/OFFLINE được quyết định bởi **Heartbeat + MQTT LWT** ở Tab 2 (`ControlGateway.heartbeat`) chứ không suy đoán từ telemetry, nên Port 2 trả `null` để không ghi đè sai.

#### Port 3 — `Đồng hồ Nhiệt độ` (`ui_gauge_temp`) & `Biểu đồ Nhiệt độ & Độ ẩm 24h` (`ui_chart_temp_hum`)
- **Code:** `processTelemetry.js:171` → `dhtValid ? { payload: formattedPayload.temperature, topic: 'Nhiệt độ (°C)' } : null`
- **Cấu hình (nối song song 2 node):** `ui_gauge` (`0`–`50 °C`) + `ui_chart` (`line`, giữ cửa sổ `24h`).
- **Công dụng:** Hiển thị nhiệt độ tức thời và vẽ đường nhiệt độ 24h (nhờ `topic: 'Nhiệt độ (°C)'` để tách chuỗi). Trả `null` khi DHT11 lỗi để không vẽ số giả `0°C`.

#### Port 4 — `Đồng hồ Độ ẩm` (`ui_gauge_hum`) & `Biểu đồ Nhiệt độ & Độ ẩm 24h` (`ui_chart_temp_hum`)
- **Code:** `processTelemetry.js:172` → `dhtValid ? { payload: formattedPayload.humidity, topic: 'Độ ẩm (%)' } : null`
- **Cấu hình (nối song song 2 node):** `ui_gauge` (`0`–`100%`) + `ui_chart` (đường thứ 2 nhờ `topic: 'Độ ẩm (%)'`).
- **Công dụng:** Hiển thị độ ẩm tức thời và đối chiếu song song nhiệt/ẩm 24h; trả `null` khi DHT11 lỗi.

#### Port 5 — `Đồng hồ Mức độ mưa` (`ui_gauge_rain`)
- **Code:** `processTelemetry.js:173` → `{ payload: formattedPayload.rain_percent }`
- **Cấu hình:** `ui_gauge` · dải `0`–`100%` · nhóm `ui_group_col2_sensor`.
- **Công dụng:** Hiển thị mức ướt đầu dò mưa realtime (`<15%` khô, `15–29%` chuyển tiếp, `≥30%` mưa thu sào, `≥50%` ướt nhiều).

#### Port 6 — `Nhãn trạng thái thời tiết` (`ui_text_weather`)
- **Code:** `processTelemetry.js:174` → `{ payload: formattedPayload.weather_label }`
- **Cấu hình:** `ui_text` · nhãn `🌤️ Kịch bản thời tiết:` · nhóm `ui_group_col2_sensor`.
- **Công dụng:** Hiển thị trạng thái thời tiết tiếng Việt ánh xạ từ `weatherMap` (hoặc cảnh báo lỗi DHT11).

#### Port 7 — `Vị trí sào phơi` (`ui_text_rack_status`)
- **Code:** `processTelemetry.js:175` → `{ payload: formattedPayload.rack_status_text }`
- **Cấu hình:** `ui_text` · nhãn `👕 Vị trí sào hiện tại:` · nhóm `ui_group_col2_sensor`.
- **Công dụng:** Hiển thị trạng thái góc servo: `ĐÃ THU VÀO MÁI HIÊN (0 độ)` hoặc `ĐANG PHƠI NGOÀI TRỜI (90 độ)`.

#### Port 8 — `Thời điểm đẩy sào (Extended At)` (`ui_text_extended_at`)
- **Code:** `processTelemetry.js:176` → `{ payload: formattedPayload.extended_at }`
- **Cấu hình:** `ui_text` · nhãn `🕘 Giờ mở sào:` · nhóm `ui_group_col2_sensor`.
- **Công dụng:** Hiển thị mốc giờ gần nhất sào chuyển `0 → 1` (lưu trong `flow.extend_timestamp`).

#### Port 9 — `Thời điểm thu sào (Retracted At)` (`ui_text_retracted_at`)
- **Code:** `processTelemetry.js:177` → `{ payload: formattedPayload.retracted_at }`
- **Cấu hình:** `ui_text` · nhãn `🕒 Giờ thu sào:` · nhóm `ui_group_col2_sensor`.
- **Công dụng:** Hiển thị mốc giờ gần nhất sào chuyển `1 → 0` (lưu trong `flow.retract_timestamp`).

#### Port 10 — `Tổng thời gian đã phơi thực tế` (`ui_text_drying_total`)
- **Code:** `processTelemetry.js:178` → `{ payload: formattedPayload.drying_time_formatted }`
- **Cấu hình:** `ui_text` · nhãn `⏱️ Tổng thời gian đã phơi:` · định dạng `HH:MM:SS` · nhóm `ui_group_col2_sensor`.
- **Công dụng:** Hiển thị tổng thời gian phơi tích lũy của mẻ đồ hiện tại từ `drying_tracker.h` trên ESP32.

#### Port 11 — `Gợi ý sấy thông minh` (`ui_text_dryer_advice`)
- **Code:** `processTelemetry.js:179` → `{ payload: dryerAdvice }`
- **Cấu hình:** `ui_text` · nhãn `💡 Khuyến nghị sấy đối lưu:` · nhóm `ui_group_col3_actuator`.
- **Công dụng:** Hiển thị khuyến nghị bật/tắt quạt sấy theo độ ẩm và thời lượng đã phơi.

#### Port 12 *(Cổng chính)* — `Bản ghi lưu Cloud Firestore` (`debug_firestore_record`) & `→ Web UI (Telemetry)` (`link_out_telemetry_to_ui`)
- **Code:** `processTelemetry.js:180` → `{ payload: formattedPayload }`
- **Cấu hình (nối song song 2 nhánh):**
  1. **`debug_firestore_record` (`debug`):** Chỉ in `formattedPayload` (kèm cờ `firestore_saved_60s`) ra thanh Debug để kiểm tra — không thực hiện ghi DB.
  2. **`link_out_telemetry_to_ui` (`link out`) → `link_in_ui_from_telemetry` (`link in`, Tab 2) → `ui_stitch_webapp` (`ui_template`):** Truyền trọn gói JSON mỗi **2.5 giây** qua WebSocket sang `frontend/components/control.js` để cập nhật toàn bộ Web Dashboard `/ui` (gồm cả `light_percent`, `is_dark`, `batch_id`, `session_id`, quạt, đèn, sào).

---

## 3. Chi Tiết Luồng 2: `session` (Phiên phơi & Mẻ đồ)

### 3.1. Đầu vào (Input) — Node `MQTT In: Phiên phơi (Session)` (`mqtt_in_session`)

- **Loại node:** `mqtt in` (group `grp_uplink_session`, Tab `tab_uplink_telemetry`).
- **Cấu hình chi tiết:**
  - **MQTT Broker kế thừa:** Dùng chung `mqtt_broker_hivemq` (`broker.hivemq.com:1883`, MQTT v3.1.1, Keep Alive `15` giây, `cleansession: true`).
  - **Topic đăng ký (Subscribe):** **`aerodry/g21/esp32_01/session`** *(cấu trúc `aerodry/g21/{device_id}/session`)*.
  - **QoS:** **`0`** · **Datatype:** `auto-detect` (đưa chuỗi JSON vào `msg.payload` rồi truyền thẳng sang `fn_process_session`).
- **Điều kiện kích hoạt (Event-driven, không chạy theo chu kỳ cố định):**
  Module `drying_tracker.h` trên ESP32 tự động publish bản tin vào topic này tại 4 thời điểm:
  1. Đẩy sào ra mở phiên mới (`event_type: "SESSION_OPENED"`).
  2. Thu sào vào kết thúc phiên (`event_type: "SESSION_CLOSED"`).
  3. Người dùng bấm Reset bộ đếm tạo mẻ mới (`event_type: "BATCH_RESET"`).
  4. ESP32 khởi động lại sau khi mất điện lúc đang phơi (`event_type: "SESSION_INTERRUPTED_POWER"`, `interrupted: true`) hoặc xả hàng đợi **Offline Queue** trong RAM khi có Wi-Fi lại.

#### Cấu trúc JSON ESP32 gửi lên (`firmware/mqtt_contract.h:225-281`)
```json
{
  "schema_ver": "1.0",
  "group_id": "G21_24C11",
  "device_id": "esp32_01",
  "is_simulation": false,
  "event_type": "SESSION_CLOSED",
  "batch_id": "BATCH_1796203901_2",
  "session_id": 2,
  "start_epoch": 1796206985,
  "end_epoch": 1796207186,
  "time_synced": true,
  "session_duration_sec": 201,
  "batch_total_drying_sec": 1739,
  "formatted_batch_total": "00:28:59",
  "trigger_mode": "AUTO",
  "reason": "RAIN",
  "reason_vi": "Thu sào tự động do phát hiện mưa",
  "interrupted": false,
  "sensors_snapshot": {
    "dht_valid": true,
    "temperature_c": 29.5,
    "humidity_pct": 82.0,
    "wet_percent": 42,
    "is_dark": false
  }
}
```

---

### 3.2. Xử lý trung tâm — Node `Ghi nhận Phiên phơi & Mẻ đồ (Firestore)` (`fn_process_session`)

- **Loại node:** `function` (`outputs: 1`).
- **Mã trong Node-RED (`nodered_data/flows.json`):**
  ```js
  return global.get("aeroDryTab1").processSession(msg, flow, global, node);
  ```
- **File xử lý:** **`backend/tab1_uplink/processSession.js`** — hàm `processSession(msg, flow, global, node)`.

#### 6 bước xử lý chi tiết theo từng dòng code

| Bước | Vị trí code | Hàm / Tác vụ được gọi | Chức năng & logic xử lý |
| :---: | :--- | :--- | :--- |
| **1** | `processSession.js:7-12` | `JSON.parse(msg.payload)` | Parse an toàn chuỗi JSON sang object `data`; JSON lỗi → `return null`. |
| **2** | `processSession.js:14` | Kiểm tra `device_id` | `if (!data \|\| !data.device_id) return null;` — loại bỏ gói rỗng/sai định dạng (hỗ trợ đa thiết bị, không khóa cứng 1 ID). |
| **3** | `processSession.js:16-20` | Cách ly Simulation Mode | Lấy `nowMs = Date.now()`, `isSim = Boolean(data.is_simulation)`. Nếu `isSim === true` thì **bỏ qua hoàn toàn** bước lưu RAM và bước ghi Cloud Firestore. |
| **4** | `processSession.js:21-48` | Chuẩn hóa mốc thời gian & chống trùng `doc_id` trong `flow` | • Nếu ESP32 đã đồng bộ NTP (`start_epoch > 1700000000`): dùng `start_epoch * 1000` và `end_epoch * 1000`; ngược lại suy ra `startMs = nowMs - durSec * 1000`.<br>• Tạo khóa duy nhất `docId = {batch_id}_S{nnn}` (ví dụ `BATCH_1796203901_2_S002`).<br>• Cập nhật vào mảng `flow.firestore_drying_sessions` (nếu trùng `docId` thì ghi đè thay vì chèn lặp, giữ tối đa 100 phiên gần nhất làm RAM cache dự phòng). |
| **5** | `processSession.js:50-58` | `backend.firestoreService.handleSessionPacket(data, nowMs)` | Gọi tầng dịch vụ ghi phiên phơi lên **Cloud Firestore** *(chi tiết ở Mục 3.3 bên dưới)*. Bọc `try/catch` kèm `node.warn` nếu có lỗi. |
| **6** | `processSession.js:61-67` | Trả về `msg` xác nhận | Gán `msg.payload = { event: "SESSION_RECORDED", session_id, batch_id, is_simulation }` và xuất ra Port 0. |

---

### 3.3. Cơ chế Ghi Dữ Liệu Lên Cloud Firestore Trong Luồng 2

Tương tự Luồng 1, việc ghi Database nằm **ngay bên trong lời gọi `handleSessionPacket`** (không dùng node Firestore ngoài):

1. **Điểm kích hoạt — `backend/tab1_uplink/processSession.js:51-58`:**
   - Gọi `backend.firestoreService.handleSessionPacket(data, nowMs)` (dòng **54**).
2. **Lọc trường tối giản (Whitelist) — `backend/services/firestoreService.js:228-283` (`handleSessionPacket`):**
   - Chặn `is_simulation === true` (dòng **232-234**).
   - Chuẩn hóa `startMs`, `endMs` từ `start_epoch`/`end_epoch` (dòng **241-244**).
   - Cập nhật tổng hợp mẻ `batchDoc` vào RAM `memoryStore.batches` (dòng **247-258**) — khi đi qua `_saveDoc('batches', ...)` ở dòng **405**, hệ thống **chặn không ghi collection `batches` lên Cloud** để tránh dư thừa.
   - Với các sự kiện `SESSION_OPENED`, `SESSION_CLOSED`, `SESSION_INTERRUPTED_POWER` (dòng **261-280**): tạo khóa `docId = ${batchId}_S${String(sessionIdNum).padStart(3, '0')}` và **chỉ nhặt đúng 12 trường gốc** vào `sessionDoc` (`device_id`, `batch_id`, `session_id`, `status`, `start_time_ms`, `end_time_ms`, `duration_sec`, `batch_total_drying_sec`, `trigger_mode`, `retract_reason`, `interrupted`, `updated_at_ms` — tự động bỏ `sensors_snapshot`, `reason_vi`, `formatted_batch_total`, `group_id`…), rồi gọi `this._saveDoc('drying_sessions', docId, sessionDoc, true)` (dòng **278**).
3. **Lệnh ghi vật lý lên Google Cloud — `backend/services/firestoreService.js:371-417` (`_saveDoc`):**
   - Thực thi `await this.db.collection('drying_sessions').doc(docId).set(sessionDoc, { merge: true })` tại dòng **412** (dùng `merge: true` giúp khi phiên chuyển từ `OPEN` → `CLOSED` cùng `docId` thì cập nhật sạch trên đúng 1 document, không sinh bản ghi trùng).

---

### 3.4. Đầu ra (Output) của `fn_process_session` & Lý do KHÔNG nối dây sang Tab 2

#### Port 0 — `Bản tin Phiên phơi Firestore` (`debug_session_record`)
- **Code:** `processSession.js:61-67` → `{ event: "SESSION_RECORDED", session_id, batch_id, is_simulation }`
- **Loại node & cấu hình:** `debug` · hiển thị `msg.payload` ra cửa sổ Debug sidebar (`tosidebar: true`).
- **Công dụng:** Xác nhận tức thời trên Node-RED Editor mỗi khi 1 gói phiên phơi được tiếp nhận và đẩy xuống Firestore thành công.

#### Tại sao Luồng 2 (`session`) KHÔNG có dây `link out` nối sang Tab 2 (`ui_stitch_webapp`) như Luồng 1?
1. **Thông tin phiên ĐANG CHẠY** (`Phiên #2`, `Mẻ #14`, đồng hồ `00:20:00`) đã nằm sẵn trong gói **Telemetry 2.5s** gửi qua Port 12 của Luồng 1 rồi (`frontend/components/control.js:2138-2140`).
2. **Lịch sử các phiên ĐÃ ĐÓNG 24h** (biểu đồ cột thời lượng, bảng nhật ký, xuất CSV) được Web chủ động lấy qua **REST API `GET /api/history/24h`** ở **Tab 4** (`analyticsApi.js` → `historyQueryService.js` → đọc từ Firestore `drying_sessions`) khi đăng nhập, tự làm mới mỗi 60s hoặc khi bấm làm mới (`frontend/components/control.js:1123, 2163, 2307`).
3. **Lợi ích kiến trúc:** Đảm bảo **1 nguồn sự thật duy nhất (Single Source of Truth)** trên Firestore — dù người dùng F5, tắt trình duyệt lúc sào thu, hay ESP32 gửi bù phiên sau khi rớt mạng, lịch sử 24h vẫn đầy đủ và phân quyền đúng theo từng `device_id`.

---

## 4. Kiến Trúc Tách Luồng Ghi (JS Module) và Luồng Đọc (REST API)

| Chiều dữ liệu | Ai là người khởi phát? | Cơ chế triển khai trong dự án | Lý do kiến trúc |
| :--- | :--- | :--- | :--- |
| **Ghi DB (Write)** *(Tab 1 & Tab 3)* | **Thiết bị ESP32** đẩy bản tin qua **MQTT** (`telemetry`, `session`, `event`) | Viết trực tiếp thành module JS nội bộ (`backend/services/firestoreService.js`) gọi ngay trong Node-RED Function | 1. Dữ liệu từ ESP32 đi vào bằng **MQTT** (nhẹ, tiết kiệm RAM/pin cho vi điều khiển), không phải HTTP.<br>2. Node-RED đã nằm sẵn trên server backend cùng khóa `firebase_key.json`, gọi trực tiếp hàm JS nội bộ **nhanh hơn, không tốn thêm 1 vòng HTTP nội bộ** và dễ tái sử dụng cho cả Node-RED lẫn worker độc lập (`mqttWorker.js`) và bộ unit test (`npm test`).<br>3. **Bảo mật:** Không mở endpoint HTTP ghi tự do ra bên ngoài để tránh người lạ gửi request giả làm rác DB. |
| **Đọc DB (Read)** *(Tab 4)* | **Trình duyệt Web** (`control.js`) của người dùng | Xây **REST API** (`GET /api/history/24h`, `GET /api/admin/overview`…) ở Tab 4 gọi xuống `historyQueryService.js` | 1. Trình duyệt Web giao tiếp truy vấn theo yêu cầu (*request–response*) bằng **HTTP `fetch()`** (`GET ?device_id=...&hours=24`).<br>2. **Bảo mật tuyệt đối khóa Firebase:** Không bao giờ nhúng `firebase_key.json` hay cho trình duyệt đọc thẳng Firestore; mọi truy vấn đi qua API server để kiểm soát giới hạn bản ghi (`limit`), lọc đúng `device_id` và tính sẵn trường phái sinh (`HH:MM:SS`, `wet_label`, phát hiện gap mất mạng > 180s). |
