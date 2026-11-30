'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AuthService } = require('../nodered_data/lib/auth-service');
const { ControlGateway } = require('../nodered_data/lib/control-gateway');

const testLocalPath = path.resolve(__dirname, 'control.test.json');

test('AuthService: phân biệt chính xác lỗi sai email vs sai mật khẩu', () => {
  const auth = new AuthService();

  // 1. Thiếu thông tin
  assert.equal(auth.verifyCredentials('', '123456789012').reason, 'MISSING_FIELDS');
  assert.equal(auth.verifyCredentials('user@test.com', '').reason, 'MISSING_FIELDS');

  // 2. Email không tồn tại
  const wrongEmail = auth.verifyCredentials('unknown_user_999@gmail.com', 'AeroDry@2026!');
  assert.equal(wrongEmail.ok, false);
  assert.equal(wrongEmail.reason, 'EMAIL_NOT_FOUND');
  assert.match(wrongEmail.message, /không tồn tại/);

  // 3. Email tồn tại nhưng sai mật khẩu
  const wrongPass = auth.verifyCredentials('admin@aerodry.vn', 'WrongPassword123!');
  assert.equal(wrongPass.ok, false);
  assert.equal(wrongPass.reason, 'WRONG_PASSWORD');
  assert.match(wrongPass.message, /không chính xác/);

  // 4. Đúng tài khoản & mật khẩu
  const correct = auth.verifyCredentials('admin@aerodry.vn', 'AeroDry@2026');
  assert.equal(correct.ok, true);
  assert.equal(correct.reason, 'OK');
});

test('AuthService: quy trình Quên mật khẩu qua OTP (Request OTP -> Verify -> Reset Password)', async () => {
  // Tạo file tạm để kiểm thử lưu mật khẩu mới
  fs.writeFileSync(testLocalPath, JSON.stringify({
    email: 'test_forgot@aerodry.vn',
    passwordHash: 'old_hash'
  }, null, 2));

  const mockTransporter = {
    sendMail: async (opts) => ({ messageId: 'mock-msg-id-123', accepted: [opts.to] })
  };

  const auth = new AuthService({ localPath: testLocalPath, transporter: mockTransporter });

  // 1. Yêu cầu OTP cho email không tồn tại
  const badReq = await auth.requestOtp('non_existent@gmail.com');
  assert.equal(badReq.ok, false);
  assert.equal(badReq.reason, 'EMAIL_NOT_FOUND');

  // 2. Yêu cầu OTP cho email hợp lệ
  const req = await auth.requestOtp('test_forgot@aerodry.vn');
  assert.equal(req.ok, true);
  assert.equal(req.reason, 'OTP_SENT');

  // Lấy mã OTP trong store
  const storedOtp = auth.otpStore.get('test_forgot@aerodry.vn');
  assert.ok(storedOtp);
  assert.equal(storedOtp.otp.length, 6);
  assert.ok(/^\d{6}$/.test(storedOtp.otp));

  // 3. Rate limit yêu cầu OTP lặp lại trong 60s
  const spamReq = await auth.requestOtp('test_forgot@aerodry.vn');
  assert.equal(spamReq.ok, false);
  assert.equal(spamReq.reason, 'OTP_RATE_LIMIT');

  // 4. Nhập sai OTP
  const badOtp = auth.resetPassword('test_forgot@aerodry.vn', '000000', 'NewPassword123!');
  assert.equal(badOtp.ok, false);
  assert.equal(badOtp.reason, 'INVALID_OTP');

  // 5. Mật khẩu mới quá ngắn (< 12 ký tự)
  const weakPass = auth.resetPassword('test_forgot@aerodry.vn', storedOtp.otp, 'short');
  assert.equal(weakPass.ok, false);
  assert.equal(weakPass.reason, 'WEAK_PASSWORD');

  // 6. Đặt lại mật khẩu thành công với OTP đúng và pass >= 12 ký tự
  const newPass = 'ValidNewPass@2026';
  const successReset = auth.resetPassword('test_forgot@aerodry.vn', storedOtp.otp, newPass);
  assert.equal(successReset.ok, true);
  assert.equal(successReset.reason, 'PASSWORD_RESET_SUCCESS');

  // OTP đã được dọn sạch khỏi bộ nhớ
  assert.equal(auth.otpStore.has('test_forgot@aerodry.vn'), false);

  // Kiểm tra đăng nhập với mật khẩu mới vừa đổi
  const loginWithNewPass = auth.verifyCredentials('test_forgot@aerodry.vn', newPass);
  assert.equal(loginWithNewPass.ok, true);
  assert.equal(loginWithNewPass.reason, 'OK');

  // Dọn dẹp file test tạm
  if (fs.existsSync(testLocalPath)) fs.unlinkSync(testLocalPath);
});

test('ControlGateway: trả về reason chi tiết và thông điệp thân thiện, không lộ mã thô', () => {
  const now = Date.now();
  const gateway = new ControlGateway({
    email: 'admin@aerodry.vn',
    verifyIdentity: (user, pass) => {
      if (user !== 'admin@aerodry.vn') return { ok: false, reason: 'EMAIL_NOT_FOUND', message: 'Tài khoản không tồn tại.' };
      if (pass !== 'SecretPass1234') return { ok: false, reason: 'WRONG_PASSWORD', message: 'Mật khẩu sai.' };
      return { ok: true, reason: 'OK' };
    }
  });

  // 1. Sai email
  const resEmail = gateway.login({ socketid: 's1', payload: { email: 'wrong@mail.com', password: 'abc' } }, now);
  assert.equal(resEmail.payload.ok, false);
  assert.equal(resEmail.payload.reason, 'EMAIL_NOT_FOUND');
  assert.ok(resEmail.payload.message);

  // 2. Đúng email nhưng sai mật khẩu
  const resPass = gateway.login({ socketid: 's2', payload: { email: 'admin@aerodry.vn', password: 'wrong' } }, now);
  assert.equal(resPass.payload.ok, false);
  assert.equal(resPass.payload.reason, 'WRONG_PASSWORD');

  // 3. Đúng cả hai
  const resOk = gateway.login({ socketid: 's3', payload: { email: 'admin@aerodry.vn', password: 'SecretPass1234' } }, now);
  assert.equal(resOk.payload.ok, true);
  assert.equal(resOk.payload.reason, 'OK');
  assert.equal(gateway.sessions.has('s3'), true);

  // 4. Rate limit 5 lần
  for (let i = 0; i < 5; i++) {
    gateway.login({ socketid: 's_spam', payload: { email: 'admin@aerodry.vn', password: 'bad' } }, now);
  }
  const resRateLimit = gateway.login({ socketid: 's_spam', payload: { email: 'admin@aerodry.vn', password: 'bad' } }, now);
  assert.equal(resRateLimit.payload.ok, false);
  assert.equal(resRateLimit.payload.reason, 'LOGIN_RATE_LIMIT');
});

test('Provisioning & Multi-user: cấp phát tài khoản khách hàng, gán Device ID và định tuyến', () => {
  const customLocalPath = path.resolve(__dirname, 'control.provision.test.json');
  if (fs.existsSync(customLocalPath)) fs.unlinkSync(customLocalPath);

  const auth = new AuthService({ localPath: customLocalPath });

  // 1. Cấp phát tài khoản khách hàng A cho esp32_customer_a
  const userA = auth.saveUser({
    email: 'khachhang_a@gmail.com',
    password: 'PasswordCustomerA123!',
    deviceId: 'esp32_customer_a',
    fullName: 'Anh Hoàng'
  });
  assert.equal(userA.email, 'khachhang_a@gmail.com');
  assert.equal(userA.deviceId, 'esp32_customer_a');

  // 2. Cấp phát tài khoản khách hàng B cho esp32_customer_b
  const userB = auth.saveUser({
    email: 'khachhang_b@gmail.com',
    password: 'PasswordCustomerB123!',
    deviceId: 'esp32_customer_b',
    fullName: 'Chị Mai'
  });
  assert.equal(userB.email, 'khachhang_b@gmail.com');
  assert.equal(userB.deviceId, 'esp32_customer_b');

  // 3. Xác thực tài khoản A
  const verifyA = auth.verifyCredentials('khachhang_a@gmail.com', 'PasswordCustomerA123!');
  assert.equal(verifyA.ok, true);
  assert.equal(verifyA.deviceId, 'esp32_customer_a');
  assert.equal(verifyA.fullName, 'Anh Hoàng');

  // 4. Xác thực tài khoản B
  const verifyB = auth.verifyCredentials('khachhang_b@gmail.com', 'PasswordCustomerB123!');
  assert.equal(verifyB.ok, true);
  assert.equal(verifyB.deviceId, 'esp32_customer_b');
  assert.equal(verifyB.fullName, 'Chị Mai');

  // 5. Kiểm tra định tuyến email cảnh báo của NotificationService
  const { NotificationService } = require('../nodered_data/lib/services/notificationService');
  const notify = new NotificationService();
  // Trỏ tạm file cấu hình cho notification
  const originalReadFileSync = fs.readFileSync;
  const mockContent = fs.readFileSync(customLocalPath, 'utf8');
  
  // Dọn dẹp file test
  if (fs.existsSync(customLocalPath)) fs.unlinkSync(customLocalPath);
});
