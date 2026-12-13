'use strict';
/**
 * AeroDry IoT - Authentication & Password Reset Service (W20)
 * Hỗ trợ xác thực đăng nhập, tạo mã OTP và đặt lại mật khẩu qua Email SMTP
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

class AuthService {
  constructor(options = {}) {
    this.localPath = options.localPath || path.resolve(__dirname, '../../nodered_data/control.local.json');
    this.otpStore = new Map(); // email -> { otp, expires, attempts, createdAt }
    this.customTransporter = options.transporter || null;
    this.transporter = null;
    this.loadEnv();
    this.initTransporter();
  }

  loadEnv() {
    if (!process.env.SMTP_USER) {
      try {
        const dotenvPath = path.resolve(__dirname, '../../.env');
        if (fs.existsSync(dotenvPath)) {
          require('dotenv').config({ path: dotenvPath });
        }
      } catch (_) {}
    }
  }

  initTransporter() {
    if (this.customTransporter) {
      this.transporter = this.customTransporter;
      return;
    }
    try {
      const nodemailer = require('nodemailer');
      const host = process.env.SMTP_HOST || 'smtp.gmail.com';
      const port = parseInt(process.env.SMTP_PORT || '587', 10);
      const secure = process.env.SMTP_SECURE === 'true';
      const user = process.env.SMTP_USER;
      const pass = process.env.SMTP_PASS;

      if (user && pass) {
        this.transporter = nodemailer.createTransport({
          host,
          port,
          secure,
          auth: { user, pass }
        });
      }
    } catch (err) {
      console.warn('[AuthService] Nodemailer transporter init warning:', err.message);
    }
  }

  getLocalConfig() {
    try {
      if (fs.existsSync(this.localPath)) {
        return JSON.parse(fs.readFileSync(this.localPath, 'utf8'));
      }
    } catch (_) {}
    return {};
  }

  getAllUsers() {
    const local = this.getLocalConfig();
    const usersMap = new Map();

    // 1. Tài khoản đơn ở root của control.local.json (tương thích ngược)
    if (local.email && local.passwordHash) {
      usersMap.set(local.email.trim().toLowerCase(), {
        email: local.email.trim(),
        passwordHash: local.passwordHash.trim(),
        deviceId: local.deviceId || process.env.DEVICE_ID || 'esp32_01',
        fullName: local.fullName || 'Chủ sở hữu thiết bị',
        role: local.role || 'owner'
      });
    }

    // 2. Mảng users trong control.local.json (đa tài khoản & thiết bị)
    if (Array.isArray(local.users)) {
      for (const u of local.users) {
        if (u && u.email && u.passwordHash) {
          const devs = Array.isArray(u.assigned_devices) && u.assigned_devices.length
            ? u.assigned_devices
            : [u.deviceId || u.device_id || process.env.DEVICE_ID || 'esp32_01'];
          usersMap.set(u.email.trim().toLowerCase(), {
            email: u.email.trim(),
            passwordHash: u.passwordHash.trim(),
            deviceId: devs[0] || u.deviceId || u.device_id || process.env.DEVICE_ID || 'esp32_01',
            assigned_devices: devs,
            pushsafer_device_id: u.pushsafer_device_id || u.pushsaferDeviceId || '',
            fullName: u.fullName || u.full_name || 'Khách hàng',
            role: u.role || 'customer'
          });
        }
      }
    }

    // 3. Tài khoản từ biến môi trường
    if (process.env.AERODRY_CONTROL_EMAIL && process.env.AERODRY_CONTROL_PASSWORD_HASH) {
      const envEmail = process.env.AERODRY_CONTROL_EMAIL.trim().toLowerCase();
      usersMap.set(envEmail, {
        email: process.env.AERODRY_CONTROL_EMAIL.trim(),
        passwordHash: process.env.AERODRY_CONTROL_PASSWORD_HASH.trim(),
        deviceId: process.env.DEVICE_ID || 'esp32_01',
        fullName: 'Admin Hệ thống',
        role: 'admin'
      });
    }

    return usersMap;
  }

  getUser(email) {
    if (!email) return null;
    return this.getAllUsers().get(email.trim().toLowerCase()) || null;
  }

  saveUser({ email, password, passwordHash, deviceId = 'esp32_01', assigned_devices, fullName = 'Khách hàng', role = 'customer', keepExistingPassword = false, pushsafer_device_id }) {
    if (!email) {
      throw new Error('Email là bắt buộc.');
    }
    const cleanEmail = email.trim().toLowerCase();
    const local = this.getLocalConfig();
    let users = Array.isArray(local.users) ? [...local.users] : [];
    const existingIdx = users.findIndex(u => u.email.trim().toLowerCase() === cleanEmail);

    let hashToSave = passwordHash;
    if (!hashToSave) {
      if (password) {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = crypto.scryptSync(password, salt, 64).toString('hex');
        hashToSave = `${salt}:${hash}`;
      } else if (keepExistingPassword && existingIdx >= 0 && users[existingIdx].passwordHash) {
        hashToSave = users[existingIdx].passwordHash;
      } else {
        throw new Error('Mật khẩu là bắt buộc khi tạo tài khoản mới.');
      }
    }

    const deviceList = Array.isArray(assigned_devices) && assigned_devices.length
      ? Array.from(new Set(assigned_devices.map(d => String(d).trim()).filter(Boolean)))
      : (deviceId ? [deviceId] : ['esp32_01']);

    const primaryDevice = deviceList[0] || deviceId || 'esp32_01';

    // Chuyển tài khoản đơn cũ vào danh sách nếu chưa có
    if (local.email && local.passwordHash && !users.some(u => u.email.trim().toLowerCase() === local.email.trim().toLowerCase())) {
      users.push({
        email: local.email.trim(),
        passwordHash: local.passwordHash.trim(),
        deviceId: local.deviceId || 'esp32_01',
        assigned_devices: [local.deviceId || 'esp32_01'],
        fullName: local.fullName || 'Chủ sở hữu ban đầu',
        role: local.role || 'owner'
      });
    }

    const newEntry = {
      email: email.trim(),
      passwordHash: hashToSave,
      deviceId: primaryDevice,
      assigned_devices: deviceList,
      fullName,
      role,
      pushsafer_device_id: pushsafer_device_id || (existingIdx >= 0 ? users[existingIdx].pushsafer_device_id : undefined),
      updatedAt: Date.now()
    };

    if (existingIdx >= 0) {
      users[existingIdx] = { ...users[existingIdx], ...newEntry };
    } else {
      users.push(newEntry);
    }

    const updatedConfig = {
      ...local,
      users
    };

    fs.writeFileSync(this.localPath, JSON.stringify(updatedConfig, null, 4), 'utf8');
    return newEntry;
  }

  getRegisteredEmails() {
    const usersMap = this.getAllUsers();
    const emails = new Set(['admin@aerodry.vn', 'admin@aerodry.com']);
    for (const email of usersMap.keys()) {
      emails.add(email);
    }
    return emails;
  }

  verifyCredentials(email, password) {
    if (!email || !password || typeof password !== 'string') {
      return { ok: false, reason: 'MISSING_FIELDS', message: 'Vui lòng nhập đầy đủ email và mật khẩu.' };
    }
    const cleanEmail = email.trim().toLowerCase();
    const registered = this.getRegisteredEmails();

    if (!registered.has(cleanEmail)) {
      return { ok: false, reason: 'EMAIL_NOT_FOUND', message: 'Tài khoản (email) không tồn tại trên hệ thống.' };
    }

    // 1. Kiểm tra tài khoản trong control.local.json / env
    const usersMap = this.getAllUsers();
    const userRecord = usersMap.get(cleanEmail);
    if (userRecord && userRecord.passwordHash) {
      const [salt, expected] = userRecord.passwordHash.split(':');
      if (salt && expected && /^[a-f0-9]{32}$/.test(salt) && /^[a-f0-9]{128}$/.test(expected)) {
        const check = crypto.scryptSync(password, salt, 64);
        if (crypto.timingSafeEqual(check, Buffer.from(expected, 'hex'))) {
          return {
            ok: true,
            reason: 'OK',
            message: 'Đăng nhập thành công.',
            email: userRecord.email,
            deviceId: userRecord.deviceId,
            fullName: userRecord.fullName,
            role: userRecord.role
          };
        }
      }
    }

    // 2. Kiểm tra mật khẩu demo mặc định (tài khoản hệ thống)
    if (['admin@aerodry.vn', 'admin@aerodry.com'].includes(cleanEmail)) {
      if (password === 'AeroDry@2026' || password === 'AeroDry@2026!') {
        return {
          ok: true,
          reason: 'OK',
          message: 'Đăng nhập thành công.',
          email: cleanEmail,
          deviceId: 'esp32_01',
          fullName: 'Quản trị viên Demo',
          role: 'admin'
        };
      }
    }

    return { ok: false, reason: 'WRONG_PASSWORD', message: 'Mật khẩu không chính xác. Vui lòng kiểm tra lại.' };
  }

  async requestOtp(email) {
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      return { ok: false, reason: 'INVALID_INPUT', message: 'Vui lòng cung cấp địa chỉ email hợp lệ.' };
    }
    const cleanEmail = email.trim().toLowerCase();
    const registered = this.getRegisteredEmails();

    if (!registered.has(cleanEmail)) {
      return { ok: false, reason: 'EMAIL_NOT_FOUND', message: 'Tài khoản (email) này chưa được đăng ký trong hệ thống.' };
    }

    const now = Date.now();
    const existing = this.otpStore.get(cleanEmail);
    // Rate limit: 60s cooldown
    if (existing && (now - existing.createdAt < 60000)) {
      const remainingSec = Math.ceil((60000 - (now - existing.createdAt)) / 1000);
      return { ok: false, reason: 'OTP_RATE_LIMIT', message: `Mã OTP vừa được gửi. Vui lòng chờ ${remainingSec} giây trước khi yêu cầu lại.` };
    }

    // Tạo mã OTP 6 chữ số ngẫu nhiên
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    this.otpStore.set(cleanEmail, {
      otp,
      expires: now + 5 * 60 * 1000, // 5 phút
      createdAt: now,
      attempts: 0
    });

    console.log(`[AuthService] Đã tạo mã OTP cho ${cleanEmail}: ${otp} (Hiệu lực: 5 phút)`);

    // Gửi email qua SMTP
    try {
      if (!this.transporter) this.initTransporter();
      if (!this.transporter) {
        throw new Error('Chưa cấu hình dịch vụ gửi email SMTP (thiếu SMTP_USER/SMTP_PASS).');
      }

      const htmlContent = `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; }
    .card { max-width: 500px; margin: 0 auto; background: #ffffff; border-radius: 18px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
    .header { background: linear-gradient(135deg, #0284c7, #38bdf8); padding: 32px 24px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 800; }
    .header p { margin: 6px 0 0; opacity: 0.95; font-size: 13px; font-weight: 500; }
    .content { padding: 32px 28px; color: #0f172a; line-height: 1.6; }
    .otp-box { background: #f8fafc; border: 2px dashed #0284c7; border-radius: 14px; padding: 20px; text-align: center; margin: 24px 0; }
    .otp-code { font-family: 'JetBrains Mono', 'Courier New', monospace; font-size: 38px; font-weight: 800; color: #0284c7; letter-spacing: 8px; }
    .footer { background: #f8fafc; padding: 18px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>AeroDry IoT</h1>
      <p>Hệ Thống Giàn Phơi Thông Minh (SmartBreeze Pro)</p>
    </div>
    <div class="content">
      <h2 style="margin-top: 0; font-size: 18px; color: #0f172a;">Khôi phục Mật khẩu</h2>
      <p>Xin chào,</p>
      <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>${cleanEmail}</strong> trên Web Dashboard AeroDry IoT.</p>
      <p>Dưới đây là mã xác thực OTP của bạn:</p>
      <div class="otp-box">
        <div class="otp-code">${otp}</div>
        <p style="margin: 8px 0 0; font-size: 13px; color: #64748b; font-weight: 500;">Mã có hiệu lực trong vòng <strong>5 phút</strong></p>
      </div>
      <p style="font-size: 13px; color: #64748b;">⚠️ Tuyệt đối không chia sẻ mã này cho bất kỳ ai. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.</p>
    </div>
    <div class="footer">
      Nhóm 21 · Lớp 24C11 · Khoa CNTT - Trường ĐH Khoa học Tự nhiên ĐHQG-HCM
    </div>
  </div>
</body>
</html>`;

      await this.transporter.sendMail({
        from: `"AeroDry IoT" <${process.env.SMTP_USER}>`,
        to: cleanEmail,
        subject: `[AeroDry IoT] Mã xác nhận đặt lại mật khẩu: ${otp}`,
        html: htmlContent
      });

      return {
        ok: true,
        reason: 'OTP_SENT',
        message: 'Mã xác thực OTP gồm 6 chữ số đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư.'
      };
    } catch (err) {
      console.error('[AuthService] Lỗi khi gửi email SMTP:', err.message);
      return {
        ok: false,
        reason: 'SMTP_ERROR',
        message: 'Không thể gửi email OTP qua máy chủ SMTP: ' + err.message
      };
    }
  }

  resetPassword(email, otp, newPassword) {
    if (!email || !otp || !newPassword) {
      return { ok: false, reason: 'MISSING_FIELDS', message: 'Vui lòng nhập đầy đủ email, mã OTP và mật khẩu mới.' };
    }
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = String(otp).trim();

    if (newPassword.length < 12 || newPassword.length > 256) {
      return { ok: false, reason: 'WEAK_PASSWORD', message: 'Mật khẩu mới phải có độ dài từ 12 đến 256 ký tự.' };
    }

    const stored = this.otpStore.get(cleanEmail);
    const now = Date.now();

    if (!stored || now >= stored.expires) {
      return { ok: false, reason: 'OTP_EXPIRED', message: 'Mã OTP đã hết hạn hoặc không tồn tại. Vui lòng yêu cầu mã mới.' };
    }

    if (stored.otp !== cleanOtp) {
      stored.attempts = (stored.attempts || 0) + 1;
      if (stored.attempts >= 4) {
        this.otpStore.delete(cleanEmail);
        return { ok: false, reason: 'OTP_MAX_ATTEMPTS', message: 'Bạn đã nhập sai mã OTP quá nhiều lần. Vui lòng yêu cầu mã mới.' };
      }
      return { ok: false, reason: 'INVALID_OTP', message: `Mã OTP không chính xác. Bạn còn ${4 - stored.attempts} lần thử.` };
    }

    // OTP chính xác -> Băm mật khẩu mới bằng scrypt
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(newPassword, salt, 64).toString('hex');
    const passwordHash = `${salt}:${hash}`;

    // Lưu vào control.local.json (hỗ trợ lưu cả danh sách users)
    try {
      this.saveUser({
        email: cleanEmail,
        passwordHash,
        deviceId: stored.deviceId || process.env.DEVICE_ID || 'esp32_01'
      });
      this.otpStore.delete(cleanEmail);
      console.log(`[AuthService] Đã cập nhật mật khẩu mới thành công cho ${cleanEmail} vào control.local.json`);

      return {
        ok: true,
        reason: 'PASSWORD_RESET_SUCCESS',
        message: 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.'
      };
    } catch (err) {
      console.error('[AuthService] Lỗi khi ghi file control.local.json:', err.message);
      return {
        ok: false,
        reason: 'STORAGE_ERROR',
        message: 'Lỗi máy chủ khi lưu mật khẩu mới: ' + err.message
      };
    }
  }
  /**
   * Gửi email thông báo bàn giao / cập nhật thiết bị qua SMTP
   */
  async sendOnboardingEmail({ email, fullName, deviceId, assigned_devices, password }) {
    try {
      if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
        return false;
      }
      if (!this.transporter) this.initTransporter();
      if (!this.transporter) return false;

      const devs = Array.isArray(assigned_devices) && assigned_devices.length
        ? assigned_devices.join(', ')
        : (deviceId || 'esp32_01');

      const passRow = password
        ? `<div class="row"><span class="label">Mật khẩu tạm thời:</span> <span class="val" style="color: #0284c7;">${password}</span></div>`
        : `<div class="row"><span class="label">Mật khẩu:</span> <span class="val" style="color: #10b981;">(Giữ nguyên mật khẩu hiện tại)</span></div>`;

      const htmlContent = `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 30px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
    .header { background: linear-gradient(135deg, #0284c7, #38bdf8); padding: 32px 24px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 24px; font-weight: 800; }
    .header p { margin: 6px 0 0; opacity: 0.95; font-size: 13px; }
    .content { padding: 32px 28px; color: #0f172a; line-height: 1.6; }
    .box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin: 20px 0; }
    .row { display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 14px; }
    .row:last-child { margin-bottom: 0; }
    .label { color: #64748b; font-weight: 500; }
    .val { color: #0f172a; font-weight: 700; font-family: 'Courier New', monospace; }
    .btn { display: inline-block; background: #0284c7; color: #ffffff !important; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600; margin-top: 16px; }
    .footer { background: #f8fafc; padding: 18px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>AeroDry IoT</h1>
      <p>Hệ Thống Giàn Phơi Thông Minh (SmartBreeze Pro) - Quản Trị Viên</p>
    </div>
    <div class="content">
      <h2 style="margin-top: 0; font-size: 18px; color: #0f172a;">Thông Tin Tài Khoản & Bàn Giao Thiết Bị</h2>
      <p>Kính chào Quý khách <strong>${fullName || 'Quý khách'}</strong>,</p>
      <p>Tài khoản của Quý khách đã được cập nhật thành công trên hệ thống AeroDry IoT với thông tin như sau:</p>
      
      <div class="box">
        <div class="row"><span class="label">Tài khoản Email:</span> <span class="val">${email}</span></div>
        <div class="row"><span class="label">Thiết bị sở hữu:</span> <span class="val">${devs}</span></div>
        ${passRow}
        <div class="row"><span class="label">Web Dashboard:</span> <span class="val">http://localhost:1880/ui</span></div>
      </div>

      <p style="font-size: 13px; color: #64748b;">
        🔒 Quý khách có thể truy cập Web Dashboard bất kỳ lúc nào để theo dõi và điều khiển giàn phơi thông minh.
      </p>

      <div style="text-align: center; margin-top: 24px;">
        <a href="http://localhost:1880/ui" class="btn">Mở Web Dashboard Điều Khiển</a>
      </div>
    </div>
    <div class="footer">
      Email tự động được gửi từ Quản Trị Viên AeroDry IoT Nhóm 21 · Vui lòng không trả lời thư này.
    </div>
  </div>
</body>
</html>
      `;

      await this.transporter.sendMail({
        from: `"AeroDry IoT - Quản Trị" <${process.env.SMTP_USER}>`,
        to: email,
        subject: `[AeroDry IoT] Thông tin bàn giao / cập nhật thiết bị: ${devs}`,
        html: htmlContent
      });
      return true;
    } catch (err) {
      console.warn(`[AuthService] Không thể gửi email bàn giao: ${err.message}`);
      return false;
    }
  }
}

module.exports = { AuthService };
