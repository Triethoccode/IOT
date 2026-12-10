# HƯỚNG DẪN CẤU HÌNH CHẠY MẠCH THẬT & GIẢI THÍCH KIẾN TRÚC HỆ THỐNG AERODRY IOT
> **Dành cho thành viên dự án:** Hướng dẫn từ A đến Z cách đấu nối, nạp code, cấu hình để mạch thật ESP32 chạy trực tiếp với Web Dashboard, cùng lời giải thích cặn kẽ về lý do phân chia 2 lớp (ESP32 <-> Node-RED <-> Backend Cloud).

---

## PHẦN 1: TẠI SAO PHẢI PHÂN RA NHIỀU LỚP (KIẾN TRÚC HỆ THỐNG)?

Bạn thắc mắc: *"Tại sao không code hết trên Node-RED hoặc code hết trên ESP32 mà phải chia ra lớp trên lớp dưới?"*

Một hệ thống IoT công nghiệp thực tế **bắt buộc phải chia tách trách nhiệm (Separation of Concerns)** thành các tầng chuyên biệt:

```
[ TẦNG 1: MẠCH CỨNG ESP32 (EDGE HARDWARE) ]
     │  ▲
     │  │ MQTT Pub/Sub (broker.hivemq.com)
     ▼  │
[ TẦNG 2: EDGE GATEWAY & GIAO DIỆN WEB (NODE-RED) ]
     │  ▲
     │  │ Gọi nội bộ qua functionGlobalContext / REST API
     ▼  │
[ TẦNG 3: CLOUD DATABASE & THÔNG BÁO (BACKEND SERVICES) ]
  (Firestore aerodry-iot, Gmail SMTP, PushSafer API)
```

### 1. Tầng 1: Mạch cứng ESP32 (Tầng Thiết bị - Edge Firmware)
* **Vị trí file:** `esp32_aerodry/`
* **Nhiệm vụ duy nhất:** Đọc cảm biến vật lý, điều khiển động cơ Servo / Relay quạt / Đèn LED, và phản ứng **thời gian thực (Real-time)**.
* **Tại sao không để Node-RED làm việc này?**
  * **An toàn khi mất mạng (Fail-Safe):** Nếu trời mưa bão mà mạng Wi-Fi bị đứt, ESP32 phải tự động thu sào vào mái hiên ngay lập tức dựa trên thuật toán FSM (Finite State Machine) cục bộ. Nếu chờ máy tính Node-RED ra lệnh thì quần áo đã ướt sũng hoặc sào bị gãy.
  * **Tốc độ đọc tín hiệu:** Cảm biến mưa cần quét mỗi 250ms, chống dội nút nhấn vật lý cần 50ms, ngắt phần cứng điều khiển góc quay Servo cần độ chính xác micro-giây mà chỉ vi điều khiển mới làm được.

### 2. Tầng 2: Node-RED Edge Gateway & Web UI (Tầng Cổng Điều Khiển & Giao Diện)
* **Vị trí file:** `nodered_data/flows.json`, `nodered_data/lib/control-gateway.js`, `nodered_data/ui/control.js`
* **Nhiệm vụ:**
  * Cung cấp Web Dashboard trực quan cho người dùng đăng nhập trên điện thoại/laptop (`http://localhost:1880/ui`).
  * **Bảo mật & Phân quyền (Auth & Session):** Quản lý đăng nhập, mã hóa mật khẩu Scrypt, cấp phát token phiên làm việc, phân biệt tài khoản Admin và Khách hàng.
  * **Chống lệnh rác / Chống tấn công lặp lại (Replay Attack):** Khi bạn bấm nút trên Web, Node-RED tạo ra một gói lệnh có mã ID duy nhất (`cmd_id`), thời gian sống (`ttl = 5 giây`), và yêu cầu thiết bị gửi lại ACK xác nhận. Nếu mạng chập chờn gửi chậm sau 10 giây, lệnh sẽ bị hủy để sào không tự ý thò ra thụt vào bất thường.

### 3. Tầng 3: Backend Cloud & Notification Services (Đã thống nhất nằm trong `nodered_data/lib/services/`)
* **Vị trí file:** `nodered_data/lib/services/` (được Node-RED nạp trực tiếp qua `settings.js` bằng `global.get("aeroDryBackend")`).
* **Nhiệm vụ:**
  * **Lưu trữ dữ liệu dài hạn:** Lưu vào Google Cloud Firestore (`telemetry`, `drying_sessions`, `events`, `users`, `devices`) để xem lại biểu đồ lịch sử 24h và đối soát dữ liệu ngay cả khi tắt máy tính.
  * **Thông báo khẩn cấp:** Gửi Email SMTP về Gmail của bạn và gửi thông báo đẩy rung chuông điện thoại (PushSafer) khi sào gặp mưa hoặc độ ẩm cao kéo dài.
  * **Không làm nghẽn Web:** Tách riêng tầng này giúp việc gửi email hoặc ghi database Cloud diễn ra bất đồng bộ, bấm nút trên web vẫn phản hồi tức thì 0.1 giây mà không bị đơ trình duyệt.

---

## PHẦN 2: SƠ ĐỒ ĐẤU DÂY PHẦN CỨNG MẠCH THẬT (ESP32)

Dưới đây là bảng chân GPIO đã được cấu hình sẵn trong code `esp32_aerodry/config.h`:

| Thiết bị ngoại vi | Chân ESP32 | Chế độ / Ghi chú |
| :--- | :--- | :--- |
| **Cảm biến DHT11** (Nhiệt & Ẩm) | **GPIO 4** | Chân tín hiệu Data (có trở kéo 4.7k - 10k lên 3.3V/5V) |
| **Cảm biến Mưa** (Tấm plate) | **GPIO 34** | Chân **AO** (Analog Output, ADC1 chống xung đột Wi-Fi) |
| **Quang trở LDR** (Ánh sáng) | **GPIO 35** | Chân **AO** (Analog Output, ADC1 chống xung đột Wi-Fi) |
| **Động cơ Servo** (SG90 / MG90S) | **GPIO 25** | Tín hiệu PWM (Dây cam/vàng: GPIO 25, Đỏ: 5V, Nâu: GND) |
| **Relay Quạt sấy 5V** | **GPIO 16** | Tín hiệu IN (Relay kích mức LOW: LOW = Bật quạt, HIGH = Tắt) |
| **Đèn LED Mái hiên** | **GPIO 5** | Cực dương qua trở 220Ω (HIGH = Sáng đèn) |
| **Nút 1: Mở sào thủ công** | **GPIO 15** | Nút nhấn nối vào GND (Code dùng `INPUT_PULLUP`) |
| **Nút 2: Thu sào thủ công** | **GPIO 18** | Nút nhấn nối vào GND (Code dùng `INPUT_PULLUP`) |
| **Nút 3: Reset mẻ phơi mới** | **GPIO 33** | Nút nhấn nối vào GND (Code dùng `INPUT_PULLUP`) |
| **Nút 4: Bật/tắt quạt sấy** | **GPIO 19** | Nút nhấn nối vào GND (Code dùng `INPUT_PULLUP`, nhấn đảo trạng thái) |
| **Màn hình LCD1602 I2C** | **SDA = GPIO 21**<br>**SCL = GPIO 22** | Module I2C (Địa chỉ mặc định: `0x27`, nguồn 5V) |

---

## PHẦN 3: CÁC VỊ TRÍ CẦN LÀM & CẤU HÌNH ĐỂ MẠCH THẬT CHẠY

Toàn bộ hệ thống dùng chung thiết bị thật là **`esp32_01`** và Broker MQTT công cộng **`broker.hivemq.com`**. Bạn chỉ cần kiểm tra đúng các vị trí sau:

### Vị trí 1: Kiểm tra cấu hình trong Firmware ESP32
* **File:** [esp32_aerodry/config.h](file:///D:/III_HK1/VL/Project/esp32_aerodry/config.h#L9-L105)
* **Các thông số chuẩn đã có sẵn:**
  ```cpp
  #define GROUP_ID            "G21_24C11"
  #define DEVICE_ID           "esp32_01"          // Mã sào thật của bạn
  #define MQTT_BROKER_DEFAULT "broker.hivemq.com" // Broker MQTT
  #define MQTT_PORT_DEFAULT   1883
  ```
  *(Không cần sửa gì cả, trừ khi bạn muốn đổi chân cắm GPIO theo mạch bạn hàn).*

### Vị trí 2: Nạp code vào board ESP32
1. Cắm cáp USB nối ESP32 với máy tính.
2. Mở dự án bằng **PlatformIO** trong VS Code hoặc **Arduino IDE**:
   - Nếu dùng Arduino IDE: Cần cài đặt các thư viện: `PubSubClient`, `WiFiManager`, `ArduinoJson` (v7), `ESP32Servo`, `LiquidCrystal_I2C`, `DHT sensor library`.
3. Bấm **Upload** (hoặc nút nạp code) và đợi nạp xong 100%.

### Vị trí 3: Cấp Wi-Fi cho ESP32 chạy lần đầu
1. Sau khi nạp code và cấp nguồn, ESP32 khởi động. Nếu chưa từng lưu Wi-Fi, màn hình LCD sẽ hiện chữ `Config Portal` và ESP32 phát Wi-Fi tên `AeroDry_AP_...` (hoặc mở cổng cấu hình).
2. Dùng điện thoại kết nối vào Wi-Fi của ESP32 phát ra.
3. Trang cấu hình hiện lên -> Chọn Wi-Fi nhà bạn và điền mật khẩu Wi-Fi.
4. Bấm **Save**. ESP32 sẽ khởi động lại và kết nối vào Internet.

### Vị trí 4: Kiểm tra tài khoản điều khiển sào thật trên Web
* **File cấu hình tài khoản:** [nodered_data/control.local.json](file:///D:/III_HK1/VL/Project/nodered_data/control.local.json)
* Tài khoản đang sở hữu sào thật `esp32_01`:
  - **Email:** `tranminhtriet2406@gmail.com`
  - **Thiết bị gán:** `esp32_01`
* Nếu bạn muốn dùng mật khẩu mới, trên màn hình Web `http://localhost:1880/ui`, bấm nút **"Quên mật khẩu?"** -> Điền email `tranminhtriet2406@gmail.com` để nhận mã OTP qua Gmail và tự đặt mật khẩu bạn muốn!

---

## PHẦN 4: TOÀN BỘ KỊCH BẢN DEMO THỰC TẾ TRÊN MẠCH THẬT

Khi đem mạch đi báo cáo hoặc chấm demo, bạn thực hiện đúng các bước sau để thấy toàn bộ hệ thống hoạt động trơn tru:

### Bước 1: Khởi động hệ thống trên máy tính
Mở terminal tại thư mục dự án và chạy:
```powershell
npm start
```
Node-RED sẽ chạy tại `http://localhost:1880/` và giao diện Web sẵn sàng tại `http://localhost:1880/ui`.

### Bước 2: Cấp nguồn cho mạch thật ESP32
- Cắm nguồn sạc điện thoại 5V hoặc cổng USB máy tính vào ESP32.
- Nhìn màn hình LCD1602: Sẽ hiển thị trạng thái IP, nhiệt độ, độ ẩm và thông báo kết nối HiveMQ thành công.

### Bước 3: Đăng nhập Web và xem dữ liệu thật nhảy tức thì
1. Truy cập [http://localhost:1880/ui](http://localhost:1880/ui).
2. Đăng nhập bằng `tranminhtriet2406@gmail.com`.
3. **Hiện tượng quan sát:**
   - Trạng thái góc trên chuyển sang màu xanh: **`🟢 ONLINE`**.
   - Kim đo nhiệt độ và độ ẩm trên Web hiển thị đúng giá trị DHT11 thực tế ngoài phòng.
   - Thời gian đếm mẻ phơi bắt đầu nhảy giây: `00:00:01`, `00:00:02`...

### Bước 4: Demo điều khiển Web -> Tác động mạch thật
1. **Thử nghiệm điều khiển Servo:**
   - Bấm nút **"Thu sào (0°)"** trên Web -> Nghe tiếng còi/servo quay về vị trí 0 độ dưới mái hiên.
   - Bấm nút **"Mở sào (90°)"** trên Web -> Servo quay ra 90 độ đón nắng.
2. **Thử nghiệm Quạt:**
   - Bấm bật quạt trên Web -> Relay trên mạch kêu "tạch" và quạt bắt đầu quay.

### Bước 5: Demo mạch thật phản ứng môi trường -> Báo động lên Cloud & Web
1. **Giả lập trời mưa:**
   - Nhỏ 1 giọt nước vào tấm cảm biến mưa trên mạch thật.
   - **Mạch tự động xử lý ngay tại chỗ (FSM cục bộ):** Mạch lập tức quay servo thu sào vào 0 độ, bật quạt sấy, màn hình LCD đổi sang cảnh báo mưa `MUA_RAO_LON`.
   - **Dữ liệu đồng bộ lên Web & Cloud:** 
     - Web hiện thanh thông báo đỏ: *⛈️ Phát hiện trời mưa! Đã tự động thu sào vào mái hiên.*
     - Google Cloud Firestore lưu sự kiện vào bảng `events`.
     - Hệ thống kích hoạt gửi email cảnh báo tự động về hòm thư Gmail của bạn kèm thông báo đẩy qua điện thoại (PushSafer)!

### Bước 6: Demo tài khoản Admin quản lý thiết bị
1. Đăng xuất khỏi tài khoản cá nhân.
2. Đăng nhập bằng tài khoản Quản trị:
   - **Email:** `admin@aerodry.vn`
   - **Mật khẩu:** `Admin@123456`
3. Màn hình mở thẳng vào **Cổng Quản Trị Hệ Thống**:
   - Thấy ngay sào `esp32_01` đang hiển thị trạng thái `🟢 ONLINE` thuộc sở hữu của `tranminhtriet2406@gmail.com`.
   - Dùng thanh search gõ `esp32_01` hoặc `triet` để xem tính năng lọc tức thì.
   - Nhập một email khách hàng mới vào form cấp phát và bấm nút lưu để thấy hệ thống cấp tài khoản tự động.

---
*Tài liệu này được tạo tự động để hỗ trợ bạn nắm vững toàn bộ kiến trúc và quy trình chạy mạch thật. Đọc xong bạn có thể xóa file này bất cứ lúc nào!*
