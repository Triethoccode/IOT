#!/usr/bin/env node
'use strict';

/**
 * AeroDry IoT - Customer Device Provisioning Tool (Kịch bản A: Bàn giao tài khoản & Thiết bị)
 * Nhóm 21 - 24C11
 *
 * Cách dùng:
 *   1. Chế độ tương tác: npm run provision
 *   2. Chế độ dòng lệnh: node scripts/provision-customer.js --email khachhang@gmail.com --device esp32_01 --name "Anh Hoàng"
 */

const readline = require('readline');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { AuthService } = require('../nodered_data/lib/auth-service');

// Tải biến môi trường
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

function parseArgs() {
  const args = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--email' && args[i + 1]) options.email = args[++i];
    else if (args[i] === '--device' && args[i + 1]) options.deviceId = args[++i];
    else if (args[i] === '--name' && args[i + 1]) options.fullName = args[++i];
    else if (args[i] === '--password' && args[i + 1]) options.password = args[++i];
    else if (args[i] === '--pushsafer-id' && args[i + 1]) options.pushsaferDeviceId = args[++i];
    else if (args[i] === '--no-email') options.skipEmail = true;
  }
  return options;
}

function prompt(rl, question, defaultValue = '') {
  return new Promise((resolve) => {
    const promptText = defaultValue ? `${question} [${defaultValue}]: ` : `${question}: `;
    rl.question(promptText, (answer) => {
      resolve(answer.trim() || defaultValue);
    });
  });
}

function generateSecurePassword() {
  const randomNum = Math.floor(100000 + Math.random() * 900000);
  return `AeroDry@${randomNum}!`;
}

async function sendOnboardingEmail(authService, { email, fullName, deviceId, password }) {
  try {
    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
      console.log('⚠️ [SMTP] Chưa cấu hình SMTP_USER / SMTP_PASS trong file .env, bỏ qua gửi email tự động.');
      return false;
    }

    if (!authService.transporter) authService.initTransporter();
    if (!authService.transporter) {
      console.log('⚠️ [SMTP] Không thể khởi tạo transporter gửi email.');
      return false;
    }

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
      <p>Hệ Thống Giàn Phơi Thông Minh (SmartBreeze Pro) - Nhóm 21</p>
    </div>
    <div class="content">
      <h2 style="margin-top: 0; font-size: 18px; color: #0f172a;">Biên Bản Bàn Giao Thiết Bị & Tài Khoản</h2>
      <p>Kính chào Quý khách <strong>${fullName}</strong>,</p>
      <p>Hệ thống giàn phơi thông minh AeroDry IoT của Quý khách đã được lắp đặt và cấu hình hoàn tất. Dưới đây là thông tin tài khoản quản trị:</p>
      
      <div class="box">
        <div class="row"><span class="label">Mã thiết bị (Device ID):</span> <span class="val">${deviceId}</span></div>
        <div class="row"><span class="label">Tài khoản Email:</span> <span class="val">${email}</span></div>
        <div class="row"><span class="label">Mật khẩu tạm thời:</span> <span class="val" style="color: #0284c7;">${password}</span></div>
        <div class="row"><span class="label">Web Dashboard:</span> <span class="val">http://localhost:1880/ui</span></div>
      </div>

      <p style="font-size: 13px; color: #64748b;">
        🔒 <strong>Khuyến nghị an toàn:</strong> Sau khi đăng nhập lần đầu, Quý khách vui lòng bấm nút <em>"Quên mật khẩu?"</em> trên Web Dashboard để nhận mã xác thực OTP qua email và đổi sang mật khẩu cá nhân của riêng mình.
      </p>

      <div style="text-align: center; margin-top: 24px;">
        <a href="http://localhost:1880/ui" class="btn">Mở Web Dashboard Điều Khiển</a>
      </div>
    </div>
    <div class="footer">
      Email tự động được gửi từ Hệ thống AeroDry IoT Nhóm 21 · Vui lòng không trả lời thư này.
    </div>
  </div>
</body>
</html>
    `;

    await authService.transporter.sendMail({
      from: `"AeroDry IoT - Bàn Giao" <${process.env.SMTP_USER}>`,
      to: email,
      subject: `[AeroDry IoT] Thông tin bàn giao tài khoản Giàn phơi thông minh - Thiết bị: ${deviceId}`,
      html: htmlContent
    });

    console.log(`✉️  [SMTP] Đã gửi email bàn giao thành công đến: ${email}`);
    return true;
  } catch (err) {
    console.warn(`⚠️ [SMTP] Không thể gửi email bàn giao: ${err.message}`);
    return false;
  }
}

async function main() {
  const options = parseArgs();
  const authService = new AuthService();

  let email = options.email;
  let fullName = options.fullName;
  let deviceId = options.deviceId;
  let password = options.password;
  let pushsaferDeviceId = options.pushsaferDeviceId || '';

  if (!email) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    console.log('\n============================================================');
    console.log('   CÔNG CỤ BÀN GIAO THIẾT BỊ & CẤP TÀI KHOẢN (AERODRY IOT)  ');
    console.log('============================================================\n');

    email = await prompt(rl, '1. Nhập Email khách hàng');
    while (!email || !email.includes('@')) {
      console.log('   ❌ Email không hợp lệ. Vui lòng thử lại.');
      email = await prompt(rl, '1. Nhập Email khách hàng');
    }

    fullName = await prompt(rl, '2. Tên khách hàng / Vị trí lắp', 'Khách hàng AeroDry');
    deviceId = await prompt(rl, '3. Mã thiết bị (Device ID)', process.env.DEVICE_ID || 'esp32_01');
    const autoPass = generateSecurePassword();
    password = await prompt(rl, `4. Mật khẩu ban đầu (Enter để dùng tự sinh)`, autoPass);
    pushsaferDeviceId = await prompt(rl, `5. PushSafer Device ID điện thoại khách (Enter để bỏ qua)`, '');

    rl.close();
  } else {
    fullName = fullName || 'Khách hàng AeroDry';
    deviceId = deviceId || process.env.DEVICE_ID || 'esp32_01';
    password = password || generateSecurePassword();
    pushsaferDeviceId = options.pushsaferDeviceId || '';
  }

  console.log('\n⏳ Đang băm mật khẩu bảo mật scrypt và lưu cấu hình thiết bị...');
  const userEntry = authService.saveUser({
    email,
    password,
    deviceId,
    fullName,
    role: 'customer',
    pushsafer_device_id: pushsaferDeviceId || undefined
  });

  // Lưu vào Cloud Firestore nếu có cấu hình
  try {
    const { FirestoreService } = require('../nodered_data/lib/services/firestoreService');
    const firestore = new FirestoreService();
    await firestore.setUserProfile(email.replace(/[@.]/g, '_'), {
      email,
      device_id: deviceId,
      full_name: fullName,
      role: 'customer',
      assigned_devices: [deviceId],
      pushsafer_device_id: pushsaferDeviceId || undefined
    });
    console.log(`☁️  [Firestore] Đã đồng bộ tài khoản ${email} lên collection users (Cloud).`);

    await firestore._saveDoc('devices', deviceId, {
      device_id: deviceId,
      owner_email: email,
      owner_name: fullName,
      pushsafer_device_id: pushsaferDeviceId || undefined,
      status: 'ONLINE',
      model: 'SmartBreeze Pro V1',
      updated_at_ms: Date.now()
    }, true);
      status: 'ONLINE',
      model: 'SmartBreeze Pro V1',
      updated_at_ms: Date.now()
    }, true);
    console.log(`☁️  [Firestore] Đã đồng bộ thiết bị ${deviceId} lên collection devices (Cloud).`);
  } catch (err) {
    console.log(`ℹ️  [Firestore] Chạy chế độ cục bộ (không kết nối Firebase Admin): ${err.message}`);
  }

  // Gửi email bàn giao
  if (!options.skipEmail) {
    console.log('⏳ Đang gửi email bàn giao kèm thông tin tài khoản qua SMTP...');
    await sendOnboardingEmail(authService, { email, fullName, deviceId, password });
  }

  console.log('\n============================================================');
  console.log('             BIÊN BẢN BÀN GIAO TÀI KHOẢN HOÀN TẤT            ');
  console.log('============================================================');
  console.log(`• Tên khách hàng  : ${fullName}`);
  console.log(`• Email đăng nhập : ${email}`);
  console.log(`• Mật khẩu ban đầu: ${password}`);
  console.log(`• Thiết bị gán    : ${deviceId}`);
  console.log(`• Đường dẫn Web   : http://localhost:1880/ui`);
  console.log('============================================================\n');
}

if (require.main === module) {
  main().catch((err) => {
    console.error('❌ Lỗi cấp phát tài khoản:', err);
    process.exit(1);
  });
}

module.exports = { generateSecurePassword, sendOnboardingEmail };
