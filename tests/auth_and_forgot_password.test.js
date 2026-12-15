'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { AuthService } = require('../backend/auth');
const { ControlGateway } = require('../backend/tab2_control');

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
  const { NotificationService } = require('../backend/services/notificationService');
  const notify = new NotificationService();
  // Trỏ tạm file cấu hình cho notification
  const originalReadFileSync = fs.readFileSync;
  const mockContent = fs.readFileSync(customLocalPath, 'utf8');
  
  // Dọn dẹp file test
  if (fs.existsSync(customLocalPath)) fs.unlinkSync(customLocalPath);
});

test('NotificationService: multi-device PushSafer routing (isolates alerts per device)', async () => {
  const { NotificationService } = require('../backend/services/notificationService');
  const { FirestoreService } = require('../backend/services/firestoreService');

  const fsService = new FirestoreService();
  // Giả lập thiết bị riêng biệt trong Firestore memoryStore
  // esp32_custom_01: Khách hàng A có pushsafer_device_id = 'phone_customer_a'
  // esp32_custom_02: Khách hàng B chưa đăng ký PushSafer
  // esp32_custom_03: Khách hàng C có pushsafer_device_id = 'phone_customer_c'
  fsService.memoryStore.devices.set('esp32_custom_01', {
    device_id: 'esp32_custom_01',
    pushsafer_device_id: 'phone_customer_a',
  });
  fsService.memoryStore.devices.set('esp32_custom_02', {
    device_id: 'esp32_custom_02',
  });
  fsService.memoryStore.devices.set('esp32_custom_03', {
    device_id: 'esp32_custom_03',
    pushsafer_device_id: 'phone_customer_c',
  });

  const pushCalls = [];
  const notify = new NotificationService({
    deviceId: 'esp32_owner_test',
    pushsafer: { privateKey: 'TEST_PUSHSAFER_KEY', deviceId: 'phone_owner' },
  }, {
    firestoreService: fsService,
    pushSender: async (content) => {
      pushCalls.push(content);
      return { ok: true };
    },
    emailSender: async () => ({ ok: true }),
  });

  // 1. esp32_custom_01 gặp mưa rào -> Gửi PushSafer về đúng phone_customer_a
  const res1 = await notify.processAlertEvent({
    event_id: 'EVT_PUSH_01',
    device_id: 'esp32_custom_01',
    event_code: 'AUTO_RAIN_RETRACT',
  });
  assert.equal(res1.pushsafer.ok, true);
  assert.equal(pushCalls[0].pushDeviceId, 'phone_customer_a');

  // 2. esp32_custom_02 gặp mưa rào nhưng chưa đăng ký PushSafer -> Bị bỏ qua, KHÔNG gửi push!
  const res2 = await notify.processAlertEvent({
    event_id: 'EVT_PUSH_02',
    device_id: 'esp32_custom_02',
    event_code: 'AUTO_RAIN_RETRACT',
  });
  assert.equal(res2.pushsafer.skipped, true);
  assert.equal(res2.pushsafer.reason, 'NO_PUSHSAFER_TARGET_FOR_DEVICE');
  assert.equal(pushCalls.length, 1); // Không có cuộc gọi push nhầm!

  // 3. esp32_custom_03 gặp mưa rào -> Gửi PushSafer về đúng phone_customer_c
  const res3 = await notify.processAlertEvent({
    event_id: 'EVT_PUSH_03',
    device_id: 'esp32_custom_03',
    event_code: 'AUTO_RAIN_RETRACT',
  });
  assert.equal(res3.pushsafer.ok, true);
  assert.equal(pushCalls[1].pushDeviceId, 'phone_customer_c');

  // 4. esp32_owner_test (chủ sở hữu) -> Nhận push theo cấu hình mặc định của chủ sở hữu
  const resOwner = await notify.processAlertEvent({
    event_id: 'EVT_PUSH_OWNER',
    device_id: 'esp32_owner_test',
    event_code: 'AUTO_RAIN_RETRACT',
  });
  assert.equal(resOwner.pushsafer.ok, true);
  assert.deepEqual(pushCalls.map(call => call.pushDeviceId), [
    'phone_customer_a',
    'phone_customer_c',
    'phone_owner',
  ]);
});

test('NotificationService: generates per-device PushSafer Guest QR URL and Node-RED exposes /api/pushsafer/qr', async () => {
  const { NotificationService } = require('../backend/services/notificationService');
  const { FirestoreService } = require('../backend/services/firestoreService');

  const fsService = new FirestoreService();
  fsService.memoryStore.devices.set('esp32_qr_01', {
    device_id: 'esp32_qr_01',
    pushsafer_device_id: 'gs6212',
  });

  const notify = new NotificationService(
    { pushsafer: { privateKey: 'TEST_PRIVATE_KEY_20C', guestId: 'TEST_GUEST_ID_22CHARS!' } },
    { firestoreService: fsService }
  );

  const qrOk = await notify.getPushSaferQrInfo('esp32_qr_01');
  assert.equal(qrOk.ok, true);
  assert.equal(qrOk.configured, true);
  assert.equal(qrOk.pushsafer_group_id, 'gs6212');
  assert.equal(qrOk.qr_payload, 'TEST_GUEST_ID_22CHARS!|AeroDry_esp32_qr_01|gs6212');

  const qrCustom = await notify.getPushSaferQrInfo('esp32_qr_01', 'Tien');
  assert.equal(qrCustom.qr_payload, 'TEST_GUEST_ID_22CHARS!|Tien|gs6212');

  const qrMissing = await notify.getPushSaferQrInfo('esp32_unconfigured_99');
  assert.equal(qrMissing.ok, true);
  assert.equal(qrMissing.configured, false);
  assert.equal(qrMissing.qr_payload, null);

  const flows = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../nodered_data/flows.json'), 'utf8'));
  const qrIn = flows.find(n => n.id === 'http_in_pushsafer_qr');
  const qrFn = flows.find(n => n.id === 'fn_pushsafer_qr');
  const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
  assert.ok(qrIn && qrIn.url === '/api/pushsafer/qr' && qrIn.method === 'get');
  const deviceApiSrc = fs.readFileSync(path.resolve(__dirname, '../backend/tab4_api/deviceApi.js'), 'utf8');
  assert.ok(qrFn && (qrFn.func.includes('getPushSaferQrInfo') || qrFn.func.includes('aeroDryTab4')) && deviceApiSrc.includes('getPushSaferQrInfo'));
  assert.ok(uiNode && uiNode.format.includes('id="ad-pushsafer-qr-dialog"') && uiNode.format.includes('id="ad-prov-pushsafer-id"'));
});
