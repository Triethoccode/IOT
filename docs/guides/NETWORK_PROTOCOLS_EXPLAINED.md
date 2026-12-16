# Tổng Hợp Hệ Thống Giao Thức Mạng (TCP, UDP, MQTT, WebSocket, HTTP/S, SMTP) — AeroDry IoT

> **Nhóm 21 – Lớp 24C11 | Học phần: Vật lý cho Công nghệ Thông tin (PHY00007)**  
> **Mục đích:** Giải thích rõ bản chất **tại sao dùng TCP cho luồng dữ liệu IoT/Web/Cloud**, **tại sao dùng UDP cho NTP/DNS/DHCP**, cách **tìm cấu hình trong mã nguồn** để chứng minh từng giao thức, và tóm tắt nhanh cho buổi vấn đáp.

---

## 1. Hiểu Nhanh Sự Khác Nhau Giữa TCP và UDP (Tầng Transport — Layer 4)

| Tiêu chí | **TCP** *(Transmission Control Protocol)* | **UDP** *(User Datagram Protocol)* |
| :--- | :--- | :--- |
| **Ví dụ đời thực** | **Gọi điện thoại / gửi thư bảo đảm:** phải "Alo" xác nhận 2 đầu thông nhau (bắt tay 3 bước), câu nói bị rớt thì yêu cầu nhắc lại, đảm bảo đến đủ và đúng thứ tự. | **Hỏi giờ người đi đường / phát loa:** hỏi 1 câu ngắn, không cần bắt tay trước; nếu người kia không nghe thấy thì hỏi lại câu mới cho nhanh. |
| **Thiết lập kết nối** | Có bắt tay 3 bước (`SYN → SYN-ACK → ACK`) rồi mới truyền dữ liệu. | Không bắt tay (Connectionless) — đóng gói là bắn đi ngay. |
| **Độ tin cậy & Thứ tự** | Đảm bảo **không mất gói, không rách dữ liệu, đúng thứ tự byte** (tự động gửi lại nếu mất). | **Không đảm bảo** gửi lại nếu mất (tầng ứng dụng tự gửi lại gói mới nếu cần). |
| **Tốc độ & Chi phí** | Header lớn hơn (≥ 20 byte), có độ trễ bắt tay & chờ ACK. | Header siêu nhẹ (8 byte), **độ trễ cực thấp**, hỗ trợ phát quảng bá (*Broadcast*). |
| **Trong AeroDry dùng cho** | **100% luồng dữ liệu nghiệp vụ:** MQTT, WebSocket, HTTP REST API, Firestore (gRPC/HTTPS), ThingSpeak (HTTPS), PushSafer (HTTPS), Email (SMTP). | **Dịch vụ hạ tầng mạng trên ESP32:** NTP (đồng bộ giờ), DNS (dịch tên miền), DHCP (xin IP từ Router Wi-Fi). |

---

## 2. Tại Sao Dùng TCP Cho Các Luồng Chính?

| Giao thức ứng dụng | Chạy trên | Cổng | Tại sao BẮT BUỘC dùng TCP? |
| :--- | :---: | :---: | :--- |
| **MQTT** *(ESP32 ↔ HiveMQ ↔ Node-RED)* | **TCP** | `1883` | Một gói JSON Telemetry từ ESP32 dài ~1 KB, lệnh điều khiển (`cmd`) hay phiên phơi (`session`) **không được phép bị rách nửa chừng hay lộn thứ tự ký tự JSON** (sai 1 dấu `}` là hỏng toàn bộ JSON). Đồng thời MQTT cần giữ 1 kết nối TCP bền để Broker phát hiện ESP32 mất điện đột ngột và tự bắn **LWT (`OFFLINE`)**. |
| **WebSocket (Socket.IO)** *(Trình duyệt `/ui` ↔ Node-RED)* | **TCP** | `1880` | Giữ 1 đường ống **song công 2 chiều (Full-Duplex)** liên tục: Web gửi `login_action`, `device_command` lên; Node-RED đẩy Telemetry 2.5s, Alert, ACK, Connection xuống. Cần tin cậy tuyệt đối (không thể mất ký tự trong mật khẩu hay lệnh điều khiển). |
| **HTTP REST API** *(Trình duyệt ↔ Tab 4)* | **TCP** | `1880` | Trả về các gói JSON lớn (lịch sử 24h có tới 1.440 điểm biểu đồ, danh sách thiết bị Admin) — cần TCP tự chia nhỏ thành nhiều phân đoạn (*segments*) và ghép lại nguyên vẹn đúng thứ tự trên trình duyệt. |
| **gRPC / HTTPS (TLS)** *(Firestore, ThingSpeak, PushSafer)* | **TCP** | `443` | Bắt buộc mã hóa **TLS/SSL** để bảo vệ khóa `firebase_key.json`, `PUSHSAFER_PRIVATE_KEY`, `THINGSPEAK_API_KEY`; TLS chuẩn chạy trên kết nối TCP tin cậy. |
| **SMTP (STARTTLS)** *(Node-RED → Gmail)* | **TCP** | `587` | Gửi Email cảnh báo mưa và mã OTP khôi phục mật khẩu là chuỗi hội thoại lệnh–phản hồi theo thứ tự (`EHLO → STARTTLS → AUTH → DATA`) và phải mã hóa thông tin đăng nhập Gmail. |

> **Câu hỏi mẹo thầy hay hỏi:** *"Tại sao MQTT của em chọn **QoS 0** (có thể mất gói) mà bên dưới lại vẫn là **TCP** (đảm bảo không mất gói)?"*  
> **Trả lời chuẩn:** TCP chỉ đảm bảo không mất/không rách byte trên **1 phiên kết nối mạng đang sống** giữa 2 đầu (ESP32 ↔ Broker). Còn **MQTT QoS 0** là ở **tầng ứng dụng**: nếu ESP32 vừa bắn gói đi thì kết nối bị đứt đột ngột hoặc Broker quá tải, tầng MQTT không lưu đĩa để gửi bù sau khi nối lại (khác với QoS 1/2). Vì Telemetry gửi lặp mỗi 2.5s nên dùng QoS 0 cho nhẹ và nhanh, còn dữ liệu JSON trên đường truyền vẫn được TCP bảo vệ trọn vẹn!

---

## 3. Tại Sao Dùng UDP Cho NTP, DNS và DHCP Trên ESP32?

Bạn sẽ hiểu ngay UDP khi nhìn đúng **3 bài toán cụ thể** trên mạch ESP32 (những việc này **không phải code bạn tự mở socket UDP thủ công**, mà do thư viện hệ thống ESP32 / LwIP tự động dùng UDP bên dưới):

### 3.1. NTP — Đồng bộ giờ thực (`pool.ntp.org`, **UDP cổng 123**)
- **ESP32 cần làm gì?** Khi vừa nối Wi-Fi, ESP32 hỏi máy chủ NTP *"Bây giờ là mấy giờ (Unix epoch)?"* để gắn `timestamp` thật cho `telemetry`, `drying_sessions` và kiểm tra lệnh điều khiển chưa quá hạn TTL 5 giây (`firmware/command_protocol.h:46`).
- **Tại sao PHẢI dùng UDP mà KHÔNG dùng TCP?**
  - **Độ chính xác thời gian:** Nếu dùng TCP, phải tốn thời gian bắt tay 3 bước, và nếu gói trả lời bị rớt rồi TCP gửi lại sau 2–3 giây thì **con số thời gian trong gói đó đã bị cũ/sai lệch mất rồi!**
  - Với UDP, ESP32 gửi đúng **1 gói 48 byte** và nhận lại **1 gói 48 byte** trong vài mili-giây; nếu chẳng may rớt gói thì bỏ luôn, vài giây sau hỏi lại 1 gói mới tinh chính xác hơn nhiều.

### 3.2. DNS — Dịch tên miền sang địa chỉ IP (**UDP cổng 53**)
- **ESP32 cần làm gì?** Trong code ghi tên miền `"broker.hivemq.com"` và `"pool.ntp.org"`, nhưng card mạng chỉ gửi được tới **địa chỉ IP** (ví dụ `3.122.x.x`). ESP32 phải hỏi DNS Server *"IP của `broker.hivemq.com` là gì?"*.
- **Tại sao dùng UDP?** Câu hỏi và câu trả lời đều siêu nhỏ (~50–100 byte), nằm gọn trong 1 gói UDP. Nếu cứ mỗi lần hỏi 1 tên miền mà phải bắt tay 3 bước TCP rồi đóng kết nối 4 bước thì quá chậm và lãng phí RAM cho vi điều khiển như ESP32.

### 3.3. DHCP — Xin cấp địa chỉ IP từ Router Wi-Fi (**UDP cổng 67 / 68**)
- **ESP32 cần làm gì?** Lúc vừa kết nối vào Wi-Fi nhà bạn, ESP32 **chưa hề có địa chỉ IP** (IP đang là `0.0.0.0`). Nó cần xin Router cấp cho 1 IP nội bộ (ví dụ `192.168.1.146`).
- **Tại sao BẮT BUỘC dùng UDP (không thể dùng TCP)?**
  - TCP là kết nối 1-đối-1 đòi hỏi **cả 2 bên đều phải có địa chỉ IP trước** mới bắt tay được.
  - Khi chưa có IP, ESP32 buộc phải dùng **UDP Broadcast** gửi tới địa chỉ `255.255.255.255` (*"Có Router DHCP nào trong mạng không, cấp cho tôi 1 cái IP!"*). Chỉ có UDP mới hỗ trợ gửi quảng bá (*Broadcast*) như vậy!
  - Ngoài ra khi ESP32 bật chế độ cấu hình Wi-Fi `WiFiManager` (phát sóng `AeroDry_Config_AP`), bản thân ESP32 chạy DHCP + DNS Server trên **UDP** để cấp IP cho điện thoại của bạn kết nối vào nhập mật khẩu Wi-Fi.

---

## 4. Xem Cấu Hình Ở Đâu Để Biết Nó Dùng TCP Hay UDP?

Trong lập trình thực tế (Arduino ESP32 & Node.js), bạn **không cần ghi chữ `"TCP"` hay `"UDP"` trực tiếp trong file `.env`** mà nhận biết ngay thông qua **tên giao thức URL, số cổng (port) và lớp thư viện (class/module)** được gọi:

### 4.1. Cách tra trong mã nguồn dự án

| Thành phần | Transport | Xem cấu hình ở file & dòng nào? | Dấu hiệu nhận biết TCP / UDP |
| :--- | :---: | :--- | :--- |
| **MQTT trên ESP32** | **TCP** | • `firmware/esp32_aerodry.ino:25-26, 168`<br>• `firmware/config.h:108` (`MQTT_PORT_DEFAULT 1883`) | Dùng lớp **`WiFiClient`** (lớp TCP socket chuẩn của Arduino ESP32 — nếu là UDP sẽ phải dùng lớp `WiFiUDP`) truyền vào `PubSubClient g_mqtt(g_wifiClient)` kết nối port **`1883`**. |
| **MQTT trên Node-RED & Backend** | **TCP** | • `nodered_data/flows.json` (`mqtt_broker_hivemq`)<br>• `nodered_data/settings.js:46-47`<br>• `backend/services/config.js:16` | Scheme URL là **`mqtt://broker.hivemq.com:1883`** (chuẩn MQTT over TCP; `usetls: false`, port `1883`). |
| **WebSocket & HTTP REST API** | **TCP** | • `nodered_data/settings.js:175` (`uiPort: 1880`)<br>• `nodered_data/flows.json` (Tab 2 `ui_template`, Tab 4 `http in`) | Express HTTP server + Socket.IO của `node-red-dashboard` lắng nghe trên **TCP port `1880`**. |
| **Cloud Firestore** | **TCP (TLS)** | • `backend/services/firestoreService.js:33-57` (`firebase-admin`) | Firebase Admin SDK gọi Google Cloud Firestore qua **gRPC / HTTPS over TLS/TCP port `443`**. |
| **ThingSpeak & PushSafer** | **TCP (TLS)** | • `backend/services/config.js:45, 72`<br>• `backend/services/notificationService.js:441` (`https.request`)<br>• `backend/services/thingspeakService.js:160` (`fetch`) | URL bắt đầu bằng **`https://`** + module `https` của Node.js → **HTTPS over TLS/TCP port `443`**. |
| **Email SMTP** | **TCP (STARTTLS)** | • `backend/services/config.js:54-59`<br>• `backend/services/notificationService.js:500-509`<br>• `backend/auth/auth-service.js:45-50` | `nodemailer.createTransport({ host: 'smtp.gmail.com', port: 587 })` → **SMTP over TCP port `587`**. |
| **NTP trên ESP32** | **UDP** | • `firmware/esp32_aerodry.ino:167`:<br>`configTime(0, 0, "pool.ntp.org", "time.nist.gov");` | Hàm `configTime()` của lõi ESP32 gọi dịch vụ **SNTP trong ngăn xếp LwIP**, luôn giao tiếp chuẩn **RFC 4330 qua UDP port `123`**. |
| **DHCP & DNS trên ESP32** | **UDP** | • `firmware/esp32_aerodry.ino:4, 163-165` (`WiFiManager`, `WiFi.setAutoReconnect(true)`) | Thư viện `WiFi` / `WiFiManager` của ESP32 dùng LwIP thực thi **DHCP (UDP `67/68`)** khi nối Wi-Fi và **DNS (UDP `53`)** khi phân giải `broker.hivemq.com`, `pool.ntp.org`. |

### 4.2. Cách kiểm chứng sống trên Windows (khi chạy `npm start`)
Bạn có thể chạy ngay lệnh PowerShell sau để thấy trực tiếp các kết nối TCP đang mở của Node-RED:
```powershell
# Xem Node-RED đang mở cổng TCP 1880 (HTTP/WebSocket)
Get-NetTCPConnection -LocalPort 1880 | Format-Table LocalAddress,LocalPort,RemoteAddress,RemotePort,State

# Xem kết nối TCP đang nối ra HiveMQ Broker (cổng 1883)
Get-NetTCPConnection -RemotePort 1883 | Format-Table LocalAddress,LocalPort,RemoteAddress,RemotePort,State
```
*(Nếu muốn soi cả gói UDP cổng `53`/`67`/`123` từ ESP32, có thể dùng **Wireshark** lọc `udp.port == 123 || udp.port == 53 || mqtt || websocket`.)*

---

## 5. Sơ Đồ Tổng Hợp Giao Thức Toàn Hệ Thống

```text
                        ┌──────────────────────────────────────────────┐
                        │             MẠCH CỨNG ESP32                  │
                        │  • Hạ tầng mạng (UDP):                       │
                        │      DHCP (67/68), DNS (53), NTP (123)       │
                        │  • Dữ liệu IoT (TCP): WiFiClient + PubSub    │
                        └──────────────────────┬───────────────────────┘
                                               │ MQTT over TCP (Port 1883)
                                               ▼
                        ┌──────────────────────────────────────────────┐
                        │      MQTT Broker (broker.hivemq.com)         │
                        └──────────────────────┬───────────────────────┘
                                               │ MQTT over TCP (Port 1883)
                                               ▼
┌──────────────────────────────┐  WebSocket (TCP 1880, 2 chiều)  ┌───────────────────────────────┐
│   Trình duyệt Web (/ui)      │◄───────────────────────────────►│      Node-RED Backend         │
│   (frontend/control.js)      │  HTTP REST API (TCP 1880, Tab 4)│      (localhost:1880)         │
└──────────────────────────────┘                                 └───┬──────────┬──────────┬─────┘
                                                                     │          │          │
                                             gRPC/HTTPS (TCP 443) ◄──┘          │          └──► SMTP/STARTTLS (TCP 587)
                                             ┌─────────────────────┐            │               ┌────────────────────┐
                                             │ Google Cloud        │            │               │ Gmail SMTP Server  │
                                             │ Firestore           │            │               │ (Cảnh báo + OTP)   │
                                             └─────────────────────┘            │               └────────────────────┘
                                                                                ▼ HTTPS (TCP 443)
                                                                     ┌──────────────────────────┐
                                                                     │ ThingSpeak Cloud API     │
                                                                     │ PushSafer Push API       │
                                                                     └──────────────────────────┘
```
