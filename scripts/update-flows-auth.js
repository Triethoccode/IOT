'use strict';
const fs = require('fs');
const path = require('path');

const flowsPath = path.resolve(__dirname, '../nodered_data/flows.json');
const controlJsPath = path.resolve(__dirname, '../nodered_data/ui/control.js');
const flows = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));

// 1. Cập nhật giao diện ui_stitch_webapp
const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
if (!uiNode) throw new Error('Cannot find ui_stitch_webapp node');

const controlJs = fs.readFileSync(controlJsPath, 'utf8');

// Thay thế nội dung view-login
const oldLoginStart = uiNode.format.indexOf('<div class="ad-card" style="padding: 28px 24px;">');
const oldLoginEnd = uiNode.format.indexOf('</div>\n    </div>\n\n    <div style="text-align: center; font-size: 12px;');

if (oldLoginStart !== -1 && oldLoginEnd !== -1) {
  const newLoginAndForgotHtml = `<!-- CARD 1: FORM DANG NHAP CHINH -->
      <div id="ad-login-card" class="ad-card" style="padding: 28px 24px;">
        <form onsubmit="window.adHandleLogin(event)" style="display: flex; flex-direction: column; gap: 18px;">
          <div>
            <label style="display: block; font-size: 13px; font-weight: 600; color: var(--text-secondary) !important; margin-bottom: 8px;">Email</label>
            <div style="position: relative; display: flex; align-items: center;">
              <span class="material-symbols-outlined" style="position: absolute; left: 13px; color: var(--text-muted) !important; font-size: 19px;">mail</span>
              <input id="ad-login-email" type="email" class="ad-input" required value="admin@aerodry.vn" placeholder="nhap.email@gmail.com" />
            </div>
          </div>

          <div>
            <div style="display: flex; justify-content: space-between; align-items: center; font-size: 13px; font-weight: 600; color: var(--text-secondary) !important; margin-bottom: 8px;">
              <span>Mật khẩu</span>
              <a href="javascript:void(0)" onclick="window.adShowForgotPassword(true)" style="color: var(--accent) !important; text-decoration: none; font-size: 12px; font-weight: 600;">Quên mật khẩu?</a>
            </div>
            <div style="position: relative; display: flex; align-items: center;">
              <span class="material-symbols-outlined" style="position: absolute; left: 13px; color: var(--text-muted) !important; font-size: 19px;">lock</span>
              <input id="ad-login-password" type="password" class="ad-input mono" style="padding-right: 40px;" required value="AeroDry@2026" />
              <button type="button" onclick="window.adTogglePw('ad-login-password')" style="position: absolute; right: 10px; background: none; border: none; color: var(--text-muted) !important; cursor: pointer; padding: 4px;">
                <span id="ad-pw-eye" class="material-symbols-outlined" style="font-size: 19px;">visibility</span>
              </button>
            </div>
          </div>

          <div style="display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: var(--text-secondary) !important;">
            <label style="display: inline-flex; align-items: center; gap: 8px; cursor: pointer;">
              <input type="checkbox" checked style="width: 15px; height: 15px; accent-color: #0284c7;" />
              <span>Ghi nhớ đăng nhập</span>
            </label>
            <span style="display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: #10b981 !important; font-weight: 600;">
              <span style="width: 7px; height: 7px; border-radius: 50%; background-color: #10b981 !important;"></span>
              Trực tuyến
            </span>
          </div>

          <button type="submit" class="ad-btn-primary" style="justify-content: center; gap: 8px;">
            <span style="color: #fff !important;">Đăng nhập</span>
            <span class="material-symbols-outlined" style="font-size: 19px; color: #fff !important;">arrow_forward</span>
          </button>
        </form>
      </div>

      <!-- CARD 2: FORM KHOI PHUC MAT KHAU (FORGOT PASSWORD) -->
      <div id="ad-forgot-card" class="ad-card" style="display: none; padding: 26px 22px;">
        <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px;">
          <h2 style="font-size: 16px; font-weight: 700; margin: 0; display: flex; align-items: center; gap: 8px;">
            <span class="material-symbols-outlined" style="font-size: 22px; color: var(--accent) !important;">lock_reset</span>
            Khôi phục Mật khẩu
          </h2>
          <button type="button" onclick="window.adShowForgotPassword(false)" style="background: none; border: none; cursor: pointer; color: var(--text-muted) !important; padding: 4px; display: flex; align-items: center;">
            <span class="material-symbols-outlined" style="font-size: 20px;">close</span>
          </button>
        </div>

        <!-- BƯỚC 1: NHẬP EMAIL ĐỂ GỬI MÃ OTP -->
        <div id="ad-forgot-step1">
          <p style="font-size: 13px; color: var(--text-secondary) !important; margin-bottom: 16px; line-height: 1.5;">
            Nhập email tài khoản của bạn để nhận mã xác thực OTP 6 chữ số qua hòm thư Gmail.
          </p>
          <form onsubmit="window.adRequestOtp(event)" style="display: flex; flex-direction: column; gap: 16px;">
            <div>
              <label style="display: block; font-size: 13px; font-weight: 600; color: var(--text-secondary) !important; margin-bottom: 8px;">Email tài khoản</label>
              <div style="position: relative; display: flex; align-items: center;">
                <span class="material-symbols-outlined" style="position: absolute; left: 13px; color: var(--text-muted) !important; font-size: 19px;">mail</span>
                <input id="ad-forgot-email" type="email" class="ad-input" required placeholder="nhap.email@gmail.com" />
              </div>
            </div>

            <button id="ad-btn-send-otp" type="submit" class="ad-btn-primary" style="justify-content: center; gap: 8px;">
              <span style="color: #fff !important;">Gửi mã xác thực OTP</span>
              <span class="material-symbols-outlined" style="font-size: 19px; color: #fff !important;">send</span>
            </button>

            <button type="button" onclick="window.adShowForgotPassword(false)" class="ad-btn-secondary" style="justify-content: center; width: 100%;">
              Quay lại Đăng nhập
            </button>
          </form>
        </div>

        <!-- BƯỚC 2: NHẬP OTP VÀ ĐẶT LẠI MẬT KHẨU MỚI -->
        <div id="ad-forgot-step2" style="display: none;">
          <div style="background-color: var(--accent-soft) !important; border: 1px solid var(--accent); border-radius: 12px; padding: 12px 14px; margin-bottom: 16px; font-size: 12px; color: var(--text-primary) !important; line-height: 1.5;">
            <div style="font-weight: 700; margin-bottom: 2px; color: var(--accent) !important;">✓ Đã gửi mã xác thực!</div>
            Mã OTP gồm 6 chữ số đã được gửi tới <strong id="ad-forgot-target-email"></strong> (hiệu lực 5 phút).
          </div>

          <form onsubmit="window.adSubmitResetPassword(event)" style="display: flex; flex-direction: column; gap: 14px;">
            <div>
              <label style="display: block; font-size: 13px; font-weight: 600; color: var(--text-secondary) !important; margin-bottom: 6px;">Mã xác thực OTP (6 chữ số)</label>
              <div style="position: relative; display: flex; align-items: center;">
                <span class="material-symbols-outlined" style="position: absolute; left: 13px; color: var(--text-muted) !important; font-size: 19px;">pin</span>
                <input id="ad-forgot-otp" type="text" maxlength="6" class="ad-input mono" required placeholder="123456" style="letter-spacing: 4px; font-size: 16px; font-weight: 700;" />
              </div>
            </div>

            <div>
              <label style="display: block; font-size: 13px; font-weight: 600; color: var(--text-secondary) !important; margin-bottom: 6px;">Mật khẩu mới (tối thiểu 12 ký tự)</label>
              <div style="position: relative; display: flex; align-items: center;">
                <span class="material-symbols-outlined" style="position: absolute; left: 13px; color: var(--text-muted) !important; font-size: 19px;">lock</span>
                <input id="ad-forgot-new-password" type="password" class="ad-input mono" required placeholder="Nhập mật khẩu mới..." style="padding-right: 40px;" />
                <button type="button" onclick="window.adTogglePw('ad-forgot-new-password')" style="position: absolute; right: 10px; background: none; border: none; color: var(--text-muted) !important; cursor: pointer; padding: 4px;">
                  <span class="material-symbols-outlined" style="font-size: 19px;">visibility</span>
                </button>
              </div>
            </div>

            <div>
              <label style="display: block; font-size: 13px; font-weight: 600; color: var(--text-secondary) !important; margin-bottom: 6px;">Xác nhận mật khẩu mới</label>
              <div style="position: relative; display: flex; align-items: center;">
                <span class="material-symbols-outlined" style="position: absolute; left: 13px; color: var(--text-muted) !important; font-size: 19px;">lock_clock</span>
                <input id="ad-forgot-confirm-password" type="password" class="ad-input mono" required placeholder="Nhập lại mật khẩu mới..." style="padding-right: 40px;" />
                <button type="button" onclick="window.adTogglePw('ad-forgot-confirm-password')" style="position: absolute; right: 10px; background: none; border: none; color: var(--text-muted) !important; cursor: pointer; padding: 4px;">
                  <span class="material-symbols-outlined" style="font-size: 19px;">visibility</span>
                </button>
              </div>
            </div>

            <button id="ad-btn-submit-reset" type="submit" class="ad-btn-primary" style="justify-content: center; gap: 8px; margin-top: 4px;">
              <span style="color: #fff !important;">Xác nhận đặt lại mật khẩu</span>
              <span class="material-symbols-outlined" style="font-size: 19px; color: #fff !important;">check_circle</span>
            </button>

            <div style="display: flex; gap: 10px;">
              <button id="ad-btn-resend-otp" type="button" onclick="window.adRequestOtp(event)" class="ad-btn-secondary" style="flex: 1; justify-content: center; font-size: 12px;">
                Gửi lại mã OTP
              </button>
              <button type="button" onclick="window.adShowForgotPassword(false)" class="ad-btn-secondary" style="flex: 1; justify-content: center; font-size: 12px;">
                Hủy bỏ
              </button>
            </div>
          </form>
        </div>
      </div>`;

  uiNode.format = uiNode.format.substring(0, oldLoginStart) + newLoginAndForgotHtml + uiNode.format.substring(oldLoginEnd);
}

// Cập nhật script trong uiNode.format
const scriptStart = uiNode.format.indexOf('<script>');
if (scriptStart !== -1) {
  uiNode.format = uiNode.format.substring(0, scriptStart) + '<script>\n' + controlJs + '\n</script>\n';
}

// 2. Thêm các HTTP Node cho Auth API nếu chưa có
const existingHttpOtp = flows.find(n => n.id === 'http_in_auth_request_otp');
if (!existingHttpOtp) {
  const tabId = 'tab_aerodry_flow';
  flows.push(
    {
      id: "http_in_auth_request_otp",
      type: "http in",
      z: tabId,
      name: "POST /api/auth/request-otp",
      url: "/api/auth/request-otp",
      method: "post",
      upload: false,
      swaggerDoc: "",
      x: 180,
      y: 2040,
      wires: [["fn_auth_request_otp"]]
    },
    {
      id: "fn_auth_request_otp",
      type: "function",
      z: tabId,
      name: "Xử lý yêu cầu gửi OTP (AuthService)",
      func: "const auth = global.get(\"aeroDryAuth\");\nconst email = msg.payload?.email || msg.req?.body?.email;\nif (!auth) {\n    msg.payload = { ok: false, reason: \"SERVICE_UNAVAILABLE\", message: \"Dịch vụ xác thực chưa sẵn sàng.\" };\n    msg.statusCode = 500;\n    return msg;\n}\nauth.requestOtp(email)\n    .then(res => {\n        msg.payload = res;\n        msg.statusCode = res.ok ? 200 : (res.reason === \"EMAIL_NOT_FOUND\" ? 404 : 400);\n        node.send(msg);\n        node.done();\n    })\n    .catch(err => {\n        msg.payload = { ok: false, reason: \"SERVER_ERROR\", message: err.message };\n        msg.statusCode = 500;\n        node.send(msg);\n        node.done();\n    });",
      outputs: 1,
      noerr: 0,
      initialize: "",
      finalize: "",
      libs: [],
      x: 480,
      y: 2040,
      wires: [["http_out_auth_response"]]
    },
    {
      id: "http_in_auth_reset_password",
      type: "http in",
      z: tabId,
      name: "POST /api/auth/reset-password",
      url: "/api/auth/reset-password",
      method: "post",
      upload: false,
      swaggerDoc: "",
      x: 180,
      y: 2100,
      wires: [["fn_auth_reset_password"]]
    },
    {
      id: "fn_auth_reset_password",
      type: "function",
      z: tabId,
      name: "Xác thực OTP & Đổi mật khẩu",
      func: "const auth = global.get(\"aeroDryAuth\");\nconst email = msg.payload?.email || msg.req?.body?.email;\nconst otp = msg.payload?.otp || msg.req?.body?.otp;\nconst newPassword = msg.payload?.newPassword || msg.req?.body?.newPassword;\nif (!auth) {\n    msg.payload = { ok: false, reason: \"SERVICE_UNAVAILABLE\", message: \"Dịch vụ xác thực chưa sẵn sàng.\" };\n    msg.statusCode = 500;\n    return msg;\n}\nconst res = auth.resetPassword(email, otp, newPassword);\nmsg.payload = res;\nmsg.statusCode = res.ok ? 200 : 400;\nreturn msg;",
      outputs: 1,
      noerr: 0,
      initialize: "",
      finalize: "",
      libs: [],
      x: 480,
      y: 2100,
      wires: [["http_out_auth_response"]]
    },
    {
      id: "http_out_auth_response",
      type: "http response",
      z: tabId,
      name: "Trả về JSON Kết quả Auth (HTTP)",
      statusCode: "",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*"
      },
      x: 800,
      y: 2070,
      wires: []
    }
  );
}

fs.writeFileSync(flowsPath, JSON.stringify(flows, null, 4) + '\n', 'utf8');
console.log('Successfully updated flows.json with login optimization & forgot password features!');
