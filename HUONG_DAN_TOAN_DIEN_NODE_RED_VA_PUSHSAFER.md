# TÀI LIỆU TOÀN DIỆN: GIẢI MÃ KIẾN TRÚC NODE-RED & HƯỚNG DẪN CẤU HÌNH PUSHSAFER
> **Đồ án:** Hệ thống Giàn phơi Thông minh AeroDry IoT (SmartBreeze Pro)  
> **Nhóm thực hiện:** Nhóm 21 – Lớp 24C11  
> **Kiến trúc:** 3 Lớp Thống nhất (Firmware ESP32 ➔ Node-RED Backend Core ➔ Web Dashboard & Admin Portal)

---

## MỤC LỤC
1. [TỔNG QUAN HỆ THỐNG NODE-RED CỦA AERODRY](#1-tổng-quan-hệ-thống-node-red-của-aerodry)
2. [GIẢI MÃ CHI TIẾT TỪNG KHỐI & TỪNG NODE TRÊN CANVAS](#2-giải-mã-chi-tiết-từng-khối--từng-node-trên-canvas)
   - [Khối 1: Thu thập Dữ liệu Telemetry & Giám sát Môi trường (Uplink)](#khối-1-thu-thập-dữ-liệu-telemetry--giám-sát-môi-trường-uplink)
   - [Khối 2: Cổng Điều khiển An toàn 3 Lớp (Control Gateway & Bắt tay ACK)](#khối-2-cổng-điều-khiển-an-toàn-3-lớp-control-gateway--bắt-tay-ack)
   - [Khối 3: Xử lý Sự kiện Khẩn cấp & Cảnh báo Đa kênh (Alert Engine)](#khối-3-xử-lý-sự-kiện-khẩn-cấp--cảnh-báo-đa-kênh-alert-engine)
   - [Khối 4: Quản lý Phiên phơi & Mẻ đồ (Session & Batch Tracking)](#khối-4-quản-lý-phiên-phơi--mẻ-đồ-session--batch-tracking)
   - [Khối 5: Cổng REST API Lịch sử 24 Giờ (W19 History Query)](#khối-5-cổng-rest-api-lịch-sử-24-giờ-w19-history-query)
   - [Khối 6: Cổng Quản trị Admin, Cấp phát Khách hàng & Xác thực OTP](#khối-6-cổng-quản-trị-admin-cấp-phát-khách-hàng--xác-thực-otp)
   - [Khối 7: Giao diện Web Toàn diện (ui_stitch_webapp)](#khối-7-giao-diện-web-toàn-diện-ui_stitch_webapp)
3. [TẤT CẢ VỀ THÔNG BÁO ĐẨY PUSHSAFER](#3-tất-cả-về-thông-báo-đẩy-pushsafer)
   - [PushSafer đã hoạt động chưa?](#pushsafer-đã-hoạt-động-chưa)
   - [Cách đăng ký & Cấu hình PushSafer cho thiết bị điện thoại](#cách-đăng-ký--cấu-hình-pushsafer-cho-thiết-bị-điện-thoại)
   - [Kịch bản & Trải nghiệm thực tế khi điện thoại nhận Push](#kịch-bản--trải-nghiệm-thực-tế-khi-điện-thoại-nhận-push)

---

# 1. TỔNG QUAN HỆ THỐNG NODE-RED CỦA AERODRY

Trên Node-RED, toàn bộ backend của dự án được tổ chức tập trung tại một Tab duy nhất: **`AeroDry IoT - Hệ thống Giàn phơi Thông minh`** (`tab_aerodry_flow`). 

Node-RED đóng vai trò là **Bộ não trung tâm (Core Gateway & Backend Engine)**:
- Vừa giao tiếp hai chiều với phần cứng mạch thật ESP32 qua giao thức **MQTT** (HiveMQ Broker).
- Vừa phục vụ giao diện người dùng **Web SPA** (Single Page App) tại đường dẫn `http://localhost:1880/ui`.
- Vừa cung cấp các **REST API** cho xác thực tài khoản, lịch sử 24h và quản trị khách hàng.
- Vừa tích hợp dịch vụ Cloud **Google Firestore**, máy chủ gửi mail **Gmail SMTP** và dịch vụ thông báo đẩy **PushSafer**.

```mermaid
flowchart TD
    subgraph HARDWARE ["Mạch Phần Cứng"]
        ESP32["ESP32 Mạch Thật (esp32_01)"]
    end

    subgraph NODERED ["Node-RED Backend Core (:1880)"]
        MQTT_IN["MQTT In Topics (telemetry, ack, alert, session)"]
        GATEWAY["Control Gateway 3 Lớp (fn_linh_control_gateway)"]
        ALERT_ENG["Alert Engine (fn_emergency_alert)"]
        HIST_API["REST API Lịch sử & Admin (/api/...)"]
        SPA["Web Dashboard SPA (ui_stitch_webapp)"]
    end

    subgraph CLOUD ["Dịch Vụ Cloud Bên Ngoài"]
        HIVE["MQTT Broker (HiveMQ)"]
        FIRESTORE["Google Cloud Firestore"]
        PUSHSAFER["PushSafer Notification API"]
        GMAIL["Gmail SMTP Server"]
    end

    ESP32 <-->|MQTT Qos 1| HIVE
    HIVE <--> NODERED
    NODERED -->|Lưu mẫu & Lịch sử| FIRESTORE
    NODERED -->|Thông báo khẩn| PUSHSAFER
    NODERED -->|Gửi Email cảnh báo| GMAIL
    SPA <--> NODERED
```

---

# 2. GIẢI MÃ CHI TIẾT TỪNG KHỐI & TỪNG NODE TRÊN CANVAS

---

## Khối 1: Thu thập Dữ liệu Telemetry & Giám sát Môi trường (Uplink)

Khối này chuyên trách nhận các bản tin định kỳ (mỗi 2.5 giây) từ ESP32 gửi lên để cập nhật các đồng hồ đo trên giao diện và lưu trữ dữ liệu chu kỳ dài (60 giây) lên Cloud Firestore.

```mermaid
flowchart LR
    A["mqtt_in_telemetry\n(MQTT In)"] --> B["fn_process_telemetry\n(Function Node 1)"]
    B --> C["ui_gauge_temp\n(Nhiệt độ)"]
    B --> D["ui_gauge_hum\n(Độ ẩm)"]
    B --> E["ui_gauge_rain\n(Mức nước mưa)"]
    B --> F["ui_stitch_webapp\n(Web Dashboard)"]
    B --> G["debug_firestore_record\n(Lưu Firestore 60s)"]
```

### 1. `mqtt_in_telemetry` (Loại node: `mqtt in`)
* **Vai trò:** Lắng nghe dữ liệu cảm biến định kỳ từ ESP32.
* **Topic lắng nghe:** `aerodry/g21/+/telemetry` (hoặc `smartdry/sensor/telemetry`). Ký tự `+` cho phép lắng nghe telemetry của mọi thiết bị trong nhóm (`esp32_01`, `esp32_02`...).
* **Cấu hình lấy từ đâu:** Broker `mqtt://broker.hivemq.com:1883`, QoS 0/1.
* **Tương xứng trên Web:** Là cội nguồn cung cấp số liệu cho toàn bộ các thẻ đo Nhiệt độ, Độ ẩm, Cảm biến Mưa và Sóng WiFi trên trang Dashboard.

### 2. `fn_process_telemetry` (Loại node: `function`)
* **Vai trò:** Bộ xử lý trung tâm giải mã dữ liệu cảm biến, tính toán mẻ phơi và lọc lưu Cloud 60s.
* **Code bên trong làm gì:**
  ```javascript
  // 1. Phân tích chuỗi JSON từ ESP32
  const data = typeof msg.payload === "string" ? JSON.parse(msg.payload) : msg.payload;
  
  // 2. Trích xuất các thông số cảm biến:
  // - Nhiệt độ (temperature_c), Độ ẩm (humidity_pct), Cảm biến mưa (wet_percent)
  // - Cường độ WiFi (rssi), Địa chỉ IP, Vị trí sào (rod_state), Thời gian đã phơi (drying_sec)
  
  // 3. Cơ chế Lọc 60s lưu Cloud (W18):
  // Dữ liệu web cần mượt nên gửi mỗi 2.5s, nhưng Firestore chỉ lưu mỗi 60s một lần
  // để tối ưu dung lượng và chi phí Cloud. Node so sánh: now - lastSaved >= 60000ms.
  // Nếu đủ 60s -> Gửi mẫu này vào collection 'telemetry' trên Firestore.
  
  // 4. Sinh lời khuyên thời tiết thông minh (Advice):
  // Nếu mưa -> "Phát hiện trời mưa! Đã tự động thu sào."
  // Nếu nắng -> "Trời nắng đẹp, thích hợp phơi đồ tự nhiên."
  ```
* **Thông số lấy từ:** `msg.payload` từ gói tin MQTT của ESP32.
* **Tương xứng trên Web:** Cung cấp dữ liệu trực tiếp cho:
  - Đồng hồ đo nhiệt độ (`ad-temp-val`) & độ ẩm (`ad-hum-val`).
  - Thanh đo mức ướt mưa (`ad-rain-bar`).
  - Huy hiệu sào phơi (`ad-rack-badge`: `Ngoài trời` vs `Dưới hiên`).
  - Đồng hồ đếm thời gian phơi (`ad-timer-clock`).

---

## Khối 2: Cổng Điều khiển An toàn 3 Lớp (Control Gateway & Bắt tay ACK)

Đây là khối quan trọng nhất theo đặc tả W06 – bảo vệ hệ thống không bị tấn công, không bị gửi lệnh rác, và đảm bảo mọi nút bấm đều có phản hồi xác thực 2 chiều từ phần cứng.

```mermaid
sequenceDiagram
    participant Web as Web Dashboard (User)
    participant GW as fn_linh_control_gateway (Node-RED)
    participant MQTT as MQTT Broker (HiveMQ)
    participant ESP as ESP32 Phần Cứng

    Web->>GW: Bấm nút (Mở sào / Quạt / Đèn)
    Note over GW: 1. Kiểm tra Token Phiên (Auth)<br/>2. Kiểm tra Mạch Online (Heartbeat)<br/>3. Tạo Nonce & Đặt Timeout 4s
    GW->>MQTT: Publish lệnh (aerodry/g21/esp32_01/cmd)
    MQTT->>ESP: Nhận lệnh
    ESP->>ESP: Kéo Servo / Bật Quạt / Bật Đèn
    ESP->>MQTT: Gửi lại gói tin ACK (aerodry/g21/esp32_01/ack)
    MQTT->>GW: Nhận ACK hợp lệ (Khớp Nonce + cmd)
    GW->>Web: Phản hồi ACCEPTED (Cập nhật trạng thái thành công)
```

### 1. `fn_linh_control_gateway` (Loại node: `function`)
* **Vai trò:** Cổng kiểm soát mệnh lệnh an toàn 3 tầng (Phòng thủ đa tầng).
* **Code bên trong làm gì:**
  1. **Tầng 1 - Kiểm tra xác thực (Session Auth):** Người dùng bấm nút trên web phải có phiên đăng nhập hợp lệ (`token` chưa hết hạn). Nếu chưa đăng nhập, lập tức chặn lệnh và trả về `UNAUTHENTICATED`.
  2. **Tầng 2 - Kiểm tra trạng thái sống của mạch (Heartbeat Watchdog):** Nếu ESP32 không gửi heartbeat trong 5 giây gần nhất, mạch bị coi là `OFFLINE`. Gateway chặn ngay lập tức, không xuất lệnh ra broker nhằm tránh kẹt lệnh cũ.
  3. **Tầng 3 - Đóng gói lệnh chuẩn & Chờ ACK:**
     - Sinh mã ngẫu nhiên `connection_nonce` (ví dụ: `nc_9f8a2`) và gắn vào gói lệnh.
     - Đặt hẹn giờ Timeout (mặc định 4.000 ms).
     - Đẩy lệnh ra `mqtt_out_command`.
  4. **Tầng 4 - Xử lý bắt tay xác nhận (ACK Processing):**
     - Khi ESP32 thi hành xong phần cứng, nó bắn gói tin ACK lên topic `ack`.
     - Gateway đối chiếu: nếu khớp `device_id`, khớp `nonce` và `cmd` $\rightarrow$ Hủy timer timeout, chấp nhận kết quả `ACCEPTED`, cập nhật trạng thái UI.
  5. **Tầng 5 - Cách ly mô phỏng (Simulation Isolation):** Nếu người dùng đang mở chế độ mô phỏng (`simulation_mode = true`), Gateway xử lý cục bộ trên RAM, tuyệt đối **KHÔNG BAO GIỜ** phát lệnh MQTT xuống mạch thật.
* **Cấu hình lấy từ đâu:** Biến context `flow` của Node-RED, bảng tài khoản trong `control.local.json`.
* **Tương xứng trên Web:** Quản lý toàn bộ các thao tác:
  - Nút **Mở sào ra phơi** (`SET_ROD: EXTENDED`)
  - Nút **Thu sào vào hiên** (`SET_ROD: RETRACTED`)
  - Công tắc **Bật/Tắt Quạt** (`SET_FAN`)
  - Công tắc **Bật/Tắt Đèn** (`SET_LIGHT`)
  - Công tắc **Chế độ Tự Động** (`SET_MODE`)
  - Nút **Bắt đầu mẻ mới** (`RESET_COUNTER`)

### 2. `mqtt_out_command` (Loại node: `mqtt out`)
* **Vai trò:** Xuất gói tin JSON điều khiển phần cứng.
* **Topic:** `aerodry/g21/esp32_01/cmd`.
* **Cấu hình:** QoS 1, Retain = false (Không bao giờ lưu đệm để tránh mạch vừa bật nguồn bị chạy lệnh cũ trong quá khứ).

### 3. `mqtt_in_ack` (Loại node: `mqtt in`)
* **Vai trò:** Nhận tín hiệu xác nhận hoàn thành từ ESP32 và chuyển vào `fn_linh_control_gateway` để hoàn tất vòng đời lệnh.
* **Topic:** `aerodry/g21/+/ack`.

### 4. `linh_heartbeat_in` & `linh_tick` (Loại node: `mqtt in` & `inject`)
* **`linh_heartbeat_in`:** Lắng nghe nhịp tim định kỳ của mạch (`aerodry/g21/+/heartbeat`). Khi nhận được heartbeat, cập nhật thời điểm `last_seen_ms = Date.now()` để chứng minh mạch đang sống.
* **`linh_tick`:** Cứ mỗi 1 giây tự động kích hoạt một lần để kiểm tra: nếu `Date.now() - last_seen_ms > 5000ms` thì lập tức chuyển trạng thái hiển thị của thiết bị thành `OFFLINE`.

---

## Khối 3: Xử lý Sự kiện Khẩn cấp & Cảnh báo Đa kênh (Alert Engine)

Khối này giải quyết bài toán cốt lõi của đề tài: bảo vệ quần áo người dùng trước các điều kiện thời tiết bất lợi thông qua thông báo đẩy và email.

```mermaid
flowchart TD
    A["mqtt_in_alert\n(MQTT: aerodry/g21/+/alert)"] --> B["fn_emergency_alert\n(Bộ xử lý cảnh báo khẩn)"]
    B --> C{"Kiểm tra trùng lặp & Cooldown 15p"}
    C -->|Hợp lệ| D["NotificationService\n(nodered_data/lib/services)"]
    D --> E["PushSafer API\n(Chuông báo đẩy trên Điện thoại)"]
    D --> F["Gmail SMTP\n(Email chi tiết gửi hòm thư)"]
    D --> G["Firestore Service\n(Lưu nhật ký vào collection events)"]
    C -->|Trùng hoặc chưa hết Cooldown| H["Chặn gửi (Suppressed)"]
```

### 1. `mqtt_in_alert` (Loại node: `mqtt in`)
* **Vai trò:** Đón các gói tin cảnh báo sự kiện do ESP32 tự động phát sinh khi sào tự thu hoặc gặp sự cố.
* **Topic:** `aerodry/g21/+/alert`.

### 2. `fn_emergency_alert` (Loại node: `function`)
* **Vai trò:** Kiểm duyệt sự kiện, chống gửi trùng và gọi dịch vụ thông báo.
* **Code bên trong làm gì:**
  ```javascript
  const backend = global.get("aeroDryBackend");
  const eventPayload = msg.payload;
  
  // 1. Kiểm tra mã sự kiện hợp lệ:
  // - AUTO_RAIN_RETRACT: Chế độ Auto phát hiện mưa, tự thu sào và bật quạt
  // - MANUAL_RAIN_WARNING: Đang phơi Manual ngoài trời mà gặp mưa
  // - HIGH_HUMIDITY_PROLONGED: Độ ẩm cao >= 85% duy trì liên tục 15 phút
  
  // 2. Chống gửi trùng lặp (Deduplication):
  // Dựa vào event_id để không bao giờ gửi 2 lần cùng một sự kiện.
  
  // 3. Thời gian chờ (Cooldown - Mục 3.8):
  // Khóa 15 phút giữa các sự kiện cùng loại để không làm phiền người dùng.
  
  // 4. Kích hoạt gửi:
  // Gọi backend.notificationService.processAlertEvent(...)
  // - Bắn PushSafer (âm thanh chuông cảnh báo + rung)
  // - Gửi Email SMTP qua Gmail
  // - Ghi sự kiện vào Firestore để xem lại trong lịch sử
  ```
* **Cấu hình lấy từ:** Dịch vụ tích hợp `nodered_data/lib/services/notificationService.js`, các biến `.env` (`PUSHSAFER_PRIVATE_KEY`, `SMTP_USER`, `SMTP_PASS`).
* **Tương xứng trên Web:** Kích hoạt dải banner đỏ cảnh báo mưa trên Web, đồng thời gửi thông báo đến điện thoại và hòm thư người dùng.

---

## Khối 4: Quản lý Phiên phơi & Mẻ đồ (Session & Batch Tracking)

### 1. `mqtt_in_session` & `fn_process_session` (Loại node: `mqtt in` & `function`)
* **Vai trò:** Theo dõi vòng đời của từng lần phơi quần áo (từ lúc đẩy sào ra đến lúc thu sào vào hoặc khi mẻ đồ khô hẳn).
* **Topic:** `aerodry/g21/+/session`.
* **Code bên trong làm gì:**
  - Nhận gói tin tổng kết phiên gồm: `session_id`, `batch_id`, `start_time`, `end_time`, `duration_sec`, `avg_temp`, `avg_hum`.
  - Tính toán tổng thời gian đã phơi thực tế của mẻ đồ (cộng dồn các phiên nếu mẻ đồ bị thu vào tránh mưa rồi mở ra phơi tiếp).
  - Lưu bản ghi vào Cloud Firestore trong 2 collection: `drying_sessions` (nhật ký từng phiên) và `batches` (tổng hợp cả mẻ).
* **Tương xứng trên Web:** Cung cấp dữ liệu cho đồng hồ đếm thời gian mẻ đồ (`Drying Timer: HH:MM:SS`), thẻ hiển thị giờ đẩy sào (`Extended At`), giờ thu sào (`Retracted At`).

---

## Khối 5: Cổng REST API Lịch sử 24 Giờ (W19 History Query)

### 1. `http_in_history_24h` ➔ `fn_w19_query_history_24h` ➔ `http_out_history_24h`
* **Loại node:** `http in` (`GET /api/history/24h`) ➔ `function` ➔ `http response` (HTTP 200).
* **Vai trò:** Cung cấp API chuẩn RESTful cho Web Dashboard và Mobile App truy vấn dữ liệu vận hành trong vòng 24 giờ gần nhất.
* **Code bên trong làm gì:**
  - Nhận tham số qua URL: `?device_id=esp32_01&hours=24`.
  - Gọi service `historyQueryService.getHistory24h(...)` để truy vấn Firestore.
  - Phân tích và phát hiện các **khoảng trống mất mạng (Network Gaps)**: Nếu mạch bị mất kết nối quá 3 phút, hệ thống tự động ghi nhận một khoảng gap để báo cáo tính liên tục của dữ liệu.
  - Trả về cấu trúc JSON gồm:
    ```json
    {
      "ok": true,
      "device_id": "esp32_01",
      "chart_24h": { "points": [...], "detected_gaps": [...] },
      "session_logs": [...],
      "summary": { "sample_count": 120, "avg_temperature": 29.5, "avg_humidity": 65 }
    }
    ```
* **Tương xứng trên Web:** Cung cấp số liệu để hiển thị biểu đồ nhiệt độ - độ ẩm 24h và bảng lịch sử các đợt phơi đồ.

---

## Khối 6: Cổng Quản trị Admin, Cấp phát Khách hàng & Xác thực OTP

Đây là hệ thống các API backend hỗ trợ người dùng và quản trị viên vận hành hệ thống đa người dùng.

```mermaid
flowchart TD
    subgraph AUTH_FLOW ["Luồng Quên Mật Khẩu & OTP"]
        A["POST /api/auth/request-otp"] --> B["fn_auth_request_otp\n(Sinh mã 6 số & gửi Gmail)"]
        C["POST /api/auth/reset-password"] --> D["fn_auth_reset_password\n(Xác minh OTP & Hash mật khẩu)"]
    end

    subgraph ADMIN_FLOW ["Luồng Quản Trị Khách Hàng (Admin Console)"]
        E["GET /api/admin/overview"] --> F["fn_admin_overview\n(Liệt kê Users & Thiết bị)"]
        G["POST /api/admin/lookup"] --> H["fn_admin_lookup\n(Tra cứu thông tin khách hàng)"]
        I["POST /api/admin/provision"] --> J["fn_admin_provision\n(Cấp phát sào & tạo tài khoản)"]
    end

    subgraph DEMO_FLOW ["Luồng Mô Phỏng Web"]
        K["POST /api/alert/demo"] --> L["fn_alert_demo\n(Gửi Email cảnh báo mô phỏng)"]
    end
```

### Chi tiết từng API:
1. **`POST /api/auth/request-otp` (`fn_auth_request_otp`):**
   - Khi người dùng bấm *"Quên mật khẩu?"* trên màn hình đăng nhập và điền email.
   - Node này sinh ra một mã xác thực ngẫu nhiên 6 chữ số có hiệu lực trong **5 phút**, lưu vào RAM và gọi dịch vụ Gmail SMTP gửi trực tiếp mã OTP đến hộp thư của người dùng.
2. **`POST /api/auth/reset-password` (`fn_auth_reset_password`):**
   - Tiếp nhận mã OTP và mật khẩu mới từ người dùng.
   - Đối chiếu OTP: nếu đúng mã và còn hạn $\rightarrow$ mã hóa mật khẩu mới bằng thuật toán bảo mật `scrypt` (chống lộ mật khẩu thô) và lưu vào cơ sở dữ liệu `control.local.json`.
3. **`GET /api/admin/overview` (`fn_admin_overview`):**
   - Trả về thống kê tổng thể cho trang Quản trị viên: tổng số khách hàng, tổng số thiết bị giàn phơi, danh sách phân bổ từng tài khoản đang sở hữu những thiết bị nào.
4. **`POST /api/admin/provision` (`fn_admin_provision`):**
   - Tiếp nhận form cấp phát thiết bị từ Admin: Họ tên, Email khách hàng, Mật khẩu khởi tạo, Danh sách các sào phơi được gán (`assigned_devices: ["esp32_01", "esp32_02"]`).
   - Cập nhật đồng bộ vào cả Firestore và file cấu hình cục bộ.
5. **`POST /api/alert/demo` (`fn_alert_demo`):**
   - Được gọi khi bạn nhấn các nút thử nghiệm thời tiết (**Mưa rào**, **Ẩm kéo dài**) trên Web.
   - Nhận mã sự kiện và lập tức gửi 1 email cảnh báo thật về địa chỉ Gmail `tranminhtriet2406@gmail.com` để phục vụ trình diễn tính năng trực tiếp.

---

## Khối 7: Giao diện Web Toàn diện (ui_stitch_webapp)

Node này có ID là `ui_stitch_webapp` (loại `ui_template`). Đây là nơi lưu trữ **toàn bộ giao diện Single Page Application (SPA)** của AeroDry:

1. **Phần Giao diện (HTML5 & CSS3):**
   - Chế độ Dark / Light Mode tự động điều chỉnh độ tương phản.
   - Thanh Header gắn thương hiệu **AeroDry IoT**, huy hiệu người dùng và nút **Đăng xuất**.
   - Dải banner khẩn cấp: Banner đỏ (Cảnh báo mưa) và Banner xanh gradient (Đếm ngược thời gian quạt hẹn giờ).
   - Popup đối thoại thông minh (`#ad-humidity-dialog`): Chủ động hỏi người dùng có muốn bật quạt đối lưu khi độ ẩm cao kéo dài $\ge 85\%$.
   - Bộ thẻ đồng hồ đo (Nhiệt độ, Độ ẩm, Cảm biến Mưa, Sóng WiFi).
   - Bảng nút bấm điều khiển giàn phơi (Mở sào ra phơi, Thu sào vào hiên, Công tắc Quạt, Công tắc Đèn).
   - Bảng thử nghiệm mô phỏng các trạng thái thời tiết (**Nắng ráo**, **Ẩm kéo dài**, **Mưa rào**, **Mưa rào lớn**).
   - Biểu đồ thời gian thực với **Hiệu ứng Skeleton Pulse Loader**.
   - Màn hình Quản trị viên (**Admin Console**) với bảng danh sách khách hàng và form cấp phát sào.
2. **Phần Logic Điều Khiển Client (`control.js`):**
   - Đảm bảo các nút bấm phản hồi mượt mà ở cả chế độ thật và chế độ mô phỏng.
   - Đảm bảo ràng buộc an toàn: **Quạt chỉ được bật khi sào ở `Dưới hiên`**. Nếu sào mở ra `Ngoài trời` thì quạt tự tắt ngay.
   - Quản lý đồng hồ đếm ngược hẹn giờ quạt sấy (Countdown Timer `mm:ss`), hết giờ tự động ngắt quạt.

---

# 3. TẤT CẢ VỀ THÔNG BÁO ĐẨY PUSHSAFER

---

## PushSafer đã hoạt động chưa?

> [!IMPORTANT]
> **CÂU TRẢ LỜI: PUSHSAFER ĐÃ HOÀN TOÀN HOẠT ĐỘNG 100%!**

Hệ thống đã được tích hợp sẵn mã nguồn kết nối PushSafer API tại [`nodered_data/lib/services/notificationService.js`](file:///D:/III_HK1/VL/Project/nodered_data/lib/services/notificationService.js#L284-L340). Trong file cấu hình bảo mật `.env`, Private Key hợp lệ đã được cài đặt:

```bash
PUSHSAFER_PRIVATE_KEY=OfdbAKgEgEJHJ2UQOYd9
PUSHSAFER_DEVICE_ID=a
```

Khi kiểm tra kết nối thực tế tới máy chủ PushSafer quốc tế (`https://www.pushsafer.com/api`), máy chủ đã trả về phản hồi thành công tuyệt đối:
```json
{
  "status": 1,
  "success": "message transmitted",
  "available": 24,
  "message_ids": "77504940:110945"
}
```
*(Hiện tài khoản đang có sẵn 24 lượt gửi push có bản quyền).*

---

## Cách đăng ký & Cấu hình PushSafer cho thiết bị điện thoại

Để điện thoại của bạn (hoặc của thầy cô/ban giám khảo) nhận được chuông và tin nhắn đẩy khẩn cấp khi hệ thống phát hiện mưa, bạn chỉ cần thực hiện 4 bước đơn giản sau:

```mermaid
flowchart TD
    Step1["Bước 1: Cài ứng dụng PushSafer trên điện thoại\n(iOS: App Store | Android: Google Play)"] --> Step2["Bước 2: Mở app & Đăng nhập tài khoản"]
    Step2 --> Step3["Bước 3: Lấy Private Key hoặc Device ID trên pushsafer.com"]
    Step3 --> Step4["Bước 4: Cập nhật vào file .env trong dự án"]
```

### Bước 1: Tải ứng dụng trên điện thoại
- **Với iPhone / iPad:** Vào App Store ➔ Tìm kiếm **`Pushsafer`** ➔ Tải về máy.
- **Với điện thoại Android:** Vào Google Play ➔ Tìm kiếm **`Pushsafer`** ➔ Tải về máy.

### Bước 2: Đăng ký tài khoản PushSafer (Miễn phí)
1. Truy cập trang chủ: [https://www.pushsafer.com](https://www.pushsafer.com)
2. Bấm **Register** và tạo tài khoản bằng email của bạn.
3. Mở ứng dụng PushSafer trên điện thoại lên và **Đăng nhập** bằng tài khoản vừa tạo.
4. Khi đăng nhập thành công, điện thoại của bạn sẽ được máy chủ PushSafer tự động nhận diện và gán một **Mã thiết bị (Device ID)**.

### Bước 3: Lấy Private Key
1. Trên website [pushsafer.com](https://www.pushsafer.com), đăng nhập và vào trang **Dashboard**.
2. Tại đây bạn sẽ thấy dòng chữ:
   - **Private or Alias Key:** Là một chuỗi gồm 20 ký tự (Ví dụ: `OfdbAKgEgEJHJ2UQOYd9`).
   - **Registered Devices:** Hiển thị tên điện thoại của bạn kèm ID (Ví dụ: `iPhone của Triết - ID: 110945`).

### Bước 4: Khai báo vào file `.env` của dự án
Mở file `.env` ở thư mục gốc của dự án và cập nhật:
```env
# Nhập Private Key bạn lấy ở Dashboard PushSafer:
PUSHSAFER_PRIVATE_KEY=OfdbAKgEgEJHJ2UQOYd9

# Cấu hình thiết bị nhận tin:
# - Để 'a' nếu muốn TẤT CẢ các điện thoại đăng nhập tài khoản đều nhận tin cùng lúc.
# - Hoặc điền chính xác ID thiết bị (ví dụ: 110945) nếu chỉ muốn gửi cho 1 máy cụ thể.
PUSHSAFER_DEVICE_ID=a

# Cấu hình chuông và icon:
PUSHSAFER_ICON=11        # Icon cảnh báo hình đám mây mưa
PUSHSAFER_SOUND=10       # Âm thanh còi báo động khẩn cấp
PUSHSAFER_VIBRATION=2    # Rung mạnh 2 nhịp
```

---

## Kịch bản & Trải nghiệm thực tế khi điện thoại nhận Push

Khi hệ thống hoạt động, thông báo đẩy PushSafer sẽ được kích hoạt trong **2 trường hợp khẩn cấp**:

1. **Trường hợp 1 - Tự động thu sào do mưa (`AUTO_RAIN_RETRACT`):**
   - **Nguyên nhân:** Đang ở chế độ Tự động, cảm biến phát hiện nước mưa $\ge 30\%$ hoặc độ ẩm $\ge 85\%$.
   - **Hành vi trên điện thoại:** Điện thoại sẽ phát chuông báo động, rung mạnh và xuất hiện thông báo:
     > **Tiêu đề:** `AeroDry (G21_24C11) [esp32_01]: Cảnh báo thu sào tự động do mưa`  
     > **Nội dung:**  
     > • Nguyên nhân: Thu sào tự động do phát hiện mưa  
     > • Mức ướt: 82% | Độ ẩm: 90% | Nhiệt độ: 26°C  
     > • Tổng thời gian đã phơi (mẻ BATCH_01): 00:45:10  
     > • Sào phơi đã được tự động đưa vào dưới mái hiên an toàn.
2. **Trường hợp 2 - Đang phơi Thủ công mà trời mưa (`MANUAL_RAIN_WARNING`):**
   - **Nguyên nhân:** Người dùng đang mở sào ngoài trời ở chế độ Manual nhưng bất ngờ trời đổ mưa lớn.
   - **Hành vi trên điện thoại:** Còi báo động hú liên tục trên điện thoại:
     > **Tiêu đề:** `AeroDry (G21_24C11) [esp32_01]: CẢNH BÁO: Đang mưa nhưng sào ở chế độ Manual!`  
     > **Nội dung:** Vui lòng mở Dashboard AeroDry để thu sào hoặc chuyển lại chế độ Tự động (Auto) ngay.

---

*(Tài liệu được lập và lưu trữ tại thư mục dự án `HUONG_DAN_TOAN_DIEN_NODE_RED_VA_PUSHSAFER.md`)*
