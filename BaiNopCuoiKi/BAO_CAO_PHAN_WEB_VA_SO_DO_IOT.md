# BÁO CÁO PHẦN WEB, KIẾN TRÚC & SƠ ĐỒ TRUYỀN NHẬN DỮ LIỆU IoT

> **Học phần:** Vật lý cho Công nghệ Thông tin (PHY00007)  
> **Lớp:** 24C11 · **Mã số nhóm:** Nhóm 21 (`G21_24C11`)  
> **Thành viên nhóm:**
> - **Tạ Bỉnh Phong** – MSSV: `24127100` *(Nhóm trưởng)*
> - **Trịnh Khánh Linh** – MSSV: `24127437`
> - **Trần Minh Triết** – MSSV: `24127573`

---

## 1. TÊN SẢN PHẨM

**AeroDry IoT (SmartBreeze Pro) – Hệ Thống Giàn Phơi Thông Minh Tự Động Hóa Đa Tầng**

- **Định vị sản phẩm:** Giàn phơi quần áo thông minh điều khiển bởi vi điều khiển **ESP32**, tự động đóng/mở sào theo thời tiết thực (mưa, độ ẩm cao, ánh sáng ngày/đêm) kết hợp quạt sấy đối lưu, đèn mái hiên, bộ đếm thời gian phơi tích lũy theo mẻ/phiên, cổng điều khiển **Node-RED**, giao diện **Web Dashboard đa vai trò** và hệ sinh thái **Cloud (Firestore, ThingSpeak, PushSafer, Gmail SMTP)**.
- **File cấu hình Web/Node-RED nộp kèm:** [`21_24127100_24127437_24127573.json`](./21_24127100_24127437_24127573.json) *(tổ chức chuẩn hóa thành 5 Tab theo luồng chức năng: Thu thập Uplink & Telemetry, Cổng Điều Khiển & Giao diện Web, Cảnh báo & Thông báo đa kênh, Cổng REST API Backend, và Nhóm Widget Giao diện nền).*

---

## 2. PHÂN TÍCH & SƠ ĐỒ TRUYỀN – NHẬN DỮ LIỆU GIỮA CÁC ĐỐI TƯỢNG TRONG HỆ THỐNG IoT

Để làm rõ bản chất truyền tin giữa các thành phần (Cảm biến, Vi điều khiển ESP32, Cơ cấu chấp hành, MQTT Broker, Node-RED Gateway, Web Dashboard và các dịch vụ Cloud), hệ thống được phân tách thành **4 luồng dữ liệu độc lập** theo từng nghiệp vụ, sau đó **tổng hợp thành 1 sơ đồ kiến trúc tổng thể duy nhất**.

---

### 2.1. Luồng 1 — Thu thập Cảm biến, Lưu trữ Cloud & Ghi nhận Phiên phơi (Uplink)

![Luồng 1: Thu thập cảm biến, lưu trữ Cloud và ghi nhận phiên phơi](./images/luong_1_uplink_telemetry_cloud.png)

**Các đối tượng tham gia:** Cảm biến vật lý (`DHT11`, `Cảm biến mưa`, `Quang trở LDR`), `Vi điều khiển ESP32`, `MQTT Broker`, `Máy chủ Node-RED`, `Web Dashboard`, `Google Cloud Firestore`, `ThingSpeak Cloud`.

**Mô tả luồng dữ liệu gửi & nhận theo từng đối tượng:**
1. **Cảm biến → ESP32:**
   - Cảm biến **DHT11** gửi giá trị nhiệt độ (°C) và độ ẩm (%) mỗi `2.5 giây`; cảm biến **Mưa** và quang trở **LDR** gửi tín hiệu điện áp tương tự (Analog) mỗi `250 mili-giây`.
   - **ESP32** nhận các tín hiệu này để quy đổi ra phần trăm độ ướt (0–100%), phần trăm ánh sáng (0–100%) và trạng thái sáng/tối.
2. **ESP32 → MQTT Broker → Node-RED:**
   - **Kênh dữ liệu thời gian thực (mỗi 2.5 giây):** ESP32 gửi định kỳ gói thông tin gồm nhiệt độ, độ ẩm, mức mưa (%), mức ánh sáng (%), trạng thái ngày/đêm, vị trí sào, trạng thái quạt sấy và đèn, chế độ Tự động/Thủ công, thời gian phơi tích lũy, tên mẻ/phiên phơi, cường độ Wi-Fi và địa chỉ IP.
   - **Kênh bản tin phiên phơi (theo sự kiện):** ESP32 chỉ gửi khi kết thúc một đợt phơi, đặt lại mẻ mới hoặc phục hồi sau mất điện, chứa thời điểm bắt đầu, thời điểm kết thúc và thời lượng phơi thực tế của từng đợt.
3. **Node-RED → 3 đích nhận song song (và phản hồi nhận về):**
   - **Gửi về Web Dashboard (mỗi 2.5 giây qua WebSocket):** Đẩy toàn bộ thông số môi trường, trạng thái cơ cấu chấp hành và bộ đếm thời gian để trình duyệt cập nhật mượt theo thời gian thực.
   - **Gửi lên Google Cloud Firestore (60 giây/mẫu & theo từng phiên phơi qua HTTPS):** Lưu mẫu lịch sử môi trường, trạng thái hiện tại của giàn phơi và chi tiết các mẻ/phiên phơi; nhận lại xác nhận đã lưu thành công từ Firestore.
   - **Gửi lên ThingSpeak Cloud (tối thiểu 16 giây/lần qua HTTPS):** Đẩy 5 thông số (nhiệt độ, độ ẩm, mức mưa, ánh sáng, thời gian phơi tính bằng phút) cùng trạng thái hoạt động; nhận lại mã bản ghi (Entry ID) xác nhận từ ThingSpeak.

**Nguyên tắc quan trọng:** Cách ly hoàn toàn dữ liệu mô phỏng (không ghi lên Cloud thật); khi cảm biến DHT11 lỗi sẽ báo trạng thái lỗi thay vì ghi số giả; ESP32 lưu tổng giây phơi vào bộ nhớ bền vững (NVS) chống mất khi cúp điện và giữ bản tin phiên phơi trong hàng đợi Offline khi rớt Wi-Fi để tự gửi bù khi có mạng lại.

**Bảng tổng hợp dữ liệu Gửi & Nhận – Luồng 1:**

| Chặng truyền (Gửi ↔ Nhận) | Giao thức / Kênh | Dữ liệu GỬI đi | Dữ liệu NHẬN về / Phản hồi | Nguyên tắc quan trọng |
| :--- | :--- | :--- | :--- | :--- |
| **Cảm biến (`DHT11`, `Mưa`, `LDR`) → ESP32** | Digital · ADC | Nhiệt độ, độ ẩm (`2.5s`); tín hiệu analog mưa & ánh sáng (`250ms`) | Giá trị nhiệt/ẩm, `% mưa`, `% ánh sáng`, trạng thái sáng/tối | Báo lỗi nếu DHT11 hỏng, không bịa số giả |
| **ESP32 → MQTT Broker → Node-RED** | MQTT (`telemetry` `2.5s`, `session` theo sự kiện) | Thông số cảm biến, trạng thái sào/quạt/đèn, thời gian phơi, mẻ/phiên, sóng Wi-Fi, IP; bản tin chốt phiên phơi | Node-RED phân tách dữ liệu sang 3 đích theo 3 chu kỳ độc lập | Chặn dữ liệu mô phỏng; lưu **NVS** & **Hàng đợi Offline** chống mất dữ liệu khi cúp điện/rớt mạng |
| **Node-RED ↔ Web / Firestore / ThingSpeak** | WebSocket (`2.5s`) · HTTPS (`60s` / `≥16s`) | Web nhận số liệu trực tiếp; Firestore nhận mẫu `60s` + phiên phơi; ThingSpeak nhận 5 thông số (`≥16s`) | Web cập nhật đồng hồ đo; Firestore trả xác nhận lưu; ThingSpeak trả mã bản ghi (`Entry ID`) | Tuân thủ giới hạn nhịp gửi của Cloud, tách biệt tốc độ hiển thị và tốc độ lưu trữ |

---

### 2.2. Luồng 2 — Điều khiển Từ xa, Xác thực Phiên & Ghép Phản hồi ACK (Downlink)

![Luồng 2: Điều khiển từ xa, xác thực phiên và ghép phản hồi ACK](./images/luong_2_downlink_control_ack.png)

**Các đối tượng tham gia:** `Web Dashboard`, `Máy chủ Node-RED (Cổng Điều Khiển)`, `MQTT Broker`, `Vi điều khiển ESP32`, `Cơ cấu chấp hành (Servo, Relay Quạt sấy, Đèn LED, LCD 1602)` và `4 Nút nhấn vật lý tại chỗ`.

**Mô tả luồng dữ liệu gửi & nhận 2 chiều theo từng đối tượng:**
1. **Web Dashboard ↔ Node-RED (Đăng nhập & Gửi lệnh qua WebSocket):**
   - **Đăng nhập:** Web gửi email và mật khẩu lên Node-RED; nhận về kết quả xác thực, vai trò tài khoản (Khách hàng hoặc Quản trị viên), danh sách giàn phơi được phép quản lý và trạng thái đồng bộ gần nhất của giàn phơi.
   - **Điều khiển:** Web gửi lệnh thao tác từ người dùng (Mở/Thu sào, Bật/Tắt quạt sấy, Chế độ Đèn, Chuyển Tự động/Thủ công, Đặt lại bộ đếm thời gian); nhận về kết quả thực thi thực tế từ thiết bị (Chấp nhận, Từ chối, Ngoại tuyến hoặc Quá thời gian chờ).
2. **Node-RED ↔ MQTT Broker ↔ ESP32 (Lệnh điều khiển, Phản hồi ACK & Tín hiệu sống):**
   - **Chiều gửi xuống:** Node-RED đóng gói lệnh điều khiển gửi tới đúng mã thiết bị ESP32 kèm mã định danh lệnh và thời hạn hiệu lực `5 giây`.
   - **Chiều nhận về:** Ngay sau khi kiểm tra và thực thi, ESP32 gửi ngược gói xác nhận **ACK** (chấp nhận hay từ chối cùng trạng thái thực tế của thiết bị) về Node-RED để trả kết quả về đúng trình duyệt đang điều khiển. Song song đó, ESP32 gửi tín hiệu sống (**Heartbeat**) mỗi `10 giây` để báo đang trực tuyến; nếu ESP32 mất điện hoặc rớt mạng đột ngột, MQTT Broker tự phát tín hiệu ngoại tuyến (LWT) báo về Node-RED.
3. **ESP32 ↔ Cơ cấu chấp hành, LCD & 4 Nút nhấn tại chỗ:**
   - **Chiều gửi ra phần cứng:** ESP32 xuất xung điều khiển quay động cơ Servo kéo sào (`0°` thu vào / `90°` mở ra), đóng/ngắt Relay Quạt sấy và Đèn LED mái hiên, đồng thời gửi dữ liệu trạng thái hiển thị trực tiếp lên màn hình LCD 1602.
   - **Chiều nhận tại chỗ:** ESP32 nhận trực tiếp tín hiệu từ 4 nút nhấn vật lý gắn trên khung giàn phơi (hoạt động độc lập kể cả khi rớt Wi-Fi) và đồng bộ trạng thái mới lên Web thông qua Luồng 1.

**Nguyên tắc quan trọng:** Chỉ cho phép gửi lệnh khi đã xác thực tài khoản và thiết bị đang trực tuyến (tự khóa nút khi ngoại tuyến); lệnh không lưu giữ trên Broker và tự hủy sau `5 giây` để tránh lệnh trễ gây sào chạy bất thường; Web chờ xác nhận ACK thật mới cập nhật trạng thái nút; khóa không cho bật quạt sấy khi sào đang ngoài trời; yêu cầu xác nhận hộp thoại khi mở sào lúc trời xấu hoặc đặt lại bộ đếm.

**Bảng tổng hợp dữ liệu Gửi & Nhận – Luồng 2:**

| Chặng truyền (Gửi ↔ Nhận) | Giao thức / Kênh | Dữ liệu GỬI đi | Dữ liệu NHẬN về / Phản hồi | Nguyên tắc quan trọng |
| :--- | :--- | :--- | :--- | :--- |
| **Web Dashboard ↔ Node-RED** | WebSocket (2 chiều) | Thông tin đăng nhập (email, mật khẩu); lệnh điều khiển (Mở/Thu sào, Quạt, Đèn, Auto/Manual, Đặt lại bộ đếm) | Kết quả đăng nhập, vai trò, danh sách sào & trạng thái đồng bộ; kết quả thực thi thật (`Chấp nhận / Từ chối / Ngoại tuyến / Quá hạn`) | Xác thực **Scrypt**, giới hạn sai 5 lần/phút; hộp thoại xác nhận khi thời tiết xấu hoặc đặt lại bộ đếm |
| **Node-RED ↔ MQTT Broker ↔ ESP32** | MQTT (`cmd`, `ack`, `heartbeat` `10s`, LWT) | Lệnh điều khiển kèm mã lệnh và thời hạn `5 giây` gửi xuống ESP32 | Gói **ACK** (kết quả + trạng thái thật), tín hiệu **Heartbeat** (`10s`) báo trực tuyến, tín hiệu **LWT** báo ngoại tuyến khi rớt nguồn | Lệnh không lưu giữ, tự hủy sau `5s`; khóa điều khiển khi ngoại tuyến; chờ ACK thật mới đổi giao diện |
| **ESP32 ↔ Cơ cấu chấp hành, LCD & Nút nhấn** | PWM · Digital · I2C | Lệnh xoay Servo (`0°/90°`), bật/tắt Relay Quạt & Đèn LED, thông tin hiển thị LCD 1602 | Tín hiệu nhấn từ 4 nút vật lý tại chỗ trên giàn phơi (đồng bộ ngược lên Web qua Luồng 1) | Không cho bật quạt khi sào đang ngoài trời; vẫn tự thu sào và bấm nút tại chỗ bình thường khi mất Wi-Fi |

---

### 2.3. Luồng 3 — Cảnh báo Khẩn cấp Đa kênh & Đăng ký QR PushSafer

![Luồng 3: Cảnh báo khẩn cấp đa kênh và đăng ký QR PushSafer](./images/luong_3_alerts_pushsafer_smtp.png)

**Các đối tượng tham gia:** `Vi điều khiển ESP32`, `MQTT Broker`, `Máy chủ Node-RED`, `Google Cloud Firestore`, `Web Dashboard`, `Dịch vụ PushSafer & Ứng dụng Điện thoại`, `Máy chủ Gmail SMTP`.

**Mô tả luồng dữ liệu gửi & nhận theo từng đối tượng:**
1. **ESP32 → MQTT Broker → Node-RED:**
   - Khi phát hiện 1 trong 3 sự cố khẩn cấp (*Mưa ở chế độ Tự động* — đã tự thu sào; *Mưa ở chế độ Thủ công* — nhắc người dùng thu sào; *Độ ẩm cao kéo dài* — gợi ý bật quạt sấy), ESP32 gửi bản tin sự kiện gồm mã sự kiện, loại cảnh báo, mã thiết bị, thông số môi trường và thời gian phơi hiện tại lên Node-RED.
2. **Node-RED → 4 kênh cảnh báo đồng thời (và phản hồi nhận về):**
   - **Gửi lên Google Cloud Firestore (HTTPS):** Lưu nhật ký sự kiện cảnh báo phục vụ tra cứu lịch sử và nhận xác nhận đã lưu.
   - **Gửi về Web Dashboard (WebSocket):** Đẩy tín hiệu hiển thị Banner đỏ cảnh báo mưa, thông báo nhanh hoặc mở hộp thoại gợi ý hẹn giờ bật quạt sấy (khi người dùng chọn thời lượng sấy, Web gửi lệnh bật quạt qua Luồng 2).
   - **Gửi tới PushSafer → Ứng dụng Điện thoại (HTTPS):** Gửi tiêu đề, nội dung sự cố, âm báo/rung kèm mã nhóm (Group ID) riêng của giàn phơi để đẩy thông báo tới điện thoại người nhà; nhận phản hồi trạng thái gửi thành công hoặc mã lỗi từ PushSafer.
   - **Gửi tới Gmail SMTP (SMTP/TLS):** Gửi email cảnh báo chi tiết (nguyên nhân, mẻ/phiên phơi, tổng giờ phơi, nhiệt/ẩm/mưa và khuyến nghị xử lý) tới đúng email chủ sở hữu; nhận xác nhận chuyển thư thành công từ máy chủ Gmail.
3. **Ứng dụng Điện thoại ↔ Web Dashboard ↔ PushSafer (Đăng ký nhận cảnh báo qua mã QR):**
   - Thành viên trong gia đình mở ứng dụng PushSafer quét mã QR hiển thị trên Web Dashboard để gửi yêu cầu đăng ký dạng khách (không cần tạo tài khoản) lên máy chủ PushSafer và nhận xác nhận tự động tham gia đúng nhóm (Group ID) của giàn phơi nhà mình.

**Nguyên tắc quan trọng:** Cách ly hoàn toàn sự kiện mô phỏng (chỉ hiện thông báo thử trên Web, không gửi PushSafer/Email thật và không lưu Firestore); chống gửi trùng cùng một mã sự kiện; áp dụng khoảng nghỉ **15 phút** (Cooldown) chống spam; tự động thử lại tối đa **3 lần** khi gặp lỗi mạng tạm thời; định tuyến tách biệt hoàn toàn theo từng hộ gia đình qua Group ID riêng.

**Bảng tổng hợp dữ liệu Gửi & Nhận – Luồng 3:**

| Chặng truyền (Gửi ↔ Nhận) | Giao thức / Kênh | Dữ liệu GỬI đi | Dữ liệu NHẬN về / Phản hồi | Nguyên tắc quan trọng |
| :--- | :--- | :--- | :--- | :--- |
| **ESP32 → MQTT Broker → Node-RED** | MQTT (`event`) | Sự kiện khẩn cấp (Mưa Auto, Mưa Manual, Độ ẩm cao kéo dài) kèm mã sự kiện, thông số cảm biến & giờ phơi | Node-RED lọc nhiễu và định tuyến tới đúng email & mã nhóm của hộ sở hữu | Cách ly sự kiện mô phỏng; chống gửi trùng; **Cooldown 15 phút** chống spam |
| **Node-RED ↔ Firestore / Web / PushSafer / Gmail** | HTTPS · WebSocket · SMTP/TLS | Nhật ký sự kiện lên Firestore; Banner/Hộp thoại hẹn giờ quạt về Web; thông báo đẩy theo **Group ID** tới PushSafer; Email chi tiết qua Gmail | Xác nhận lưu Firestore; phản hồi trạng thái từ PushSafer API & mã `250 OK` từ Gmail; lệnh hẹn giờ quạt từ người dùng Web | Thử lại tối đa **3 lần** khi lỗi mạng; tách biệt cảnh báo từng hộ theo Group ID riêng |
| **App Điện thoại ↔ Web ↔ PushSafer** | Quét mã QR trên Web · HTTPS | App quét mã QR Guest (chứa tên thiết bị & Group ID) gửi đăng ký tới PushSafer | PushSafer cấp định danh khách và tự động thêm điện thoại vào đúng nhóm của giàn phơi | Không cần tạo tài khoản PushSafer riêng; chỉ hiển thị QR sau khi đăng nhập đúng chủ sào |

---

### 2.4. Luồng 4 — Truy vấn Biểu đồ, Xác thực OTP, Mã QR & Quản trị Admin (REST API)

![Luồng 4: Truy vấn biểu đồ, xác thực OTP, mã QR và quản trị Admin](./images/luong_4_rest_api_analytics_admin.png)

**Các đối tượng tham gia:** `Web Dashboard (Khách hàng & Quản trị viên)`, `Máy chủ Node-RED (Cổng REST API)`, `Google Cloud Firestore`, `ThingSpeak Cloud`, `Máy chủ Gmail SMTP`.

**Mô tả luồng dữ liệu gửi & nhận 2 chiều theo 4 nhóm dịch vụ (HTTP JSON):**
1. **Khôi phục mật khẩu bằng mã OTP:**
   - Web gửi địa chỉ email yêu cầu đặt lại mật khẩu lên Node-RED; Node-RED gửi mã OTP 6 chữ số tới email đó qua **Gmail SMTP** (nhận xác nhận gửi thư từ Gmail) và báo kết quả về Web.
   - Người dùng nhập mã OTP và mật khẩu mới gửi lên Node-RED; sau khi kiểm tra hợp lệ, Node-RED cập nhật mật khẩu mới lên kho tài khoản (**Firestore**) và trả thông báo thành công về Web.
2. **Truy vấn Biểu đồ lịch sử 24 giờ & ThingSpeak Cloud:**
   - *Thống kê 24 giờ:* Web gửi yêu cầu kèm mã giàn phơi → Node-RED đọc dữ liệu cảm biến và phiên phơi 24 giờ gần nhất từ **Firestore** rồi trả về chuỗi số liệu nhiệt độ, độ ẩm, các khoảng trống mất mạng và tổng thời lượng phơi để Web vẽ 2 biểu đồ và xuất file CSV.
   - *Dữ liệu ThingSpeak trực tiếp (cập nhật mỗi 15 giây):* Web gửi yêu cầu kèm số lượng mẫu cần xem (`20/60/120/200`) → Node-RED truy vấn dữ liệu từ kênh **ThingSpeak Cloud** rồi trả về danh sách 5 thông số môi trường, mã bản ghi và đường dẫn biểu đồ nhúng để Web hiển thị 3 biểu đồ tương tác, bảng tìm kiếm và xuất file CSV.
3. **Quản trị hệ thống & Cấp phát thiết bị (Admin):**
   - Quản trị viên gửi yêu cầu xem tổng quan toàn hệ thống, tra cứu thông tin theo email hoặc cấp phát tài khoản mới/gán giàn phơi/gán mã Group PushSafer → Node-RED đồng bộ dữ liệu 2 chiều với **Firestore**, tự động gửi email bàn giao tài khoản qua **Gmail SMTP** và trả danh sách cập nhật về giao diện quản trị.
4. **Lấy mã QR PushSafer & Đồng bộ trạng thái:**
   - Web gửi mã giàn phơi đang đăng nhập lên Node-RED và nhận về thông tin mã nhóm (Group ID) cùng mã khách để trình duyệt tự vẽ mã QR sắc nét; đồng thời gửi/nhận trạng thái đồng bộ của các cơ cấu chấp hành với máy chủ và Firestore.

**Nguyên tắc quan trọng:** Node-RED đóng vai trò trung gian (Backend Proxy) giữ kín toàn bộ khóa API bí mật trên máy chủ, không lộ ra trình duyệt; phân quyền chặt chẽ giữa tài khoản Khách hàng và Quản trị viên; mã OTP 6 chữ số chỉ có hiệu lực `5 phút` và giới hạn `60 giây` giữa hai lần yêu cầu.

**Bảng tổng hợp dữ liệu Gửi & Nhận – Luồng 4:**

| Nhóm dịch vụ | Chặng truyền (Gửi ↔ Nhận) | Giao thức | Dữ liệu GỬI đi (Request) | Dữ liệu NHẬN về (Response) | Nguyên tắc quan trọng |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Khôi phục mật khẩu (OTP)** | Web ↔ Node-RED ↔ Gmail & Firestore | HTTP REST · SMTP/TLS | Yêu cầu gửi mã OTP theo email; gửi OTP + mật khẩu mới để đặt lại | Email mã OTP 6 số gửi tới người dùng; xác nhận đổi mật khẩu thành công trên hệ thống | OTP hiệu lực `5 phút`, giới hạn gửi lại `60 giây/lần` |
| **Biểu đồ 24h & ThingSpeak** | Web ↔ Node-RED ↔ Firestore & ThingSpeak | HTTP REST (2 chiều) | Yêu cầu lịch sử 24 giờ theo mã thiết bị; yêu cầu số mẫu ThingSpeak (mỗi `15s`) | Dữ liệu biểu đồ 24h + khoảng trống mất mạng + tổng giờ phơi; dữ liệu 3 biểu đồ ThingSpeak + bảng tìm kiếm + xuất CSV | **Backend Proxy** giữ bí mật toàn bộ API Key trên máy chủ |
| **Quản trị hệ thống (Admin)** | Web Admin ↔ Node-RED ↔ Firestore & Gmail | HTTP REST · SMTP/TLS | Yêu cầu xem tổng quan, tra cứu email, cấp phát tài khoản / gán sào / gán Group ID | Danh sách toàn bộ thiết bị & khách hàng, kết quả cấp phát đồng bộ Cloud & email bàn giao tự động | Phân quyền chặt chẽ, chỉ tài khoản Quản trị viên được truy cập |
| **Mã QR & Đồng bộ trạng thái** | Web ↔ Node-RED ↔ Firestore | HTTP REST (2 chiều) | Yêu cầu thông tin tạo mã QR theo mã sào; gửi trạng thái cơ cấu chấp hành cần đồng bộ | Chuỗi thông tin để Web tự vẽ mã QR PushSafer; xác nhận đồng bộ trạng thái trên máy chủ & Cloud | Giấu khóa bí mật trên server, không gửi dữ liệu tạo QR qua dịch vụ bên thứ ba |

---

### 2.5. Sơ đồ Tổng hợp Truyền & Nhận Dữ liệu Toàn Hệ thống (Kết hợp 4 Luồng)

Khi ghép toàn bộ **4 luồng (Uplink · Downlink · Cảnh báo · REST API)** vào chung một kiến trúc 5 tầng thống nhất, ta thu được sơ đồ truyền – nhận dữ liệu tổng thể của hệ thống **AeroDry IoT**:

![Sơ đồ tổng hợp truyền và nhận dữ liệu hệ thống AeroDry IoT](./images/so_do_truyen_nhan_du_lieu_iot.png)

*(File vector gốc chất lượng in ấn: [`images/so_do_truyen_nhan_du_lieu_iot.svg`](./images/so_do_truyen_nhan_du_lieu_iot.svg))*

---

### 2.6. Tổng kết xuyên suốt 4 luồng dữ liệu

| Luồng | Đối tượng tham gia chính | Kênh / Giao thức | Trọng tâm dữ liệu GỬI & NHẬN |
| :--- | :--- | :--- | :--- |
| **Luồng 1**<br>*(Uplink & Cloud)* | Cảm biến → ESP32 → MQTT → Node-RED ↔ Web / Firestore / ThingSpeak | Digital/ADC · MQTT · WebSocket · HTTPS | Gửi số liệu môi trường (`2.5s`) & bản tin phiên phơi; cập nhật Web (`2.5s`), lưu Firestore (`60s`) & ThingSpeak (`≥16s`) và nhận xác nhận lưu |
| **Luồng 2**<br>*(Điều khiển & ACK)* | Web ↔ Node-RED ↔ MQTT ↔ ESP32 ↔ Servo/Quạt/Đèn/LCD & Nút nhấn | WebSocket · MQTT · PWM/Digital/I2C | Gửi đăng nhập & lệnh điều khiển có hạn `5s`; nhận xác nhận **ACK** thật, tín hiệu sống **Heartbeat** (`10s`) / **LWT** ngoại tuyến và tín hiệu 4 nút nhấn tại chỗ |
| **Luồng 3**<br>*(Cảnh báo & QR)* | ESP32 → MQTT → Node-RED ↔ Firestore / Web / PushSafer (App ĐT) / Gmail | MQTT · HTTPS · WebSocket · SMTP/TLS · QR | Gửi sự kiện mưa / độ ẩm cao kéo dài tới 4 kênh cảnh báo (kèm phản hồi & tự thử lại ≤ 3 lần); App ĐT quét QR đăng ký đúng nhóm hộ gia đình |
| **Luồng 4**<br>*(REST API)* | Web (Khách & Admin) ↔ Node-RED ↔ Firestore / ThingSpeak / Gmail | HTTP REST · SMTP/TLS | Gửi/nhận yêu cầu OTP 6 số, truy vấn biểu đồ 24h & ThingSpeak (`15s`), lấy mã QR PushSafer và quản trị cấp phát thiết bị Admin |

---

## 3. GIAO DIỆN WEB VÀ MÔ TẢ CÁC CHỨC NĂNG CỦA WEB

Web Dashboard được truy cập tại địa chỉ `http://localhost:1880/ui`, xây dựng theo kiến trúc **Single-Page Application (SPA)** tích hợp trực tiếp trong Node-RED, hỗ trợ **Responsive** (máy tính, tablet, điện thoại) và chuyển đổi **Chế độ Sáng / Tối (Light / Dark Mode)** tức thì.

### 3.1. Màn hình Đăng nhập & Khôi phục mật khẩu qua Email OTP

| Màn hình Đăng nhập | Màn hình Quên mật khẩu (Email OTP) |
| :---: | :---: |
| ![Màn hình đăng nhập](./screenshots/01_login.png) | ![Màn hình quên mật khẩu OTP](./screenshots/02_forgot_password.png) |

**Chức năng chính:**
- **Xác thực bảo mật Scrypt:** Mật khẩu được băm bằng thuật toán **Scrypt** kèm muối ngẫu nhiên (salt), chống lộ thông tin và giới hạn **tối đa 5 lần nhập sai / phút** (chống dò mật khẩu).
- **Thông báo lỗi rõ ràng & thân thiện:** Phân biệt lỗi chưa nhập đủ trường, sai email hay sai mật khẩu; có nút hiện/ẩn mật khẩu.
- **Khôi phục mật khẩu bằng Email OTP 6 chữ số:** Người dùng nhập email → hệ thống gửi mã OTP 6 chữ số qua Gmail SMTP (hiệu lực 5 phút, giới hạn 60s/lần gửi lại) → nhập OTP + mật khẩu mới (≥ 12 ký tự) để tự đặt lại mật khẩu.
- **Tự động phân luồng theo vai trò (RBAC):** Đăng nhập tài khoản **Khách hàng** sẽ mở thẳng Bảng điều khiển giàn phơi của riêng hộ đó; đăng nhập tài khoản **Quản trị viên (`admin`)** sẽ mở thẳng **Cổng Quản Trị Hệ Thống**.

---

### 3.2. Bảng điều khiển trung tâm (Chế độ Sáng & Chế độ Tối)

![Bảng điều khiển trung tâm - Chế độ Sáng](./screenshots/03_dashboard_light.png)

![Bảng điều khiển trung tâm - Chế độ Tối](./screenshots/04_dashboard_dark.png)

**Bố cục thanh tiêu đề trải rộng toàn màn hình (3 cụm rõ ràng):**
- **Trái:** Logo AeroDry & trạng thái trực tuyến.
- **Giữa-trái:** Các nút chuyển nhanh `Điều khiển` · `ThingSpeak` · `Cảnh báo ĐT` (mở Popup mã QR PushSafer).
- **Phải:** Nút chuyển đổi `Sáng / Tối` (tự lưu vào `localStorage`, đồng bộ lại màu lưới/chữ của toàn bộ biểu đồ), Email tài khoản đang đăng nhập, Badge mã thiết bị (`Thiết bị: esp32_01`) và nút `Đăng xuất`.

**Bố cục nội dung chính (3 cột giám sát & điều khiển + Khối thống kê 24 giờ):**
1. **Cột 1 – Thiết bị & Chế độ:**
   - Đồng hồ đo cường độ sóng Wi-Fi (`RSSI dBm`), địa chỉ IP nội bộ ESP32, trạng thái kết nối thực theo Heartbeat (`ONLINE` / `OFFLINE` / `MÔ PHỎNG`).
   - Công tắc chuyển **Chế độ Tự động (Auto) / Thủ công (Manual)**.
   - **Chế độ Mô phỏng (Simulation Mode):** Cho phép kiểm thử 4 kịch bản thời tiết (*Nắng ráo*, *Ẩm kéo dài*, *Mưa lớn*, *Trời tối / Trời sáng*) ngay trên Web mà **cách ly tuyệt đối dữ liệu thật** trên Cloud Firestore & ThingSpeak.
2. **Cột 2 – Môi trường & Bộ đếm thời gian phơi:**
   - Đồng hồ vòng cung hiển thị thời gian thực **Nhiệt độ (°C)** và **Độ ẩm (%)** (hiển thị rõ `—` khi DHT11 lỗi, không giả số liệu).
   - Thanh tiến trình **Độ ướt mưa (%)** với phân cấp trực quan (*Khô* `<15%`, *Đang ướt* `15–49%`, *Ướt nhiều* `≥50%`).
   - Badge **Ánh sáng (LDR)**: hiển thị trực quan `☀️ Trời sáng · 95%` hoặc `🌙 Trời tối · 15%`.
   - Badge vị trí **Giàn phơi** (`Ngoài trời` / `Dưới hiên`).
   - **Khung Đếm Thời Gian Phơi Kỹ Thuật Số:** Hiển thị **Tên phiên phơi & Mẻ đồ** (`Phiên phơi #1 · Đang phơi` · `Mẻ #1`), mốc giờ Mở/Thu gần nhất, đồng hồ `HH:MM:SS` và nút **Đặt lại bộ đếm** (bắt đầu mẻ mới).
3. **Cột 3 – Điều khiển tức thời:**
   - Nút **Mở sào** (đưa ra phơi `90°`), nút **Thu sào** (đưa vào mái hiên `0°`), công tắc **Quạt sấy gió** (chỉ cho bật khi sào đang ở dưới mái hiên, tự động tắt quạt nếu mở sào ra ngoài), công tắc **Đèn ban công** (hỗ trợ chế độ Tự động theo ánh sáng hoặc Thủ công).
   - **Cơ chế chống thao tác mù (No Optimistic UI):** Khi chạy mạch thật, bấm nút sẽ khóa nút tạm thời và chờ gói `ACK` xác nhận từ ESP32 (timeout 5 giây); tự khóa toàn bộ điều khiển khi thiết bị `OFFLINE`.
4. **Phần dưới – Thống kê 24 giờ (Firestore):**
   - **Biểu đồ đường Nhiệt độ & Độ ẩm (24 giờ)** (2 trục tung độc lập, tự phát hiện và ghi chú khoảng trống mất mạng thay vì tự nối nét bịa số liệu).
   - **Biểu đồ cột Thời lượng các đợt phơi (Phút)** kèm tổng thời gian phơi trong 24h.
   - Tích hợp nút **Làm mới**, **Xuất CSV** (tải dữ liệu báo cáo về máy) và nút chuyển nhanh sang **ThingSpeak**.

---

### 3.3. Cơ chế An toàn Tương tác: Hộp thoại Xác nhận Thời tiết & Hẹn giờ Quạt sấy

| Hộp thoại Cảnh báo Thời tiết Không phù hợp | Hộp thoại Hẹn giờ Quạt sấy khi Độ ẩm cao |
| :---: | :---: |
| ![Hộp thoại xác nhận khi thời tiết xấu](./screenshots/05_weather_confirm_dialog.png) | ![Hộp thoại hẹn giờ quạt sấy](./screenshots/06_humidity_fan_dialog.png) |

**Các tính năng an toàn & hỗ trợ thông minh:**
- **Banner cảnh báo mưa khẩn cấp:** Xuất hiện nổi bật ở đầu trang ngay khi phát hiện mưa lớn, kèm thông báo Toast.
- **Hộp thoại xác nhận thông minh (Reusable Confirmation Dialog):**
  - Khi trời đang **mưa / cảm biến ướt (≥15%)**, **độ ẩm cao (≥85%)**, **trời tối/ban đêm**, hoặc **lỗi DHT11**: nếu người dùng bấm **Mở sào** (đẩy đồ ra ngoài), Web lập tức chặn lại và hiện hộp thoại liệt kê chi tiết các điều kiện thời tiết bất lợi để người dùng xác nhận có chắc chắn muốn đẩy sào ra hay không.
  - Ngược lại, khi bấm **Thu sào** lúc trời đang mưa, lệnh thực thi ngay lập tức không gây cản trở.
  - Khi bấm **Đặt lại bộ đếm**, Web **luôn** hiện hộp thoại xác nhận hiển thị thời gian hiện tại và nhắc rõ lịch sử mẻ cũ vẫn được lưu lại.
- **Hộp thoại gợi ý bật quạt sấy đối lưu (Độ ẩm cao kéo dài):** Khi độ ẩm duy trì cao kéo dài mà quạt đang tắt, Web bật hộp thoại cho phép chọn nhanh mức hẹn giờ (**1 phút Demo / 15 phút / 30 phút** hoặc tự nhập số phút tùy ý), hiển thị bộ đếm ngược và tự động tắt quạt khi hết giờ.

---

### 3.4. Đăng ký Nhận cảnh báo Điện thoại qua Mã QR PushSafer (Theo từng Thiết bị)

![Hộp thoại Mã QR PushSafer theo thiết bị](./screenshots/07_pushsafer_qr_dialog.png)

**Chức năng nổi bật:**
- Mỗi mạch ESP32 được gán **1 PushSafer Group ID riêng** (ví dụ `esp32_01` → `gs6213`, `esp32_02` → `gs6215`) nhưng dùng chung 1 tài khoản PushSafer trung tâm.
- Mã QR được **tự vẽ ngay trên trình duyệt** (SVG sắc nét, nền trắng cố định kể cả ở Dark Mode, không gửi key ra dịch vụ tạo ảnh QR bên thứ ba) và **chỉ hiển thị sau khi đăng nhập đúng tài khoản sở hữu sào**.
- Người dùng có thể **tự gõ tên điện thoại** (ví dụ *"Điện thoại Tiến"*, *"Máy của Mẹ"*) → mã QR tự động cập nhật theo thời gian thực theo chuẩn `<GUEST_ID>|<Tên_Điện_Thoại>|<GroupID>`.
- Thành viên trong gia đình chỉ cần tải app **PushSafer** (không cần tạo tài khoản) → quét mã QR trên màn hình Web → điện thoại tự động đăng ký dạng Guest và tham gia đúng Group của giàn phơi đó để nhận cảnh báo mưa.

---

### 3.5. Trang Biểu đồ & Dữ liệu ThingSpeak Cloud (Cập nhật Live 15 giây)

![Trang biểu đồ & dữ liệu ThingSpeak Live 15s](./screenshots/08_thingspeak_analytics.png)

**Chức năng chính:**
- **Tự động đồng bộ mỗi 15 giây** kèm đồng hồ đếm ngược trực quan (`15s → 0s`), cho phép chọn số mẫu tải về (`20 / 60 / 120 / 200 mẫu`), làm mới thủ công, mở trực tiếp kênh ThingSpeak và **Xuất CSV** toàn bộ bản ghi.
- **3 thẻ KPI tổng quan:** Channel ID (`#3610219`), Tổng số bản ghi (`Entry ID`), và Thời điểm & trạng thái cập nhật gần nhất.
- **Hệ thống 3 biểu đồ tương tác chi tiết** (có thể chuyển đổi linh hoạt giữa chế độ **Biểu đồ Web Chart.js** và **Biểu đồ gốc nhúng Iframe từ ThingSpeak**):
  1. **Nhiệt độ (°C) & Độ ẩm (%)** (2 trục Y độc lập).
  2. **Mức mưa (%)** (tách riêng trực quan).
  3. **Ánh sáng (%)** (tách riêng trực quan).
- **Bảng dữ liệu Database (ThingSpeak Feeds):** Hiển thị đầy đủ các bản ghi đã lưu kèm **ô tìm kiếm lọc tức thì** theo `Entry ID`, thời gian lưu hoặc trạng thái thời tiết.

---

### 3.6. Cổng Quản Trị Hệ Thống & Cấp Phát Thiết Bị (Admin Portal)

![Cổng Quản Trị Hệ Thống Admin](./screenshots/09_admin_portal.png)

**Chức năng chính (dành riêng cho tài khoản Quản trị viên):**
- **Thống kê tổng quan hệ thống:** Tổng số giàn phơi đã đăng ký trên Cloud, số thiết bị đang kết nối, và tổng số tài khoản khách hàng.
- **Bảng quản lý Thiết bị & Khách hàng sở hữu:** Hiển thị danh sách toàn bộ sào (`esp32_01` → `esp32_04`), trạng thái kết nối, email & họ tên chủ sở hữu, tích hợp **ô tìm kiếm tức thì** và nút **Cấp phát / Sửa** nạp nhanh thông tin xuống biểu mẫu.
- **Biểu mẫu Cấp phát & Đồng bộ Cloud:**
  - Tự động tra cứu email khách hàng (nhận diện khách cũ hay khách mới; cho phép giữ nguyên mật khẩu cũ khi chỉ thêm/bớt thiết bị).
  - Gán hoặc gỡ nhiều thiết bị cho 1 khách hàng.
  - Gán **PushSafer Group / Device ID** riêng (vd `gs6213`) để hệ thống tự định tuyến cảnh báo và tự tạo mã QR cho hộ gia đình đó.
  - Tự sinh mật khẩu mạnh ngẫu nhiên và tự động gửi **Email biên bản bàn giao** qua Gmail SMTP.

---

### 3.7. Kiến trúc Luồng Node-RED Backend (5 Tab Chức năng)

![Giao diện Node-RED 5 Tab theo luồng](./screenshots/10_nodered_5tabs_editor.png)

Toàn bộ luồng xử lý phía server trong [`21_24127100_24127437_24127573.json`](./21_24127100_24127437_24127573.json) được tổ chức thành **5 Tab theo luồng nghiệp vụ** có khung Group phân màu rõ ràng, liên kết liên tab bằng cặp `link in / link out` (không chéo dây):
1. **Tab 1 – Thu thập Uplink & Telemetry:** Thu thập dữ liệu cảm biến `2.5s` → Web UI, lọc `60s` → Firestore, lọc `16s` → ThingSpeak; luồng riêng chốt phiên phơi `session` (chống mất dữ liệu khi rớt mạng).
2. **Tab 2 – Cổng Điều Khiển & Giao diện Web:** Giao diện `ui_stitch_webapp` kết nối tập trung qua 1 cổng kiểm soát bảo mật duy nhất (`ControlGateway`: xác thực phiên, ghép ACK, Heartbeat, Watchdog 1s, Device Shadow).
3. **Tab 3 – Cảnh báo & Thông báo đa kênh:** Xử lý sự kiện khẩn cấp, chống gửi trùng `event_id`, Cooldown 15 phút, Retry ≤ 3 lần, đẩy thông báo PushSafer & Gmail SMTP.
4. **Tab 4 – Cổng REST API Backend:** 10 endpoint HTTP REST phục vụ Auth OTP, Lịch sử 24h, ThingSpeak, PushSafer QR, Admin Portal và Device Shadow.
5. **Tab 5 – Nhóm Widget Giao diện nền (Legacy):** Tách gọn các widget nền cũ để các luồng chính thông thoáng và dễ bảo trì.

---

## 4. ĐÁNH GIÁ ĐỘ PHỨC TẠP CỦA WEBSITE

Website **AeroDry IoT** **không phải là một trang dashboard hiển thị đơn giản**, mà là một **ứng dụng Web IoT hoàn chỉnh, độ phức tạp cao với nhiều lớp bảo mật và tính năng hỗ trợ thực tế**:

| Tiêu chí đánh giá | Web IoT đơn giản (mức cơ bản) | Web AeroDry IoT (Nhóm 21) |
| :--- | :--- | :--- |
| **1. Xác thực & Phân quyền** | Không có đăng nhập hoặc mật khẩu hardcode đơn giản. | **Đa vai trò (Customer / Admin)**, băm mật khẩu **Scrypt + salt**, chống brute-force (5 lần/phút), **Quên mật khẩu bằng Email OTP 6 số** (hiệu lực 5 phút). |
| **2. Độ tin cậy điều khiển** | Bấm nút là đổi màu UI ngay dù mạch tắt nguồn/rớt mạng. | **Cổng Điều Khiển Tập Trung (Control Gateway):** chỉ cho điều khiển khi có Heartbeat live, gắn `cmd_id` + `TTL 5s` chống lệnh rác/replay, **chờ ACK thật từ ESP32**, tự khóa khi `OFFLINE`. |
| **3. Đa thiết bị & Đồng bộ trạng thái** | Chỉ dùng được 1 mạch, F5 trang là mất trạng thái. | **Quản lý đa thiết bị & đa tài khoản** (cách ly hoàn toàn trạng thái giữa `esp32_01`, `esp32_02`...), có **Device Shadow** tính ngầm thời gian phơi & khôi phục trạng thái khi đăng nhập lại. |
| **4. Lưu trữ & Phân tích dữ liệu** | Chỉ xem số tức thời, tắt trang là mất lịch sử. | **Phân tích Cloud kép:** Thống kê 24h từ **Firestore** (tự phát hiện khoảng trống mất mạng) + Trang **ThingSpeak Live 15s** (3 biểu đồ tách biệt, chuyển đổi Chart.js/Iframe, bảng tìm kiếm, **Xuất CSV**). |
| **5. Cảnh báo đa kênh & Trải nghiệm người dùng** | Chỉ hiện chữ trên web. | Cảnh báo đồng thời **Popup Web + PushSafer (điện thoại) + Email SMTP**, chống gửi trùng `event_id` & cooldown 15 phút; tích hợp **Mã QR PushSafer tự động theo từng thiết bị** để người nhà quét nhận báo. |
| **6. An toàn thao tác (UX Safety)** | Bấm là chạy, dễ bấm nhầm khi trời mưa hoặc xóa nhầm bộ đếm. | **Hộp thoại xác nhận thông minh** (cảnh báo chi tiết khi đẩy sào ra lúc trời mưa/ẩm cao/ban đêm; luôn xác nhận khi đặt lại bộ đếm) + **Hộp thoại hẹn giờ quạt sấy** khi độ ẩm cao kéo dài. |
| **7. Chế độ Mô phỏng cách ly** | Không có hoặc mô phỏng làm bẩn luôn dữ liệu thật. | **Simulation Mode tích hợp** với 4 kịch bản thời tiết + chuyển ngày/đêm, **cách ly 100% khỏi Firestore, ThingSpeak và Email/PushSafer thật**. |
| **8. Giao diện & Khả năng mở rộng** | Cố định 1 màu, vỡ giao diện trên điện thoại. | Thiết kế hiện đại, **Responsive PC/Mobile**, **Light/Dark Mode**, đi kèm **Cổng Quản Trị Admin** cấp phát tài khoản & thiết bị trực quan không cần sửa code. |
| **9. Kiểm thử tự động** | Chỉ test tay. | Bộ kiểm thử tự động gồm **41 kịch bản kiểm thử đơn vị & tích hợp** cùng **10 kịch bản kiểm thử đầu-cuối (End-to-End)** chạy trên Node-RED thật và MQTT broker cục bộ đều đạt **PASS 100%**. |
