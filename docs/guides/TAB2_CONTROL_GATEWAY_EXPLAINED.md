# Đặc Tả Chi Tiết Tab 2 Node-RED: `2. Control Gateway & Web UI`

> **ID Tab:** `tab_aerodry_flow`  
> **Vai trò:** Trung tâm **xác thực người dùng (Auth)**, **giao diện Web Dashboard (`/ui`)**, **cổng điều khiển an toàn (Downlink MQTT + ACK + Watchdog + Heartbeat + Broker Status)** và **quản lý RAM Device Shadow + Simulation Mode**.  
> **Tổng số node:** 12 node (gồm 2 Group: `2A` với 3 node và `2B` với 7 node; đã loại bỏ toàn bộ các nút/widget Dashboard nền cũ bị che khuất).  
> **Mã nguồn xử lý:** `backend/tab2_control/routeMessage.js`, `backend/tab2_control/controlGateway.js`, `backend/tab2_control/helpers.js`, `backend/auth/auth-service.js` và giao diện `frontend/components/control.js` (biên dịch vào `ui_stitch_webapp`).

---

## 1. Kiến Trúc Tổng Quan Tab 2

```text
[Tab 1: Telemetry 2.5s] ──► link_in_ui_from_telemetry ──┐
[Tab 3: Alert Event]    ──► link_in_ui_from_alerts    ──┼──► ui_stitch_webapp (/ui)
                                                        │         │ (login, cmd, sim)
                                                        │         ▼
[MQTT In: .../ack]            ──► mqtt_linh_ack       ──┼──► fn_linh_control_gateway (routeMessage.js + ControlGateway)
[MQTT In: .../heartbeat (10s)]──► mqtt_linh_heartbeat ──┤      ├── Port 0 (MQTT Cmd)   ──► mqtt_out_rack (aerodry/g21/esp32_01/cmd)
[Inject 1s: $tick]            ──► linh_tick           ──┤      ├── Port 1 (Feedback)   ──► ui_stitch_webapp
[Status: Broker] ──► fn_linh_broker_status ($broker)  ──┘      ├── Port 2 (Connection) ──► ui_stitch_webapp
                                                               └── Port 3 (Simulation) ──► ui_stitch_webapp
```

---

## 2. Group 2A: Giao diện Web Dashboard (`grp_control_ui`) — 3 Node

### 2.1. Node `← Telemetry (Tab 1)` (`link_in_ui_from_telemetry`)
- **Loại node:** `link in` · liên kết từ `link_out_telemetry_to_ui` (Port 12 của `fn_process_telemetry` ở Tab 1).
- **Đầu ra:** Nối thẳng vào `ui_stitch_webapp`.
- **Công dụng:** Nhận trọn gói JSON `formattedPayload` mỗi **2.5 giây** (nhiệt độ, độ ẩm, mưa, `light_percent`, `is_dark`, `batch_id`, `session_id`, trạng thái sào/quạt/đèn) và truyền sang Web Dashboard `/ui` mà không cần kéo dây băng ngang giữa 2 Tab.

### 2.2. Node `← Alert (Tab 3)` (`link_in_ui_from_alerts`)
- **Loại node:** `link in` · liên kết từ `link_out_alert_to_ui` (Port 0 của `fn_emergency_alert` ở Tab 3).
- **Đầu ra:** Nối thẳng vào `ui_stitch_webapp`.
- **Công dụng:** Đẩy gói `kind: "device_alert"` khi có mưa/độ ẩm cao sang Web UI để hiển thị hộp thoại gợi ý bật quạt sấy hoặc cảnh báo khẩn cấp.

### 2.3. Node `Giao diện Web` (`ui_stitch_webapp`)
- **Loại node:** `ui_template` (nhóm `ui_group_col1_device`, `order: 1`, `templateScope: "local"`).
- **Cấu hình quan trọng:**
  - `storeOutMessages: false` — không tự lưu lại tin nhắn điều khiển cũ.
  - `fwdInMessages: false` — không tự chuyển tiếp input sang output (tránh vòng lặp vô hạn với `fn_linh_control_gateway`).
  - `resendOnRefresh: false` — khi người dùng F5 trình duyệt không tự phát lại lệnh điều khiển cũ.
  ```
          • Pass through messages from input. → fwdInMessages: false (tránh vòng lặp vô hạn với Control Gateway)
          • Add output messages to stored state. → storeOutMessages: false (không lưu lệnh cũ)
          • Reload last value on refresh. → resendOnRefresh: false (F5 trình duyệt không tự gửi lại lệnh điều khiển cũ)
  ```
- **Nội dung (`format`):** Toàn bộ HTML + CSS + JavaScript của Web App hiện đại (`frontend/` được gộp bằng `scripts/build-control-flow.js`, dung lượng ~214 KB), phủ toàn màn hình bằng CSS `position: fixed; inset: 0; z-index: 999999`. 
Không phải đi code trên node này, mà phải code trên từng thành phần trong folder frontend, sau đó build::flows.json -> file control-build-flows trong scripts á, thì nó mới đi gom mấy giao diện trong folder frontend + control.js mà bỏ vào trong node trên.
```
  1. Đọc sơ đồ gốc & tách phần <script> cũ ra (build-control-flow.js:6-7, 73-75):
      • Mở nodered_data/flows.json, tìm node ui_stitch_webapp và giữ lại khung HTML/CSS chính.
  2. Đọc & chèn từng component HTML từ frontend/components/ vào đúng vị trí đánh dấu comment
  (scripts/build-control-flow.js:300-330):
      • Dòng 300: đọc frontend/components/dashboard-charts.html → thay thế khối <!-- AERODRY_DASHBOARD_CHARTS_START --> ... <!--
      AERODRY_DASHBOARD_CHARTS_END -->.
      • Dòng 311: đọc frontend/components/thingspeak-view.html → thay thế khối <!-- AERODRY_THINGSPEAK_VIEW_START --> ....
      • Dòng 318: đọc frontend/components/confirm-dialog.html → thay thế khối <!-- AERODRY_CONFIRM_DIALOG_START --> ....
      • Dòng 325: đọc frontend/components/pushsafer-qr-dialog.html → thay thế khối <!-- AERODRY_PUSHSAFER_QR_START --> ....
  3. Kiểm tra an toàn & nối control.js vào cuối HTML (scripts/build-control-flow.js:350-355):
      • Kiểm tra đủ 12 id bắt buộc trên giao diện không bị mất (nếu thiếu tự hủy build).
      • Dòng 355: nối trực tiếp toàn bộ nội dung frontend/components/control.js vào cuối thẻ <script>...</script> rồi gán lại cho
      ui.format.
  4. Sắp xếp lại tọa độ 4 Tab & lưu đè ra nodered_data/flows.json (scripts/build-control-flow.js:471-472):
      • Gọi applyFiveTabLayout(nodes) từ scripts/apply-flow-layout.js rồi fs.writeFileSync ghi kết quả ra nodered_data/flows.json.
```
- **Công dụng (2 chiều WebSocket):**
  - **Nhận vào:** Telemetry 2.5s (Tab 1), Alert (Tab 3), phản hồi `auth` / `command_result` / `connection` / `simulation` từ `fn_linh_control_gateway`.
  - **Đầu ra (Output — 1 cổng duy nhất `wires: [["fn_linh_control_gateway"]]`):**
    - **Cơ chế & dạng dữ liệu:** Mọi thao tác trên Web `/ui` đều được các hàm sự kiện trong `frontend/components/control.js` bắt lại rồi gọi chung qua **1 hàm lõi ở dòng `86`**:
      ```js
      function send(topic, payload) { scope.send({ topic, payload }); }
      ```
      Đối tượng `scope` do `node-red-dashboard` cung cấp sẽ truyền gói tin qua **Socket.IO (WebSocket)** lên server và tạo thành **1 JavaScript Object `msg` chuẩn của Node-RED** gồm:
      1. `msg.topic` *(string)* — nhãn phân loại để `routeMessage.js` rẽ nhánh xử lý (vì node `ui_template` chỉ có cố định **1 cổng ra**, tại mỗi thời điểm bấm nút chỉ phát **1 gói `msg` duy nhất** đi chung trên sợi dây và phân biệt nhau bằng `msg.topic`).
      2. `msg.payload` *(Object JSON hoặc Boolean)* — dữ liệu đi kèm.
      3. `msg.socketid` *(string — Node-RED tự gắn riêng cho từng tab trình duyệt)* — giúp `ControlGateway` nhận diện phiên đăng nhập của đúng người dùng và trả phản hồi về đúng tab đó.
    - **Chi tiết các hàm trong `control.js` gửi 4 loại `topic` sang `fn_linh_control_gateway` & nguồn gốc dữ liệu:**

| # | `msg.topic` | Hàm gọi trong `control.js` | Nút / sự kiện trên Web | Kiểu & ví dụ `msg.payload` | Dữ liệu lấy ở đâu? |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **`login_action`** | • `adHandleLogin()` (`L88-108`, gửi ở `L105`)<br>• `adLogout()` (`L147-161`, gửi ở `L160`) | Bấm **Đăng nhập** / **Đăng xuất** | **Object JSON:**<br>• `{"action":"LOGIN","email":"...","password":"..."}`<br>• `{"action":"LOGOUT"}` | Đọc trực tiếp từ 2 ô input DOM `el('ad-login-email').value`, `el('ad-login-password').value` (hoặc hằng `LOGOUT`) |
| 2 | **`device_command`** | • `command()` (`L294-404`, gửi ở `L403`)<br>• `flushHwQueue()` (`L280-286`, gửi ở `L285` khi cần xếp 2 lệnh nối tiếp qua `hwQueue`) | Bấm **Đẩy/Thu sào, Reset mẻ** (`adControlRack`), **Quạt** (`adToggleFan`), **Đèn** (`adToggleLight`, `adSetLightAuto`), **Auto/Manual** (`adToggleAutoMode`), **Chờ khô nhanh** (`adToggleFastDry`) | **Object JSON (lệnh phần cứng thật):**<br>• `{"action":"SET_ROD","params":{"target":"RETRACTED"}}`<br>• `{"action":"SET_MODE","params":{"mode":"AUTO"}}`<br>• `{"action":"SET_FAN","params":{"state":"ON"}}`<br>• `{"action":"SET_LIGHT","params":{"mode":"MANUAL","state":"ON"}}`<br>• `{"action":"RESET_COUNTER","params":{},"confirmed":true}` | `action`/`params` gắn theo từng nút bấm hoặc đảo ngược từ biến `state.*` (`fan_active`, `light_active`, `control_mode`, `demo_fast_dry`); `confirmed: true` lấy từ hộp thoại xác nhận `ad-confirm-dialog` (`L522`); lệnh kế tiếp lấy từ hàng đợi `hwQueue` |
| 3 | **`simulation_mode`** | • `adToggleSimMode()` (`L576`)<br>• Tự bật trong `adSimulateWeather()` (`L666`), `adSimulateDayNight()` (`L813`) | Gạt công tắc **Chế độ Mô phỏng** | **Boolean:** `true` hoặc `false` | Đảo giá trị biến `state.simulation` lưu trong RAM trình duyệt |
| 4 | **`aerodry/g21/sim/{deviceId}/telemetry`** | • `adSimulateWeather(type)` (`L663-808`, gửi ở `L795`)<br>• `adSimulateDayNight()` (`L810-878`, gửi ở `L866`) | Bấm kịch bản giả lập (*Nắng ráo, Độ ẩm cao, Mưa bóng mây, Mưa rào lớn, Ngày/Đêm*) | **Object JSON (telemetry giả lập):**<br>`{"device_id":"esp32_01","temp":26,"hum":90,"rain_pct":82,"light_percent":15,"is_dark":true,"weather_type":"MUA_RAO_LON","rack_state":0,"drying_sec":1500,"mode":"AUTO"}` | `temp`, `hum`, `rain_pct`, `weather_type` lấy từ bảng kịch bản cứng `values` (`L668-673`); `device_id`, `light_percent`, `is_dark`, `rack_state`, `drying_sec`, `mode` lấy từ biến `state.*` hiện tại |

    > **Phân biệt với Tab 4 REST API:** Các tính năng không điều khiển thời gian thực (Quên mật khẩu OTP, xem Lịch sử 24h, ThingSpeak, Admin Portal, tạo mã QR PushSafer, gửi Demo Email) **không** đi qua `scope.send` / Control Gateway mà gọi HTTP `fetch('/api/...')` trực tiếp tới **Tab 4**.

- **Luồng xác thực Đăng nhập (`login_action`) 5 bước khép kín:**
  ```text
  [1. Web /ui — frontend/components/control.js:88-105 (adHandleLogin)]
     Đọc email & password từ 2 ô input → scope.send({ topic: "login_action", payload: { action: "LOGIN", email, password } })
          │ (WebSocket + Node-RED tự gắn msg.socketid)
          ▼
  [2. Node `fn_linh_control_gateway` — routeMessage.js:8-9 → controlGateway.js:209-253 (login)]
     Kiểm tra chống dò pass (tối đa 5 lần / 60 giây) → gọi verifyIdentity(email, password)
          │
          ▼
  [3. backend/auth/auth-service.js:196-244 (AuthService.verifyCredentials)]
     Đọc tài khoản từ file cục bộ `nodered_data/control.local.json` (và .env / admin demo)
     → Băm password nhập vào bằng `crypto.scryptSync(password, salt, 64)`
     → So sánh an toàn bằng `crypto.timingSafeEqual` với `passwordHash` đã lưu
          │
          ▼
  [4. ControlGateway.login() — controlGateway.js:225-245]
     • ĐÚNG: cấp phiên trong RAM `this.sessions.set(socketid, ...)` (hạn 1 giờ) + đính kèm `device_state` từ RAM Shadow
     • SAI:  trả rõ lý do `EMAIL_NOT_FOUND` hoặc `WRONG_PASSWORD`
     → Xuất ra Port 1 về đúng `socketid`: `{ kind: "auth", ok, deviceId, role, device_state }`
          │
          ▼
  [5. Web /ui — frontend/components/control.js:2097-2175]
     • `ok: true`  → mở Dashboard (hoặc Admin Portal nếu `role === "admin"`), nạp `device_state` & gọi `/api/history/24h`
     • `ok: false` → hiển thị thông báo lỗi trên form đăng nhập
  ```
  - **Bảo mật & chuyển máy:** Mật khẩu chỉ lưu dạng băm 1 chiều `salt:hash` (`scrypt`) trong file cục bộ `nodered_data/control.local.json` (nằm trong `.gitignore`, **không** đẩy lên Git hay Cloud Firestore — collection `users` trên Firestore chỉ giữ hồ sơ công khai để định tuyến Email cảnh báo). Trình duyệt từ thiết bị khác truy cập `http://<IP-server>:1880/ui` vẫn đăng nhập bình thường; nếu cài server mới trên máy khác chưa có `control.local.json` thì có thể đăng nhập bằng tài khoản Admin mặc định (`admin@aerodry.vn` / `AeroDry@2026`), chép 3 file bí mật (`.env`, `firebase_key.json`, `control.local.json`), hoặc cấp phát lại qua Admin Portal / `npm run provision`.

---

## 3. Group 2B: Cổng Điều Khiển An Toàn (`grp_control_w17`) — 7 Node

### 3.1. Các Node Đầu vào (Inputs) của `fn_linh_control_gateway`

#### Node 1: `MQTT In: Phản hồi ACK` (`mqtt_linh_ack`)
- **Loại node:** `mqtt in` · Broker `mqtt_broker_hivemq` (`broker.hivemq.com:1883`, Keep Alive `15s`).
- **Cấu hình:** Topic **`aerodry/g21/esp32_01/ack`** · QoS `0` · Datatype **`json`** (tự parse sang JS object).
- **Công dụng:** Nhận bản tin xác nhận (ACK) từ ESP32 sau khi mạch thực thi (hoặc từ chối) một lệnh điều khiển, rồi chuyển thẳng vào `fn_linh_control_gateway`.
- **Cấu trúc JSON ESP32 gửi về (`firmware/mqtt_contract.h:410-454` + `esp32_aerodry.ino:89-94`):**
  ```json
  {
    "cmd_id": "CMD_550e8400-e29b-41d4-a716-446655440000",
    "device_id": "esp32_01",
    "boot_id": "a1b2c3d4e5f60708",
    "connection_id": 123456789,
    "timestamp": 1796804000,
    "status": "ACCEPTED",
    "reason": "OK",
    "resulting_state": {
      "control_mode": "MANUAL",
      "rod_state": "RETRACTED",
      "rack_state": 0,
      "fan_state": "OFF",
      "light_mode": "AUTO",
      "light_state": "OFF",
      "batch_id": "BATCH_1796803937_14",
      "total_drying_sec": 1200,
      "demo_fast_dry": false
    }
  }
  ```

#### Node 2: `MQTT In: Heartbeat (10s)` (`mqtt_linh_heartbeat`)
- **Loại node:** `mqtt in` · Broker `mqtt_broker_hivemq`.
- **Cấu hình:** Topic **`aerodry/g21/esp32_01/heartbeat`** · QoS `0` · Datatype **`json`**.
- **Công dụng:** Nhận nhịp tim sống (Heartbeat) do ESP32 phát mỗi **10 giây**, hoặc gói **LWT (`status: "OFFLINE"`)** do Broker tự phát ngay khi ESP32 mất điện / rớt mạng đột ngột. Đây là **nguồn duy nhất** xác định thiết bị đang ONLINE hay OFFLINE.
- **Cấu trúc JSON Heartbeat / LWT (`firmware/esp32_aerodry.ino:152-186`):**
  ```json
  {
    "group_id": "G21_24C11",
    "device_id": "esp32_01",
    "boot_id": "a1b2c3d4e5f60708",
    "connection_id": 123456789,
    "status": "ONLINE",
    "rssi": -53,
    "ip": "192.168.1.146",
    "uptime_sec": 3600,
    "timestamp": 1796804000,
    "time_synced": true
  }
  ```

#### Node 3: `Watchdog: Kiểm tra Timeout / Offline (1s)` (`linh_tick`)
- **Loại node:** `inject`.
- **Cấu hình:** `repeat: "1"` (chạy lặp mỗi **1 giây**), `once: true`, `onceDelay: "0.2"`, gán `msg.topic = "$tick"`.
- **Công dụng:** Kích hoạt định kỳ hàm `gateway.tick(now)` mỗi giây để cho control gateway kiểm soát được thời gian, ví dụ tick quá 10 lần mà k thấy heart beat của esp32 nhịp lên thì nó dựa và đó mà đánh giá việc xử lý cho đúng. Nói tóm lại, nó giống như đồng hồ đếm giờ cho control gateway.

#### Node 4: `Trạng thái kết nối MQTT Broker` (`linh_broker_status`)
- **Loại node:** `status`.
- **Cấu hình:** `scope: ["mqtt_linh_heartbeat"]` — theo dõi trạng thái kết nối của node MQTT Broker thông qua node `mqtt_linh_heartbeat`.
- **Đầu ra:** Nối vào `fn_linh_broker_status`.
- **Công dụng:** Bắt ngay sự kiện Node-RED mất kết nối hoặc vừa kết nối lại tới HiveMQ Broker (`connected` / `disconnected`).

#### Node 5: `Xử lý sự kiện MQTT Broker` (`fn_linh_broker_status`)
- **Loại node:** `function` (`outputs: 1`).
- **Mã trong Node-RED:** `return global.get("aeroDryTab2").formatBrokerStatus(msg);`
- **File xử lý:** `backend/tab2_control/helpers.js:5-8` (`formatBrokerStatus`): chỉ gán `msg.topic = "$broker"` rồi chuyển vào `fn_linh_control_gateway` để `routeMessage` cập nhật biến `gateway.brokerOnline` (nếu mất broker → lập tức đánh dấu `device.online = false` và khóa gửi lệnh).
  • Node status (linh_broker_status) đã tự đóng gói sẵn đối tượng msg.status (gồm text, fill, shape, source) rồi, nhưng nó không
  gắn msg.topic.
  • Vì vậy hàm formatBrokerStatus(msg) trong node fn_linh_broker_status chỉ làm đúng 1 việc là gắn thêm nhãn msg.topic = "$broker"
  vào chính object msg đó rồi chuyển sang fn_linh_control_gateway (để backend/tab2_control/routeMessage.js:17 bắt đúng nhánh if
  (msg.topic === '$broker') và đọc msg.status?.text).
---

### 3.2. Node Xử Lý Trung Tâm — `Control Gateway: Xác thực, Lệnh, ACK & Heartbeat` (`fn_linh_control_gateway`)

- **Loại node:** `function` (`outputs: 4`).
- **Vòng đời (Lifecycle hooks):**
  - `initialize`: `global.get("aeroDryControl").reset();` — xóa sạch phiên đăng nhập, lệnh pending và trạng thái thiết bị mỗi khi khởi động/deploy flow (đảm bảo không rò rỉ quyền đăng nhập cũ).
  - `finalize`: `global.get("aeroDryControl").reset();` — dọn sạch khi dừng flow.
- **Mã chạy mỗi message:**
  ```js
  return global.get("aeroDryTab2").routeMessage(global.get("aeroDryControl"), msg);
  ```
- **File xử lý:**
  - Bộ định tuyến: **`backend/tab2_control/routeMessage.js`** (`routeMessage`, dòng **4–80**).
  - Lõi trạng thái & bảo mật: **`backend/tab2_control/controlGateway.js`** (`ControlGateway`, dòng **6–329**).
```
• routeMessage.js (backend/tab2_control/routeMessage.js:4-80) đóng vai "người phân luồng / điều phối":
      1. Bắt mọi msg đi vào fn_linh_control_gateway.
      2. Luôn gọi gateway.tick(now) đầu tiên để kiểm tra timeout/offline.
      3. Đọc msg.topic rồi rẽ nhánh gọi đúng hàm tương ứng bên ControlGateway:
          • login_action → gateway.login()
          • .../heartbeat → gateway.heartbeat()
          • .../ack → gateway.ack()
          • $broker → cập nhật gateway.brokerOnline
          • simulation_mode / .../sim/... → xử lý riêng nhánh mô phỏng (persist: false)
          • device_command (lệnh thật) → gateway.command()
      4. Cuối hàm gom kết quả trả về mảng 4 cổng ra của Node-RED: return [mqtt, feedback, connection, simulation].
  • controlGateway.js (backend/tab2_control/controlGateway.js:6-329) đóng vai "bộ não nghiệp vụ & lưu trạng thái": giữ danh sách
  sessions, pending, trạng thái device, shadows (RAM Shadow) và thực thi toàn bộ quy tắc bảo mật/ACK/timeout.
```
```
  1. Nếu ý bạn là backend/tab2_control/controlGateway.js (chạy trên Server Node-RED — lõi của fn_linh_control_gateway)
  File này chịu trách nhiệm 6 việc cốt lõi (làm "bộ não bảo mật & quản lý trạng thái" phía server):
  1. Xác thực & quản lý phiên đăng nhập (login — L209-253): kiểm tra email/mật khẩu qua AuthService (scrypt), chống dò mật khẩu
  tối đa 5 lần/phút, cấp phiên riêng theo từng socketid (hạn 1 giờ), xử lý đăng xuất.
  2. Giám sát sống/chết của ESP32 (heartbeat, connection — L186-190, 255-271): chỉ nhận Heartbeat sống (bỏ retain: true), bắt LWT
  OFFLINE, phát hiện ESP32 reboot (boot_id / connection_id đổi) để hủy lệnh đang bay.
  3. Đồng hồ Watchdog (tick — L196-207): mỗi 1 giây tự dọn phiên đăng nhập hết hạn, tự chuyển OFFLINE nếu mất Heartbeat quá 25s,
  tự cắt ACK_TIMEOUT nếu lệnh quá 5s không có phản hồi.
  4. Chuẩn hóa & kiểm duyệt lệnh điều khiển (normalize, command — L273-314): gác đủ 5 lớp bảo vệ (đã login, không phải simulation,
  thiết bị online, không có lệnh pending, đúng định dạng + Reset phải có confirmed: true), gắn cmd_id UUID, boot_id, connection_id,
  ttl_sec: 5 rồi đóng gói lệnh MQTT.
  5. Đối chiếu phản hồi ACK (ack — L316-328): khớp đủ 4 khóa (device_id, boot_id, connection_id, cmd_id), bỏ gói retain: true, hủy
  pending và lưu trạng thái thật vào Firestore (persist: true).
  6. Quản lý RAM Device Shadow (getShadow, updateShadow — L44-184): lưu trạng thái cảm biến + chấp hành + tự đếm ngầm thời gian
  phơi/quạt cho từng thiết bị trong RAM để người dùng F5/đăng nhập khôi phục ngay (chỉ ghi Firestore khi persist: true).
```
---

### 3.3. Chi tiết 4 Đầu ra (Outputs) của `fn_linh_control_gateway`

#### Port 0 — `MQTT Out: Lệnh điều khiển (QoS 0, no retain)` (`mqtt_out_rack`)
- **Code:** `routeMessage.js:79` (`mqtt`) → `{ topic: "aerodry/g21/{deviceId}/cmd", payload: JSON.stringify(packet), qos: "0", retain: false }`.
- **Loại node & cấu hình:** `mqtt out` · Broker `mqtt_broker_hivemq` · Topic mặc định `aerodry/g21/esp32_01/cmd` · **QoS `0`** · **`retain: false`** *(tuyệt đối không retain để tránh ESP32 tự chạy lại lệnh cũ khi khởi động lại sau mất điện)*.
- **Cấu trúc JSON lệnh gửi xuống ESP32 (`controlGateway.js:308-310`):**
  ```json
  {
    "action": "SET_ROD",
    "params": { "target": "RETRACTED" },
    "cmd_id": "CMD_550e8400-e29b-41d4-a716-446655440000",
    "device_id": "esp32_01",
    "boot_id": "a1b2c3d4e5f60708",
    "connection_id": 123456789,
    "issued_at": 1796803999,
    "ttl_sec": 5
  }
  ```

#### Port 1 — `ui_stitch_webapp` (Phản hồi Auth, Lệnh điều khiển & Simulation)
- **Code:** `routeMessage.js:79` (`feedback` — mảng các message gắn đích `socketid`).
- **Công dụng:** Đẩy trực tiếp về `ui_stitch_webapp` kết quả `auth` (đăng nhập/đăng xuất + `device_state`), `simulation` (bật/tắt chế độ mô phỏng), và `command_result` (`PENDING`, `ACCEPTED`, `REJECTED`, `TIMEOUT`) để mở khóa nút bấm và hiển thị trạng thái thật sau ACK.

#### Port 2 — `ui_stitch_webapp` (Trạng thái kết nối ONLINE / OFFLINE)
- **Code:** `routeMessage.js:79` → `{ payload: gateway.connection(now) }` gồm `{ kind: "connection", device_id, online, last_seen_ms, rssi, ip }`.
- **Công dụng:** Đẩy thẳng về `ui_stitch_webapp` để cập nhật huy hiệu **ONLINE / OFFLINE** trên thanh tiêu đề Web `/ui` và tự động khóa toàn bộ nút điều khiển khi thiết bị OFFLINE.

#### Port 3 — `ui_stitch_webapp` (Kênh Simulation riêng biệt)
- **Code:** `routeMessage.js:79` (`simulation`, gắn `socketid` người dùng đang bật Simulation).
- **Công dụng:** Đẩy dữ liệu thời tiết giả lập (`is_simulation: true`) trực tiếp lên đúng trình duyệt đang chạy mô phỏng, **cách ly 100%** với Telemetry thật, Firestore, ThingSpeak và PushSafer/Email.

---

## 4. Luồng Điều Khiển Thật Sự Khép Kín (End-to-End 6 Bước)

Luồng điều khiển phần cứng thật trên hệ thống chạy khép kín giữa **`ui_stitch_webapp` ↔ `fn_linh_control_gateway` ↔ MQTT Broker ↔ ESP32**:

```text
[1. Trình duyệt Web /ui]
   (frontend/components/control.js trong node `ui_stitch_webapp`)
        │  WebSocket (Socket.IO): scope.send({ topic: "device_command", payload: { action, params, confirmed } })
        │  (+ Node-RED tự gắn msg.socketid định danh phiên tab trình duyệt)
        ▼
[2. Node `fn_linh_control_gateway` — Tab 2]
   (routeMessage.js → ControlGateway.command())
   • Kiểm tra 5 lớp: Đã login? Không phải Sim? ESP32 Online? Không có lệnh pending? Lệnh hợp lệ?
   • Gắn cmd_id (UUID), boot_id, connection_id, issued_at, ttl_sec: 5
        ├──► Port 1 ──► Web /ui: trả `PENDING` (khóa nút bấm, chờ ACK)
        └──► Port 0 ──► Node `mqtt_out_rack`
                             │  MQTT Publish (QoS 0, retain: false)
                             │  Topic: aerodry/g21/esp32_01/cmd
                             ▼
[3. MQTT Broker (broker.hivemq.com:1883)]
                             │
                             ▼
[4. Mạch cứng ESP32 (`firmware/esp32_aerodry.ino` → `processCommand`)]
   • Kiểm tra validateCommand(): đúng device_id, boot_id, connection_id, chưa quá TTL 5s, chống replay
   • Thực thi phần cứng thật: xoay Servo (0°/90°), bật/tắt Relay Quạt, Đèn LED, đổi Auto/Manual hoặc Reset mẻ
   • Đóng gói kết quả thật `resulting_state` + `status: "ACCEPTED"`
                             │  MQTT Publish (retain: false)
                             │  Topic: aerodry/g21/esp32_01/ack
                             ▼
[5. Node `mqtt_linh_ack` — Tab 2] ──► Node `fn_linh_control_gateway` (`ControlGateway.ack()`)
   • Khớp đủ 4 khóa (device_id, boot_id, connection_id, cmd_id) & bỏ qua gói retain
   • Hủy bộ đếm timeout 5s (`this.pending = null`)
   • Cập nhật RAM Shadow + lưu ngay vào Cloud Firestore `devices/esp32_01` (`persist: true`)
        │
        └──► Port 1 ──► Node `ui_stitch_webapp` (Web /ui)
                             ▼
[6. Trình duyệt Web /ui (`control.js`)]
   • Nhận `command_result: ACCEPTED` + `resulting_state`
   • Mở khóa nút bấm và cập nhật trạng thái hiển thị khớp 100% với phần cứng thật
```

> **Nhánh an toàn song song (Watchdog & Heartbeat):** Trong lúc chờ ở Bước 2–5, node `linh_tick` (1s) liên tục chạy `gateway.tick()`. Nếu quá **5 giây** ESP32 không gửi ACK, hoặc mất Heartbeat (`mqtt_linh_heartbeat`) quá **25 giây** / nhận LWT `OFFLINE` / rớt Broker (`linh_broker_status`), Gateway tự hủy lệnh, bắn `TIMEOUT` / `DEVICE_OFFLINE` về Web và khóa toàn bộ nút điều khiển thật.
