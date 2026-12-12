# BÁO CÁO PHẦN WEB, KIẾN TRÚC VÀ SƠ ĐỒ TRUYỀN NHẬN DỮ LIỆU HỆ THỐNG IoT

- **Học phần:** Vật lý cho Công nghệ Thông tin (PHY00007)
- **Lớp:** 24C11
- **Nhóm thực hiện:** Nhóm 21
- **Thành viên nhóm:**
  - Tạ Bỉnh Phong – MSSV: 24127100 *(Nhóm trưởng)*
  - Trịnh Khánh Linh – MSSV: 24127437
  - Trần Minh Triết – MSSV: 24127573

---

## 1. Giới thiệu sản phẩm

**Tên sản phẩm:** **AeroDry IoT (SmartBreeze Pro) – Hệ thống giàn phơi thông minh tự động hóa đa tầng**

AeroDry IoT (SmartBreeze Pro) là hệ thống giàn phơi quần áo thông minh được điều khiển bởi vi điều khiển ESP32, có khả năng tự động thu hoặc mở sào theo điều kiện thời tiết thực tế (mưa, độ ẩm cao, ánh sáng ngày và đêm), kết hợp quạt sấy đối lưu, đèn chiếu sáng mái hiên và bộ đếm thời gian phơi tích lũy theo từng mẻ và từng phiên. Toàn bộ hệ thống được quản lý tập trung thông qua máy chủ Node-RED, giao diện Web đa vai trò (dành cho khách hàng và quản trị viên) và các dịch vụ đám mây gồm Google Cloud Firestore, ThingSpeak, PushSafer và Gmail SMTP.

Tập tin cấu hình luồng xử lý và giao diện Web của máy chủ Node-RED được nộp kèm theo báo cáo là [21_24127100_24127437_24127573.json](./21_24127100_24127437_24127573.json).

---

## 2. Sơ đồ và phân tích luồng truyền – nhận dữ liệu trong hệ thống IoT

Để làm rõ bản chất truyền và nhận dữ liệu giữa các thành phần trong hệ thống (cảm biến, vi điều khiển ESP32, cơ cấu chấp hành, bộ môi giới MQTT Broker, máy chủ Node-RED, giao diện Web và các dịch vụ đám mây), hệ thống được phân tích theo bốn luồng nghiệp vụ độc lập, sau đó tổng hợp thành một sơ đồ kiến trúc toàn hệ thống.

---

### 2.1. Luồng 1: Thu thập dữ liệu cảm biến, lưu trữ đám mây và ghi nhận phiên phơi

![Luồng 1: Thu thập dữ liệu cảm biến, lưu trữ đám mây và ghi nhận phiên phơi](./images/luong_1_uplink_telemetry_cloud.png)

**Các đối tượng tham gia:** Cảm biến nhiệt độ và độ ẩm DHT11, cảm biến mưa, cảm biến ánh sáng (quang trở LDR), vi điều khiển ESP32, MQTT Broker, máy chủ Node-RED, giao diện Web, Google Cloud Firestore và ThingSpeak Cloud.

**Mô tả quá trình và nguyên tắc truyền – nhận dữ liệu theo từng thiết bị:**

1. **Cảm biến nhiệt độ và độ ẩm DHT11 đến vi điều khiển ESP32:**
   - *Nguyên tắc gửi:* Cảm biến DHT11 đo nhiệt độ và độ ẩm không khí xung quanh giàn phơi và truyền tín hiệu số một dây về ESP32 theo chu kỳ cố định 2,5 giây một lần (phù hợp với thời gian hồi đáp phần cứng của cảm biến).
   - *Nguyên tắc nhận và thực hiện:* Vi điều khiển ESP32 tiếp nhận giá trị nhiệt độ và độ ẩm, kiểm tra phạm vi hợp lệ (nhiệt độ từ âm 10 đến 65 độ C, độ ẩm từ 0 đến 100 phần trăm). Nếu cảm biến đọc lỗi hoặc không phản hồi, ESP32 đánh dấu trạng thái cảm biến lỗi để cảnh báo trên hệ thống và tuyệt đối không gán số liệu giả.
2. **Cảm biến mưa đến vi điều khiển ESP32:**
   - *Nguyên tắc gửi:* Cảm biến mưa đo độ dẫn điện khi nước đọng trên bản mạch và truyền tín hiệu điện áp tương tự liên tục về chân đọc tương tự của ESP32 theo chu kỳ nhanh 250 mili-giây một lần nhằm phát hiện mưa tức thời.
   - *Nguyên tắc nhận và thực hiện:* Vi điều khiển ESP32 lấy mẫu điện áp qua bộ lọc trung bình trượt 4 mẫu để chống nhiễu, sau đó quy đổi theo hai mốc hiệu chỉnh khô – ướt thành **mức ướt tương đối của đầu dò** từ 0 đến 100 phần trăm (không phải lưu lượng mưa tính bằng milimét) và phân ngưỡng khô, chuyển tiếp, ướt vừa hoặc ướt nhiều.
3. **Cảm biến ánh sáng (quang trở LDR) đến vi điều khiển ESP32:**
   - *Nguyên tắc gửi:* Quang trở LDR thay đổi điện trở theo cường độ sáng môi trường và truyền tín hiệu điện áp tương tự về ESP32 theo chu kỳ 250 mili-giây một lần.
   - *Nguyên tắc nhận và thực hiện:* Vi điều khiển ESP32 lọc trung bình trượt 4 mẫu để loại nhiễu xung, quy đổi sang phần trăm ánh sáng từ 0 đến 100 phần trăm và áp dụng ngưỡng trễ sáng tối nhằm tránh bật tắt đèn chập chờn lúc chạng vạng.
4. **Vi điều khiển ESP32 qua MQTT Broker đến máy chủ Node-RED:**
   - *Nguyên tắc gửi:* Trên hai nhân xử lý độc lập, ESP32 tách việc đọc cảm biến với việc truyền mạng để rớt Wi-Fi không làm gián đoạn cơ cấu phần cứng, đồng thời lưu định kỳ tổng thời gian phơi vào bộ nhớ bền vững trên chip chống mất dữ liệu khi cúp điện. Dữ liệu được gửi qua hai kênh MQTT theo hai nguyên tắc khác nhau:
     - *Kênh dữ liệu cảm biến định kỳ:* Gửi mỗi 2,5 giây một lần (hoặc gửi ngay khi trạng thái sào, quạt, đèn vừa thay đổi), luôn ưu tiên gói mới nhất.
     - *Kênh bản tin phiên phơi:* Chỉ gửi theo sự kiện khi kết thúc một đợt phơi, khi đặt lại bộ đếm mẻ mới hoặc khi thiết bị khôi phục sau sự cố mất điện. Nếu kết nối Wi-Fi bị gián đoạn, ESP32 giữ bản tin trong bộ nhớ đệm và chỉ xóa sau khi gửi lên MQTT Broker thành công.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ Node-RED nhận toàn bộ bản tin từ MQTT Broker, kiểm tra định dạng hợp lệ và mã thiết bị, loại bỏ dữ liệu mô phỏng trước khi ghi xuống cơ sở dữ liệu thật, chuẩn hóa đơn vị hiển thị và phân phối sang ba đích nhận theo ba chu kỳ độc lập.
5. **Máy chủ Node-RED đến giao diện Web:**
   - *Nguyên tắc gửi:* Đẩy dữ liệu trực tiếp qua kết nối WebSocket theo chu kỳ 2,5 giây một lần ngay khi nhận gói cảm biến mới từ ESP32 để đảm bảo độ trễ hiển thị thấp nhất.
   - *Nguyên tắc nhận và thực hiện:* Giao diện Web tiếp nhận dữ liệu liên tục mà không cần tải lại trang, thực hiện cập nhật các đồng hồ đo, thanh mức mưa, trạng thái sáng tối, vị trí sào, trạng thái quạt, đèn và đồng hồ đếm thời gian phơi.
6. **Máy chủ Node-RED trao đổi với Google Cloud Firestore:**
   - *Nguyên tắc gửi:* Chỉ gửi dữ liệu thật từ mạch (tuyệt đối chặn dữ liệu mô phỏng); lọc dữ liệu cảm biến theo chu kỳ 60 giây một mẫu để tránh lãng phí băng thông lưu trữ, đồng thời ghi ngay khi có bản tin chốt phiên phơi và cập nhật trạng thái hiện tại của giàn phơi.
   - *Nguyên tắc nhận và thực hiện:* Google Cloud Firestore lưu trữ dữ liệu dài hạn phục vụ thống kê 24 giờ và gửi trả mã xác nhận lưu thành công về máy chủ Node-RED.
7. **Máy chủ Node-RED trao đổi với ThingSpeak Cloud:**
   - *Nguyên tắc gửi:* Chỉ gửi dữ liệu thật từ mạch với chu kỳ tối thiểu 16 giây một lần để tuân thủ giới hạn tốc độ ghi (15 giây) của nền tảng ThingSpeak.
   - *Nguyên tắc nhận và thực hiện:* ThingSpeak Cloud lưu chuỗi dữ liệu năm thông số theo thời gian thực để vẽ biểu đồ trực tuyến và gửi trả mã số bản ghi vừa tạo về cho máy chủ Node-RED.

**Bảng tổng hợp dữ liệu gửi và nhận trong Luồng 1:**

| Đối tượng gửi và đối tượng nhận | Giao thức và kênh truyền | Dữ liệu gửi đi | Dữ liệu nhận được |
| :--- | :--- | :--- | :--- |
| Cảm biến DHT11 đến Vi điều khiển ESP32 | Tín hiệu số một dây | - Nhiệt độ không khí (°C)<br>- Độ ẩm tương đối (%) | - Giá trị nhiệt độ (°C)<br>- Giá trị độ ẩm (%)<br>- Cờ báo trạng thái cảm biến hợp lệ hoặc lỗi |
| Cảm biến mưa đến Vi điều khiển ESP32 | Tín hiệu điện áp tương tự | - Điện áp đầu ra phản ánh độ ướt (V) | - Mức độ ướt sau quy đổi (%)<br>- Cấp độ mưa (khô, chuyển tiếp, mưa vừa, mưa lớn) |
| Cảm biến ánh sáng LDR đến Vi điều khiển ESP32 | Tín hiệu điện áp tương tự | - Điện áp đầu ra phản ánh cường độ sáng (V) | - Mức ánh sáng sau quy đổi (%)<br>- Trạng thái trời sáng hoặc trời tối |
| Vi điều khiển ESP32 qua MQTT Broker đến Máy chủ Node-RED *(dữ liệu cảm biến định kỳ)* | Giao thức MQTT | - Nhiệt độ (°C)<br>- Độ ẩm (%)<br>- Mức ướt đầu dò (%)<br>- Mức ánh sáng (%)<br>- Trạng thái ngày hoặc đêm<br>- Vị trí sào phơi (ngoài trời hoặc dưới hiên)<br>- Trạng thái quạt sấy (bật hoặc tắt)<br>- Trạng thái đèn mái hiên (bật hoặc tắt)<br>- Chế độ hoạt động (tự động hoặc thủ công)<br>- Thời gian phơi tích lũy (giây, phút)<br>- Tên mẻ phơi và tên phiên phơi<br>- Cường độ sóng Wi-Fi (dBm)<br>- Địa chỉ mạng của thiết bị | - Bộ thông số môi trường và trạng thái thiết bị đã kiểm tra hợp lệ<br>- Dữ liệu hiển thị chuẩn hóa phân phối tới Web, Firestore và ThingSpeak |
| Vi điều khiển ESP32 qua MQTT Broker đến Máy chủ Node-RED *(bản tin phiên phơi)* | Giao thức MQTT | - Mã mẻ phơi và mã phiên phơi<br>- Loại sự kiện (chốt phiên, đặt lại mẻ, khôi phục mất điện)<br>- Thời điểm bắt đầu và kết thúc (ngày và giờ)<br>- Thời lượng đợt phơi (giây, phút)<br>- Tổng thời gian phơi của mẻ (giây, phút)<br>- Lý do thu sào | - Bản ghi chi tiết phiên phơi và tổng hợp mẻ đồ để lưu trữ lên cơ sở dữ liệu đám mây |
| Máy chủ Node-RED đến Giao diện Web | Kết nối WebSocket | - Nhiệt độ (°C)<br>- Độ ẩm (%)<br>- Mức ướt đầu dò (%) và phân loại thời tiết<br>- Mức ánh sáng (%) và trạng thái ngày hoặc đêm<br>- Trạng thái sào, quạt sấy, đèn và chế độ hoạt động<br>- Tên phiên, tên mẻ và đồng hồ phơi (giờ:phút:giây)<br>- Cường độ sóng Wi-Fi (dBm) và địa chỉ mạng | - Các giá trị hiển thị trực tiếp trên đồng hồ vòng cung, thanh tiến trình, nhãn trạng thái và đồng hồ đếm thời gian phơi |
| Máy chủ Node-RED trao đổi với Google Cloud Firestore | Giao thức HTTPS | - Mẫu môi trường theo chu kỳ 60 giây: nhiệt độ (°C), độ ẩm (%), mức ướt đầu dò (%), mức ánh sáng (%)<br>- Trạng thái hiện tại của giàn phơi<br>- Bản ghi chốt phiên phơi và tổng hợp mẻ đồ (giây, phút) | - Xác nhận lưu bản ghi thành công<br>- Mã định danh tài liệu đã lưu |
| Máy chủ Node-RED trao đổi với ThingSpeak Cloud | Giao thức HTTPS | - Nhiệt độ (°C)<br>- Độ ẩm (%)<br>- Mức ướt đầu dò (%)<br>- Mức ánh sáng (%)<br>- Thời gian phơi tích lũy (phút)<br>- Chuỗi mô tả trạng thái thời tiết | - Mã số bản ghi vừa tạo trên kênh ThingSpeak (hoặc giá trị báo bỏ qua nếu chưa đủ khoảng cách 15 giây) |

---

### 2.2. Luồng 2: Điều khiển từng thiết bị, xác thực phiên và phản hồi trạng thái

![Luồng 2: Điều khiển từng thiết bị, xác thực và phản hồi xác nhận](./images/luong_2_downlink_control_ack.png)

**Các đối tượng tham gia:** Giao diện Web, máy chủ Node-RED (cổng điều khiển), MQTT Broker, vi điều khiển ESP32, động cơ Servo kéo sào, Relay quạt sấy đối lưu, đèn LED chiếu sáng mái hiên, màn hình LCD 1602 và hệ thống 4 nút nhấn vật lý tại chỗ.

**Mô tả quá trình và nguyên tắc truyền – nhận theo từng nhóm điều khiển và từng thiết bị:**

1. **Xác thực tài khoản và duy trì kết nối điều khiển (Giao diện Web, Máy chủ Node-RED, MQTT Broker và ESP32):**
   - *Xác thực đăng nhập:* Khi người dùng đăng nhập, giao diện Web gửi địa chỉ email và mật khẩu qua kết nối WebSocket lên máy chủ Node-RED (không mở màn hình điều khiển trước khi được xác thực). Máy chủ Node-RED đối chiếu mật khẩu đã mã hóa bằng thuật toán Scrypt, áp dụng giới hạn tối đa 5 lần nhập sai trong một phút, sau đó trả về kết quả xác thực, vai trò tài khoản, danh sách giàn phơi được phép quản lý và trạng thái gần nhất của giàn phơi.
   - *Giám sát kết nối trực tuyến:* Vi điều khiển ESP32 gửi tín hiệu sống định kỳ mỗi 10 giây qua MQTT để xác nhận đang hoạt động, đồng thời đăng ký sẵn bản tin báo ngoại tuyến trên MQTT Broker khi mất nguồn đột ngột. Máy chủ Node-RED theo dõi liên tục từng giây; nếu nhận tín hiệu ngoại tuyến hoặc quá 25 giây không thấy tín hiệu sống mới sẽ chuyển trạng thái sang ngoại tuyến và khóa toàn bộ nút điều khiển từ xa trên giao diện Web.
   - *Nguyên tắc chung cho mọi lệnh điều khiển từ xa:* Node-RED chỉ gửi lệnh xuống MQTT Broker khi phiên đăng nhập còn hiệu lực và thiết bị đang trực tuyến; mỗi lệnh mang mã định danh riêng, thời hạn hiệu lực 5 giây và không lưu giữ lại trên Broker. Trong lúc chờ ESP32 phản hồi xác nhận, giao diện Web tạm khóa nút thao tác và chỉ cập nhật trạng thái mới sau khi nhận kết quả thực thi thật (quá 5 giây không thấy phản hồi sẽ báo hết thời gian chờ).
2. **Luồng điều khiển Động cơ Servo kéo sào (Mở sào và Thu sào):**
   - *Nguyên tắc gửi:* Khi người dùng bấm Mở sào hoặc Thu sào, giao diện Web gửi lệnh kèm mã thiết bị lên Node-RED để chuyển qua MQTT xuống ESP32. Riêng với thao tác Mở sào lúc thời tiết không thuận lợi (có mưa, độ ẩm cao, trời tối hoặc cảm biến lỗi), giao diện Web bắt buộc hiện hộp thoại yêu cầu người dùng xác nhận trước khi gửi lệnh; ngược lại thao tác Thu sào lúc đang mưa được gửi đi ngay lập tức.
   - *Nguyên tắc nhận và thực hiện:* ESP32 kiểm tra hợp lệ và thời hạn 5 giây; nếu là lệnh Mở sào thì luôn ngắt Relay quạt sấy trước khi dịch chuyển cơ khí, sau đó xuất xung điều khiển PWM tần số 50 Hz thay đổi góc xoay từng bước mượt tới 90 độ (đẩy sào ra ngoài trời) hoặc 0 độ (kéo sào về dưới mái hiên). Động cơ Servo nhận xung PWM và quay trục kéo sào đến đúng vị trí, đồng thời ESP32 gửi ngay phản hồi xác nhận kèm vị trí sào thật qua Node-RED về giao diện Web.
3. **Luồng điều khiển Relay Quạt sấy đối lưu (Bật, Tắt và Hẹn giờ sấy):**
   - *Nguyên tắc gửi:* Giao diện Web gửi lệnh Bật hoặc Tắt quạt sấy (có thể kèm thời gian hẹn tắt tính bằng phút khi bật từ hộp thoại độ ẩm cao) qua Node-RED và MQTT xuống ESP32.
   - *Nguyên tắc nhận và thực hiện:* ESP32 kiểm tra quy tắc an toàn bắt buộc là chỉ cho phép bật quạt khi sào đang nằm ở dưới mái hiên (nếu sào đang ngoài trời sẽ lập tức từ chối lệnh và gửi trả lý do từ chối về Web). Khi đủ điều kiện an toàn, ESP32 xuất tín hiệu số mức logic đóng hoặc ngắt tới mô-đun Relay; Relay thực hiện đóng mạch cấp nguồn 5 V cho quạt chạy hoặc ngắt mạch tắt quạt, sau đó ESP32 trả xác nhận trạng thái quạt thật về giao diện Web.
4. **Luồng điều khiển Đèn LED chiếu sáng mái hiên (Tự động và Thủ công):**
   - *Nguyên tắc gửi:* Giao diện Web gửi lệnh chọn chế độ đèn (Tự động theo ánh sáng hoặc Thủ công bật/tắt) qua Node-RED và MQTT xuống ESP32.
   - *Nguyên tắc nhận và thực hiện:* Ở chế độ Tự động, ESP32 căn cứ trạng thái sáng tối từ quang trở LDR để tự xuất tín hiệu bật đèn khi trời tối và tắt đèn khi trời sáng; ở chế độ Thủ công, ESP32 xuất tín hiệu số mức logic theo đúng trạng thái bật hoặc tắt do người dùng chọn. Mạch đèn LED nhận mức logic để bật sáng hoặc tắt đèn mái hiên, đồng thời ESP32 gửi phản hồi xác nhận trạng thái đèn thật về giao diện Web.
5. **Luồng chuyển Chế độ vận hành (Tự động hoặc Thủ công) và Đặt lại bộ đếm mẻ phơi:**
   - *Nguyên tắc gửi:* Giao diện Web gửi lệnh chuyển đổi chế độ hoạt động hoặc lệnh Đặt lại bộ đếm mẻ mới (thao tác đặt lại bộ đếm luôn bắt buộc người dùng xác nhận qua hộp thoại trước khi gửi) qua Node-RED và MQTT xuống ESP32.
   - *Nguyên tắc nhận và thực hiện:* ESP32 chuyển đổi chế độ xử lý tự động theo cảm biến hay theo thao tác thủ công; đối với lệnh Đặt lại bộ đếm, ESP32 chốt thời gian của mẻ phơi cũ, khởi tạo mã mẻ mới, đưa đồng hồ phơi về 0 giây, lưu vào bộ nhớ bền vững trên chip và gửi phản hồi xác nhận kèm thông tin mẻ mới về giao diện Web.
6. **Luồng hiển thị trạng thái tại chỗ trên Màn hình LCD 1602:**
   - *Nguyên tắc gửi:* Sau khi cảm biến cập nhật hoặc ngay khi hoàn tất bất kỳ lệnh điều khiển thiết bị nào ở trên, ESP32 gửi hai dòng ký tự trạng thái qua giao tiếp I2C tới màn hình LCD 1602 (có kiểm tra tình trạng đường truyền I2C để tự bỏ qua nếu màn hình ngắt kết nối mà không làm treo mạch).
   - *Nguyên tắc nhận và thực hiện:* Màn hình LCD 1602 nhận hai dòng ký tự và hiển thị trực tiếp nhiệt độ, độ ẩm, vị trí sào, thời gian phơi và trạng thái kết nối Wi-Fi ngay trên thân giàn phơi.
7. **Luồng điều khiển trực tiếp từ Hệ thống 4 nút nhấn vật lý tại chỗ:**
   - *Nguyên tắc gửi:* Khi người dùng thao tác trực tiếp trên 4 nút cứng gắn tại khung giàn phơi (nút Mở sào, nút Thu sào, nút Đặt lại bộ đếm và nút Bật hoặc Tắt quạt), tiếp điểm nút nhấn gửi mức điện áp logic trực tiếp về chân đầu vào của ESP32.
   - *Nguyên tắc nhận và thực hiện:* ESP32 đọc tín hiệu qua bộ khử nhiễu chống dội phím, thực thi ngay lập tức tới động cơ Servo, Relay quạt sấy hoặc bộ đếm mẻ phơi (hoạt động hoàn toàn độc lập ngay cả khi mất Wi-Fi), sau đó đồng bộ trạng thái mới lên giao diện Web thông qua Luồng 1.

**Bảng tổng hợp dữ liệu gửi và nhận theo từng thiết bị trong Luồng 2:**

| Thiết bị / Chức năng điều khiển và chặng truyền | Giao thức và kênh truyền | Dữ liệu gửi đi | Dữ liệu nhận được |
| :--- | :--- | :--- | :--- |
| **Xác thực đăng nhập**<br>*(Giao diện Web ↔ Máy chủ Node-RED)* | Kết nối WebSocket | - Địa chỉ email đăng nhập<br>- Mật khẩu tài khoản | - Kết quả xác thực (thành công hoặc lý do lỗi)<br>- Vai trò tài khoản (khách hàng hoặc quản trị viên)<br>- Danh sách mã thiết bị được phép quản lý<br>- Trạng thái đồng bộ gần nhất của giàn phơi |
| **Giám sát kết nối trực tuyến**<br>*(ESP32 → MQTT Broker → Node-RED → Giao diện Web)* | Giao thức MQTT và WebSocket | - Mã thiết bị và mã phiên khởi động<br>- Trạng thái trực tuyến (chu kỳ 10 giây) hoặc ngoại tuyến (từ Broker khi mất nguồn)<br>- Cường độ sóng Wi-Fi (dBm)<br>- Địa chỉ mạng và thời gian hoạt động (giây) | - Trạng thái kết nối thực tế trên Web (trực tuyến hoặc ngoại tuyến)<br>- Mốc thời gian nhận tín hiệu gần nhất (giây) |
| **Động cơ Servo kéo sào**<br>*(Web ↔ Node-RED ↔ MQTT ↔ ESP32 → Servo)* | WebSocket, MQTT và xung PWM | - Từ Web/Node-RED: mã lệnh, mã thiết bị, lệnh Mở sào hoặc Thu sào, cờ đã xác nhận hộp thoại, thời hạn hiệu lực (5 giây)<br>- Từ ESP32 đến Servo: xung PWM tần số 50 Hz tương ứng góc 90 độ (mở) hoặc 0 độ (thu) | - Servo xoay trục đưa sào ra ngoài trời (90 độ) hoặc thu về dưới mái hiên (0 độ)<br>- Web nhận phản hồi xác nhận (chấp nhận, từ chối hoặc quá hạn 5 giây) kèm vị trí sào thực tế |
| **Relay Quạt sấy đối lưu**<br>*(Web ↔ Node-RED ↔ MQTT ↔ ESP32 → Relay Quạt)* | WebSocket, MQTT và tín hiệu số | - Từ Web/Node-RED: mã lệnh, mã thiết bị, lệnh Bật hoặc Tắt quạt, thời gian hẹn tắt (phút, nếu có), thời hạn hiệu lực (5 giây)<br>- Từ ESP32 đến Relay: tín hiệu mức logic đóng hoặc ngắt mạch | - Relay đóng nguồn 5 V cho quạt chạy hoặc ngắt nguồn tắt quạt<br>- Web nhận phản hồi xác nhận (chấp nhận hoặc từ chối kèm lý do nếu sào đang ở ngoài trời) cùng trạng thái quạt thực tế |
| **Đèn LED chiếu sáng mái hiên**<br>*(Web ↔ Node-RED ↔ MQTT ↔ ESP32 → Đèn LED)* | WebSocket, MQTT và tín hiệu số | - Từ Web/Node-RED: mã lệnh, mã thiết bị, chế độ đèn (tự động hoặc thủ công), trạng thái Bật hoặc Tắt, thời hạn hiệu lực (5 giây)<br>- Từ ESP32 đến Đèn LED: tín hiệu mức logic bật hoặc tắt | - Đèn LED mái hiên bật sáng hoặc tắt theo chế độ đã chọn<br>- Web nhận phản hồi xác nhận kèm chế độ và trạng thái đèn thực tế |
| **Chế độ vận hành và Bộ đếm mẻ phơi**<br>*(Web ↔ Node-RED ↔ MQTT ↔ ESP32)* | WebSocket và giao thức MQTT | - Mã lệnh, mã thiết bị, thời hạn hiệu lực (5 giây)<br>- Lệnh chuyển chế độ (Tự động hoặc Thủ công) hoặc lệnh Đặt lại bộ đếm kèm cờ đã xác nhận hộp thoại | - ESP32 chuyển chế độ vận hành hoặc chốt mẻ cũ và đặt lại đồng hồ về 0 giây<br>- Web nhận phản hồi xác nhận kèm chế độ hiện tại, mã mẻ mới và thời gian phơi (giây) |
| **Màn hình LCD 1602**<br>*(Vi điều khiển ESP32 → LCD 1602)* | Giao tiếp nối tiếp I2C | - Hai dòng ký tự gồm nhiệt độ (°C), độ ẩm (%), vị trí sào, thời gian phơi (giờ:phút:giây) và trạng thái Wi-Fi | - Thông tin trạng thái hiển thị trực quan trên hai dòng màn hình LCD 1602 ngay tại giàn phơi |
| **Hệ thống 4 nút nhấn vật lý tại chỗ**<br>*(4 Nút nhấn → Vi điều khiển ESP32)* | Tín hiệu số đầu vào | - Mức điện áp logic khi nhấn nút Mở sào, Thu sào, Đặt lại bộ đếm hoặc Bật/Tắt quạt tại chỗ | - Tín hiệu phím hợp lệ sau khử nhiễu giúp ESP32 điều khiển ngay Servo, Relay Quạt hoặc bộ đếm và đồng bộ trạng thái lên Web qua Luồng 1 |

---

### 2.3. Luồng 3: Cảnh báo khẩn cấp đa kênh và đăng ký nhận thông báo qua mã QR

![Luồng 3: Cảnh báo khẩn cấp đa kênh và đăng ký QR PushSafer](./images/luong_3_alerts_pushsafer_smtp.png)

**Các đối tượng tham gia:** Vi điều khiển ESP32, MQTT Broker, máy chủ Node-RED, Google Cloud Firestore, giao diện Web, dịch vụ PushSafer, ứng dụng điện thoại PushSafer và máy chủ Gmail SMTP.

**Mô tả quá trình và nguyên tắc truyền – nhận dữ liệu theo từng thiết bị:**

1. **Vi điều khiển ESP32 qua MQTT Broker đến máy chủ Node-RED:**
   - *Nguyên tắc gửi:* ESP32 chỉ phát bản tin sự kiện khi phát hiện một trong ba tình huống khẩn cấp: trời mưa ở chế độ Tự động (đã tự thu sào về góc 0 độ), trời mưa ở chế độ Thủ công (nhắc người dùng chủ động thu sào), hoặc độ ẩm môi trường duy trì ở mức cao kéo dài (gợi ý bật quạt sấy). Mỗi sự kiện được gắn mã sự kiện riêng và lưu vào hàng đợi bộ nhớ đệm nếu tạm thời mất kết nối Wi-Fi để gửi bù ngay khi có mạng.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ Node-RED nhận bản tin sự kiện, cách ly hoàn toàn dữ liệu mô phỏng (chỉ cho hiển thị thử trên Web, không ghi Firestore và không gửi PushSafer hay Email thật), lọc bỏ gói gửi trùng theo mã sự kiện, áp dụng thời gian nghỉ 15 phút giữa hai lần cảnh báo cùng loại trên cùng thiết bị để tránh gửi lặp liên tục, đồng thời tra cứu đúng địa chỉ email chủ sở hữu và mã nhóm cảnh báo riêng của giàn phơi đó.
2. **Máy chủ Node-RED trao đổi với Google Cloud Firestore:**
   - *Nguyên tắc gửi:* Chỉ gửi các sự kiện cảnh báo thật từ mạch (không gửi sự kiện mô phỏng) ngay sau khi vượt qua bước lọc trùng và giới hạn chu kỳ.
   - *Nguyên tắc nhận và thực hiện:* Google Cloud Firestore lưu trữ bản ghi nhật ký sự kiện phục vụ tra cứu lịch sử 24 giờ và trả xác nhận đã lưu thành công về máy chủ Node-RED.
3. **Máy chủ Node-RED trao đổi với giao diện Web:**
   - *Nguyên tắc gửi:* Đẩy thông báo khẩn cấp tức thời qua kết nối WebSocket ngay khi nhận sự kiện từ thiết bị để người dùng đang mở trang Web nắm bắt ngay.
   - *Nguyên tắc nhận và thực hiện:* Giao diện Web hiển thị dải cảnh báo màu đỏ đầu trang kèm thông báo nhanh khi có mưa; riêng với cảnh báo độ ẩm cao kéo dài mà quạt sấy đang tắt, giao diện tự mở hộp thoại gợi ý hẹn giờ bật quạt sấy (nếu người dùng xác nhận thời lượng tính bằng phút, Web gửi lệnh bật quạt qua Luồng 2).
4. **Máy chủ Node-RED trao đổi với dịch vụ PushSafer để gửi tới ứng dụng điện thoại:**
   - *Nguyên tắc gửi:* Gửi yêu cầu HTTPS sử dụng khóa xác thực lưu bí mật trên máy chủ tới đúng mã nhóm riêng của hộ gia đình sở hữu giàn phơi (đảm bảo hộ này không nhận nhầm cảnh báo của hộ khác); nếu gặp lỗi mạng tạm thời sẽ tự động gửi lại tối đa 3 lần theo cơ chế bất đồng bộ.
   - *Nguyên tắc nhận và thực hiện:* Dịch vụ PushSafer đẩy thông báo rung chuông tới tất cả điện thoại đã đăng ký trong nhóm đó và gửi trả kết quả trạng thái gửi về máy chủ Node-RED.
5. **Ứng dụng điện thoại trao đổi với giao diện Web và dịch vụ PushSafer (đăng ký nhận thông báo qua mã QR):**
   - *Nguyên tắc gửi:* Mã QR chỉ được hiển thị trên giao diện Web sau khi người dùng đăng nhập đúng tài khoản sở hữu giàn phơi. Khi thành viên gia đình dùng ứng dụng PushSafer quét mã QR, ứng dụng gửi yêu cầu đăng ký thiết bị dạng khách kèm tên máy và mã nhóm lên máy chủ PushSafer mà không cần tạo tài khoản riêng.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ PushSafer cấp định danh thiết bị cho điện thoại và tự động thêm điện thoại đó vào đúng nhóm nhận cảnh báo của giàn phơi gia đình.
6. **Máy chủ Node-RED trao đổi với máy chủ Gmail SMTP:**
   - *Nguyên tắc gửi:* Gửi thư điện tử cảnh báo qua giao thức SMTP có mã hóa TLS tới đúng địa chỉ email chủ sở hữu đã liên kết với thiết bị; tự động thử lại tối đa 3 lần nếu máy chủ thư tạm thời lỗi kết nối.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ Gmail SMTP tiếp nhận nội dung thư, chuyển phát tới hộp thư người dùng và gửi trả mã xác nhận chuyển thư thành công về máy chủ Node-RED.

**Bảng tổng hợp dữ liệu gửi và nhận trong Luồng 3:**

| Đối tượng gửi và đối tượng nhận | Giao thức và kênh truyền | Dữ liệu gửi đi | Dữ liệu nhận được |
| :--- | :--- | :--- | :--- |
| Vi điều khiển ESP32 qua MQTT Broker đến Máy chủ Node-RED | Giao thức MQTT | - Mã sự kiện và loại cảnh báo (mưa tự động, mưa thủ công, độ ẩm cao kéo dài)<br>- Mã thiết bị<br>- Nhiệt độ (°C)<br>- Độ ẩm (%)<br>- Mức ướt đầu dò (%)<br>- Mã mẻ phơi và tổng thời gian đã phơi (giờ:phút:giây) | - Bản tin sự kiện đã qua kiểm tra hợp lệ, lọc trùng và định tuyến tới đúng email cùng mã nhóm cảnh báo của hộ sở hữu |
| Máy chủ Node-RED trao đổi với Google Cloud Firestore | Giao thức HTTPS | - Mã sự kiện và loại cảnh báo<br>- Thời điểm xảy ra sự cố (ngày và giờ)<br>- Nhiệt độ (°C), độ ẩm (%), mức ướt đầu dò (%)<br>- Trạng thái gửi cảnh báo | - Xác nhận lưu nhật ký sự kiện thành công<br>- Mã định danh bản ghi đã lưu |
| Máy chủ Node-RED trao đổi với Giao diện Web | Kết nối WebSocket | - Tiêu đề và nội dung cảnh báo khẩn cấp<br>- Loại cảnh báo (mưa hoặc độ ẩm cao kéo dài)<br>- Độ ẩm hiện tại (%) và tổng thời gian đã phơi (giờ:phút:giây) | - Thông báo hiển thị trên giao diện Web (dải cảnh báo đỏ hoặc hộp thoại hẹn giờ quạt sấy)<br>- Thời lượng hẹn giờ sấy do người dùng chọn (phút) nếu xác nhận bật quạt |
| Máy chủ Node-RED trao đổi với Dịch vụ PushSafer và Ứng dụng điện thoại | Giao thức HTTPS | - Khóa xác thực máy chủ<br>- Mã nhóm nhận cảnh báo riêng của giàn phơi<br>- Tiêu đề và nội dung sự cố kèm nhiệt độ (°C), độ ẩm (%), mức ướt đầu dò (%)<br>- Cấu hình âm báo và rung | - Trạng thái gửi thông báo (thành công hoặc mã lỗi)<br>- Số lượt gửi còn lại trên tài khoản PushSafer<br>- Thông báo đẩy rung chuông hiển thị trên điện thoại thành viên gia đình |
| Ứng dụng điện thoại qua Giao diện Web đến Dịch vụ PushSafer *(đăng ký QR)* | Quét mã QR và giao thức HTTPS | - Mã khách đăng ký từ máy chủ<br>- Tên điện thoại do người dùng đặt<br>- Mã nhóm riêng của giàn phơi | - Định danh thiết bị mới cấp cho điện thoại<br>- Xác nhận điện thoại đã tham gia đúng nhóm nhận cảnh báo |
| Máy chủ Node-RED trao đổi với Máy chủ Gmail SMTP | Giao thức SMTP có mã hóa TLS | - Địa chỉ email người nhận (chủ sở hữu giàn phơi)<br>- Tiêu đề và nội dung thư HTML gồm mã nhóm, mã thiết bị, nguyên nhân sự cố, mẻ phơi, tổng giờ phơi (giờ:phút:giây), nhiệt độ (°C), độ ẩm (%), mức ướt đầu dò (%) và khuyến nghị xử lý | - Mã phản hồi xác nhận chuyển thư thành công từ máy chủ Gmail<br>- Mã định danh thư đã gửi |

---

### 2.4. Luồng 4: Truy vấn biểu đồ, khôi phục mật khẩu, mã QR và quản trị hệ thống

![Luồng 4: Truy vấn biểu đồ, xác thực OTP, mã QR và quản trị hệ thống](./images/luong_4_rest_api_analytics_admin.png)

**Các đối tượng tham gia:** Giao diện Web (phân hệ khách hàng và phân hệ quản trị viên), máy chủ Node-RED, Google Cloud Firestore, ThingSpeak Cloud và máy chủ Gmail SMTP.

**Mô tả quá trình và nguyên tắc truyền – nhận dữ liệu theo từng dịch vụ:**

1. **Khôi phục mật khẩu bằng mã OTP qua email (Giao diện Web, máy chủ Node-RED, Gmail SMTP và Firestore):**
   - *Nguyên tắc gửi:* Khi người dùng yêu cầu quên mật khẩu, giao diện Web gửi địa chỉ email qua HTTP; máy chủ Node-RED áp dụng giới hạn giãn cách tối thiểu 60 giây giữa hai lần yêu cầu để chống gửi thư rác và chỉ tạo mã OTP gồm 6 chữ số có thời hạn hiệu lực 5 phút. Ở bước đổi mật khẩu, giao diện Web chỉ gửi khi mật khẩu mới đạt độ dài tối thiểu 12 ký tự.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ Gmail SMTP gửi thư mã OTP đến người dùng và trả xác nhận chuyển thư về máy chủ Node-RED; khi nhận lại mã OTP cùng mật khẩu mới từ giao diện Web, Node-RED kiểm tra đúng mã còn hạn, mã hóa mật khẩu mới bằng thuật toán Scrypt, lưu đồng bộ vào kho tài khoản trên máy chủ và Firestore rồi trả kết quả đổi mật khẩu thành công về giao diện Web.
2. **Truy vấn lịch sử 24 giờ (Giao diện Web, máy chủ Node-RED và Google Cloud Firestore):**
   - *Nguyên tắc gửi:* Giao diện Web gửi yêu cầu lấy lịch sử 24 giờ theo đúng mã giàn phơi của tài khoản đang đăng nhập (khi mở trang hoặc bấm làm mới); máy chủ Node-RED dùng khóa kết nối bí mật lưu trên máy chủ để truy vấn dữ liệu từ Google Cloud Firestore.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ Node-RED tiếp nhận tập mẫu cảm biến và danh sách phiên phơi trong 24 giờ từ Firestore, tự động phát hiện các khoảng thời gian mất kết nối để ngắt đoạn biểu đồ thay vì tự nối nét sai lệch, tính tổng thời lượng phơi và trả về giao diện Web để vẽ hai biểu đồ thống kê và xuất tập tin CSV.
3. **Truy vấn dữ liệu ThingSpeak trực tiếp (Giao diện Web, máy chủ Node-RED và ThingSpeak Cloud):**
   - *Nguyên tắc gửi:* Giao diện Web tự động gửi yêu cầu tải dữ liệu theo chu kỳ 15 giây một lần (kèm số lượng mẫu người dùng chọn là 20, 60, 120 hoặc 200 mẫu); máy chủ Node-RED sử dụng khóa đọc giữ kín trên máy chủ để truy vấn từ kênh ThingSpeak Cloud nhằm không làm lộ khóa ra trình duyệt.
   - *Nguyên tắc nhận và thực hiện:* ThingSpeak Cloud trả danh sách các bản ghi đã lưu; máy chủ Node-RED chuẩn hóa các trường nhiệt độ, độ ẩm, mức mưa, ánh sáng, thời gian phơi và đường dẫn biểu đồ gốc rồi trả về giao diện Web để hiển thị ba biểu đồ tương tác, cập nhật bảng tìm kiếm và xuất tập tin CSV.
4. **Quản trị hệ thống và cấp phát thiết bị (Giao diện Quản trị, máy chủ Node-RED, Firestore và Gmail SMTP):**
   - *Nguyên tắc gửi:* Chỉ tài khoản có vai trò Quản trị viên mới được phép truy cập và gửi yêu cầu xem tổng quan, tra cứu email khách hàng hoặc cấp phát tài khoản mới, gán thiết bị và gán mã nhóm cảnh báo PushSafer.
   - *Nguyên tắc nhận và thực hiện:* Máy chủ Node-RED kiểm tra dữ liệu đầu vào, cập nhật đồng bộ hai chiều giữa kho tài khoản cục bộ và Google Cloud Firestore, tự động gửi thư điện tử bàn giao thông tin đăng nhập cho khách hàng mới qua Gmail SMTP (khi được chọn) và trả danh sách tổng quan đã cập nhật về trang Quản trị.
5. **Lấy thông tin tạo mã QR PushSafer và đồng bộ trạng thái thiết bị (Giao diện Web, máy chủ Node-RED và Firestore):**
   - *Nguyên tắc gửi:* Giao diện Web chỉ yêu cầu thông tin tạo mã QR cho đúng mã giàn phơi thuộc quyền sở hữu của người dùng đang đăng nhập; máy chủ Node-RED tuyệt đối giữ kín khóa riêng tư PushSafer trên máy chủ và chỉ gửi về thông tin định danh khách cùng mã nhóm. Đối với thay đổi cơ cấu chấp hành, giao diện Web gửi trạng thái mới để lưu đồng bộ.
   - *Nguyên tắc nhận và thực hiện:* Giao diện Web nhận mã khách và mã nhóm để tự vẽ hình mã QR trực tiếp trên trình duyệt (không gửi dữ liệu sang dịch vụ tạo mã bên thứ ba), đồng thời nhận xác nhận trạng thái thiết bị đã được cập nhật vào bộ nhớ máy chủ và Google Cloud Firestore.

**Bảng tổng hợp dữ liệu gửi và nhận trong Luồng 4:**

| Dịch vụ và đối tượng trao đổi | Giao thức truyền | Dữ liệu gửi đi | Dữ liệu nhận được |
| :--- | :--- | :--- | :--- |
| Khôi phục mật khẩu OTP *(Giao diện Web, Node-RED, Gmail SMTP và Firestore)* | Giao thức HTTP và SMTP có mã hóa TLS | - Địa chỉ email yêu cầu cấp mã<br>- Mã OTP xác thực (6 chữ số)<br>- Mật khẩu mới (tối thiểu 12 ký tự) | - Thư điện tử chứa mã OTP (6 chữ số, hiệu lực 5 phút)<br>- Thời gian hiệu lực còn lại (giây)<br>- Kết quả đổi mật khẩu (thành công hoặc lý do lỗi) |
| Truy vấn biểu đồ lịch sử 24 giờ *(Giao diện Web, Node-RED và Firestore)* | Giao thức HTTP và HTTPS | - Mã thiết bị giàn phơi<br>- Khung thời gian truy vấn (24 giờ) | - Chuỗi mẫu nhiệt độ (°C) và độ ẩm (%) theo thời gian<br>- Danh sách khoảng trống mất kết nối (giờ, phút)<br>- Danh sách phiên phơi và tổng thời gian phơi trong ngày (phút)<br>- Số lượng mẫu thống kê (mẫu) |
| Truy vấn biểu đồ ThingSpeak trực tiếp *(Giao diện Web, Node-RED và ThingSpeak)* | Giao thức HTTP và HTTPS | - Số lượng bản ghi cần tải (20, 60, 120 hoặc 200 mẫu)<br>- Khóa đọc kênh bí mật (từ máy chủ lên ThingSpeak) | - Mã kênh và tổng số bản ghi đã lưu (bản ghi)<br>- Chuỗi bản ghi gồm nhiệt độ (°C), độ ẩm (%), mức ướt đầu dò (%), mức ánh sáng (%), thời gian phơi (phút) và mốc thời gian lưu (ngày và giờ)<br>- Đường dẫn biểu đồ nhúng gốc |
| Quản trị hệ thống và cấp phát thiết bị *(Giao diện Admin, Node-RED, Firestore và Gmail)* | Giao thức HTTP, HTTPS và SMTP | - Yêu cầu lấy danh sách tổng quan hệ thống<br>- Địa chỉ email cần tra cứu<br>- Hồ sơ cấp phát: họ tên, email, mật khẩu, vai trò, danh sách mã thiết bị được gán và mã nhóm cảnh báo PushSafer | - Tổng số thiết bị, số thiết bị trực tuyến và tổng số tài khoản<br>- Danh sách chi tiết thiết bị và chủ sở hữu<br>- Kết quả tra cứu khách hàng (đã tồn tại hay mới)<br>- Xác nhận cấp phát đồng bộ lên Firestore và kết quả gửi thư bàn giao qua Gmail |
| Tạo mã QR PushSafer và đồng bộ trạng thái *(Giao diện Web, Node-RED và Firestore)* | Giao thức HTTP và HTTPS | - Mã giàn phơi đang đăng nhập (khi lấy thông tin QR)<br>- Trạng thái sào, quạt sấy, đèn, chế độ hoạt động, thời gian phơi (giây) và thời gian hẹn tắt quạt (giây) khi đồng bộ | - Trạng thái cấu hình PushSafer, mã khách và mã nhóm để trình duyệt tự vẽ mã QR<br>- Xác nhận đã đồng bộ trạng thái lên máy chủ và Google Cloud Firestore kèm mốc thời gian cập nhật |

---

### 2.5. Sơ đồ tổng hợp truyền và nhận dữ liệu toàn hệ thống

Khi kết hợp toàn bộ bốn luồng dữ liệu trên vào một kiến trúc thống nhất gồm tầng thiết bị phần cứng, tầng trung gian truyền tin MQTT, máy chủ xử lý Node-RED, giao diện Web và tầng dịch vụ đám mây, ta thu được sơ đồ truyền và nhận dữ liệu tổng thể của hệ thống AeroDry IoT như hình dưới đây.

![Sơ đồ tổng hợp truyền và nhận dữ liệu hệ thống AeroDry IoT](./images/so_do_truyen_nhan_du_lieu_iot.png)

---

### 2.6. Bảng tổng hợp khái quát các luồng dữ liệu trong hệ thống

| Luồng dữ liệu | Các đối tượng chính tham gia | Giao thức truyền tin | Nội dung trọng tâm truyền và nhận |
| :--- | :--- | :--- | :--- |
| Luồng 1: Thu thập cảm biến và lưu trữ đám mây | Cảm biến (DHT11, Mưa, LDR), ESP32, MQTT Broker, Node-RED, Web, Firestore, ThingSpeak | Tín hiệu số và tương tự, MQTT, WebSocket, HTTPS | Truyền số liệu cảm biến định kỳ 2,5 giây và bản tin chốt phiên phơi từ ESP32 lên Node-RED; cập nhật giao diện Web (2,5 giây), lưu Firestore (60 giây và từng phiên) và ThingSpeak (tối thiểu 16 giây) kèm phản hồi xác nhận lưu. |
| Luồng 2: Điều khiển từ xa và phản hồi thiết bị | Giao diện Web, Node-RED, MQTT Broker, ESP32, Servo, Relay Quạt, Đèn LED, LCD 1602, 4 Nút nhấn vật lý | WebSocket, MQTT, xung PWM, tín hiệu số, I2C | Xác thực đăng nhập và gửi lệnh điều khiển từ Web xuống ESP32 (hiệu lực 5 giây); ESP32 điều khiển cơ cấu chấp hành, hiển thị LCD, đọc 4 nút nhấn tại chỗ và gửi trả xác nhận thực thi cùng tín hiệu duy trì kết nối mỗi 10 giây. |
| Luồng 3: Cảnh báo khẩn cấp đa kênh và mã QR | ESP32, MQTT Broker, Node-RED, Firestore, Giao diện Web, PushSafer, Ứng dụng điện thoại, Gmail SMTP | MQTT, HTTPS, WebSocket, SMTP/TLS, mã QR | ESP32 phát sự kiện khi gặp mưa hoặc độ ẩm cao kéo dài; Node-RED lọc trùng, giới hạn chu kỳ 15 phút, lưu nhật ký Firestore và gửi đồng thời tới Web, ứng dụng điện thoại (theo mã nhóm đăng ký qua QR) và thư điện tử Gmail kèm cơ chế thử lại tối đa 3 lần. |
| Luồng 4: Truy vấn biểu đồ, mã OTP và quản trị | Giao diện Web (Khách hàng và Quản trị), Node-RED, Firestore, ThingSpeak, Gmail SMTP | HTTP, HTTPS, SMTP/TLS | Trao đổi hai chiều phục vụ khôi phục mật khẩu bằng mã OTP 6 chữ số qua email, truy vấn biểu đồ lịch sử 24 giờ và dữ liệu ThingSpeak 15 giây, lấy thông tin vẽ mã QR và quản lý cấp phát thiết bị dành cho quản trị viên. |

---

## 3. Giao diện Web và mô tả các chức năng của hệ thống

Giao diện Web của hệ thống AeroDry IoT được tích hợp trực tiếp trong máy chủ Node-RED, thiết kế theo mô hình ứng dụng một trang, tương thích linh hoạt với màn hình máy tính, máy tính bảng và điện thoại di động, đồng thời hỗ trợ chuyển đổi trực tiếp giữa chế độ nền Sáng và chế độ nền Tối.

### 3.1. Chức năng đăng nhập và khôi phục mật khẩu qua email OTP

| Màn hình Đăng nhập | Màn hình Quên mật khẩu qua Email OTP |
| :---: | :---: |
| ![Màn hình đăng nhập](./screenshots/01_login.png) | ![Màn hình quên mật khẩu OTP](./screenshots/02_forgot_password.png) |

**Các chức năng chính:**
- **Xác thực tài khoản an toàn:** Mật khẩu người dùng được lưu trữ dưới dạng mã hóa một chiều kèm chuỗi ngẫu nhiên (thuật toán Scrypt) và giới hạn tối đa 5 lần nhập sai trong một phút nhằm ngăn chặn dò mật khẩu trái phép.
- **Thông báo trạng thái rõ ràng:** Hệ thống phân biệt cụ thể các trường hợp thiếu thông tin, sai địa chỉ email hoặc sai mật khẩu, đồng thời cung cấp nút ẩn hoặc hiện mật khẩu tiện lợi.
- **Khôi phục mật khẩu bằng mã OTP 6 chữ số:** Khi người dùng quên mật khẩu, hệ thống gửi mã xác thực 6 chữ số qua dịch vụ Gmail SMTP (hiệu lực trong 5 phút và giới hạn 60 giây giữa hai lần yêu cầu) để người dùng tự đặt lại mật khẩu mới có độ dài tối thiểu 12 ký tự.
- **Tự động điều hướng theo vai trò:** Tài khoản khách hàng sau khi đăng nhập sẽ vào thẳng bảng điều khiển giàn phơi của gia đình mình; tài khoản quản trị viên sẽ được chuyển tới cổng quản trị toàn hệ thống.

---

### 3.2. Bảng điều khiển trung tâm (chế độ Sáng và chế độ Tối)

![Bảng điều khiển trung tâm - Chế độ Sáng](./screenshots/03_dashboard_light.png)

![Bảng điều khiển trung tâm - Chế độ Tối](./screenshots/04_dashboard_dark.png)

**Bố cục thanh tiêu đề trải rộng toàn màn hình:**
- **Khu vực bên trái:** Hiển thị tên hệ thống AeroDry và trạng thái kết nối.
- **Khu vực điều hướng trung tâm:** Các nút chuyển nhanh giữa trang Điều khiển, trang biểu đồ ThingSpeak và hộp thoại Cảnh báo điện thoại (mã QR PushSafer).
- **Khu vực bên phải:** Nút chuyển đổi giao diện Sáng hoặc Tối (tự động ghi nhớ tùy chọn trên trình duyệt và đồng bộ lại bảng màu của toàn bộ biểu đồ), địa chỉ email tài khoản đang đăng nhập, nhãn mã thiết bị đang quản lý và nút Đăng xuất.

**Bố cục nội dung chính gồm ba cột giám sát – điều khiển và khu vực thống kê 24 giờ:**
1. **Cột thiết bị và chế độ vận hành:**
   - Hiển thị cường độ sóng Wi-Fi, địa chỉ mạng cục bộ của mạch ESP32 và trạng thái kết nối thực tế (Trực tuyến, Ngoại tuyến hoặc Chế độ mô phỏng).
   - Công tắc chuyển đổi giữa chế độ Tự động và chế độ Thủ công.
   - Bảng chế độ mô phỏng tích hợp cho phép kiểm thử bốn kịch bản thời tiết (nắng ráo, độ ẩm cao kéo dài, mưa lớn, ngày và đêm) ngay trên giao diện mà vẫn cách ly hoàn toàn với dữ liệu thật trên đám mây.
2. **Cột thông số môi trường và bộ đếm thời gian phơi:**
   - Hai đồng hồ vòng cung hiển thị nhiệt độ và độ ẩm theo thời gian thực (hiển thị ký hiệu gạch ngang khi cảm biến DHT11 lỗi, không hiển thị số liệu giả).
   - Thanh tiến trình biểu diễn phần trăm mức ướt tương đối của đầu dò cảm biến mưa theo ba cấp độ trực quan (khô dưới 15 phần trăm, đang ướt từ 15 đến 49 phần trăm và ướt nhiều từ 50 phần trăm trở lên).
   - Nhãn hiển thị mức ánh sáng ngày hoặc đêm từ quang trở LDR và vị trí hiện tại của giàn phơi (ngoài trời hoặc dưới mái hiên).
   - Khung đồng hồ kỹ thuật số hiển thị tên phiên phơi, mã mẻ đồ, mốc thời gian mở sào và thu sào gần nhất, tổng thời gian phơi tích lũy theo định dạng giờ – phút – giây và nút Đặt lại bộ đếm để bắt đầu mẻ phơi mới.
3. **Cột điều khiển thiết bị tức thời:**
   - Các nút Mở sào (đẩy ra ngoài trời ở góc 90 độ), Thu sào (kéo vào mái hiên ở góc 0 độ), công tắc Quạt sấy gió (chỉ cho phép bật khi sào đang ở dưới mái hiên và tự tắt khi đẩy sào ra ngoài) và công tắc Đèn mái hiên (hỗ trợ cả chế độ tự động theo ánh sáng lẫn điều khiển thủ công).
   - Khi vận hành với mạch thật, nút điều khiển được khóa tạm thời để chờ xác nhận phản hồi thật từ vi điều khiển ESP32 (tối đa 5 giây) và tự động khóa toàn bộ bảng điều khiển khi thiết bị ngoại tuyến.
4. **Khu vực thống kê 24 giờ từ Google Cloud Firestore:**
   - Biểu đồ đường biểu diễn biến thiên nhiệt độ và độ ẩm trong 24 giờ gần nhất với hai trục tung độc lập, có khả năng tự phát hiện và đánh dấu khoảng trống mất mạng thay vì tự nối nét sai lệch.
   - Biểu đồ cột thống kê thời lượng từng đợt phơi (tính bằng phút) cùng tổng thời gian phơi trong ngày.
   - Cung cấp các nút Làm mới dữ liệu, Xuất tập tin CSV phục vụ lưu trữ báo cáo và nút chuyển nhanh sang trang phân tích ThingSpeak.

---

### 3.3. Cơ chế tương tác an toàn và hỗ trợ sấy thông minh

| Hộp thoại xác nhận khi thời tiết không phù hợp | Hộp thoại hẹn giờ quạt sấy khi độ ẩm cao kéo dài |
| :---: | :---: |
| ![Hộp thoại xác nhận khi thời tiết xấu](./screenshots/05_weather_confirm_dialog.png) | ![Hộp thoại hẹn giờ quạt sấy](./screenshots/06_humidity_fan_dialog.png) |

**Các tính năng hỗ trợ an toàn cho người dùng:**
- **Dải cảnh báo mưa khẩn cấp:** Xuất hiện nổi bật ngay đầu trang kèm thông báo nhanh khi thiết bị phát hiện mưa lớn.
- **Hộp thoại xác nhận thao tác thông minh:**
  - Khi trời đang mưa hoặc cảm biến ướt từ 15 phần trăm trở lên, độ ẩm cao từ 85 phần trăm trở lên, trời tối hoặc cảm biến DHT11 đang lỗi: nếu người dùng bấm Mở sào, giao diện Web sẽ chặn tạm thời và hiển thị hộp thoại liệt kê rõ các yếu tố thời tiết bất lợi để người dùng xác nhận lại trước khi thực thi.
  - Khi trời đang mưa mà người dùng bấm Thu sào, lệnh được gửi thực thi ngay lập tức mà không gây gián đoạn.
  - Khi người dùng bấm Đặt lại bộ đếm, hệ thống luôn hiển thị hộp thoại xác nhận kèm thời gian đã phơi hiện tại và thông báo rõ dữ liệu của mẻ phơi cũ vẫn được lưu lại trong lịch sử.
- **Hộp thoại gợi ý hẹn giờ quạt sấy đối lưu:** Khi độ ẩm môi trường duy trì ở mức cao kéo dài trong lúc quạt sấy đang tắt, giao diện Web tự động mở hộp thoại cho phép người dùng chọn nhanh thời gian sấy (1 phút thử nghiệm, 15 phút, 30 phút hoặc nhập số phút tùy ý), hiển thị bộ đếm ngược và tự động tắt quạt khi hết giờ.

---

### 3.4. Chức năng đăng ký nhận cảnh báo điện thoại bằng mã QR theo thiết bị

![Hộp thoại Mã QR PushSafer theo thiết bị](./screenshots/07_pushsafer_qr_dialog.png)

**Các đặc điểm nổi bật:**
- Mỗi mạch giàn phơi được gán một mã nhóm PushSafer riêng biệt nhưng dùng chung một tài khoản quản trị trung tâm, đảm bảo cảnh báo của hộ gia đình nào chỉ gửi tới đúng thành viên của hộ đó.
- Mã QR được trình duyệt tự vẽ trực tiếp dưới dạng đồ họa vector sắc nét (giữ nền trắng cố định kể cả khi bật chế độ nền Tối, không gửi thông tin ra dịch vụ tạo mã bên thứ ba) và chỉ hiển thị sau khi người dùng đăng nhập đúng tài khoản sở hữu giàn phơi.
- Người dùng có thể nhập trực tiếp tên điện thoại muốn đăng ký để mã QR tự động cập nhật ngay lập tức. Thành viên trong gia đình chỉ cần cài ứng dụng PushSafer và quét mã QR trên màn hình Web để tự động tham gia đúng nhóm nhận thông báo mà không cần tạo tài khoản.

---

### 3.5. Trang phân tích biểu đồ và dữ liệu ThingSpeak trực tiếp

![Trang biểu đồ và dữ liệu ThingSpeak Live 15s](./screenshots/08_thingspeak_analytics.png)

**Các chức năng chính:**
- **Tự động cập nhật mỗi 15 giây:** Tích hợp bộ đếm ngược trực quan từ 15 giây về 0 giây, cho phép người dùng chọn số lượng mẫu tải về (20, 60, 120 hoặc 200 mẫu), làm mới thủ công, mở trực tiếp kênh ThingSpeak gốc và xuất toàn bộ dữ liệu ra tập tin CSV.
- **Ba thẻ chỉ số tổng quan:** Hiển thị mã kênh ThingSpeak, tổng số bản ghi đã lưu trữ và thời điểm cập nhật gần nhất.
- **Ba biểu đồ phân tích trực quan** (cho phép chuyển đổi giữa biểu đồ tương tác vẽ trực tiếp trên Web và biểu đồ gốc nhúng từ ThingSpeak):
  1. Biểu đồ Nhiệt độ và Độ ẩm với hai trục tung độc lập.
  2. Biểu đồ Mức ướt đầu dò (%) riêng biệt theo thời gian.
  3. Biểu đồ Mức ánh sáng riêng biệt theo thời gian.
- **Bảng dữ liệu chi tiết:** Liệt kê toàn bộ các bản ghi đã lưu kèm ô tìm kiếm lọc nhanh theo mã bản ghi, thời gian lưu hoặc trạng thái thời tiết.

---

### 3.6. Cổng quản trị hệ thống và cấp phát thiết bị

![Cổng Quản Trị Hệ Thống Admin](./screenshots/09_admin_portal.png)

**Các chức năng dành riêng cho tài khoản quản trị viên:**
- **Thống kê tổng quan:** Hiển thị tổng số giàn phơi đã đăng ký trên hệ thống đám mây, số thiết bị đang kết nối và tổng số tài khoản khách hàng.
- **Bảng quản lý thiết bị và chủ sở hữu:** Liệt kê toàn bộ các giàn phơi trong hệ thống kèm trạng thái kết nối, họ tên và địa chỉ email chủ sở hữu, hỗ trợ ô tìm kiếm nhanh và nút chọn để nạp thông tin xuống biểu mẫu chỉnh sửa.
- **Biểu mẫu cấp phát và đồng bộ đám mây:**
  - Tự động tra cứu địa chỉ email để nhận diện khách hàng cũ hay khách hàng mới, cho phép giữ nguyên mật khẩu hiện tại khi chỉ cần thêm hoặc bớt thiết bị.
  - Hỗ trợ gán nhiều giàn phơi cho cùng một khách hàng và cấu hình mã nhóm PushSafer riêng cho từng hộ gia đình.
  - Hỗ trợ tạo mật khẩu mạnh ngẫu nhiên và tự động gửi thư điện tử bàn giao thông tin tài khoản cho khách hàng qua Gmail SMTP.

---

### 3.7. Tổ chức luồng xử lý phía máy chủ Node-RED

![Giao diện Node-RED 5 Tab theo luồng](./screenshots/10_nodered_5tabs_editor.png)

Toàn bộ luồng xử lý phía máy chủ trong tập tin [21_24127100_24127437_24127573.json](./21_24127100_24127437_24127573.json) được phân chia khoa học thành năm thẻ (Tab) theo từng nhóm chức năng có khung màu phân loại rõ ràng và kết nối liên thẻ bằng các nút liên kết nhằm tránh chéo dây:
1. **Thẻ 1 – Thu thập dữ liệu cảm biến và phiên phơi:** Nhận bản tin định kỳ 2,5 giây để cập nhật giao diện Web, lọc 60 giây lưu Google Cloud Firestore, lọc tối thiểu 16 giây đẩy ThingSpeak và nhánh riêng ghi nhận phiên phơi.
2. **Thẻ 2 – Cổng điều khiển và giao diện Web:** Chứa giao diện Web trung tâm nối qua cổng điều khiển tập trung xử lý xác thực đăng nhập, phát lệnh MQTT, ghép phản hồi xác nhận, giám sát tín hiệu sống và đồng bộ trạng thái thiết bị.
3. **Thẻ 3 – Cảnh báo và thông báo đa kênh:** Tiếp nhận sự kiện khẩn cấp từ mạch ESP32, lọc trùng, áp dụng chu kỳ nghỉ 15 phút, thực hiện thử lại tối đa 3 lần khi lỗi mạng và đẩy thông báo tới Firestore, Web, PushSafer và Gmail SMTP.
4. **Thẻ 4 – Dịch vụ truy vấn và quản trị:** Cung cấp 10 cổng giao tiếp HTTP phục vụ khôi phục mật khẩu qua OTP, truy vấn lịch sử 24 giờ, đọc dữ liệu ThingSpeak, tạo thông tin mã QR PushSafer, quản trị cấp phát thiết bị và đồng bộ trạng thái.
5. **Thẻ 5 – Các thành phần giao diện nền:** Tách riêng các thành phần hiển thị nền của Node-RED giúp bốn thẻ xử lý chính luôn gọn gàng và dễ bảo trì.

---

## 4. Đánh giá độ phức tạp của hệ thống Web

Qua kiến trúc và hệ thống tính năng đã xây dựng, có thể khẳng định website **AeroDry IoT** **không phải là một trang hiển thị số liệu IoT đơn giản**, mà là một **ứng dụng Web IoT hoàn chỉnh có độ phức tạp cao**, tích hợp đầy đủ các lớp bảo mật, kiểm soát độ tin cậy và trải nghiệm người dùng thực tế.

| Tiêu chí đánh giá | Website IoT mức đơn giản | Hệ thống Web AeroDry IoT (Nhóm 21) |
| :--- | :--- | :--- |
| 1. Xác thực và phân quyền | Không có đăng nhập hoặc dùng mật khẩu cố định đơn giản. | Phân quyền đa vai trò (Khách hàng và Quản trị viên), mã hóa mật khẩu bằng thuật toán Scrypt, giới hạn tối đa 5 lần nhập sai mỗi phút và tích hợp quy trình khôi phục mật khẩu bằng mã OTP 6 chữ số qua email. |
| 2. Độ tin cậy khi điều khiển | Bấm nút là đổi màu giao diện ngay cả khi mạch đã tắt nguồn hoặc mất mạng. | Điều khiển tập trung qua một cổng kiểm soát duy nhất: chỉ gửi lệnh khi thiết bị còn tín hiệu sống, mỗi lệnh có thời hạn 5 giây, chờ phản hồi xác nhận thật từ ESP32 mới cập nhật giao diện và tự động khóa nút khi ngoại tuyến. |
| 3. Quản lý đa thiết bị và đồng bộ trạng thái | Chỉ hỗ trợ một mạch duy nhất, tải lại trang sẽ mất trạng thái đang hoạt động. | Quản lý đồng thời nhiều giàn phơi và nhiều tài khoản khách hàng độc lập, tự động đồng bộ trạng thái và thời gian phơi tích lũy trên máy chủ và đám mây khi người dùng đăng nhập lại. |
| 4. Lưu trữ và phân tích dữ liệu | Chỉ hiển thị giá trị tức thời, không có lịch sử hoặc biểu đồ chi tiết. | Tích hợp hệ thống phân tích đám mây kép gồm thống kê 24 giờ từ Firestore (tự phát hiện khoảng trống mất kết nối) và trang ThingSpeak tự động cập nhật mỗi 15 giây với ba biểu đồ tách biệt, bảng tìm kiếm và chức năng xuất tập tin CSV. |
| 5. Cảnh báo đa kênh và tiện ích đăng ký | Chỉ hiển thị dòng chữ cảnh báo trên trình duyệt. | Cảnh báo đồng thời trên giao diện Web, thông báo đẩy điện thoại qua PushSafer và thư điện tử Gmail SMTP; lọc trùng sự kiện, giới hạn chu kỳ 15 phút và tích hợp tạo mã QR riêng theo từng giàn phơi giúp người nhà quét nhận thông báo nhanh chóng. |
| 6. An toàn thao tác cho người dùng | Cho phép bấm trực tiếp mọi nút, dễ bấm nhầm mở sào khi đang mưa hoặc xóa nhầm bộ đếm. | Trang bị hộp thoại xác nhận thông minh liệt kê chi tiết điều kiện thời tiết bất lợi khi mở sào, luôn xác nhận khi đặt lại bộ đếm và cung cấp hộp thoại gợi ý hẹn giờ tắt quạt sấy khi độ ẩm cao kéo dài. |
| 7. Chế độ mô phỏng kiểm thử | Không có chế độ mô phỏng hoặc mô phỏng làm lẫn dữ liệu thử nghiệm vào cơ sở dữ liệu thật. | Tích hợp sẵn chế độ mô phỏng bốn kịch bản thời tiết ngay trên Web nhưng cách ly tuyệt đối khỏi Firestore, ThingSpeak và các kênh gửi cảnh báo thật. |
| 8. Giao diện và khả năng mở rộng | Bố cục cố định một màu, khó sử dụng trên điện thoại và phải sửa mã nguồn khi thêm thiết bị mới. | Giao diện hiện đại tương thích đa thiết bị, hỗ trợ chế độ Sáng và Tối, đi kèm Cổng Quản Trị cho phép cấp phát tài khoản, gán thêm giàn phơi và gán nhóm cảnh báo trực quan mà không cần sửa mã nguồn. |
| 9. Kiểm thử tự động | Chỉ kiểm tra thủ công bằng thao tác tay. | Xây dựng bộ kiểm thử tự động gồm 41 kịch bản kiểm thử đơn vị và tích hợp cùng 10 kịch bản kiểm thử đầu – cuối chạy trên máy chủ Node-RED và MQTT Broker thực tế, tất cả đều đạt kết quả thành công hoàn toàn. |
