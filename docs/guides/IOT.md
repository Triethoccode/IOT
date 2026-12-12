```
1. Cấu trúc thư mục mới cực kỳ trực quan và ngăn nắp
  Tất cả các file .js giải quyết cho function nào đã được gom vào đúng thư mục mang tên của function đó trong nodered_data/lib:
    nodered_data/lib/
    ├── fn1_telemetry/                  <-- [MỚI] Dành riêng cho Function 1 (Telemetry)
    │   ├── index.js
    │   └── processTelemetry.js         <-- Xử lý telemetry, lọc 60s, advice quạt, định dạng 13 output
    │
    ├── fn2_control_gateway/            <-- [MỚI] Dành riêng cho Function 2 (Control Gateway)
    │   ├── index.js
    │   ├── control-gateway.js          <-- Quản lý FSM, Watchdog sống còn 25s, ACK timeout 5s, Device Shadow
    │   └── route-message.js            <-- Phân luồng định tuyến 4 cổng output của Gateway
    │
    ├── auth/                           <-- Dành riêng cho Xác thực & Quản lý User
    │   ├── index.js
    │   └── auth-service.js             <-- Đăng nhập, băm bcrypt, cấp token, gửi OTP email
    │
    ├── services/                       <-- Các dịch vụ Cloud & Thông báo dùng chung
    │   ├── firestoreService.js         <-- Tương tác cơ sở dữ liệu Cloud Firestore
    │   ├── notificationService.js      <-- Gửi thông báo PushSafer & Email đa thiết bị
    │   ├── historyQueryService.js      <-- Truy vấn dữ liệu lịch sử mẻ phơi 24h
    │   └── config.js                   <-- Cấu hình tham số môi trường
    │
    ├── control-gateway.js (bridge)     <-- Cầu nối tương thích ngược 100% cho các test cũ
    ├── route-message.js   (bridge)
    └── auth-service.js    (bridge)
  ──────
  2. Sự đồng bộ hoàn hảo trên giao diện Node-RED
  Bây giờ cả Function 1 và Function 2 trên giao diện Node-RED đều đồng bộ theo đúng chuẩn kiến trúc phần mềm (Thin Wrapper):

  • Function Node 1 (fn_process_telemetry):
    return global.get("aeroDryTelemetry")(msg, flow, global, node);
  (Toàn bộ mã nguồn chi tiết nằm tại: nodered_data/lib/fn1_telemetry/processTelemetry.js)
  • Function Node 2 (fn_linh_control_gateway):
    return global.get("aeroDryRoute")(global.get("aeroDryControl"), msg);
  (Toàn bộ mã nguồn chi tiết nằm tại: nodered_data/lib/fn2_control_gateway/control-gateway.js &
  nodered_data/lib/fn2_control_gateway/route-message.js)
  ──────
  3. Kết quả kiểm thử & Vận hành

  4. Bộ kiểm thử tự động (Unit Tests):
      • Đã bổ sung thêm bộ test cho Function 1 tại tests/telemetry_processor.test.js.
      • Chạy npm test: 34/34 bài test PASS 100% trong 3.8 giây.
  5. Server Daemon Node-RED:
      • Đã tự động restart và đang chạy mượt mà tại http://127.0.0.1:1880/ (HTTP 200 OK).
    // index
Trong Node.js, khi bạn gọi lệnh require('./thu_muc'), Node.js sẽ tự động tìm và chạy file index.js đầu tiên bên trong thư mục đó.
  Thay vì phải viết dài dòng:

    // Phải chỉ đích danh từng file bên trong phòng:
    const { ControlGateway } = require('./lib/fn2_control_gateway/control-gateway');
    const { routeMessage }   = require('./lib/fn2_control_gateway/route-message');

  Nhờ có index.js:

  File nodered_data/lib/fn2_control_gateway/index.js đứng ở cửa thư mục và gom sẵn 2 món đó lại:

    // Chỉ cần gọi tên thư mục là lấy được cả 2:
    const { ControlGateway, routeMessage } = require('./lib/fn2_control_gateway');
```
# 1. Luồng thu thập dữ liệu từ ESP32  & Bộ đếm tgian:
### MQTT In (smartdry/sensor/telemetry):
- Kế thừa từ 1 node MQTT In được cấu hình sẵn: kết nối vào server HiveMQ: broker.hivemq.com, port: 1883
- Đăng ký  nghe Topic: aerodry/g21/esp32_01/telemetry
- Đọc dữ liệu đo từ ESP32 mỗi 2.5s và đóng gói thành json và gửi qua cho function 1 xử lý. 
## Function 1:
- Nhận json chứa dữ liệu từ MQTT: parse json để lấy dữ liệu và liên tục update dữ liệu lên database mỗi 60s. Trong 60s đó hầu như nhiệt độ không thay đổi gì quá lớn, dữ liệu cũng không thay đổi gì nhiều. Nếu có mưa hay bất kì event đặc biệt nào thì mới cập nhật ngay lập tức.
- Xử lý dữ liệu: dựa vào thông số để xác định status thời tiết hiện tại là gì
- Xử lý thông tin cho phiên phơi: nhận diện trạng thái của sào để ghi nhận phiên phơi. Khi phát hiện sào vừa thu vào hiên, nó tự động tính tổng số giây sào đã ở ngoài trời (durSec), xác định nguyên nhân thu (do mưa RAIN hay do độ ẩm HIGH_HUMIDITY), rồi gọi Firestore lưu vào collection drying_sessions.
- Xử lý các tình huống trên dashboard: đưa ra lời khuyên bật quạt, thông báo các sự kiện.
- Trả về 13 cổng.
```
    return [
        { payload: formattedPayload.wifi_rssi },              // Cổng 1: Đồng hồ sóng Wi-Fi (ui_gauge_rssi)
        { payload: formattedPayload.device_ip },               // Cổng 2: Hiển thị IP (ui_text_ip)
        null,                                                 // Cổng 3: Trạng thái Online
        { payload: formattedPayload.temperature },            // Cổng 4: Đồng hồ Nhiệt độ (ui_gauge_temp)
        { payload: formattedPayload.humidity },               // Cổng 5: Đồng hồ Độ ẩm (ui_gauge_hum)
        { payload: formattedPayload.rain_percent },           // Cổng 6: Thanh cảm biến mưa
        { payload: formattedPayload.weather_label },          // Cổng 7: Nhãn thời tiết (Nắng ráo, Mưa...)
        { payload: formattedPayload.rack_status_text },       // Cổng 8: Trạng thái Sào (Trong hiên/Ngoài trời)
        { payload: formattedPayload.extended_at },            // Cổng 9: Giờ mở sào
        { payload: formattedPayload.retracted_at },           // Cổng 10: Giờ thu sào
        { payload: formattedPayload.drying_time_formatted },   // Cổng 11: Đồng hồ đếm mẻ phơi (00:00:00)
        { payload: dryerAdvice },                             // Cổng 12: Dòng khuyến nghị thông minh
        { payload: formattedPayload }                         // Cổng 13: Toàn bộ gói tin đưa vào Web Dashboard
    ];
```
# 2. Luồng điều khiển servo, quạt sấy & đèn từ web xuống esp32:
## MQTT In: Nhịp tim thiết bị
 Node 1: mqtt_linh_heartbeat (Nhịp tim & Di chúc sống còn)
  • Topic đăng ký: aerodry/g21/esp32_01/heartbeat
  • Nhiệm vụ:
      1. Nhận nhịp tim định kỳ: Cứ mỗi 10 giây, ESP32 gửi bản tin ONLINE kèm căn cước phần cứng (boot_id, connection_id, rssi, ip). Node này nhận tin và cập nhật mốc lastSeen = now cho Gateway.
      2. Bắt di chúc LWT (Last Will): Khi ESP32 bị rút điện hoặc đứt cáp đột ngột, HiveMQ Broker tự động bắn bản tin OFFLINE vào topic này.
  • Tác động lên hệ thống:
      • Giúp Gateway biết ESP32 đang ONLINE hay OFFLINE.
      • Nếu thiết bị ONLINE: Cho phép người dùng bấm các nút điều khiển trên Web.
      • Nếu thiết bị OFFLINE: Gateway lập tức khóa mọi lệnh từ Web và báo lên màn hình trạng thái "OFFLINE / dữ liệu cũ".
## MQTT In: Phản hồi chấp hành lệnh
Node 2: mqtt_linh_ack (Biên nhận / Phản hồi chấp hành lệnh)
  • Topic đăng ký: aerodry/g21/esp32_01/ack
  • Nhiệm vụ:
      • Lắng nghe biên nhận phản hồi (Acknowledgment - ACK) từ ESP32 sau khi nó thực hiện xong một lệnh điều khiển do người dùng gửi xuống (ví dụ: bấm Thu sào, Bật quạt, Đổi Auto/Manual).
  • Quy trình hoạt động:
      1. Khi bấm nút trên Web, Gateway gửi lệnh xuống ESP32 và chuyển nút bấm sang trạng thái chờ xoay vòng (Pending - tối đa 5 giây).
      2. Khi ESP32 chấp hành xong, nó gửi một gói tin ACK lên topic này với mã cmd_id và trạng thái ACCEPTED (Chấp nhận) hoặc REJECTED (Từ chối).
      3. Node mqtt_linh_ack bắt gói tin này đưa vào Gateway để:
          • Xóa trạng thái chờ (Clear Pending): Báo cho Web biết lệnh đã thành công để tắt vòng xoay loading.
          • Cập nhật trạng thái mới: Cập nhật ngay trạng thái sào/quạt mới lên giao diện người dùng mà không cần đợi gói tin Telemetry tiếp theo.
## Kiểm tra định kỳ trạng thái Offline/Online:
- Kiểm tra định kỳ trạng thái Online/Offline (1s) (trong luồng có ID là linh_tick). Đây là một node Inject đặc biệt, đóng vai trò như "Đồng hồ tạo nhịp sinh học (Internal Clock / Watchdog Timer)" chạy ngầm cho toàn bộ khối 2.
  1. Cấu hình của Node:
  • Loại node: inject
  • Chu kỳ phát xung: Đúng 1 giây / lần (repeat: 1), chạy liên tục 24/7 và kích hoạt ngay sau khi bật Node-RED 0.2 giây.
  • Topic gửi đi: msg.topic = "$tick"
  • Đích đến: Đâm thẳng vào Function Node 2 (fn_linh_control_gateway).
  2. Node này làm gì bên trong Function 2?
  Mỗi giây, khi nhận được xung nhịp $tick, Function 2 sẽ gọi hàm gateway.tick(now) tại nodered_data/lib/control-gateway.js:190-200 để thực
  hiện 5 nhiệm vụ tự động:
  ① Giám sát sống còn thiết bị (Watchdog Online / Offline)
  • Mỗi giây, Gateway so sánh thời gian hiện tại với lần cuối ESP32 gửi nhịp tim: now - lastSeen.
  • Nếu quá 25 giây mà không thấy gói tin nhịp tim nào:
      • Gateway tự động đánh dấu thiết bị thành device.online = false.
      • Lập tức đẩy trạng thái OFFLINE ra cổng 3 gửi lên Web Dashboard để hiển thị chữ đỏ "OFFLINE / dữ liệu cũ" và khóa mọi nút bấm.

  ② Bắt lỗi quá hạn lệnh điều khiển (ACK Timeout - 5 giây)
  • Khi bạn bấm một nút (ví dụ: Thu sào), nút bấm sẽ quay vòng chờ ESP32 phản hồi.
  • Nhờ xung nhịp 1 giây này, Gateway đếm ngược thời gian chờ:
      • Nếu sau 5 giây mà ESP32 không phản hồi gói tin ACK (hoặc thiết bị vừa bị mất mạng):
      • Gateway tự động hủy lệnh chờ và bắn thông báo ACK_TIMEOUT lên Web để nút bấm dừng quay, báo lỗi cho người dùng biết để không phải
      chờ vô tận.

  ③ Đếm giờ mẻ phơi & Đếm ngược hẹn giờ quạt sấy
  • Thời gian phơi: Cứ mỗi giây xung nhịp trôi qua, nếu sào đang mở (rack_state = 1), Gateway tự động cộng thêm 1 giây vào drying_seconds
  để cập nhật đồng hồ phơi mượt mà ngay cả khi không có mạng.
  • Hẹn giờ quạt sấy: Nếu bạn bật quạt sấy hẹn giờ (ví dụ hẹn 30 phút), cứ mỗi giây nó trừ lùi fan_timer_sec. Khi về 0, Gateway tự động ra
  lệnh tắt quạt để chống cháy động cơ và tiết kiệm điện.

  ④ Tự động dọn dẹp phiên đăng nhập Web (Session Garbage Collection)
  • Quét danh sách các trình duyệt đang đăng nhập Web.
  • Nếu ai đó mở web và bỏ quên quá 1 giờ (sessionMs = 3600000), Gateway tự hủy phiên để bắt đăng nhập lại, bảo mật an toàn cho giàn phơi.

  ⑤ Chống dò mật khẩu (Brute-Force Rate Limiting)
  • Nếu có kẻ xấu thử dò mật khẩu sai quá 5 lần, Gateway khóa tạm thời.
  • Nhờ nhịp 1 giây này, sau khi đủ 60 giây, Gateway tự động mở khóa để chủ nhà có thể thử nhập lại mật khẩu.

---

# PHẦN BỔ SUNG CHI TIẾT CẶN KẼ CHO LUỒNG 1: FUNCTION 1 (TELEMETRY)

Như đã giới thiệu ở mục trên, Function 1 đóng vai trò là "Trái tim thu thập dữ liệu & định dạng giao diện". Dưới đây là phân tích cặn kẽ từng thông số đầu vào, từng đoạn code xử lý và từng cổng đầu ra:

### 1. Chi tiết Đầu vào (INPUT) của Function 1
- **Nguồn gửi:** Node `mqtt_in_telemetry` (nhận từ ESP32 qua HiveMQ Broker topic `aerodry/g21/esp32_01/telemetry`).
- **Chu kỳ gửi:** Đều đặn mỗi **2.5 giây**.
- **Cấu trúc gói tin JSON đầu vào thực tế từ ESP32:**
```json
{
  "group_id": "G21_24C11",
  "device_id": "esp32_01",
  "temp": 28.5,
  "hum": 75,
  "rain_pct": 0,
  "weather_type": "NANG_RAO",
  "ldr_raw": 2200,
  "rack_state": 1,
  "fan": false,
  "light": false,
  "mode": "AUTO",
  "light_mode": "AUTO",
  "drying_sec": 1500,
  "drying_min": 25,
  "drying_time_str": "00:25:00",
  "is_drying": true,
  "rssi": -65,
  "ip": "192.168.1.105",
  "dht_valid": true,
  "is_simulation": false
}
```
- **Ý nghĩa các trường quan trọng:**
  - `temp`, `hum`: Nhiệt độ (°C) và Độ ẩm (%) do cảm biến DHT11 đo được.
  - `rain_pct`: Mức độ ướt của cảm biến mưa (0% là khô ráo hoàn toàn, >=30% là mưa vừa, >=50% là mưa rào lớn).
  - `weather_type`: Trạng thái thời tiết do ESP32 tính toán (`NANG_RAO`, `MUA_BONG_MAY`, `DO_AM_CAO`, `MUA_RAO_LON`, `BAN_DEM`).
  - `rack_state`: Vị trí sào phơi (`1` = Đang mở ngoài trời 90 độ, `0` = Đã thu vào mái hiên 0 độ).
  - `fan`, `light`: Trạng thái bật/tắt của quạt sấy đối lưu và đèn ban công (`true` / `false`).
  - `drying_sec`, `drying_time_str`: Thời gian tích lũy của mẻ phơi đồ hiện tại (ví dụ: `00:25:00`).
  - `dht_valid`: Cờ báo cảm biến DHT11 có hoạt động tốt hay bị đứt dây/lỗi đọc (`true` = tốt, `false` = lỗi).

---

### 2. Phân tích từng đoạn code xử lý bên trong Function 1 (`processTelemetry.js`)

#### • Đoạn 1: Kiểm tra tính hợp lệ và loại bỏ dữ liệu rác / dữ liệu mô phỏng
```javascript
let data; 
try { 
    data = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload; 
} catch { 
    return null; 
}
// Nếu không có device_id hoặc là dữ liệu mô phỏng bấm test từ web -> không xử lý ở luồng phần cứng thật
if (!data || !data.device_id || data.is_simulation === true) return null;
```
*Mục đích:* Bảo vệ hệ thống không bị crash nếu mạng gửi dữ liệu hỏng, và ngăn không cho dữ liệu test ảo làm sai lệch các thông số đo thật của gia đình.

#### • Đoạn 2: Đồng bộ vào bộ nhớ đệm Gateway (Device Shadow)
```javascript
try {
    const gw = global.get("aeroDryControl");
    if (gw && gw.updateShadow) gw.updateShadow(data.device_id, data, nowMs);
} catch (_) {}
```
*Mục đích:* Cập nhật ngay các thông số mới nhất vào bộ nhớ RAM của Gateway để khi người dùng mở Web App lên là thấy số liệu ngay lập tức (không cần chờ đợi).

#### • Đoạn 3: Tự động phát hiện đóng mẻ phơi và ghi nhận phiên vào Firestore
```javascript
const prevState = flow.get("prev_rack_state");
// Nếu sào chuyển từ ĐANG PHƠI (1) sang ĐÃ THU VÀO (0) -> Mẻ phơi vừa kết thúc!
if (data.rack_state === 0 && prevState === 1) {
    retractTimeStr = nowStr;
    flow.set("retract_timestamp", retractTimeStr);
    
    // Tính tổng số giây đã phơi được
    const durSec = Math.max(1, Math.round((nowMs - sessionStartMs) / 1000));
    // Xác định nguyên nhân phải thu sào (do trời mưa hay do độ ẩm cao)
    const reason = Number(data.rain_pct) >= 30 ? "RAIN" : (Number(data.hum) >= 85 ? "HIGH_HUMIDITY" : "MANUAL_OR_DARK");
    
    // Gọi Cloud Service lưu ngay phiên này vào Firestore collection drying_sessions
    const backend = global.get("aeroDryBackend");
    if (backend && backend.firestoreService) {
        backend.firestoreService.handleSessionPacket({
            device_id: data.device_id,
            batch_id: batchId,
            session_duration_sec: durSec,
            reason: reason
        }, nowMs);
    }
}
flow.set("prev_rack_state", data.rack_state);
```
*Mục đích:* Tự động ghi chép nhật ký mẻ phơi mà người dùng không cần phải bấm nút ghi chép thủ công.

#### • Đoạn 4: Bộ lọc chu kỳ 60 giây ghi dữ liệu đồ thị lên Cloud Firestore
```javascript
const lastSavedMs = flow.get("last_sample_saved_ms") || 0;
// Nếu đã trôi qua đủ 60 giây (60000ms) kể từ lần lưu trước:
if (nowMs - lastSavedMs >= 60000 || lastSavedMs === 0) {
    flow.set("last_sample_saved_ms", nowMs);
    firestoreSample = {
        sample_id: "SMP_esp32_01_" + nowMs,
        device_id: data.device_id,
        timestamp_ms: nowMs,
        temperature_c: Number(data.temp),
        humidity_pct: Number(data.hum),
        wet_percent: Number(data.rain_pct ?? 0),
        rack_state: Number(data.rack_state ?? 0)
    };
    // Ghi mẫu cảm biến vào Firestore collection sensor_samples
    backend.firestoreService.handleTelemetry(data, nowMs);
}
```
*Mục đích:* ESP32 gửi 2.5s/lần để màn hình web giật số mượt mà, nhưng chỉ lưu vào Database mỗi 60s/lần để tiết kiệm 95% chi phí đọc/ghi Cloud Firestore và tránh làm phình bộ nhớ.

#### • Đoạn 5: Thuật toán AI gợi ý sấy thông minh (Dryer Advice)
```javascript
let dryerAdvice = "Quần áo đang phơi nắng tự nhiên ngoài trời.";
if (!dhtValid) {
    dryerAdvice = "⚠️ Cảm biến DHT11 đang báo lỗi dữ liệu. Hệ thống tạm khóa mở sào tự động.";
} else if (formattedPayload.fan_active) {
    dryerAdvice = "🌀 Quạt sấy đối lưu đang hoạt động hỗ trợ làm khô quần áo.";
} else if (formattedPayload.rack_state === 0) {
    // Sào đang thu trong nhà mà đồ mới phơi chưa khô (< 120 phút) và độ ẩm ngoài trời cao (>= 75%)
    if (formattedPayload.drying_minutes < 120 && formattedPayload.humidity >= 75) {
        dryerAdvice = "⚠️ Đồ mới phơi " + formattedPayload.drying_minutes + " phút & Độ ẩm cao (" + formattedPayload.humidity + "%) -> NÊN BẬT QUẠT SẤY!";
    } else {
        dryerAdvice = "✅ Sào đã thu vào mái hiên. Có thể bật quạt sấy nếu đồ còn ẩm.";
    }
}
```

---

### 3. Bảng phân phối chi tiết 13 CỔNG ĐẦU RA (OUTPUTS) của Function 1

Function 1 trả về một mảng gồm đúng 13 phần tử `return [out1, out2, ..., out13];`. Mỗi phần tử ứng với 1 chân dây cắm trên Node-RED:

| Cổng ra | Node nhận tiếp theo | Kiểu giá trị gửi đi | Ý nghĩa & Hiển thị trên Giao diện |
| :---: | :--- | :--- | :--- |
| **Cổng 1** | `ui_gauge_rssi` | Số nguyên (dBm), ví dụ `-65` | Đồng hồ đo cường độ sóng Wi-Fi (Đỏ: yếu, Vàng: trung bình, Xanh: khỏe). |
| **Cổng 2** | `ui_text_ip` | Chuỗi IP, ví dụ `"192.168.1.105"` | Dòng chữ hiển thị địa chỉ mạng cục bộ của ESP32. |
| **Cổng 3** | `ui_text_online` | `null` | Bỏ trống (vì trạng thái kết nối do kênh Heartbeat của Khối 2 quản lý). |
| **Cổng 4** | `ui_gauge_temp` & `ui_chart_temp_hum` | Số thực (°C), ví dụ `28.5` | Đồng hồ kim đo Nhiệt độ và điểm vẽ trên biểu đồ 24h. |
| **Cổng 5** | `ui_gauge_hum` & `ui_chart_temp_hum` | Số nguyên (%), ví dụ `75` | Đồng hồ kim đo Độ ẩm không khí và đường vẽ biểu đồ 24h. |
| **Cổng 6** | `ui_gauge_rain` | Số nguyên (%), ví dụ `0` hoặc `85` | Đồng hồ đo mức độ ướt bề mặt cảm biến mưa. |
| **Cổng 7** | `ui_text_weather` | Chuỗi Text kèm icon thời tiết | Nhãn thông báo: `"☀️ NẮNG RÁO (Đang phơi tốt)"` hoặc `"⛈️ MƯA RÀO LỚN"`. |
| **Cổng 8** | `ui_text_rack_status` | Chuỗi Text trạng thái sào | Dòng chữ: `"ĐANG PHƠI NGOÀI TRỜI (90 độ)"` hoặc `"ĐÃ THU VÀO MÁI HIÊN (0 độ)"`. |
| **Cổng 9** | `ui_text_extended_at` | Chuỗi giờ:phút:giây, ví dụ `"08:15:30"` | Mốc thời gian bắt đầu đưa sào ra phơi nắng. |
| **Cổng 10** | `ui_text_retracted_at` | Chuỗi giờ:phút:giây, ví dụ `"10:40:15"` | Mốc thời gian thu sào vào mái hiên tránh mưa. |
| **Cổng 11** | `ui_text_drying_total` | Chuỗi định dạng `"02:24:45"` | Đồng hồ đếm tổng số giờ:phút:giây quần áo đã phơi thực tế. |
| **Cổng 12** | `ui_text_dryer_advice` | Chuỗi văn bản khuyến nghị thông minh | Dòng chữ gợi ý: `"⚠️ Đồ mới phơi 25 phút & Độ ẩm cao -> NÊN BẬT QUẠT SẤY!"`. |
| **Cổng 13** | `debug_firestore_record` & `ui_stitch_webapp` | Toàn bộ Object JSON `formattedPayload` | Đẩy toàn bộ dữ liệu sạch vào Web App hiện đại để render giao diện Single Page. |

---

# TIẾP TỤC LUỒNG 2: ĐIỀU KHIỂN SÀO SERVO, QUẠT SẤY & ĐÈN TỪ WEB XUỐNG ESP32

Ở phần trước, chúng ta đã tìm hiểu 3 node đầu vào quan trọng: Nhịp tim (`mqtt_linh_heartbeat`), Biên nhận (`mqtt_linh_ack`) và Bộ tạo nhịp ngầm 1s (`linh_tick`). Dưới đây là các thành phần còn lại của Luồng 2:

### 1. Node theo dõi Broker: `linh_broker_status` & `fn_linh_broker_status`
- **Node `linh_broker_status`:** Là một node `status` của Node-RED, tự động lắng nghe trạng thái kết nối socket của node MQTT In.
- **Node `fn_linh_broker_status`:**
  ```javascript
  msg.topic = "$broker"; 
  return msg;
  ```
- **Xử lý bên trong Gateway:** Nhận sự kiện mạng từ Broker. Nếu mạng internet của máy tính chạy Node-RED bị rớt, Gateway sẽ gán ngay `device.online = false`, khóa toàn bộ các nút bấm trên giao diện Web để tránh người dùng thao tác trong vô vọng.
- Khi node MQTT kết nối tới máy chủ HiveMQ Cloud (broker.hivemq.com), nó sẽ trải qua 4 trạng thái thể hiện qua màu sắc và chữ: Vì vậy node này sinh ra để theo dõi trạng thái kết nối để gateway có thể xử lý cho phù hợp.
---

### 2. Các Node Nút bấm & Công tắc Điều khiển từ Giao diện Web (UI Triggers)
Khi người dùng bấm chuột trên màn hình điều khiển, các node này nhận sự kiện và gửi payload chuẩn vào đầu vào của **Function Node 2**:

1. **`ui_btn_extend` (Nút Bấm: ĐẨY SÀO RA NGOÀI TRỜI 90°):**
   - **Topic:** `smartdry/control/rod`
   - **Payload phát ra:** `{"target": "EXTENDED", "mode": "MANUAL"}`
2. **`ui_btn_retract` (Nút Bấm: THU SÀO VÀO MÁI HIÊN 0°):**
   - **Topic:** `smartdry/control/rod`
   - **Payload phát ra:** `{"target": "RETRACTED", "mode": "MANUAL"}`
3. **`ui_switch_fan` (Công tắc Gạt: BẬT / TẮT QUẠT SẤY ĐỐI LƯU):**
   - **Topic:** `smartdry/control/dryer`
   - **Payload phát ra:** `{"fan": true}` (Bật) hoặc `{"fan": false}` (Tắt).
4. **`ui_switch_light` (Công tắc Gạt: BẬT / TẮT ĐÈN BAN CÔNG):**
   - **Topic:** `smartdry/control/dryer`
   - **Payload phát ra:** `{"light": true}` hoặc `{"light": false}`.
5. **`ui_switch_mode` (Công tắc Gạt: CHUYỂN CHẾ ĐỘ AUTO / MANUAL):**
   - **Topic:** `smartdry/control/mode`
   - **Payload phát ra:** `"AUTO"` hoặc `"MANUAL"`.
6. **`ui_btn_reset_timer` (Nút Bấm: ĐẶT LẠI ĐỒNG HỒ MẺ PHƠI VỀ 0):**
   - **Topic:** `smartdry/control/timer_reset`
   - **Payload phát ra:** `{"reset_timer": true}`
7. **Các nút bấm giả lập kiểm thử môi trường (Simulation Buttons):**
   - `ui_btn_sim_sunny`: Giả lập trời nắng ráo (32°C, ẩm 55%, mưa 0%).
   - `ui_btn_sim_shower`: Giả lập độ ẩm cao kéo dài (27°C, ẩm 88%, mưa 0%).
   - `ui_btn_sim_heavy_rain`: Giả lập trời mưa to ngập nước (25°C, ẩm 95%, mưa 85%).
   - `ui_switch_sim`: Bật/tắt chế độ cách ly mô phỏng.

---

### 3. Function Node 2: Bộ Gateway Điều khiển & Đồng bộ Phản hồi (`fn_linh_control_gateway`)

#### • Bản chất thiết kế:
Trên Node-RED canvas, node này chỉ gọi:
```javascript
return global.get("aeroDryRoute")(global.get("aeroDryControl"), msg);
```
Toàn bộ mã nguồn nằm tại 2 file độc lập:
- [control-gateway.js](file:///D:/III_HK1/VL/Project/nodered_data/lib/fn2_control_gateway/control-gateway.js)
- [route-message.js](file:///D:/III_HK1/VL/Project/nodered_data/lib/fn2_control_gateway/route-message.js)

#### • Xử lý chi tiết các luồng đầu vào (Input Routing):
Khi một bản tin `msg` đi vào Function 2, hàm `routeMessage` kiểm tra topic để phân loại xử lý:
1. **Nếu `msg.topic === '$broker'`:** Cập nhật trạng thái sống/chết của đường truyền MQTT Broker.
2. **Nếu `msg.topic === 'aerodry/g21/esp32_01/heartbeat'`:** Đọc căn cước phần cứng (`boot_id`, `connection_id`, `rssi`, `ip`), cập nhật mốc thời gian sống `lastSeen = now`.
3. **Nếu `msg.topic === 'aerodry/g21/esp32_01/ack'`:** Nhận biên nhận từ ESP32, kiểm tra xem có khớp với mã lệnh đang chờ (`pending.cmd_id`) hay không. Nếu khớp: giải phóng trạng thái chờ, phát tín hiệu thành công lên Web.
4. **Nếu `msg.topic === '$tick'`:** Chạy đồng hồ quét 1 giây để kiểm tra timeout 5s của lệnh, watchdog 25s của thiết bị, đếm lùi giờ quạt sấy và đếm tiến giờ phơi đồ.
5. **Nếu là các lệnh bấm nút từ Web (Extend, Retract, Fan, Light, Mode):**
   - **Bước 1 (Xác thực):** Kiểm tra xem người dùng đã đăng nhập chưa (thông qua `socketid` của phiên). Nếu chưa đăng nhập -> Từ chối ngay với mã `UNAUTHENTICATED`.
   - **Bước 2 (Kiểm tra an toàn):** Kiểm tra mạch ESP32 có đang Online không. Nếu thiết bị đang mất mạng -> Từ chối ngay với mã `DEVICE_OFFLINE`.
   - **Bước 3 (Đóng gói an ninh):** Sinh mã định danh ngẫu nhiên `cmd_id = CMD_xxxx`, gán kèm `boot_id` và `connection_id` của mạch, đặt hạn sống cho lệnh đúng **5 giây** (`ttl_sec = 5`).
   - **Bước 4 (Khởi tạo chờ phản hồi):** Lưu lệnh vào biến `this.pending` với hạn chót `deadline = now + 5000ms`. Nếu sau 5 giây không thấy ESP32 gửi ACK về, hàm `tick` sẽ tự động hủy lệnh và báo lỗi `ACK_TIMEOUT`.

---

### 4. Chi tiết 4 CỔNG ĐẦU RA (OUTPUTS) của Function 2:

Function 2 phân luồng dữ liệu ra **4 cổng độc lập**:

```text
Function Node 2 (fn_linh_control_gateway)
    ├── Output 1 (mqtt)       ──> mqtt_out_rack (Topic: aerodry/g21/esp32_01/cmd)
    ├── Output 2 (feedback)   ──> ui_command_result & ui_stitch_webapp
    ├── Output 3 (connection) ──> fn_linh_connection_ui ──> ui_text_online
    └── Output 4 (simulation) ──> ui_stitch_webapp
```

#### • Cổng 1 (`mqtt`): Gửi lệnh điều khiển phần cứng xuống ESP32
- **Nối vào node:** `mqtt_out_rack` (MQTT Out: `aerodry/g21/esp32_01/cmd`, QoS 0, retain false).
- **Cấu trúc gói tin JSON thực tế gửi xuống ESP32:**
```json
{
  "action": "SET_ROD",
  "params": {
    "target": "EXTENDED",
    "mode": "MANUAL"
  },
  "cmd_id": "CMD_d9a8c1f0-2b3e-4f5a-9e1d-8c7b6a5e4d3c",
  "device_id": "esp32_01",
  "boot_id": "BOOT_1700000000_A1B2",
  "connection_id": 1,
  "issued_at": 1700000010,
  "ttl_sec": 5
}
```
- **Ý nghĩa:** ESP32 nhận gói tin này, kiểm tra đúng `device_id`, đúng `boot_id` (chống lệnh rác từ phiên cũ) và kiểm tra lệnh chưa bị trễ quá 5 giây (`ttl_sec`), sau đó điều khiển Servo quay sào và gửi lại bản tin ACK.

#### • Cổng 2 (`feedback`): Phản hồi kết quả lệnh lên Giao diện Web
- **Nối vào node:** `ui_command_result` (Node Text trên Dashboard) và `ui_stitch_webapp` (Web App).
- **Gói tin khi vừa bấm nút (Đang chờ):**
```json
{
  "socketid": "ws_client_102",
  "payload": {
    "kind": "command_result",
    "status": "PENDING",
    "reason": "WAITING_ACK",
    "cmd_id": "CMD_d9a8c1f0...",
    "device_id": "esp32_01"
  }
}
```
*Hiển thị:* Nút bấm trên giao diện Web hiện icon xoay vòng (loading).
- **Gói tin khi ESP32 chấp hành thành công:**
```json
{
  "socketid": "ws_client_102",
  "payload": {
    "kind": "command_result",
    "status": "ACCEPTED",
    "reason": "OK",
    "resulting_state": {
      "rod_state": "EXTENDED",
      "fan_state": "OFF",
      "control_mode": "MANUAL"
    }
  }
}
```
*Hiển thị:* Nút bấm tắt loading, giao diện cập nhật ngay màu xanh thành công.
- **Gói tin khi quá 5 giây không nhận được phản hồi (Timeout):**
```json
{
  "socketid": "ws_client_102",
  "payload": {
    "kind": "command_result",
    "status": "TIMEOUT",
    "reason": "ACK_TIMEOUT"
  }
}
```
*Hiển thị:* Báo lỗi màu đỏ *"Lệnh không nhận được phản hồi từ thiết bị (Hết hạn 5s)"*.

#### • Cổng 3 (`connection`): Trạng thái kết nối sống còn của Thiết bị
- **Nối vào node:** `fn_linh_connection_ui` (sau đó nối tiếp vào `ui_text_online`) và `ui_stitch_webapp`.
- **Cấu trúc gói tin phát ra mỗi giây:**
```json
{
  "payload": {
    "kind": "connection",
    "device_id": "esp32_01",
    "online": true,
    "last_seen_ms": 1700000008000,
    "rssi": -62,
    "ip": "192.168.1.105"
  }
}
```
- **Node `fn_linh_connection_ui` xử lý tiếp:**
```javascript
msg.payload = msg.payload.online ? "ONLINE" : "OFFLINE / dữ liệu cũ"; 
return msg;
```
- **Hiển thị trên Dashboard:** Chữ xanh đậm `ONLINE` hoặc chữ đỏ `OFFLINE / dữ liệu cũ`.

#### • Cổng 4 (`simulation`): Kênh dữ liệu mô phỏng
- **Nối vào node:** `ui_stitch_webapp`.
- **Ý nghĩa:** Khi người dùng bấm các nút giả lập thời tiết trên web, cổng này bắn các thông số ảo để người dùng xem thử giao diện đổi màu ra sao mà không làm ảnh hưởng tới mạch thật.

---

# 3. LUỒNG CẢNH BÁO MƯA KHẨN CẤP QUA PUSHSAFER & EMAIL SMTP

Đây là luồng an ninh tối quan trọng của hệ thống giàn phơi thông minh. Khi trời đổ mưa bất ngờ, hệ thống phải vừa tự thu sào tại chỗ, vừa gửi thông báo đẩy (Push Notification) làm rung chuông điện thoại của chủ nhà, vừa gửi email chi tiết.

```text
[Cảm biến mưa ESP32] ──(aerodry/g21/esp32_01/event)──> [mqtt_in_alert]
                                                             │
[Nút giả lập Mưa test] ────> [fn_trigger_sim_alert] ─────────┴──> [Function Node 3: fn_emergency_alert]
                                                                        ├── Cổng 1 ──> [debug_pushsafer]
                                                                        ├── Cổng 2 ──> [debug_smtp_email]
                                                                        └── Cổng 3 ──> [ui_toast_emergency (Popup Đỏ)]
```

### 1. Chi tiết Đầu vào (INPUT) của Luồng Cảnh báo
- **Node `mqtt_in_alert`:** Lắng nghe topic MQTT `aerodry/g21/esp32_01/event` (QoS 0).
- **Cấu trúc gói tin JSON sự kiện do ESP32 phát ra khi phát hiện mưa:**
```json
{
  "group_id": "G21_24C11",
  "device_id": "esp32_01",
  "event_id": "EVT_esp32_01_1700000025",
  "event_code": "AUTO_RAIN_RETRACT",
  "message_vi": "Phát hiện trời mưa lớn! Đã tự động thu sào về góc 0 độ an toàn.",
  "sensors": {
    "temperature_c": 26.5,
    "humidity_pct": 92,
    "wet_percent": 80
  },
  "formatted_time": "00:25:00",
  "is_simulation": false
}
```

---

### 2. Phân tích từng dòng mã nguồn của Function Node 3 (`fn_emergency_alert`)

Function này chứa đựng **3 thuật toán an toàn công nghiệp** cực kỳ quan trọng:

#### • Thuật toán 1: Cách ly chế độ mô phỏng kiểm thử (`isSim`)
```javascript
if (isSim) {
    const simToast = {
        topic: "🧪 [MÔ PHỎNG] CẢNH BÁO MƯA (SIMULATION)",
        payload: "[Sim] " + msgText + " | Thời gian: " + dryStr + " (Không gửi PushSafer/Email thật)"
    };
    return [null, null, simToast];
}
```
*Giải thích:* Nếu ai đó bấm nút test trên giao diện web, cờ `is_simulation = true`. Function sẽ ngắt ngay luồng, chỉ đẩy thông báo test ra Cổng 3 (màn hình web), Cổng 1 và Cổng 2 trả về `null` để **tuyệt đối không gửi tin nhắn rác về điện thoại thật hay hòm thư Gmail thật**.

#### • Thuật toán 2: Chống gửi trùng lặp mã sự kiện (Event Deduplication)
```javascript
let processedIds = flow.get("processed_event_ids");
if (!processedIds || !(processedIds instanceof Set)) {
    processedIds = new Set();
    flow.set("processed_event_ids", processedIds);
}
// Nếu mã event_id này đã từng được xử lý trong vòng vài phút trước:
if (processedIds.has(eventId)) {
    node.warn("[W21-DEDUP] Đã chặn gửi trùng cùng event_id: " + eventId);
    return [null, null, null]; // Hủy ngay bản tin
}
processedIds.add(eventId);
// Giữ kích thước bộ nhớ tối đa 300 mã sự kiện gần nhất
if (processedIds.size > 300) {
    const oldestKey = processedIds.values().next().value;
    processedIds.delete(oldestKey);
}
```
*Giải thích:* Do tính chất mạng không dây, ESP32 có thể re-transmit gói tin nhiều lần. Bộ nhớ `Set` lưu 300 mã `event_id` gần nhất giúp điện thoại của bạn không bao giờ bị rung chuông 2 lần cho cùng một sự kiện mưa.

#### • Thuật toán 3: Chống spam chuông báo theo thời gian chờ (Cooldown 15 Phút)
```javascript
const cooldownKey = "alert_cooldown_" + eventCode;
const lastSentMs = flow.get(cooldownKey) || 0;
const cooldownMs = 15 * 60 * 1000; // 15 phút = 900.000 ms

// Nếu sự kiện cùng loại vừa mới gửi cách đây chưa đủ 15 phút:
if (lastSentMs > 0 && (nowMs - lastSentMs < cooldownMs)) {
    const remainSec = Math.round((cooldownMs - (nowMs - lastSentMs)) / 1000);
    node.warn("[W21-COOLDOWN] Đã chặn gửi trùng theo cooldown cho " + eventCode + " (còn " + remainSec + "s)");
    return [null, null, null]; // Chặn gửi tin nhắn
}
flow.set(cooldownKey, nowMs);
```
*Giải thích:* Trời mưa thường có hiện tượng tạnh rồi lại mưa lất phất liên tục trong 10-15 phút. Nhờ bộ lọc Cooldown 15 phút, sau tiếng còi hụ đầu tiên báo sào đã thu, điện thoại sẽ giữ yên lặng trong 15 phút tiếp theo, tránh gây phiền toái tột độ cho người dùng.

#### • Lưu nhật ký sự kiện & Điều phối gửi thông báo đa kênh:
```javascript
// 1. Lưu vào Firestore collection events
backend.firestoreService.handleAlertEvent(alert, null, nowMs);

// 2. Gọi NotificationService gửi PushSafer & Email có cơ chế retry tự động
backend.notificationService.processAlertEvent(alert, nowMs);
```

---

### 3. Chi tiết 3 CỔNG ĐẦU RA (OUTPUTS) của Function 3:

| Cổng ra | Node nhận tiếp theo | Cấu trúc dữ liệu gửi đi | Ý nghĩa & Hành động tiếp theo |
| :---: | :--- | :--- | :--- |
| **Cổng 1** | `debug_pushsafer` | `{"status": "DISPATCHED_VIA_BACKEND_SERVICE", "event_id": "...", "text": "Phát hiện mưa!..."}` | Đẩy bản ghi sang thanh Debug Sidebar của Node-RED để kỹ sư kiểm tra trạng thái gửi thông báo PushSafer. |
| **Cổng 2** | `debug_smtp_email` | `topic`: Tiêu đề Email cảnh báo.<br>`payload`: Toàn bộ nội dung Email văn bản có thời gian phơi, vị trí thu sào. | Đẩy sang Debug Sidebar kiểm tra nội dung thư SMTP trước khi bắn qua cổng Gmail. |
| **Cổng 3** | `ui_toast_emergency` | `topic`: `"⛈️ CẢNH BÁO MƯA KHẨN CẤP - ĐÃ THU SÀO (0°)"`<br>`payload`: `"Mưa lớn! Tổng thời gian đã phơi: 00:25:00. Bạn có muốn bật Quạt sấy?"` | Bắn thẳng vào node `ui_toast` để bung ra một **Popup màu đỏ nổi bật ngay góc trên màn hình Web Dashboard**, kèm âm thanh cảnh báo trực quan cho người đang ngồi xem máy tính. |

---

### 4. Chuyên đề Toàn diện: Dịch vụ Thông báo PushSafer

#### • PushSafer là gì và tại sao lại được chọn?
PushSafer là dịch vụ đám mây chuyên nghiệp cung cấp API gửi thông báo khẩn cấp (Emergency Push Notification) tức thì tới thiết bị di động (hỗ trợ iOS, Android và Windows). 
Khác với tin nhắn Zalo/Telegram (dễ bị người dùng tắt chuông hoặc bỏ lỡ), PushSafer cho phép cấu hình **âm thanh còi hú riêng biệt**, **rung mạnh liên hồi** và **mức ưu tiên tối đa (Priority 2)** có thể xuyên qua chế độ khóa màn hình để đánh thức gia chủ khi trời đổ mưa lớn.

#### • Phân tích chi tiết các tham số trong gói tin HTTP POST gửi tới PushSafer API:
Khi xảy ra sự kiện mưa, dịch vụ [notificationService.js](file:///D:/III_HK1/VL/Project/nodered_data/lib/services/notificationService.js) tự động kích hoạt một cuộc gọi HTTP POST tới máy chủ `https://www.pushsafer.com/api` với các thông số:

1. **`k` (Private or Alias Key):** Mã khóa bảo mật riêng biệt của tài khoản PushSafer.
2. **`d` (Device ID):** Định danh thiết bị điện thoại muốn gửi tới. Nếu để là `'a'` thì tất cả các điện thoại (của vợ và chồng) trong gia đình đăng ký chung tài khoản đó đều sẽ nhận được.
3. **`t` (Title):** Tiêu đề thông báo, ví dụ: `"⛈️ [AeroDry IoT] CẢNH BÁO MƯA KHẨN CẤP!"`.
4. **`m` (Message):** Nội dung thông báo chi tiết, ví dụ: `"Phát hiện trời mưa lớn! Giàn phơi đã tự động thu sào về góc 0 độ an toàn. Tổng thời gian đồ đã phơi được: 00:25:00."`.
5. **`s` (Sound - Âm thanh):** Đặt mã là **`25`** (Âm còi hụ cảnh báo khẩn cấp - Alarm Sound).
6. **`v` (Vibration - Độ rung):** Đặt mã là **`3`** (Rung mạnh 3 nhịp liên hồi để người dùng biết ngay trong túi quần).
7. **`i` (Icon - Biểu tượng):** Đặt mã là **`60`** (Biểu tượng đám mây có sấm sét và giọt mưa).
8. **`pr` (Priority - Mức độ ưu tiên):** Đặt mã là **`2`** (Mức cao nhất - Highest Priority), thông báo sẽ nổi lên trên cùng và phát chuông ngay lập tức.

#### • Cơ chế Định tuyến Cô lập Đa thiết bị (Multi-Device PushSafer Routing):
Trong một hệ thống phục vụ nhiều khách hàng (Gia đình A sở hữu `esp32_01`, Gia đình B sở hữu `esp32_02`):
- **Vấn đề đặt ra:** Nếu trời mưa ở nhà A, làm sao để chuông báo **chỉ reo trên điện thoại của nhà A**, tuyệt đối không làm phiền sang điện thoại của nhà B?
- **Cách hệ thống AeroDry xử lý:**
  1. Trong cơ sở dữ liệu [control.local.json](file:///D:/III_HK1/VL/Project/nodered_data/control.local.json) hoặc Firestore collection `devices`, mỗi thiết bị được gán cấu hình PushSafer riêng:
     ```json
     "devices": {
       "esp32_01": {
         "pushsafer_key": "KEY_RIENG_CUA_NHA_A",
         "pushsafer_device_id": "MAY_NHA_A"
       },
       "esp32_02": {
         "pushsafer_key": "KEY_RIENG_CUA_NHA_B",
         "pushsafer_device_id": "MAY_NHA_B"
       }
     }
     ```
  2. Khi có sự kiện từ `alert.device_id`, hàm `getDeviceNotificationConfig(alert.device_id)` sẽ tra cứu đúng cấu hình của thiết bị đó.
  3. Nếu thiết bị `esp32_02` chưa cấu hình PushSafer (hoặc dùng tài khoản phụ), hệ thống tự động ghi log:
     `[NotificationService] Thiết bị esp32_02 chưa cấu hình PushSafer -> Bỏ qua gửi push`
     và chỉ gửi email (nếu có email riêng), **hoàn toàn không làm rung chuông điện thoại của nhà A**.

---

# 4. LUỒNG GHI NHẬN PHIÊN PHƠI ĐỘC LẬP TỪ ESP32 (DRYING SESSIONS)

Ngoài việc gửi dữ liệu tức thời mỗi 2.5s, ESP32 sở hữu một bộ theo dõi phiên phơi độc lập (Edge Tracker). Khi sào thu vào hiên, ESP32 tự động tính toán tổng thời gian mẻ phơi và phát một gói tin độc lập lên topic `aerodry/g21/esp32_01/session`.

```text
[ESP32 Session Event] ──(aerodry/g21/esp32_01/session)──> [mqtt_in_session] ──> [fn_process_session] ──> [ui_chart_sessions]
                                                                                        └──> [Firestore: drying_sessions]
```

### 1. Chi tiết Đầu vào của Node `mqtt_in_session`:
- **Topic lắng nghe:** `aerodry/g21/esp32_01/session` (QoS 0).
- **Cấu trúc gói tin JSON nhận từ ESP32:**
```json
{
  "group_id": "G21_24C11",
  "device_id": "esp32_01",
  "batch_id": "BATCH_20261130_01",
  "session_id": 3,
  "start_epoch": 1700000000,
  "end_epoch": 1700001500,
  "session_duration_sec": 1500,
  "batch_total_drying_sec": 4500,
  "formatted_batch_total": "01:15:00",
  "reason": "RAIN",
  "reason_vi": "Thu sào khẩn cấp do trời mưa",
  "interrupted": true,
  "is_simulation": false
}
```

---

### 2. Phân tích Function Node: Ghi nhận Phiên phơi (`fn_process_session`)
```javascript
let data;
try {
    data = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload;
} catch (e) {
    return null;
}
if (!data || data.device_id !== "esp32_01") return null;

const nowMs = Date.now();
const isSim = Boolean(data.is_simulation);

if (!isSim) {
    const sessions = flow.get("firestore_drying_sessions") || [];
    const durSec = Number(data.session_duration_sec || 0);
    const startEpoch = Number(data.start_epoch || 0);
    const endEpoch = Number(data.end_epoch || 0);
    const startMs = startEpoch > 1700000000 ? startEpoch * 1000 : (nowMs - durSec * 1000);
    const endMs = endEpoch > 1700000000 ? endEpoch * 1000 : nowMs;

    // Đóng gói bản ghi phiên phơi chuẩn
    sessions.unshift({
        doc_id: (data.batch_id || "BATCH_001") + "_S" + String(data.session_id || sessions.length + 1).padStart(3, "0"),
        batch_id: data.batch_id || flow.get("current_batch_id") || "BATCH_001",
        session_id: Number(data.session_id || sessions.length + 1),
        start_time: new Date(startMs).toLocaleTimeString("vi-VN"),
        end_time: new Date(endMs).toLocaleTimeString("vi-VN"),
        duration_sec: durSec,
        duration_min: Math.round(durSec / 60),
        retract_reason: data.reason || "MANUAL_OR_AUTO",
        timestamp_ms: nowMs
    });
    // Lưu vào bộ nhớ RAM Context phục vụ vẽ biểu đồ ngay lập tức
    flow.set("firestore_drying_sessions", sessions.slice(0, 100));

    // Lưu vĩnh viễn vào Cloud Firestore collection drying_sessions và cập nhật batches
    const backend = global.get("aeroDryBackend");
    if (backend && backend.firestoreService) {
        backend.firestoreService.handleSessionPacket(data, nowMs);
    }
}

msg.payload = {
    event: "SESSION_RECORDED",
    session_id: data.session_id,
    batch_id: data.batch_id
};
return msg;
```

---

### 3. Đầu ra của Luồng Phiên phơi:
- **Node `debug_session_record`:** Xem cấu trúc bản ghi phiên phơi được đồng bộ lên Cloud.
- **Node `ui_chart_sessions` (Biểu đồ Lịch sử Phiên phơi đồ):**
  Vẽ biểu đồ cột thời lượng phơi (phút) của từng mẻ phơi trong ngày, giúp người dùng biết được mẻ đồ nào đã đón đủ nắng và mẻ nào bị mưa gián đoạn.

---

# 5. CÁC CỔNG REST API BACKEND & QUẢN TRỊ HỆ THỐNG

Node-RED đóng vai trò là một **Web API Server chuẩn RESTful**, tiếp nhận các yêu cầu HTTP từ Web App hoặc Mobile App:

```text
[Client / App] ──(HTTP Request)──> [http_in_*] ──> [Function Backend] ──> [http_out_*] ──(JSON Response)──> [Client]
```

### 1. API Truy vấn Lịch sử 24h: `GET /api/history/24h`
- **Node đầu vào:** `http_in_history_24h` (`GET /api/history/24h`).
- **Function xử lý:** `fn_w19_query_history_24h`.
- **Đầu vào (Query Params):** `?device_id=esp32_01&hours=24`.
- **Xử lý bên trong:**
  - Gọi `backend.getHistory24h({ deviceId, hours, nowMs })` đọc các mẫu cảm biến trong 24h qua từ Firestore.
  - Tự động phát hiện các khoảng trống mất mạng hoặc cúp điện (`detected_gaps`).
  - **Cơ chế Fallback thông minh:** Nếu mất kết nối Internet tới Firestore, hàm tự động đọc dữ liệu từ mảng RAM Context (`firestore_sensor_samples`) để trả lời người dùng, đảm bảo trang web không bao giờ bị lỗi 500.
- **Node đầu ra:** `http_out_history_24h` trả về mã HTTP 200 kèm JSON danh sách điểm đo, mẻ phơi và các sự kiện trong 24 giờ.

---

### 2. API Quên mật khẩu & Đặt lại mật khẩu qua OTP:

#### • Endpoint 1: `POST /api/auth/request-otp`
- **Node đầu vào:** `http_in_auth_request_otp`.
- **Function xử lý:** `fn_auth_request_otp`.
- **Payload đầu vào:** `{"email": "khachhang@aerodry.vn"}`.
- **Xử lý:** Gọi [auth-service.js](file:///D:/III_HK1/VL/Project/nodered_data/lib/auth/auth-service.js) sinh mã OTP ngẫu nhiên gồm 6 chữ số an toàn (ví dụ: `511381`), đặt hạn sử dụng đúng 5 phút và kích hoạt dịch vụ Nodemailer gửi email chứa mã xác thực tới hộp thư của khách hàng.
- **Đầu ra:** `http_out_auth_response` trả về `{"ok": true, "message": "Mã xác thực OTP đã được gửi tới email của bạn."}`.

#### • Endpoint 2: `POST /api/auth/reset-password`
- **Node đầu vào:** `http_in_auth_reset_password`.
- **Function xử lý:** `fn_auth_reset_password`.
- **Payload đầu vào:** `{"email": "khachhang@aerodry.vn", "otp": "511381", "newPassword": "MatKhauMoi@123"}`.
- **Xử lý:** Kiểm tra mã OTP có khớp và còn hạn 5 phút hay không. Nếu hợp lệ, băm mật khẩu mới bằng thuật toán an toàn và lưu vào `control.local.json`, đồng thời xóa ngay mã OTP vừa dùng để chống tấn công dùng lại.
- **Đầu ra:** Trả về `{"ok": true, "message": "Đặt lại mật khẩu thành công!"}`.

---

### 3. Các API Quản trị Dành cho Quản trị viên (Admin Endpoints):
- **`GET /api/admin/overview` (`fn_admin_overview`):** Trả về danh sách toàn bộ người dùng, danh sách các mạch ESP32 được quản lý, trạng thái Online/Offline của từng máy.
- **`POST /api/admin/lookup` (`fn_admin_lookup`):** Tra cứu thông tin hồ sơ, vai trò (Admin/Customer) và các thiết bị được gán cho một địa chỉ email.
- **`POST /api/admin/provision` (`fn_admin_provision`):** Cấp phát tài khoản khách hàng mới, gán Device ID (`esp32_01`, `esp32_02`), tạo mật khẩu ban đầu, lưu hồ sơ lên Firestore và tự động gửi email bàn giao hệ thống tới khách hàng.

---

### 4. API Đồng bộ Cơ cấu Chấp hành: `POST /api/device/actuators`
- **Node đầu vào:** `http_in_device_actuators`.
- **Function xử lý:** `fn_device_actuators`.
- **Payload đầu vào:** `{"device_id": "esp32_01", "fan_state": "ON", "rod_state": "EXTENDED"}`.
- **Xử lý:** Cập nhật ngay vào Device Shadow trong RAM của Gateway và lưu trạng thái vào Firestore collection `devices`.
- **Node đầu ra:** `http_out_device_actuators` trả về HTTP 200 xác nhận đồng bộ thành công.

---

# 6. GIAO DIỆN WEB APP STITCH HIỆN ĐẠI (`ui_stitch_webapp`)

Toàn bộ giao diện điều khiển trung tâm được nhúng bên trong node template `ui_stitch_webapp`:
- **Kiến trúc Single Page Application (SPA):**
  - [control.html](file:///D:/III_HK1/VL/Project/nodered_data/ui/control.html): Xây dựng khung giao diện với công nghệ HTML5/CSS3 thuần hiện đại, tối ưu hóa giao diện hiển thị cho cả màn hình điện thoại di động và máy tính bảng.
  - [control.js](file:///D:/III_HK1/VL/Project/nodered_data/ui/control.js): Bộ điều khiển logic giao diện, kết nối WebSocket 2 chiều với Node-RED, tự động cập nhật số liệu cảm biến theo thời gian thực mà không cần tải lại trang.
- **Chế độ Theme Sáng / Tối (Dark / Light Mode):** Hỗ trợ đổi giao diện màu tối giúp dịu mắt khi theo dõi giàn phơi vào ban đêm.
- **Cải tiến Trải nghiệm Hộp thoại Độ ẩm Thông minh:**
  Khi cảm biến phát hiện độ ẩm môi trường cao kéo dài, giao diện sẽ kích hoạt hộp thoại hỏi *"Bạn có muốn bật quạt sấy đối lưu không?"*. Nếu người dùng đã chủ động bật quạt sấy từ trước (`fan_active === true`), giao diện sẽ **tự động ẩn hộp thoại này đi**, mang lại trải nghiệm êm ái, thông minh và không làm phiền người dùng.

---

# BẢNG TỔNG HỢP CÁC TOPIC MQTT CỐT LÕI TRONG TOÀN BỘ HỆ THỐNG

| STT | Topic MQTT | Chiều truyền | Node-RED Node đảm nhiệm | Nội dung bản tin |
| :---: | :--- | :---: | :--- | :--- |
| **1** | `aerodry/g21/esp32_01/telemetry` | ESP32 ➔ Web | `mqtt_in_telemetry` ➔ Function 1 | Số liệu cảm biến mỗi 2.5s (Nhiệt độ, độ ẩm, mức mưa, vị trí sào, thời gian phơi). |
| **2** | `aerodry/g21/esp32_01/heartbeat` | ESP32 / Broker ➔ Web | `mqtt_linh_heartbeat` ➔ Function 2 | Bản tin nhịp tim mỗi 10s (`ONLINE`) hoặc di chúc LWT khi mất điện (`OFFLINE`). |
| **3** | `aerodry/g21/esp32_01/cmd` | Web ➔ ESP32 | `mqtt_out_rack` (từ Function 2) | Lệnh điều khiển sào, quạt, đèn, đổi chế độ (kèm mã `cmd_id` và hạn sống 5s). |
| **4** | `aerodry/g21/esp32_01/ack` | ESP32 ➔ Web | `mqtt_linh_ack` ➔ Function 2 | Biên nhận chấp hành lệnh từ ESP32 gửi ngược lên Web (`ACCEPTED` / `REJECTED`). |
| **5** | `aerodry/g21/esp32_01/event` | ESP32 ➔ Web | `mqtt_in_alert` ➔ Function 3 | Sự kiện cảnh báo khẩn cấp (Phát hiện mưa to, tự động thu sào khẩn cấp). |
| **6** | `aerodry/g21/esp32_01/session` | ESP32 ➔ Web | `mqtt_in_session` ➔ `fn_process_session` | Bản tin tổng kết mẻ phơi vừa hoàn thành để lưu nhật ký 24h vào Cloud Firestore. |
