/* Embedded into ui_stitch_webapp by scripts/build-control-flow.js. */
(function(scope) {
  const state = { online: false, authenticated: false, email: null, deviceId: 'esp32_01', activeView: 'dashboard', pending: false, simulation: false,
    temperature: null, humidity: null, rain_percent: null, light_percent: null, is_dark: null, dht_valid: null, drying_seconds: 0,
    batch_id: null, batch_seq: 1, session_id: 0, session_name: null,
    rack_state: null, fan_active: false, light_active: false, control_mode: 'AUTO', light_mode: 'AUTO' };
  const root = document.getElementById('aerodry-stitch-app');
  if (root && root.parentElement !== document.body) document.body.appendChild(root);
  const el = id => document.getElementById(id);
  const text = (id, value) => { if (el(id)) el(id).textContent = value; };
  let toastTimer, lastConnectionAt = 0, lastAckAt = 0, otpCountdownTimer = null, fanTimerSeconds = 0, pendingConfirmAction = null;

  const AUTH_MESSAGES = {
    'OK': 'Đăng nhập thành công!',
    'LOGGED_OUT': 'Đã đăng xuất thành công.',
    'EMAIL_NOT_FOUND': 'Tài khoản (email) không tồn tại trên hệ thống. Vui lòng kiểm tra lại.',
    'WRONG_PASSWORD': 'Mật khẩu không chính xác. Vui lòng kiểm tra lại.',
    'INVALID_CREDENTIALS': 'Tài khoản hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.',
    'LOGIN_RATE_LIMIT': 'Bạn đã thử đăng nhập sai quá 5 lần. Vui lòng đợi 1 phút trước khi thử lại.',
    'MISSING_FIELDS': 'Vui lòng nhập đầy đủ email và mật khẩu.',
    'MISSING_SESSION': 'Phiên làm việc không hợp lệ. Vui lòng tải lại trang.',
    'UNAUTHENTICATED': 'Bạn chưa đăng nhập hoặc phiên làm việc đã hết hạn.',
    'OTP_SENT': 'Mã OTP gồm 6 chữ số đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư.',
    'OTP_RATE_LIMIT': 'Mã OTP vừa được gửi. Vui lòng chờ 60 giây trước khi yêu cầu lại.',
    'OTP_EXPIRED': 'Mã xác thực OTP đã hết hạn hoặc không tồn tại. Vui lòng yêu cầu mã mới.',
    'INVALID_OTP': 'Mã xác thực OTP không chính xác. Vui lòng kiểm tra lại.',
    'OTP_MAX_ATTEMPTS': 'Bạn đã nhập sai mã OTP quá nhiều lần. Vui lòng yêu cầu mã mới.',
    'WEAK_PASSWORD': 'Mật khẩu mới phải có độ dài tối thiểu 12 ký tự.',
    'PASSWORD_MISMATCH': 'Xác nhận mật khẩu mới không khớp. Vui lòng nhập lại.',
    'PASSWORD_RESET_SUCCESS': 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.'
  };

  function getFriendlyAuthMessage(reason, fallbackMessage) {
    if (reason && AUTH_MESSAGES[reason]) return AUTH_MESSAGES[reason];
    if (fallbackMessage && typeof fallbackMessage === 'string' && !fallbackMessage.includes('_')) return fallbackMessage;
    return 'Thông tin không chính xác hoặc máy chủ không phản hồi. Vui lòng thử lại.';
  }

  window.adClearLoginError = function() {
    if (el('ad-login-error')) el('ad-login-error').style.display = 'none';
  };

  window.adShowToast = function(message, type = 'info') {
    text('ad-toast-msg', message);
    const toast = el('ad-toast');
    if (!toast) return;
    if (typeof toast.querySelector === 'function') {
      const icon = toast.querySelector('.material-symbols-outlined');
      if (icon) {
        if (type === 'success') {
          icon.textContent = 'check_circle';
          if (icon.style && icon.style.setProperty) icon.style.setProperty('color', '#10b981', 'important');
        } else if (type === 'error') {
          icon.textContent = 'error';
          if (icon.style && icon.style.setProperty) icon.style.setProperty('color', '#f43f5e', 'important');
        } else {
          icon.textContent = 'info';
          if (icon.style && icon.style.setProperty) icon.style.setProperty('color', '#38bdf8', 'important');
        }
      }
    }
    toast.style.transform = 'translateY(0)';
    toast.style.opacity = '1';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (el('ad-toast')) el('ad-toast').style.opacity = '0'; }, 4500);
  };

  function theme() {
    const dark = localStorage.getItem('aerodry_theme') === 'dark';
    root.classList.toggle('dark-mode', dark);
    root.querySelectorAll('.ad-theme-icon').forEach(e => { e.textContent = dark ? 'dark_mode' : 'light_mode'; });
    root.querySelectorAll('.ad-theme-label').forEach(e => { e.textContent = dark ? 'Tối' : 'Sáng'; });
  }

  window.adToggleTheme = () => {
    localStorage.setItem('aerodry_theme', root.classList.contains('dark-mode') ? 'light' : 'dark');
    theme();
    renderFirestoreCharts();
    renderThingSpeakCharts();
  };
  window.adTogglePw = (inputId = 'ad-login-password') => {
    const p = el(inputId);
    if (p) p.type = p.type === 'password' ? 'text' : 'password';
  };

  function send(topic, payload) { scope.send({ topic, payload }); }

  window.adHandleLogin = function(event) {
    if (event) event.preventDefault();
    const email = (el('ad-login-email')?.value || '').trim();
    const password = el('ad-login-password')?.value || '';
    if (!email || !password) {
      const errMsg = 'Vui lòng nhập đầy đủ email và mật khẩu.';
      if (el('ad-login-error')) {
        el('ad-login-error').style.display = 'flex';
        text('ad-login-error-text', errMsg);
      }
      window.adShowToast(errMsg, 'error');
      return;
    }
    state.loginEmailAttempt = email;
    window.adClearLoginError();
    const btn = el('ad-btn-login-submit');
    if (btn) { btn.disabled = true; btn.style.opacity = '0.7'; }
    send('login_action', { action: 'LOGIN', email, password });
    el('ad-login-password').value = '';
    setTimeout(() => { if (btn) { btn.disabled = false; btn.style.opacity = '1'; } }, 3000);
  };

  function resetDeviceState() {
    state.online = false;
    state.pending = false;
    state.simulation = false;
    state.temperature = null;
    state.humidity = null;
    state.rain_percent = null;
    state.light_percent = null;
    state.is_dark = null;
    state.dht_valid = null;
    state.drying_seconds = 0;
    state.batch_id = null;
    state.batch_seq = 1;
    state.session_id = 0;
    state.session_name = null;
    state.rack_state = null;
    state.fan_active = false;
    state.light_active = false;
    state.control_mode = 'AUTO';
    state.light_mode = 'AUTO';
    state.rssi = null;
    state.ip = null;
    state.last_seen_ms = null;
    state.weather_type = null;
    state.extended_at = null;
    state.retracted_at = null;
    fanTimerSeconds = 0;
    simDark = false;
    hwQueue.length = 0;
    if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
    if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
    if (el('ad-humidity-dialog')) el('ad-humidity-dialog').style.display = 'none';
    if (el('ad-confirm-dialog')) el('ad-confirm-dialog').style.display = 'none';
    if (el('ad-pushsafer-qr-dialog')) el('ad-pushsafer-qr-dialog').style.display = 'none';
    pendingConfirmAction = null;
  }

  window.adLogout = () => {
    state.authenticated = false;
    state.email = null;
    state.role = null;
    state.activeView = 'dashboard';
    resetDeviceState();
    try {
      localStorage.removeItem('aerodry_user_email');
      localStorage.removeItem('aerodry_user_role');
      localStorage.removeItem('aerodry_device_id');
    } catch (_) {}
    window.adClearLoginError();
    render();
    send('login_action', { action: 'LOGOUT' });
  };

  /* Quên mật khẩu & Đặt lại mật khẩu */
  window.adShowForgotPassword = function(show) {
    window.adClearLoginError();
    const loginCard = el('ad-login-card');
    const forgotCard = el('ad-forgot-card');
    if (loginCard) loginCard.style.display = show ? 'none' : 'block';
    if (forgotCard) forgotCard.style.display = show ? 'block' : 'none';
    if (show) {
      if (el('ad-forgot-step1')) el('ad-forgot-step1').style.display = 'block';
      if (el('ad-forgot-step2')) el('ad-forgot-step2').style.display = 'none';
      let curEmail = (el('ad-login-email')?.value || state.email || '').trim();
      if (!curEmail) {
        try { curEmail = localStorage.getItem('aerodry_user_email') || ''; } catch (_) {}
      }
      if (curEmail && el('ad-forgot-email')) el('ad-forgot-email').value = curEmail;
    }
  };

  function startOtpCountdown(seconds = 60) {
    const resendBtn = el('ad-btn-resend-otp');
    if (!resendBtn) return;
    clearInterval(otpCountdownTimer);
    let remaining = seconds;
    resendBtn.disabled = true;
    resendBtn.textContent = `Gửi lại mã (${remaining}s)`;
    otpCountdownTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(otpCountdownTimer);
        resendBtn.disabled = false;
        resendBtn.textContent = 'Gửi lại mã OTP';
      } else {
        resendBtn.textContent = `Gửi lại mã (${remaining}s)`;
      }
    }, 1000);
  }

  window.adRequestOtp = async function(event) {
    if (event) event.preventDefault();
    const email = (el('ad-forgot-email')?.value || '').trim();
    if (!email || !email.includes('@')) {
      window.adShowToast('Vui lòng nhập địa chỉ email hợp lệ.', 'error');
      return;
    }
    const btn = el('ad-btn-send-otp');
    const origText = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Đang gửi mã OTP qua Email...'; }
    try {
      const res = await fetch('/api/auth/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      if (data.ok) {
        window.adShowToast(data.message || 'Mã OTP đã được gửi về email của bạn!', 'success');
        if (el('ad-forgot-step1')) el('ad-forgot-step1').style.display = 'none';
        if (el('ad-forgot-step2')) el('ad-forgot-step2').style.display = 'block';
        text('ad-forgot-target-email', email);
        startOtpCountdown(60);
      } else {
        window.adShowToast(getFriendlyAuthMessage(data.reason, data.message), 'error');
      }
    } catch (err) {
      window.adShowToast('Không thể kết nối đến máy chủ. Vui lòng thử lại sau.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = origText; }
    }
  };

  window.adSubmitResetPassword = async function(event) {
    if (event) event.preventDefault();
    const email = (el('ad-forgot-email')?.value || '').trim();
    const otp = (el('ad-forgot-otp')?.value || '').trim();
    const newPassword = el('ad-forgot-new-password')?.value || '';
    const confirmPassword = el('ad-forgot-confirm-password')?.value || '';

    if (!otp || otp.length !== 6) {
      window.adShowToast('Vui lòng nhập đầy đủ mã OTP gồm 6 chữ số.', 'error');
      return;
    }
    if (newPassword.length < 12) {
      window.adShowToast('Mật khẩu mới phải có độ dài tối thiểu 12 ký tự.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      window.adShowToast('Xác nhận mật khẩu mới không khớp. Vui lòng kiểm tra lại.', 'error');
      return;
    }

    const btn = el('ad-btn-submit-reset');
    const origText = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Đang đặt lại mật khẩu...'; }
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, otp, newPassword })
      });
      const data = await res.json();
      if (data.ok) {
        window.adShowToast(data.message || 'Đặt lại mật khẩu thành công!', 'success');
        if (el('ad-login-email')) el('ad-login-email').value = email;
        if (el('ad-login-password')) el('ad-login-password').value = '';
        window.adShowForgotPassword(false);
      } else {
        window.adShowToast(getFriendlyAuthMessage(data.reason, data.message), 'error');
      }
    } catch (err) {
      window.adShowToast('Không thể kết nối đến máy chủ. Vui lòng thử lại sau.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = origText; }
    }
  };

  const hwQueue = [];

  function flushHwQueue() {
    if (!state.authenticated || !state.online || state.pending || !hwQueue.length) return;
    const next = hwQueue.shift();
    state.pending = true;
    text('ad-command-status', 'Đang gửi — chờ thiết bị tiếp nhận');
    send('device_command', next);
  }

  function enqueueHardwareCommand(action, params = {}, confirmed = false) {
    if (!state.authenticated || !state.online) return;
    hwQueue.push({ action, params, confirmed });
    flushHwQueue();
  }

  function command(action, params = {}, confirmed = false) {
    if (state.simulation) {
      if (action === 'SET_ROD') {
        const prevRack = state.rack_state;
        state.rack_state = params.target === 'EXTENDED' ? 1 : 0;
        if (state.rack_state === 1 && prevRack !== 1) {
          state.session_id = (Number(state.session_id) || 0) + 1;
          state.extended_at = new Date().toLocaleTimeString('vi-VN');
        } else if (state.rack_state === 0 && prevRack === 1) {
          state.retracted_at = new Date().toLocaleTimeString('vi-VN');
        }
        if (state.rack_state === 1 && state.fan_active) {
          state.fan_active = false;
          fanTimerSeconds = 0;
          if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        }
        window.adShowToast(state.rack_state === 1 ? 'Đã mở sào đón nắng' : 'Đã thu sào vào mái hiên', 'success');
      } else if (action === 'SET_FAN') {
        if (params.state === 'ON' && state.rack_state === 1) {
          window.adShowToast('⚠️ Quạt chỉ có thể bật khi sào ở trong mái hiên!', 'warning');
          return;
        }
        state.fan_active = params.state === 'ON';
        if (state.fan_active && el('ad-humidity-dialog')) {
          el('ad-humidity-dialog').style.display = 'none';
        }
        if (!state.fan_active) {
          fanTimerSeconds = 0;
          if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        }
        window.adShowToast(state.fan_active ? 'Đã bật quạt sấy đối lưu' : 'Đã tắt quạt sấy', 'info');
      } else if (action === 'SET_LIGHT') {
        if (params.mode === 'AUTO') {
          state.light_mode = 'AUTO';
          window.adShowToast('Đèn: Đã chuyển sang chế độ Tự động', 'info');
        } else {
          state.light_active = params.state === 'ON';
          state.light_mode = 'MANUAL';
          window.adShowToast(state.light_active ? 'Đã bật đèn mái hiên' : 'Đã tắt đèn mái hiên', 'info');
        }
      } else if (action === 'SET_MODE') {
        state.control_mode = params.mode;
        state.light_mode = params.mode;
        if (state.control_mode === 'AUTO') {
          if (state.is_dark === true || state.weather_type === 'BAN_DEM') {
            state.light_active = true;
            state.rack_state = 0;
            if (state.authenticated && state.online) {
              enqueueHardwareCommand('SET_ROD', { target: 'RETRACTED' });
              enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'ON' });
            }
          } else if (state.weather_type === 'NANG_RAO' || (state.humidity != null && state.humidity < 58 && !state.rain_percent)) {
            state.fan_active = false;
            state.rack_state = 1;
            state.light_active = false;
            if (state.authenticated && state.online) {
              enqueueHardwareCommand('SET_FAN', { state: 'OFF' });
              enqueueHardwareCommand('SET_ROD', { target: 'EXTENDED' });
              enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'OFF' });
            }
          } else if (state.rain_percent >= 30 || state.weather_type === 'DO_AM_CAO' || state.weather_type === 'MUA_RAO_LON') {
            state.rack_state = 0;
            state.light_active = true;
            if (state.authenticated && state.online) {
              enqueueHardwareCommand('SET_ROD', { target: 'RETRACTED' });
              enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'ON' });
            }
          }
        }
        window.adShowToast('Chế độ: Đã chuyển sang ' + (state.control_mode === 'AUTO' ? 'Tự động (theo thời tiết & ánh sáng)' : 'Thủ công'), 'info');
      } else if (action === 'RESET_COUNTER') {
        state.drying_seconds = 0;
        state.batch_seq = (Number(state.batch_seq) || 1) + 1;
        state.batch_id = 'BATCH_' + String(state.batch_seq).padStart(3, '0');
        state.session_id = state.rack_state === 1 ? 1 : 0;
        state.session_name = null;
        window.adShowToast('Đã bắt đầu mẻ phơi mới (Bộ đếm về 00:00:00)', 'success');
      } else if (action === 'SET_DEMO_CONFIG') {
        state.demo_fast_dry = params.demo_fast_dry;
        window.adShowToast(state.demo_fast_dry ? 'Demo: Chờ khô 10 giây' : 'Chuẩn: Chờ khô 30 giây', 'info');
      }
      if (state.authenticated && state.online && action !== 'SET_MODE') {
        enqueueHardwareCommand(action, params, confirmed);
      }
      if (typeof fetch === 'function') {
        try {
          fetch('/api/device/actuators', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              device_id: state.deviceId || 'esp32_01',
              fan_state: state.fan_active ? 'ON' : 'OFF',
              rod_state: state.rack_state === 1 ? 'EXTENDED' : 'RETRACTED',
              light_state: state.light_active ? 'ON' : 'OFF',
              control_mode: state.control_mode,
              light_mode: state.light_mode,
              drying_seconds: state.drying_seconds,
              fan_timer_sec: fanTimerSeconds
            })
          }).catch(() => {});
        } catch (_) {}
      }
      render();
      return;
    }
    if (!state.authenticated || !state.online || state.pending) {
      window.adShowToast('Thiết bị chưa sẵn sàng hoặc đang chờ phản hồi', 'error'); return;
    }
    state.pending = true; text('ad-command-status', 'Đang gửi — chờ thiết bị tiếp nhận'); render();
    send('device_command', { action, params, confirmed });
  }

  function getUnfavorableWeatherReasons() {
    const reasons = [];
    const rain = state.rain_percent != null ? Number(state.rain_percent) : null;
    const hum = state.humidity != null ? Number(state.humidity) : null;
    const light = state.light_percent != null ? Number(state.light_percent) : null;
    const wt = state.weather_type || '';

    if ((rain != null && rain >= 30) || wt === 'MUA_RAO_LON' || wt === 'MUA_BONG_MAY') {
      reasons.push('Trời đang mưa' + (rain != null ? ' (mức ướt ' + rain + '%)' : ''));
    } else if (rain != null && rain >= 15) {
      reasons.push('Cảm biến mưa đang báo ướt (' + rain + '%)');
    }

    if ((hum != null && hum >= 60) || wt === 'DO_AM_CAO') {
      reasons.push('Độ ẩm không khí cao' + (hum != null ? ' (' + hum + '%)' : ''));
    }

    if (state.is_dark === true || wt === 'BAN_DEM' || (light != null && light <= 25)) {
      reasons.push('Trời đang tối / ban đêm' + (light != null ? ' (ánh sáng ' + light + '%)' : ''));
    }

    if (state.dht_valid === false) {
      reasons.push('Cảm biến nhiệt độ/độ ẩm (DHT11) đang báo lỗi');
    }
    return reasons;
  }

  window.adCloseConfirmDialog = () => {
    pendingConfirmAction = null;
    if (el('ad-confirm-dialog')) el('ad-confirm-dialog').style.display = 'none';
  };

  window.adConfirmAction = () => {
    const fn = pendingConfirmAction;
    window.adCloseConfirmDialog();
    if (typeof fn === 'function') fn();
  };

  function openConfirmDialog({ tone = 'warning', icon = 'warning', title = 'Xác nhận thao tác', subtitle = 'Hệ thống điều khiển AeroDry IoT', message = '', reasons = [], note = '', confirmLabel = 'Xác nhận', onConfirm = null }) {
    pendingConfirmAction = onConfirm;
    const palette = tone === 'danger'
      ? { accent: '#e11d48', headerBg: 'rgba(225, 29, 72, 0.10)', boxBg: 'rgba(225, 29, 72, 0.08)', boxBorder: 'rgba(225, 29, 72, 0.25)' }
      : tone === 'info'
        ? { accent: '#0284c7', headerBg: 'rgba(2, 132, 199, 0.10)', boxBg: 'rgba(2, 132, 199, 0.08)', boxBorder: 'rgba(2, 132, 199, 0.25)' }
        : { accent: '#f59e0b', headerBg: 'rgba(245, 158, 11, 0.10)', boxBg: 'rgba(245, 158, 11, 0.09)', boxBorder: 'rgba(245, 158, 11, 0.28)' };

    text('ad-confirm-icon', icon);
    text('ad-confirm-title', title);
    text('ad-confirm-subtitle', subtitle);
    text('ad-confirm-message', message);
    text('ad-confirm-ok-btn', confirmLabel);

    const headerEl = el('ad-confirm-header');
    if (headerEl && headerEl.style) headerEl.style.background = palette.headerBg;
    const iconWrap = el('ad-confirm-icon-wrap');
    if (iconWrap && iconWrap.style) iconWrap.style.background = palette.accent;
    const okBtn = el('ad-confirm-ok-btn');
    if (okBtn && okBtn.style) okBtn.style.background = palette.accent;

    const reasonsEl = el('ad-confirm-reasons');
    if (reasonsEl) {
      if (reasons && reasons.length > 0) {
        reasonsEl.style.display = 'block';
        reasonsEl.style.background = palette.boxBg;
        reasonsEl.style.borderColor = palette.boxBorder;
        reasonsEl.textContent = reasons.map(r => '• ' + r).join('\n');
      } else {
        reasonsEl.style.display = 'none';
        reasonsEl.textContent = '';
      }
    }

    const noteEl = el('ad-confirm-note');
    if (noteEl) {
      if (note) {
        noteEl.style.display = 'block';
        noteEl.textContent = note;
      } else {
        noteEl.style.display = 'none';
        noteEl.textContent = '';
      }
    }

    if (el('ad-confirm-dialog')) el('ad-confirm-dialog').style.display = 'flex';
  }

  function executeRackMove(action) {
    const target = action === 'EXTEND' ? 'EXTENDED' : 'RETRACTED';
    const fanWasActive = state.fan_active || fanTimerSeconds > 0;
    if (target === 'EXTENDED' && fanWasActive) {
      fanTimerSeconds = 0;
      if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
      if (state.simulation) {
        state.fan_active = false;
        command('SET_FAN', { state: 'OFF' });
      }
      // Trên mạch thật, lệnh SET_ROD(EXTENDED) đã tự động tắt quạt trước khi kéo Servo trong 1 gói lệnh duy nhất
    }
    command('SET_ROD', { target });
  }

  window.adControlRack = action => {
    if (!state.simulation && (!state.authenticated || !state.online || state.pending)) {
      window.adShowToast('Thiết bị chưa sẵn sàng hoặc đang chờ phản hồi', 'error');
      return;
    }
    if (action === 'RESET_TIMER') {
      openConfirmDialog({
        tone: 'danger',
        icon: 'restart_alt',
        title: 'Xác nhận đặt lại bộ đếm',
        subtitle: 'Bắt đầu mẻ phơi mới',
        message: 'Bạn có chắc chắn muốn đặt lại bộ đếm thời gian phơi (hiện tại ' + formatHms(state.drying_seconds) + ') về 00:00:00 để bắt đầu mẻ đồ mới không?',
        note: 'Lịch sử các mẻ phơi cũ vẫn được lưu lại trên hệ thống.',
        confirmLabel: 'Đặt lại bộ đếm',
        onConfirm: () => command('RESET_COUNTER', {}, true)
      });
      return;
    }

    if (action === 'EXTEND') {
      const reasons = getUnfavorableWeatherReasons();
      if (reasons.length > 0) {
        openConfirmDialog({
          tone: 'danger',
          icon: 'warning',
          title: 'Cảnh báo thời tiết không phù hợp',
          subtitle: 'Xác nhận đẩy sào ra phơi ngoài trời',
          message: 'Thời tiết hiện tại không phù hợp để phơi đồ ngoài trời. Bạn có chắc chắn muốn đẩy sào ra phơi không?',
          reasons,
          note: state.control_mode === 'AUTO'
            ? 'Lưu ý: Chế độ Tự động vẫn được giữ nguyên (tạm bỏ qua điều kiện thời tiết hiện tại theo xác nhận của bạn).'
            : 'Lưu ý: Quần áo có thể bị ướt hoặc ẩm mốc trong điều kiện thời tiết này.',
          confirmLabel: 'Vẫn đẩy sào ra',
          onConfirm: () => executeRackMove('EXTEND')
        });
        return;
      }
    }

    executeRackMove(action);
  };
  window.adToggleFan = () => {
    if (!state.fan_active) {
      if (state.rack_state === 1) {
        window.adShowToast('⚠️ Quạt chỉ có thể bật khi sào ở trong mái hiên!', 'warning');
        return;
      }
      command('SET_FAN', { state: 'ON' });
    } else {
      fanTimerSeconds = 0;
      if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
      command('SET_FAN', { state: 'OFF' });
    }
  };
  window.adToggleLight = () => command('SET_LIGHT', { mode: 'MANUAL', state: state.light_active ? 'OFF' : 'ON' });
  window.adSetLightAuto = () => command('SET_LIGHT', { mode: 'AUTO' });
  window.adToggleAutoMode = () => {
    const nextMode = state.control_mode === 'AUTO' ? 'MANUAL' : 'AUTO';
    // Firmware tự đồng bộ luôn light_mode (AUTO/MANUAL) trong 1 lệnh SET_MODE duy nhất
    command('SET_MODE', { mode: nextMode });
  };
  window.adToggleFastDry = () => command('SET_DEMO_CONFIG', { demo_fast_dry: !state.demo_fast_dry });
  window.adToggleSimMode = () => send('simulation_mode', !state.simulation);
  
  let selectedFanSeconds = 60;
  let simDark = false;

  window.adSelectFanDuration = (sec, btn) => {
    selectedFanSeconds = sec;
    if (el('ad-fan-custom-min')) el('ad-fan-custom-min').value = '';
    const btns = [el('ad-fan-btn-60'), el('ad-fan-btn-900'), el('ad-fan-btn-1800')];
    btns.forEach(b => {
      if (b && b.style) {
        b.style.borderColor = 'var(--border)';
        b.style.backgroundColor = 'var(--bg-well)';
        b.style.color = 'var(--text-primary)';
        b.style.fontWeight = '600';
      }
    });
    if (btn && btn.style) {
      btn.style.borderColor = 'var(--accent)';
      btn.style.backgroundColor = 'var(--accent-soft)';
      btn.style.color = 'var(--accent)';
      btn.style.fontWeight = '700';
    }
  };

  window.adOnCustomMinInput = (val) => {
    const min = Number(val);
    if (min > 0) {
      selectedFanSeconds = min * 60;
      const btns = [el('ad-fan-btn-60'), el('ad-fan-btn-900'), el('ad-fan-btn-1800')];
      btns.forEach(b => {
        if (b && b.style) {
          b.style.borderColor = 'var(--border)';
          b.style.backgroundColor = 'var(--bg-well)';
          b.style.color = 'var(--text-primary)';
          b.style.fontWeight = '600';
        }
      });
    }
  };

  window.adCloseHumidityDialog = () => {
    if (el('ad-humidity-dialog')) el('ad-humidity-dialog').style.display = 'none';
    if (el('ad-confirm-dialog')) el('ad-confirm-dialog').style.display = 'none';
    if (el('ad-pushsafer-qr-dialog')) el('ad-pushsafer-qr-dialog').style.display = 'none';
    pendingConfirmAction = null;
  };

  window.adConfirmFanTimer = () => {
    const needRetractFirst = state.rack_state === 1;
    if (needRetractFirst) {
      if (state.simulation) state.rack_state = 0;
      command('SET_ROD', { target: 'RETRACTED' });
    }
    const customMin = Number(el('ad-fan-custom-min')?.value || 0);
    const totalSec = customMin > 0 ? customMin * 60 : (selectedFanSeconds || 60);

    fanTimerSeconds = totalSec;
    if (state.simulation) {
      state.fan_active = true;
      command('SET_FAN', { state: 'ON' });
    } else if (needRetractFirst) {
      enqueueHardwareCommand('SET_FAN', { state: 'ON' });
    } else {
      command('SET_FAN', { state: 'ON' });
    }

    if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'block';
    if (el('ad-fan-countdown')) text('ad-fan-countdown', formatHms(fanTimerSeconds));
    window.adCloseHumidityDialog();

    const minDisplay = Math.round(totalSec / 60);
    window.adShowToast('🌪️ Đã bật quạt đối lưu! Đang hẹn giờ chạy trong ' + (totalSec < 60 ? totalSec + ' giây' : minDisplay + ' phút.'), 'success');
    render();
  };

  window.adCancelFanTimer = () => {
    fanTimerSeconds = 0;
    if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
    if (state.simulation) {
      state.fan_active = false;
    }
    command('SET_FAN', { state: 'OFF' });
    window.adShowToast('Đã dừng hẹn giờ và tắt quạt.', 'info');
    render();
  };

  window.adSimulateWeather = type => {
    if (!state.simulation) {
      state.simulation = true;
      send('simulation_mode', true);
    }
    const values = {
      SUNNY: [33.5, 52, 0, 'NANG_RAO'],
      HUMIDITY: [28.0, 88, 0, 'DO_AM_CAO'],
      SHOWER: [28.0, 88, 35, 'DO_AM_CAO'],
      HEAVY_RAIN: [26.0, 90, 82, 'MUA_RAO_LON']
    }[type];
    if (!values) return;

    state.temperature = values[0];
    state.humidity = values[1];
    state.rain_percent = values[2];
    state.weather_type = values[3];

    if (type === 'HEAVY_RAIN' || type === 'SHOWER') {
      simDark = true;
      state.is_dark = true;
      state.light_percent = type === 'HEAVY_RAIN' ? 15 : 22;
      if (el('ad-sim-daynight-label')) text('ad-sim-daynight-label', 'Trời sáng');
      if (el('ad-sim-daynight-icon')) text('ad-sim-daynight-icon', 'light_mode');
      const isAuto = state.control_mode === 'AUTO';
      if (isAuto) {
        state.rack_state = 0;
        state.fan_active = true;
        state.light_active = true;
        if (state.authenticated && state.online) {
          enqueueHardwareCommand('SET_ROD', { target: 'RETRACTED' });
          enqueueHardwareCommand('SET_FAN', { state: 'ON' });
          enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'ON' });
        }
      }
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'block';
      text('ad-rain-banner-text', isAuto
        ? '⛈️ [DEMO] Phát hiện trời mưa (' + values[2] + '%)! Đã tự động thu sào vào mái hiên và bật quạt sấy.'
        : '⚠️ [DEMO] Phát hiện trời mưa (' + values[2] + '%)! Đang ở chế độ Thủ công — vui lòng chủ động thu sào.');
      window.adShowToast(isAuto
        ? '⛈️ Phát hiện trời mưa! Đã tự thu sào và đang gửi Email cảnh báo...'
        : '⚠️ Trời đang mưa nhưng sào ở chế độ Thủ công! Đang gửi cảnh báo...', 'error');

      try {
        fetch('/api/alert/demo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            device_id: state.deviceId || 'esp32_01',
            event_code: isAuto ? 'AUTO_RAIN_RETRACT' : 'MANUAL_RAIN_WARNING',
            message_vi: isAuto
              ? 'Phát hiện trời mưa lớn (Demo Web)! Đã tự động thu sào vào mái hiên và bật quạt sấy đối lưu.'
              : 'Cảnh báo trời mưa khi đang ở chế độ Thủ công (Demo Web)! Vui lòng chủ động thu sào.',
            rain_pct: values[2],
            temp: values[0],
            hum: values[1]
          })
        }).then(r => r.json()).then(res => {
          if (res.ok) window.adShowToast('✉️ Đã gửi Email cảnh báo mưa về Gmail của bạn!', 'success');
        }).catch(() => {});
      } catch (_) {}
    } else if (type === 'HUMIDITY') {
      simDark = false;
      state.is_dark = false;
      state.light_percent = 42;
      if (el('ad-sim-daynight-label')) text('ad-sim-daynight-label', 'Trời tối');
      if (el('ad-sim-daynight-icon')) text('ad-sim-daynight-icon', 'dark_mode');
      const isAuto = state.control_mode === 'AUTO';
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
      if (isAuto) {
        state.rack_state = 0;
        state.light_active = true;
        if (state.authenticated && state.online) {
          enqueueHardwareCommand('SET_ROD', { target: 'RETRACTED' });
          enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'ON' });
        }
      }
      window.adShowToast(state.fan_active
        ? '🌫️ Độ ẩm cao kéo dài (88%)! Quạt sấy đối lưu đang hoạt động.'
        : isAuto
          ? '🌫️ Độ ẩm cao (88%)! Đã tự động thu sào và gửi Email cảnh báo...'
          : '🌫️ Độ ẩm cao kéo dài (88%)! Đang gửi Email cảnh báo...', 'info');

      try {
        fetch('/api/alert/demo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            device_id: state.deviceId || 'esp32_01',
            event_code: 'HIGH_HUMIDITY_PROLONGED',
            message_vi: state.fan_active
              ? 'Độ ẩm môi trường cao kéo dài (88%)! Quạt sấy đối lưu hiện đang bật để bảo vệ đồ phơi.'
              : 'Độ ẩm môi trường cao kéo dài (88%)! Khuyến nghị kiểm tra đồ phơi và cân nhắc bật quạt sấy.',
            rain_pct: 0,
            temp: values[0],
            hum: values[1]
          })
        }).then(r => r.json()).then(res => {
          if (res.ok && !state.fan_active) window.adShowToast('✉️ Đã gửi Email cảnh báo độ ẩm cao về Gmail của bạn!', 'success');
        }).catch(() => {});
      } catch (_) {}

      // Nếu quạt đang bật mà chế độ là độ ẩm kéo dài thì không cần hiện thông báo hỏi bật quạt
      if (!state.fan_active && el('ad-humidity-dialog')) {
        el('ad-humidity-dialog').style.display = 'flex';
      } else if (state.fan_active && el('ad-humidity-dialog')) {
        el('ad-humidity-dialog').style.display = 'none';
      }
    } else if (type === 'SUNNY') {
      simDark = false;
      state.is_dark = false;
      state.light_percent = 95;
      if (el('ad-sim-daynight-label')) text('ad-sim-daynight-label', 'Trời tối');
      if (el('ad-sim-daynight-icon')) text('ad-sim-daynight-icon', 'dark_mode');
      const isAuto = state.control_mode === 'AUTO';
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
      if (isAuto) {
        state.rack_state = 1;
        state.fan_active = false;
        state.light_active = false;
        if (state.authenticated && state.online) {
          enqueueHardwareCommand('SET_FAN', { state: 'OFF' });
          enqueueHardwareCommand('SET_ROD', { target: 'EXTENDED' });
          enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'OFF' });
        }
      }
      window.adShowToast(isAuto
        ? '☀️ Trời nắng ráo! Tự động tắt quạt và mở sào đón nắng.'
        : '☀️ Trời nắng ráo! Đang ở chế độ Thủ công — giữ nguyên vị trí sào.', 'success');
    }

    const currentDevice = state.deviceId || 'esp32_01';
    send('aerodry/g21/sim/' + currentDevice + '/telemetry', {
      device_id: currentDevice,
      temp: values[0],
      hum: values[1],
      rain_pct: values[2],
      light_percent: state.light_percent,
      is_dark: state.is_dark,
      weather_type: values[3],
      rack_state: state.rack_state ?? 1,
      drying_sec: state.drying_seconds || 0,
      mode: state.control_mode
    });
    render();
  };

  window.adSimulateDayNight = () => {
    if (!state.simulation) {
      state.simulation = true;
      send('simulation_mode', true);
    }
    simDark = !simDark;
    state.is_dark = simDark;
    state.light_percent = simDark ? 10 : 85;
    if (el('ad-sim-daynight-label')) text('ad-sim-daynight-label', simDark ? 'Trời sáng' : 'Trời tối');
    if (el('ad-sim-daynight-icon')) text('ad-sim-daynight-icon', simDark ? 'light_mode' : 'dark_mode');

    const isAuto = state.control_mode === 'AUTO';
    if (state.temperature == null) state.temperature = simDark ? 25.0 : 31.0;
    if (state.humidity == null) state.humidity = simDark ? 76 : 52;
    if (state.rain_percent == null) state.rain_percent = 0;

    if (simDark) {
      state.weather_type = 'BAN_DEM';
      if (isAuto) {
        state.light_active = true;
        state.rack_state = 0;
        if (state.authenticated && state.online) {
          enqueueHardwareCommand('SET_ROD', { target: 'RETRACTED' });
          enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'ON' });
        }
      }
      window.adShowToast(
        '🌙 [DEMO] Trời tối (10% sáng)!'
        + (isAuto ? ' Tự động BẬT đèn & thu sào.' : ' Đang ở chế độ Thủ công — giữ nguyên đèn và sào.'),
        'info'
      );
    } else {
      const isDry = (state.rain_percent || 0) < 15 && (state.humidity || 0) < 58;
      state.weather_type = isDry ? 'NANG_RAO' : (state.weather_type === 'BAN_DEM' ? 'NANG_RAO' : state.weather_type);
      if (isAuto) {
        state.light_active = false;
        if (state.authenticated && state.online) {
          enqueueHardwareCommand('SET_LIGHT', { mode: 'MANUAL', state: 'OFF' });
        }
        if (isDry) {
          state.fan_active = false;
          state.rack_state = 1;
          if (state.authenticated && state.online) {
            enqueueHardwareCommand('SET_FAN', { state: 'OFF' });
            enqueueHardwareCommand('SET_ROD', { target: 'EXTENDED' });
          }
        }
      }
      window.adShowToast(
        '☀️ [DEMO] Trời sáng (85% sáng)!'
        + (isAuto ? (' Tự động TẮT đèn' + (isDry ? ' & mở sào.' : '.')) : ' Đang ở chế độ Thủ công — giữ nguyên đèn và sào.'),
        'success'
      );
    }

    const currentDevice = state.deviceId || 'esp32_01';
    send('aerodry/g21/sim/' + currentDevice + '/telemetry', {
      device_id: currentDevice,
      temp: state.temperature,
      hum: state.humidity,
      rain_pct: state.rain_percent,
      light_percent: state.light_percent,
      is_dark: state.is_dark,
      weather_type: state.weather_type,
      rack_state: state.rack_state ?? 0,
      drying_sec: state.drying_seconds || 0,
      mode: state.control_mode
    });
    render();
  };

  function triggerCsvDownload(csvText, filename) {
    if (typeof document.createElement !== 'function') return;
    const bom = '\uFEFF';
    const encodedUri = 'data:text/csv;charset=utf-8,' + encodeURIComponent(bom + csvText);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  window.adExportCSV = () => {
    const hist = firestoreHistoryData;
    const sessions = (hist && Array.isArray(hist.session_logs)) ? hist.session_logs : [];
    const points = (hist && hist.chart_24h && Array.isArray(hist.chart_24h.points))
      ? hist.chart_24h.points.filter(p => !p.is_gap_marker)
      : [];

    if (sessions.length === 0 && points.length === 0) {
      window.adShowToast('Chưa có dữ liệu lịch sử 24 giờ trong Firestore để xuất CSV.', 'info');
      return;
    }

    try {
      let csv = '';
      if (sessions.length > 0) {
        csv += 'Loại,Mã mẻ,Phiên,Bắt đầu,Kết thúc,Thời lượng (giây),Thời lượng (HH:MM:SS),Nguyên nhân\n';
        for (const s of sessions) {
          csv += [
            'SESSION',
            s.batch_id || '',
            s.session_id ?? '',
            s.start_time_iso || s.start_time || '',
            s.end_time_iso || s.end_time || '',
            s.duration_sec ?? 0,
            s.duration_hms || formatHms(s.duration_sec || 0),
            '"' + String(s.retract_reason_vi || s.retract_reason || '').replace(/"/g, '""') + '"'
          ].join(',') + '\n';
        }
      }
      if (points.length > 0) {
        if (csv) csv += '\n';
        csv += 'Loại,Thời gian (ISO),Nhiệt độ (°C),Độ ẩm (%),Mức ướt đầu dò (%),Trạng thái sào\n';
        for (const p of points) {
          csv += [
            'SAMPLE',
            p.iso_time || (p.timestamp_ms ? new Date(p.timestamp_ms).toISOString() : ''),
            p.temperature_c ?? '',
            p.humidity_pct ?? '',
            p.wet_percent ?? '',
            p.rod_state || ''
          ].join(',') + '\n';
        }
      }
      triggerCsvDownload(csv, 'AeroDry_Firestore_24h_' + new Date().toISOString().slice(0, 10) + '.csv');
      window.adShowToast('Đã xuất dữ liệu lịch sử Firestore ra file CSV!', 'success');
    } catch (_) {
      window.adShowToast('Không thể xuất file CSV trên trình duyệt này.', 'error');
    }
  };

  function formatHms(seconds) {
    return [Math.floor(seconds/3600), Math.floor(seconds/60)%60, Math.floor(seconds)%60].map(n => String(n).padStart(2,'0')).join(':');
  }

  function formatShortTime(isoOrMs) {
    if (!isoOrMs) return '—';
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  function formatDateTimeVi(isoOrMs) {
    if (!isoOrMs) return '—';
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('vi-VN', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
  }

  function getChartColors() {
    const dark = Boolean(root && root.classList && root.classList.contains('dark-mode'));
    return {
      text: dark ? '#94a3b8' : '#475569',
      grid: dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)',
      tooltipBg: dark ? '#0f172a' : '#1e293b',
      tooltipBorder: dark ? '#334155' : '#0f172a',
    };
  }

  // =========================================================================
  // FIRESTORE 24H CHARTS (MAIN DASHBOARD)
  // =========================================================================
  let firestoreHistoryData = null;
  let dbTempHumChart = null;
  let dbSessionsChart = null;
  let firestoreRefreshTick = 0;

  function renderFirestoreCharts() {
    if (typeof Chart !== 'function' || !firestoreHistoryData) return;
    const colors = getChartColors();
    const points = (firestoreHistoryData.chart_24h && Array.isArray(firestoreHistoryData.chart_24h.points))
      ? firestoreHistoryData.chart_24h.points
      : [];
    const sessions = Array.isArray(firestoreHistoryData.session_logs) ? firestoreHistoryData.session_logs : [];

    // 1. Nhiệt độ & Độ ẩm 24h
    const thCanvas = el('ad-chart-db-temphum');
    const thEmpty = el('ad-chart-db-temphum-empty');
    if (thCanvas && typeof thCanvas.getContext === 'function') {
      const hasPoints = points.some(p => !p.is_gap_marker);
      if (thEmpty) thEmpty.style.display = hasPoints ? 'none' : 'flex';
      if (!hasPoints) {
        if (el('ad-chart-db-temphum-empty-text')) {
          text('ad-chart-db-temphum-empty-text', 'Chưa có dữ liệu 24h');
        }
        if (dbTempHumChart) { dbTempHumChart.destroy(); dbTempHumChart = null; }
      } else {
        const labels = points.map(p => formatShortTime(p.iso_time || p.timestamp_ms));
        const tempData = points.map(p => p.is_gap_marker ? null : (p.temperature_c ?? null));
        const humData = points.map(p => p.is_gap_marker ? null : (p.humidity_pct ?? null));
        if (dbTempHumChart) dbTempHumChart.destroy();
        dbTempHumChart = new Chart(thCanvas.getContext('2d'), {
          type: 'line',
          data: {
            labels,
            datasets: [
              {
                label: 'Nhiệt độ (°C)',
                data: tempData,
                yAxisID: 'yTemp',
                borderColor: '#f97316',
                backgroundColor: 'rgba(249, 115, 22, 0.12)',
                borderWidth: 2.2,
                pointRadius: points.length > 40 ? 0 : 2.5,
                pointHoverRadius: 5,
                tension: 0.3,
                spanGaps: false,
                fill: false
              },
              {
                label: 'Độ ẩm (%)',
                data: humData,
                yAxisID: 'yHum',
                borderColor: '#0284c7',
                backgroundColor: 'rgba(2, 132, 199, 0.12)',
                borderWidth: 2.2,
                pointRadius: points.length > 40 ? 0 : 2.5,
                pointHoverRadius: 5,
                tension: 0.3,
                spanGaps: false,
                fill: true
              }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 250 },
            interaction: { mode: 'index', intersect: false },
            plugins: {
              legend: { display: false },
              tooltip: { backgroundColor: colors.tooltipBg, borderColor: colors.tooltipBorder, borderWidth: 1 }
            },
            scales: {
              x: { ticks: { color: colors.text, maxTicksLimit: 10, font: { size: 11 } }, grid: { color: colors.grid } },
              yTemp: {
                type: 'linear', position: 'left', min: 15, max: 50,
                ticks: { stepSize: 5, color: '#f97316', font: { size: 11 }, callback: v => v + '°C' },
                grid: { color: colors.grid }
              },
              yHum: {
                type: 'linear', position: 'right', min: 0, max: 100,
                ticks: { stepSize: 10, color: '#0284c7', font: { size: 11 }, callback: v => v + '%' },
                grid: { drawOnChartArea: false }
              }
            }
          }
        });
      }
    }

    // 2. Thời lượng các đợt phơi (Phút)
    const sesCanvas = el('ad-chart-db-sessions');
    const sesEmpty = el('ad-chart-db-sessions-empty');
    if (sesCanvas && typeof sesCanvas.getContext === 'function') {
      const recent = sessions.slice(0, 7).reverse();
      if (sesEmpty) sesEmpty.style.display = recent.length > 0 ? 'none' : 'flex';
      if (recent.length === 0) {
        if (el('ad-chart-db-sessions-empty-text')) {
          text('ad-chart-db-sessions-empty-text', 'Chưa có phiên phơi');
        }
        if (dbSessionsChart) { dbSessionsChart.destroy(); dbSessionsChart = null; }
      } else {
        const formatBatchNum = (bid) => {
          if (typeof bid !== 'string') return null;
          const m = bid.match(/_(\d+)$/);
          return m ? Number(m[1]) : null;
        };
        const formatClockHm = (ms) => {
          if (!ms) return '';
          const d = new Date(ms);
          return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
        };
        const labels = recent.map((s, idx) => {
          const bNum = formatBatchNum(s.batch_id);
          const sNum = s.session_id || (idx + 1);
          const base = bNum != null ? `Mẻ ${bNum}·P${sNum}` : `Phiên ${sNum}`;
          const hm = formatClockHm(s.start_time_ms || s.end_time_ms);
          return hm ? `${base} (${hm})` : base;
        });
        const mins = recent.map(s => Math.round((Number(s.duration_sec || 0) / 60) * 100) / 100);
        if (dbSessionsChart) dbSessionsChart.destroy();
        dbSessionsChart = new Chart(sesCanvas.getContext('2d'), {
          type: 'bar',
          data: {
            labels,
            datasets: [{
              label: 'Thời lượng (phút)',
              data: mins,
              backgroundColor: 'rgba(2, 132, 199, 0.72)',
              borderColor: '#0284c7',
              borderWidth: 1,
              borderRadius: 6,
              maxBarThickness: 34
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 250 },
            plugins: {
              legend: { display: false },
              tooltip: {
                backgroundColor: colors.tooltipBg,
                callbacks: {
                  title: (items) => {
                    const idx = items && items[0] ? items[0].dataIndex : -1;
                    const s = recent[idx];
                    if (!s) return '';
                    const bNum = formatBatchNum(s.batch_id);
                    const sNum = s.session_id || (idx + 1);
                    const startHm = formatClockHm(s.start_time_ms);
                    const endHm = formatClockHm(s.end_time_ms);
                    const timeRange = startHm && endHm ? ` (${startHm} → ${endHm})` : (startHm ? ` (${startHm})` : '');
                    return (bNum != null ? `Mẻ #${bNum} — Phiên phơi #${sNum}` : `Phiên phơi #${sNum}`) + timeRange;
                  },
                  label: (ctx) => {
                    const s = recent[ctx.dataIndex];
                    const sec = Number(s?.duration_sec || 0);
                    const hms = s?.duration_hms || formatHms(sec);
                    return `Thời lượng: ${hms} (${ctx.parsed.y} phút)`;
                  },
                  afterLabel: (ctx) => {
                    const s = recent[ctx.dataIndex];
                    if (!s) return '';
                    const lines = [];
                    const reason = s.retract_reason_vi || s.retract_reason || '';
                    if (reason) lines.push('Lý do: ' + reason);
                    if (s.batch_id) lines.push('Mã mẻ: ' + s.batch_id);
                    return lines;
                  }
                }
              }
            },
            scales: {
              x: { ticks: { color: colors.text, font: { size: 10 }, minRotation: 30, maxRotation: 40, autoSkip: false }, grid: { display: false } },
              y: { beginAtZero: true, ticks: { maxTicksLimit: 8, color: colors.text, font: { size: 11 }, callback: v => v + 'p' }, grid: { color: colors.grid } }
            }
          }
        });
      }
    }
  }

  window.adLoadFirestoreHistory = async function(showToastOnSuccess = false) {
    if (typeof fetch !== 'function') return;
    const deviceId = state.deviceId || 'esp32_01';
    try {
      const res = await fetch('/api/history/24h?device_id=' + encodeURIComponent(deviceId) + '&hours=24');
      const data = await res.json();
      if (!data || !data.ok) return;
      firestoreHistoryData = data;

      const sampleCount = (data.chart_24h && data.chart_24h.sample_count) || 0;
      text('ad-hist-source-badge', `${sampleCount} mẫu`);

      const totalSec = data.drying_summary?.total_drying_sec_in_24h
        ?? (Array.isArray(data.session_logs) ? data.session_logs.reduce((a, s) => a + Number(s.duration_sec || 0), 0) : 0);
      text('ad-hist-total-drying', '24h: ' + (data.drying_summary?.formatted_total_in_24h || formatHms(totalSec)));

      const gaps = (data.chart_24h && data.chart_24h.detected_gaps) || [];
      const gapNote = el('ad-hist-gap-note');
      if (gapNote) {
        if (gaps.length > 0) {
          gapNote.style.display = 'block';
          gapNote.textContent = `${gaps.length} khoảng mất kết nối`;
        } else {
          gapNote.style.display = 'none';
        }
      }

      renderFirestoreCharts();
      if (showToastOnSuccess) {
        window.adShowToast('Đã cập nhật biểu đồ 24h!', 'success');
      }
    } catch (_) {
      text('ad-hist-source-badge', 'Offline');
    }
  };

  // =========================================================================
  // THINGSPEAK CLOUD ANALYTICS (15S POLLING VIA NODE-RED)
  // =========================================================================
  let thingspeakData = null;
  let thingspeakChartMode = 'chartjs';
  let tsCountdownSec = 15;
  let tsLoading = false;
  let tsTempHumChart = null;
  let tsRainChart = null;
  let tsLightChart = null;

  function formatTsValue(val, unit) {
    if (val === null || val === undefined) return '—';
    return Number(val).toFixed(unit === '°C' ? 1 : (Number.isInteger(Number(val)) ? 0 : 1)) + (unit ? ' ' + unit : '');
  }

  function renderThingSpeakCharts() {
    if (typeof Chart !== 'function' || !thingspeakData) return;
    const feeds = Array.isArray(thingspeakData.feeds) ? thingspeakData.feeds : [];
    const hasFeeds = feeds.length > 0;
    for (const emptyId of ['ad-ts-chart-temphum-empty', 'ad-ts-chart-rain-empty', 'ad-ts-chart-light-empty']) {
      if (el(emptyId)) el(emptyId).style.display = hasFeeds ? 'none' : 'flex';
    }
    if (!hasFeeds) {
      if (tsTempHumChart) { tsTempHumChart.destroy(); tsTempHumChart = null; }
      if (tsRainChart) { tsRainChart.destroy(); tsRainChart = null; }
      if (tsLightChart) { tsLightChart.destroy(); tsLightChart = null; }
      return;
    }
    const fields = (thingspeakData.channel && Array.isArray(thingspeakData.channel.fields)) ? thingspeakData.channel.fields : [];
    const fieldLabel = (idx, fallback) => (fields[idx] && fields[idx].name) ? fields[idx].name : fallback;
    const colors = getChartColors();

    const labels = feeds.map(f => formatShortTime(f.created_at || f.timestamp_ms));
    const commonTooltip = {
      backgroundColor: colors.tooltipBg,
      borderColor: colors.tooltipBorder,
      borderWidth: 1,
      callbacks: {
        title: (items) => {
          if (!items || !items.length) return '';
          const f = feeds[items[0].dataIndex];
          return f ? `Entry #${f.entry_id} · ${formatDateTimeVi(f.created_at)}` : '';
        }
      }
    };

    // 1. Field 1 (Nhiệt độ) & Field 2 (Độ ẩm)
    const c1 = el('ad-ts-chart-temphum');
    if (c1 && typeof c1.getContext === 'function') {
      if (tsTempHumChart) tsTempHumChart.destroy();
      tsTempHumChart = new Chart(c1.getContext('2d'), {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: fieldLabel(0, 'Nhiệt độ (°C)'),
              data: feeds.map(f => f.field1),
              yAxisID: 'yTemp',
              borderColor: '#f97316',
              backgroundColor: 'rgba(249, 115, 22, 0.14)',
              borderWidth: 2.4,
              pointRadius: feeds.length > 50 ? 1.5 : 3,
              pointHoverRadius: 5,
              tension: 0.28,
              spanGaps: false
            },
            {
              label: fieldLabel(1, 'Độ ẩm (%)'),
              data: feeds.map(f => f.field2),
              yAxisID: 'yHum',
              borderColor: '#0284c7',
              backgroundColor: 'rgba(2, 132, 199, 0.12)',
              borderWidth: 2.4,
              pointRadius: feeds.length > 50 ? 1.5 : 3,
              pointHoverRadius: 5,
              tension: 0.28,
              spanGaps: false,
              fill: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 250 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: colors.text, font: { size: 11.5, weight: '600' } } },
            tooltip: commonTooltip
          },
          scales: {
            x: { ticks: { color: colors.text, maxTicksLimit: 12, font: { size: 11 } }, grid: { color: colors.grid } },
            yTemp: {
              type: 'linear', position: 'left', min: 15, max: 50,
              ticks: { stepSize: 5, color: '#f97316', font: { size: 11 }, callback: v => v + '°C' },
              grid: { color: colors.grid }
            },
            yHum: {
              type: 'linear', position: 'right', min: 0, max: 100,
              ticks: { stepSize: 10, color: '#0284c7', font: { size: 11 }, callback: v => v + '%' },
              grid: { drawOnChartArea: false }
            }
          }
        }
      });
    }

    // 2. Mức ướt đầu dò (%)
    const c2 = el('ad-ts-chart-rain');
    if (c2 && typeof c2.getContext === 'function') {
      if (tsRainChart) tsRainChart.destroy();
      tsRainChart = new Chart(c2.getContext('2d'), {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: fieldLabel(2, 'Mức ướt đầu dò (%)'),
              data: feeds.map(f => f.field3),
              borderColor: '#06b6d4',
              backgroundColor: 'rgba(6, 182, 212, 0.16)',
              borderWidth: 2.2,
              pointRadius: feeds.length > 50 ? 1.5 : 3,
              pointHoverRadius: 5,
              tension: 0.25,
              spanGaps: false,
              fill: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 250 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: colors.text, font: { size: 11.5, weight: '600' } } },
            tooltip: commonTooltip
          },
          scales: {
            x: { ticks: { color: colors.text, maxTicksLimit: 10, font: { size: 11 } }, grid: { color: colors.grid } },
            y: { min: 0, max: 100, ticks: { stepSize: 20, color: '#06b6d4', font: { size: 11 }, callback: v => v + '%' }, grid: { color: colors.grid } }
          }
        }
      });
    }

    // 3. Ánh sáng (%)
    const c3 = el('ad-ts-chart-light');
    if (c3 && typeof c3.getContext === 'function') {
      if (tsLightChart) tsLightChart.destroy();
      tsLightChart = new Chart(c3.getContext('2d'), {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: fieldLabel(3, 'Ánh sáng (%)'),
              data: feeds.map(f => f.field4),
              borderColor: '#f59e0b',
              backgroundColor: 'rgba(245, 158, 11, 0.14)',
              borderWidth: 2.2,
              pointRadius: feeds.length > 50 ? 1.5 : 3,
              pointHoverRadius: 5,
              tension: 0.25,
              spanGaps: false,
              fill: true
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 250 },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: colors.text, font: { size: 11.5, weight: '600' } } },
            tooltip: commonTooltip
          },
          scales: {
            x: { ticks: { color: colors.text, maxTicksLimit: 10, font: { size: 11 } }, grid: { color: colors.grid } },
            y: { min: 0, max: 100, ticks: { stepSize: 20, color: '#f59e0b', font: { size: 11 }, callback: v => v + '%' }, grid: { color: colors.grid } }
          }
        }
      });
    }
  }

  function renderThingSpeakIframes() {
    const grid = el('ad-ts-iframe-grid');
    if (!grid || !thingspeakData || !Array.isArray(thingspeakData.chart_urls)) return;
    let html = '';
    for (const item of thingspeakData.chart_urls) {
      if (item.index === 5 || item.field === 'field5') continue;
      html += `
        <div class="ad-well" style="display: flex; flex-direction: column; gap: 8px; padding: 12px;">
          <div style="display: flex; align-items: center; justify-content: space-between;">
            <span style="font-size: 13px; font-weight: 700;">${item.title}</span>
          </div>
          <iframe src="${item.iframe_url}" style="width: 100%; height: 260px; border: 1px solid var(--border); border-radius: 10px; background: #ffffff;" loading="lazy"></iframe>
        </div>
      `;
    }
    grid.innerHTML = html;
  }

  window.adSetThingSpeakChartMode = function(mode) {
    thingspeakChartMode = mode === 'iframe' ? 'iframe' : 'chartjs';
    const isChartJs = thingspeakChartMode === 'chartjs';
    if (el('ad-ts-panel-chartjs')) el('ad-ts-panel-chartjs').style.display = isChartJs ? 'flex' : 'none';
    if (el('ad-ts-panel-iframe')) el('ad-ts-panel-iframe').style.display = isChartJs ? 'none' : 'block';

    const btnC = el('ad-ts-mode-chartjs');
    const btnI = el('ad-ts-mode-iframe');
    if (btnC && btnC.style) {
      btnC.style.borderColor = isChartJs ? 'var(--accent)' : 'var(--border)';
      btnC.style.backgroundColor = isChartJs ? 'var(--accent-soft)' : 'transparent';
      btnC.style.color = isChartJs ? 'var(--accent)' : 'var(--text-secondary)';
      btnC.style.fontWeight = isChartJs ? '700' : '600';
    }
    if (btnI && btnI.style) {
      btnI.style.borderColor = !isChartJs ? 'var(--accent)' : 'var(--border)';
      btnI.style.backgroundColor = !isChartJs ? 'var(--accent-soft)' : 'transparent';
      btnI.style.color = !isChartJs ? 'var(--accent)' : 'var(--text-secondary)';
      btnI.style.fontWeight = !isChartJs ? '700' : '600';
    }
    if (!isChartJs) {
      renderThingSpeakIframes();
    } else {
      renderThingSpeakCharts();
    }
  };

  window.adRenderThingSpeakTable = function() {
    const tbody = el('ad-ts-table-body');
    if (!tbody) return;
    const allFeeds = (thingspeakData && Array.isArray(thingspeakData.feeds)) ? [...thingspeakData.feeds].reverse() : [];
    const q = (el('ad-ts-table-search')?.value || '').trim().toLowerCase();

    const filtered = q
      ? allFeeds.filter(f => {
          const entryMatch = String(f.entry_id || '').includes(q);
          const timeMatch = formatDateTimeVi(f.created_at).toLowerCase().includes(q) || String(f.created_at || '').toLowerCase().includes(q);
          const statusMatch = String(f.status || '').toLowerCase().includes(q);
          return entryMatch || timeMatch || statusMatch;
        })
      : allFeeds;

    text('ad-ts-table-count', `${filtered.length} dòng`);

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" style="padding: 28px; text-align: center; color: var(--text-muted);">Chưa có bản ghi</td></tr>';
      return;
    }

    let rows = '';
    for (const f of filtered) {
      rows += `
        <tr style="border-bottom: 1px solid var(--border);">
          <td class="mono" style="padding: 9px 12px; font-weight: 700; color: var(--accent) !important;">#${f.entry_id}</td>
          <td class="mono" style="padding: 9px 12px; color: var(--text-secondary); white-space: nowrap;">${formatDateTimeVi(f.created_at)}</td>
          <td class="mono" style="padding: 9px 12px; font-weight: 600;">${formatTsValue(f.field1, '°C')}</td>
          <td class="mono" style="padding: 9px 12px; font-weight: 600;">${formatTsValue(f.field2, '%')}</td>
          <td class="mono" style="padding: 9px 12px; font-weight: 600;">${formatTsValue(f.field3, '%')}</td>
          <td class="mono" style="padding: 9px 12px; font-weight: 600;">${formatTsValue(f.field4, '%')}</td>
          <td class="mono" style="padding: 9px 12px; font-weight: 600;">${formatTsValue(f.field5, 'phút')}</td>
          <td style="padding: 9px 12px; color: var(--text-muted); font-size: 12px;">${f.status || '—'}</td>
        </tr>
      `;
    }
    tbody.innerHTML = rows;
  };

  window.adRefreshThingSpeak = async function(manual = false) {
    if (typeof fetch !== 'function' || tsLoading) return;
    tsLoading = true;
    tsCountdownSec = 15;
    text('ad-ts-countdown', '15s');

    const results = Number(el('ad-ts-results')?.value || 60);
    try {
      const res = await fetch('/api/thingspeak/feeds?results=' + encodeURIComponent(results));
      const data = await res.json();
      thingspeakData = data;

      if (!data || !data.ok) {
        text('ad-ts-status-badge', 'Mất kết nối');
        if (manual) window.adShowToast(data?.message || 'Không thể tải dữ liệu từ ThingSpeak.', 'error');
        return;
      }

      const ch = data.channel || {};
      const latest = data.latest || null;

      text('ad-ts-status-badge', 'Live · 15s');
      text('ad-ts-channel-id', '#' + (ch.id ?? '—'));
      text('ad-ts-channel-name', ch.name || 'ThingSpeak');
      text('ad-ts-last-entry', String(ch.last_entry_id ?? 0));
      text('ad-ts-feed-count', `${data.feed_count || 0} mẫu`);
      text('ad-ts-latest-time', latest ? formatDateTimeVi(latest.created_at) : '—');
      text('ad-ts-latest-status', latest ? (latest.status || `#${latest.entry_id}`) : 'Chưa có bản ghi');

      const openLink = el('ad-ts-open-channel');
      if (openLink && data.channel_url) openLink.href = data.channel_url;

      if (el('ad-ts-empty-banner')) {
        el('ad-ts-empty-banner').style.display = (data.feed_count || 0) === 0 ? 'block' : 'none';
      }

      if (thingspeakChartMode === 'iframe') {
        renderThingSpeakIframes();
      } else {
        renderThingSpeakCharts();
      }
      window.adRenderThingSpeakTable();

      if (manual) {
        window.adShowToast(`Đã đồng bộ ${data.feed_count || 0} bản ghi từ ThingSpeak Channel #${ch.id}!`, 'success');
      }
    } catch (_) {
      text('ad-ts-status-badge', 'Mất kết nối Node-RED');
      if (manual) window.adShowToast('Lỗi kết nối tới API /api/thingspeak/feeds trên Node-RED.', 'error');
    } finally {
      tsLoading = false;
    }
  };

  window.adExportThingSpeakCSV = function() {
    const feeds = (thingspeakData && Array.isArray(thingspeakData.feeds)) ? thingspeakData.feeds : [];
    if (feeds.length === 0) {
      window.adShowToast('Channel ThingSpeak chưa có bản ghi nào để xuất CSV.', 'info');
      return;
    }
    try {
      const ch = thingspeakData.channel || {};
      const fields = Array.isArray(ch.fields) ? ch.fields : [];
      const header = [
        'entry_id',
        'created_at',
        fields[0]?.name || 'field1',
        fields[1]?.name || 'field2',
        fields[2]?.name || 'field3',
        fields[3]?.name || 'field4',
        fields[4]?.name || 'field5',
        'status'
      ].join(',');
      let csv = header + '\n';
      for (const f of feeds) {
        csv += [
          f.entry_id ?? '',
          f.created_at || '',
          f.field1 ?? '',
          f.field2 ?? '',
          f.field3 ?? '',
          f.field4 ?? '',
          f.field5 ?? '',
          '"' + String(f.status || '').replace(/"/g, '""') + '"'
        ].join(',') + '\n';
      }
      triggerCsvDownload(csv, `AeroDry_ThingSpeak_${ch.id || 'channel'}_${new Date().toISOString().slice(0, 10)}.csv`);
      window.adShowToast('Đã xuất dữ liệu Database ThingSpeak ra file CSV!', 'success');
    } catch (_) {
      window.adShowToast('Không thể xuất CSV ThingSpeak.', 'error');
    }
  };

  
  // =========================================================================
  // PUSHSAFER GUEST DEVICE QR MODAL (PER-DEVICE GROUP REGISTRATION)
  // =========================================================================
  let currentPushSaferQrData = null;
  let currentPushSaferQrPayload = '';

  window.adClosePushSaferQrDialog = function() {
    if (el('ad-pushsafer-qr-dialog')) el('ad-pushsafer-qr-dialog').style.display = 'none';
  };

  window.adCopyPushSaferLink = function() {
    if (!currentPushSaferQrPayload) {
      window.adShowToast('Chưa có mã đăng ký PushSafer cho thiết bị này.', 'warning');
      return;
    }
    try {
      if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(currentPushSaferQrPayload).then(() => {
          window.adShowToast('Đã sao chép mã đăng ký PushSafer Guest!', 'success');
        }).catch(() => {
          window.adShowToast('Mã: ' + currentPushSaferQrPayload, 'info');
        });
      } else {
        window.adShowToast('Mã: ' + currentPushSaferQrPayload, 'info');
      }
    } catch (_) {
      window.adShowToast('Không thể sao chép tự động.', 'error');
    }
  };

  window.adUpdatePushSaferQr = function() {
    const data = currentPushSaferQrData;
    const box = el('ad-ps-qr-box');
    if (!data || !data.configured || !data.guest_id || !data.pushsafer_group_id) return;

    const rawName = (el('ad-ps-qr-name-input')?.value || '').replace(/\|/g, '').trim();
    const guestName = rawName || data.guest_name || ('AeroDry_' + (data.device_id || 'esp32_01'));
    const payload = `${data.guest_id}|${guestName}|${data.pushsafer_group_id}`;
    currentPushSaferQrPayload = payload;

    const openLink = el('ad-ps-qr-open-link');
    if (openLink) openLink.href = 'pushsafer://guest+' + payload;

    if (box) {
      if (typeof window.qrcode === 'function') {
        const qr = window.qrcode(0, 'M');
        qr.addData(payload);
        qr.make();
        box.innerHTML = qr.createSvgTag({ scalable: true, margin: 2 });
        const svgEl = box.querySelector('svg');
        if (svgEl) {
          svgEl.style.width = '100%';
          svgEl.style.height = '100%';
          svgEl.style.display = 'block';
        }
      } else {
        box.innerHTML = '<div style="text-align: center; font-size: 12px; color: #334155; word-break: break-all;">Thư viện QR chưa tải xong. Dùng nút <strong>Sao chép mã Guest</strong> bên dưới.</div>';
      }
    }
  };

  window.adOpenPushSaferQrDialog = async function() {
    if (!state.authenticated || state.role === 'admin') return;
    const dialog = el('ad-pushsafer-qr-dialog');
    if (dialog) dialog.style.display = 'flex';

    const devId = state.deviceId || 'esp32_01';
    text('ad-ps-qr-device', devId);
    text('ad-ps-qr-group', 'Đang tải...');
    text('ad-ps-qr-status', 'Đang lấy cấu hình PushSafer cho thiết bị ' + devId + '...');
    currentPushSaferQrData = null;
    currentPushSaferQrPayload = '';
    const box = el('ad-ps-qr-box');
    if (box) box.innerHTML = '<span style="font-size: 13px; color: #64748b; text-align: center;">Đang tạo mã QR...</span>';
    if (el('ad-ps-qr-actions')) el('ad-ps-qr-actions').style.display = 'none';

    if (typeof fetch !== 'function') return;
    try {
      const res = await fetch('/api/pushsafer/qr?device_id=' + encodeURIComponent(devId));
      const data = await res.json();
      text('ad-ps-qr-group', data.pushsafer_group_id || 'Chưa gán');

      if (!data.ok || !data.configured || !data.qr_payload) {
        text('ad-ps-qr-status', data.message || 'Thiết bị chưa được cấu hình mã PushSafer Guest ID / Group ID.');
        if (box) {
          box.innerHTML = '<div style="text-align: center; padding: 12px; color: #ef4444; font-size: 12.5px; line-height: 1.5;"><strong>Chưa sẵn sàng QR</strong><br>Kiểm tra PUSHSAFER_GUEST_ID trong .env và Group ID của thiết bị.</div>';
        }
        return;
      }

      currentPushSaferQrData = data;
      const nameInput = el('ad-ps-qr-name-input');
      if (nameInput && !nameInput.value) {
        nameInput.placeholder = 'Mặc định: ' + (data.guest_name || ('AeroDry_' + devId));
      }
      text('ad-ps-qr-status', data.message || 'Mở app PushSafer → quét mã QR trên màn hình đăng nhập.');
      if (el('ad-ps-qr-actions')) el('ad-ps-qr-actions').style.display = 'flex';
      window.adUpdatePushSaferQr();
    } catch (_) {
      text('ad-ps-qr-status', 'Không thể kết nối tới API /api/pushsafer/qr trên Node-RED.');
      if (box) box.innerHTML = '<span style="font-size: 12.5px; color: #ef4444;">Lỗi tải mã QR</span>';
    }
  };

  // =========================================================================
  // ADMIN PORTAL & PROVISIONING FUNCTIONS
  // =========================================================================
  let adminOverviewData = { users: [], devices: [] };
  let currentProvDevices = [];

  window.adSwitchView = function(viewName) {
    if (state.role === 'admin') {
      state.activeView = 'admin';
      render();
      window.adRefreshAdminOverview();
      return;
    }
    const target = viewName === 'thingspeak' ? 'thingspeak' : 'dashboard';
    state.activeView = target;
    render();

    if (target === 'thingspeak') {
      tsCountdownSec = 15;
      text('ad-ts-countdown', '15s');
      window.adRefreshThingSpeak(false);
    } else if (target === 'dashboard') {
      window.adLoadFirestoreHistory(false);
    }
  };

  window.adRefreshAdminOverview = async function() {
    const tbody = el('ad-admin-table-body');
    if (tbody) tbody.innerHTML = '<tr><td colspan="6" style="padding: 24px; text-align: center; color: var(--text-muted);">Đang tải dữ liệu từ Cloud...</td></tr>';

    try {
      const res = await fetch('/api/admin/overview');
      const data = await res.json();
      if (data.ok) {
        adminOverviewData = data;
        renderAdminOverview();
      } else {
        window.adShowToast(data.message || 'Không thể tải dữ liệu quản trị.', 'error');
      }
    } catch (err) {
      window.adShowToast('Lỗi kết nối máy chủ quản trị.', 'error');
    }
  };

  function renderAdminOverview() {
    const { users = [], devices = [] } = adminOverviewData;
    text('ad-admin-stat-devices', String(devices.length));
    text('ad-admin-stat-users', String(users.length));
    const onlineCount = devices.filter(d => (d.status || '').toUpperCase() === 'ONLINE').length;
    text('ad-admin-stat-online', String(onlineCount));

    window.adFilterAdminTable();
  }

  window.adFilterAdminTable = function() {
    const tbody = el('ad-admin-table-body');
    if (!tbody) return;
    const filter = (el('ad-admin-search-input')?.value || '').trim().toLowerCase();

    const { devices = [], users = [] } = adminOverviewData;
    const userMap = new Map();
    for (const u of users) {
      if (u.email) userMap.set(u.email.trim().toLowerCase(), u);
    }

    const filtered = devices.filter(d => {
      const idMatch = (d.device_id || '').toLowerCase().includes(filter);
      const emailMatch = (d.owner_email || '').toLowerCase().includes(filter);
      const nameMatch = (d.owner_name || '').toLowerCase().includes(filter);
      return idMatch || emailMatch || nameMatch;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="padding: 24px; text-align: center; color: var(--text-muted);">Không tìm thấy thiết bị hoặc người dùng phù hợp.</td></tr>';
      return;
    }

    let rowsHtml = '';
    for (const d of filtered) {
      const isOnline = (d.status || '').toUpperCase() === 'ONLINE';
      const statusBadge = isOnline
        ? '<span style="display: inline-flex; align-items: center; gap: 5px; color: #10b981; font-weight: 700; background: rgba(16,185,129,0.1); padding: 3px 8px; border-radius: 999px; font-size: 11px;"><span style="width: 6px; height: 6px; border-radius: 50%; background: #10b981;"></span>ONLINE</span>'
        : '<span style="display: inline-flex; align-items: center; gap: 5px; color: #94a3b8; font-weight: 600; background: rgba(148,163,184,0.1); padding: 3px 8px; border-radius: 999px; font-size: 11px;"><span style="width: 6px; height: 6px; border-radius: 50%; background: #94a3b8;"></span>OFFLINE</span>';

      const user = userMap.get((d.owner_email || '').trim().toLowerCase());
      const ownerName = d.owner_name || user?.fullName || 'Chưa gán';
      const ownerEmail = d.owner_email || '—';

      rowsHtml += `
        <tr style="border-bottom: 1px solid var(--border);">
          <td style="padding: 12px 16px; font-weight: 700; font-family: 'JetBrains Mono', monospace; color: var(--accent);">
            ${d.device_id}
          </td>
          <td style="padding: 12px 16px; color: var(--text-secondary);">
            ${d.model || 'SmartBreeze Pro V1'}
          </td>
          <td style="padding: 12px 16px;">
            ${statusBadge}
          </td>
          <td style="padding: 12px 16px; color: var(--text-primary); font-weight: 500;">
            ${ownerEmail}
          </td>
          <td style="padding: 12px 16px; color: var(--text-secondary);">
            ${ownerName}
          </td>
          <td style="padding: 12px 16px; text-align: right;">
            <button type="button" onclick="window.adEditCustomerInForm('${ownerEmail}', '${d.device_id}')" class="ad-btn-chip" style="padding: 5px 12px; font-size: 12px; border-color: var(--accent); color: var(--accent) !important;">
              <span class="material-symbols-outlined" style="font-size: 15px; color: var(--accent) !important;">edit</span>
              Cấp phát / Sửa
            </button>
          </td>
        </tr>
      `;
    }
    tbody.innerHTML = rowsHtml;
  };

  function renderProvDeviceBadges() {
    const container = el('ad-prov-device-badges');
    if (!container) return;
    if (currentProvDevices.length === 0) {
      container.innerHTML = '<span style="font-size: 12px; color: var(--text-muted); font-style: italic;">Chưa có thiết bị nào được gán. Hãy thêm mã thiết bị bên dưới.</span>';
      return;
    }
    let html = '';
    for (const dev of currentProvDevices) {
      html += `
        <span style="display: inline-flex; align-items: center; gap: 6px; background-color: var(--accent-soft); border: 1px solid var(--accent); color: var(--accent) !important; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; font-family: 'JetBrains Mono', monospace;">
          ${dev}
          <button type="button" onclick="window.adRemoveDeviceFromProvision('${dev}')" style="background: none; border: none; padding: 0; cursor: pointer; display: flex; align-items: center; color: var(--accent);" title="Gỡ thiết bị">
            <span class="material-symbols-outlined" style="font-size: 15px;">close</span>
          </button>
        </span>
      `;
    }
    container.innerHTML = html;
  }

  window.adAddDeviceToProvision = function() {
    const input = el('ad-prov-new-device');
    const val = (input?.value || '').trim();
    if (!val) {
      window.adShowToast('Vui lòng nhập mã thiết bị (ví dụ: esp32_03).', 'error');
      return;
    }
    if (currentProvDevices.includes(val)) {
      window.adShowToast('Thiết bị này đã có trong danh sách sở hữu.', 'info');
      return;
    }
    currentProvDevices.push(val);
    renderProvDeviceBadges();
    if (input) input.value = '';
  };

  window.adRemoveDeviceFromProvision = function(devId) {
    currentProvDevices = currentProvDevices.filter(d => d !== devId);
    renderProvDeviceBadges();
  };

  window.adGenerateAutoPass = function() {
    const num = Math.floor(100000 + Math.random() * 900000);
    const pass = `AeroDry@${num}!`;
    if (el('ad-prov-password')) el('ad-prov-password').value = pass;
    window.adShowToast('Đã sinh mật khẩu an toàn: ' + pass, 'info');
  };

  window.adToggleKeepPassword = function(keep) {
    if (el('ad-prov-pass-inputs')) {
      el('ad-prov-pass-inputs').style.display = keep ? 'none' : 'block';
    }
  };

  window.adLookupCustomerEmail = async function() {
    const emailInput = el('ad-prov-email');
    const email = (emailInput?.value || '').trim();
    if (!email || !email.includes('@')) return;

    const statusEl = el('ad-prov-lookup-status');
    const hintEl = el('ad-prov-lookup-hint');
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.textContent = 'Đang tra cứu...';
      statusEl.style.color = 'var(--text-muted)';
    }

    try {
      const res = await fetch('/api/admin/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      if (data.ok && data.exists && data.user) {
        const u = data.user;
        if (statusEl) {
          statusEl.textContent = 'Khách hàng cũ';
          statusEl.style.color = '#10b981';
        }
        if (hintEl) hintEl.textContent = 'Tài khoản đã có trong hệ thống. Đang hiển thị sào sở hữu và họ tên.';
        if (el('ad-prov-name')) el('ad-prov-name').value = u.fullName || '';
        if (el('ad-prov-pushsafer-id')) el('ad-prov-pushsafer-id').value = u.pushsafer_device_id || '';
        currentProvDevices = Array.isArray(u.assigned_devices) && u.assigned_devices.length ? [...u.assigned_devices] : (u.deviceId ? [u.deviceId] : []);
        renderProvDeviceBadges();

        if (el('ad-prov-keep-pass-row')) el('ad-prov-keep-pass-row').style.display = 'block';
        if (el('ad-prov-keep-pass-checkbox')) el('ad-prov-keep-pass-checkbox').checked = true;
        window.adToggleKeepPassword(true);
      } else {
        if (statusEl) {
          statusEl.textContent = 'Khách hàng mới';
          statusEl.style.color = 'var(--accent)';
        }
        if (hintEl) hintEl.textContent = 'Tài khoản mới. Vui lòng nhập họ tên, mật khẩu ban đầu và gán thiết bị.';
        if (el('ad-prov-keep-pass-row')) el('ad-prov-keep-pass-row').style.display = 'none';
        if (el('ad-prov-pushsafer-id')) el('ad-prov-pushsafer-id').value = '';
        window.adToggleKeepPassword(false);
        if (!el('ad-prov-password')?.value) window.adGenerateAutoPass();
      }
    } catch (err) {
      if (statusEl) statusEl.style.display = 'none';
    }
  };

  window.adEditCustomerInForm = function(email, defaultDevice) {
    if (el('ad-prov-email')) {
      el('ad-prov-email').value = email;
      window.adLookupCustomerEmail();
    }
    const sec = el('ad-provision-section');
    if (sec) sec.scrollIntoView({ behavior: 'smooth' });
  };

  window.adResetProvisionForm = function() {
    if (el('ad-form-provision')) el('ad-form-provision').reset();
    currentProvDevices = [];
    renderProvDeviceBadges();
    if (el('ad-prov-lookup-status')) el('ad-prov-lookup-status').style.display = 'none';
    if (el('ad-prov-keep-pass-row')) el('ad-prov-keep-pass-row').style.display = 'none';
    window.adToggleKeepPassword(false);
  };

  window.adSubmitProvision = async function(event) {
    if (event) event.preventDefault();
    const email = (el('ad-prov-email')?.value || '').trim();
    const fullName = (el('ad-prov-name')?.value || '').trim();
    const keepPass = el('ad-prov-keep-pass-checkbox')?.checked === true && el('ad-prov-keep-pass-row')?.style.display !== 'none';
    const password = (el('ad-prov-password')?.value || '').trim();
    const pushsaferDeviceId = (el('ad-prov-pushsafer-id')?.value || '').trim();
    const sendEmail = el('ad-prov-send-email')?.checked === true;

    if (!email || !email.includes('@')) {
      window.adShowToast('Vui lòng nhập email hợp lệ.', 'error');
      return;
    }
    if (!fullName) {
      window.adShowToast('Vui lòng nhập họ tên khách hàng.', 'error');
      return;
    }
    if (!keepPass && (!password || password.length < 8)) {
      window.adShowToast('Mật khẩu phải có độ dài tối thiểu 8 ký tự.', 'error');
      return;
    }
    if (currentProvDevices.length === 0) {
      window.adShowToast('Vui lòng gán ít nhất 1 thiết bị cho khách hàng.', 'error');
      return;
    }

    const btn = el('ad-btn-prov-submit');
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Đang đồng bộ Cloud...'; }

    try {
      const res = await fetch('/api/admin/provision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          fullName,
          role: 'customer',
          assigned_devices: currentProvDevices,
          pushsafer_device_id: pushsaferDeviceId || undefined,
          password: keepPass ? null : password,
          keepExistingPassword: keepPass,
          sendEmail
        })
      });
      const data = await res.json();
      if (data.ok) {
        window.adShowToast(data.message || 'Cấp phát thiết bị thành công!', 'success');
        window.adRefreshAdminOverview();
        window.adResetProvisionForm();
      } else {
        window.adShowToast(data.message || 'Lỗi cấp phát thiết bị.', 'error');
      }
    } catch (err) {
      window.adShowToast('Lỗi kết nối máy chủ cấp phát.', 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = origHtml; }
    }
  };
  
  function render() {
    const isAdmin = state.role === 'admin';
    const activeView = isAdmin ? 'admin' : (state.activeView || 'dashboard');
    el('view-login').style.display = state.authenticated ? 'none' : 'flex';
    el('view-dashboard').style.display = (state.authenticated && !isAdmin && activeView === 'dashboard') ? 'block' : 'none';
    if (el('view-thingspeak')) {
      el('view-thingspeak').style.display = (state.authenticated && !isAdmin && activeView === 'thingspeak') ? 'block' : 'none';
    }
    if (el('view-admin')) {
      el('view-admin').style.display = (state.authenticated && isAdmin) ? 'block' : 'none';
    }
    if (el('ad-header')) el('ad-header').style.display = state.authenticated ? 'block' : 'none';

    const navDash = el('ad-nav-dashboard');
    if (navDash && navDash.style) {
      navDash.style.display = isAdmin ? 'none' : 'inline-flex';
      navDash.style.backgroundColor = activeView === 'dashboard' ? 'var(--accent-soft)' : 'transparent';
      navDash.style.color = activeView === 'dashboard' ? 'var(--accent)' : 'var(--text-secondary)';
      navDash.style.borderColor = activeView === 'dashboard' ? 'var(--accent)' : 'var(--border)';
    }
    const navTs = el('ad-nav-thingspeak');
    if (navTs && navTs.style) {
      navTs.style.display = isAdmin ? 'none' : 'inline-flex';
      navTs.style.backgroundColor = activeView === 'thingspeak' ? 'var(--accent-soft)' : 'transparent';
      navTs.style.color = activeView === 'thingspeak' ? 'var(--accent)' : 'var(--text-secondary)';
      navTs.style.borderColor = activeView === 'thingspeak' ? 'var(--accent)' : 'var(--border)';
    }
    const navQr = el('ad-nav-pushsafer-qr');
    if (navQr && navQr.style) {
      navQr.style.display = isAdmin ? 'none' : 'inline-flex';
    }

    let displayEmail = state.email;
    if (!displayEmail) {
      try { displayEmail = localStorage.getItem('aerodry_user_email'); } catch (_) {}
    }
    if (displayEmail) text('ad-user-name', displayEmail);

    if (isAdmin) {
      if (el('ad-device-badge')) el('ad-device-badge').style.display = 'none';
      if (el('ad-admin-badge')) el('ad-admin-badge').style.display = 'inline-flex';
    } else {
      let displayDeviceId = state.deviceId;
      if (!displayDeviceId) {
        try { displayDeviceId = localStorage.getItem('aerodry_device_id'); } catch (_) {}
      }
      if (el('ad-device-badge')) {
        el('ad-device-badge').style.display = 'inline-flex';
        if (displayDeviceId) text('ad-device-badge', 'Thiết bị: ' + displayDeviceId);
      }
      if (el('ad-admin-badge')) el('ad-admin-badge').style.display = 'none';
    }
    text('ad-connection', state.simulation ? (state.online ? 'MÔ PHỎNG · LIVE' : 'MÔ PHỎNG') : state.online ? 'ONLINE' : 'OFFLINE');
    text('ad-last-seen', state.last_seen_ms ? new Date(state.last_seen_ms).toLocaleTimeString('vi-VN') : 'Offline');
    text('ad-rssi-val', state.rssi ?? '—'); text('ad-ip-val', state.ip || '—');
    text('ad-temp-val', state.temperature == null ? '—' : Number(state.temperature).toFixed(1)+'°C');
    text('ad-hum-val', state.humidity == null ? '—' : state.humidity+'%');
    text('ad-rain-val', state.rain_percent == null ? '—' : state.rain_percent+'% · '+(state.rain_percent<15 ? 'Khô' : state.rain_percent<50 ? 'Đang ướt' : 'Ướt nhiều'));
    if (el('ad-rain-bar')) el('ad-rain-bar').style.width = (state.rain_percent || 0)+'%';
    const lightBadge = el('ad-light-status-badge');
    if (lightBadge) {
      const pctText = state.light_percent != null ? ' · ' + state.light_percent + '%' : '';
      if (state.is_dark === true) {
        text('ad-light-status-badge', '🌙 Trời tối' + pctText);
        lightBadge.style.backgroundColor = 'rgba(99, 102, 241, 0.16)';
        lightBadge.style.color = '#6366f1';
        lightBadge.style.borderColor = '#6366f1';
        lightBadge.style.fontWeight = '700';
      } else if (state.is_dark === false || state.light_percent != null) {
        text('ad-light-status-badge', '☀️ Trời sáng' + pctText);
        lightBadge.style.backgroundColor = 'rgba(245, 158, 11, 0.15)';
        lightBadge.style.color = '#f59e0b';
        lightBadge.style.borderColor = '#f59e0b';
        lightBadge.style.fontWeight = '700';
      } else {
        text('ad-light-status-badge', 'Chưa có dữ liệu');
        lightBadge.style.backgroundColor = 'var(--bg-well)';
        lightBadge.style.color = 'var(--text-muted)';
        lightBadge.style.borderColor = 'var(--border)';
      }
    }
    for (const [id, value, max, length] of [['ad-rssi-arc',state.rssi == null ? null : state.rssi+100,70,251.3],['ad-temp-arc',state.temperature,50,188.5],['ad-hum-arc',state.humidity,100,188.5]]) {
      if (el(id)) el(id).setAttribute('stroke-dashoffset', length * (1 - Math.max(0, Math.min(1, (value || 0)/max))));
    }
    text('ad-weather-badge', state.simulation ? 'Dữ liệu mô phỏng' : state.temperature == null ? 'Dữ liệu cảm biến chưa hợp lệ' : state.weather_type === 'BAN_DEM' ? 'Tối / ẩm cao' : state.rain_percent>=30 ? 'Cảm biến báo ướt' : 'Theo dõi môi trường');
    const rackBadge = el('ad-rack-badge');
    if (rackBadge) {
      if (state.rack_state == null) {
        text('ad-rack-badge', 'Chưa có trạng thái');
        rackBadge.style.backgroundColor = 'var(--bg-well)';
        rackBadge.style.color = 'var(--text-muted)';
        rackBadge.style.borderColor = 'var(--border)';
      } else if (state.rack_state === 1) {
        text('ad-rack-badge', 'Ngoài trời');
        rackBadge.style.backgroundColor = 'rgba(245, 158, 11, 0.15)';
        rackBadge.style.color = '#f59e0b';
        rackBadge.style.borderColor = '#f59e0b';
        rackBadge.style.fontWeight = '700';
      } else {
        text('ad-rack-badge', 'Dưới hiên');
        rackBadge.style.backgroundColor = 'rgba(2, 132, 199, 0.15)';
        rackBadge.style.color = '#0284c7';
        rackBadge.style.borderColor = '#0284c7';
        rackBadge.style.fontWeight = '700';
      }
    }
    text('ad-timer-clock', formatHms(state.drying_seconds));
    const sessNum = Number(state.session_id) || 0;
    const displaySessionName = state.session_name
      ? state.session_name
      : sessNum > 0
        ? `Phiên phơi #${sessNum}${state.rack_state === 1 ? ' · Đang phơi' : ' · Tạm dừng'}`
        : state.rack_state === 1
          ? 'Phiên phơi #1 · Đang phơi'
          : state.drying_seconds > 0
            ? 'Phiên phơi #1 · Tạm dừng'
            : 'Chưa bắt đầu phiên phơi';
    text('ad-session-name', displaySessionName);
    const batchMatch = typeof state.batch_id === 'string' ? state.batch_id.match(/_(\d+)$/) : null;
    const displayBatchLabel = batchMatch
      ? 'Mẻ #' + Number(batchMatch[1])
      : (state.batch_id || ('Mẻ #' + (Number(state.batch_seq) || 1)));
    text('ad-session-batch', displayBatchLabel);
    if (el('ad-session-batch') && state.batch_id) el('ad-session-batch').setAttribute('title', state.batch_id);
    text('ad-ext-time', state.extended_at || '—'); text('ad-ret-time', state.retracted_at || '—');
    text('ad-auto-label', state.control_mode === 'AUTO' ? 'Tự động' : 'Thủ công');
    text('ad-sim-label', state.simulation ? 'Đang bật' : 'Đang tắt');
    text('ad-fan-label', state.fan_active ? 'Đang bật' : 'Đang tắt');
    text('ad-light-label', (state.light_active ? 'Đang bật' : 'Đang tắt') + ' · ' + (state.light_mode === 'AUTO' ? 'Tự động' : 'Thủ công'));
    text('ad-fast-dry-label', state.demo_fast_dry ? 'Demo: chờ khô 10 giây' : 'Chuẩn: chờ khô 30 giây');
    for (const [id, on] of [['ad-sw-auto',state.control_mode==='AUTO'],['ad-sw-sim',state.simulation],['ad-sw-fan',state.fan_active],['ad-sw-light',state.light_active]]) el(id)?.classList.toggle('on',on);
    el('ad-fan-icon')?.classList.toggle('spin',state.fan_active);
    const offlineLocked = !state.authenticated || (!state.online && !state.simulation);
    const pendingLocked = !state.simulation && state.pending;
    const locked = offlineLocked || pendingLocked;
    root.querySelectorAll('[data-device-control]').forEach(e => {
      e.disabled = locked; e.setAttribute('aria-disabled',String(locked)); e.style.pointerEvents = locked ? 'none' : '';
      e.style.opacity = offlineLocked ? '0.45' : pendingLocked ? '0.85' : '';
      e.style.cursor = pendingLocked ? 'wait' : '';
    });
    if (state.fan_active && el('ad-humidity-dialog')) {
      el('ad-humidity-dialog').style.display = 'none';
    }
    if (el('ad-sim-panel')) { el('ad-sim-panel').style.opacity = '1'; el('ad-sim-panel').style.pointerEvents = 'auto'; }
    text('ad-advice-text', state.simulation ? 'Đang ở chế độ mô phỏng' : !state.online ? 'Thiết bị đang ngoại tuyến' : 'Hệ thống sẵn sàng');

    if (state.authenticated && state.deviceId) {
      try {
        localStorage.setItem('aerodry_shadow_' + state.deviceId, JSON.stringify({
          rack_state: state.rack_state,
          fan_active: state.fan_active,
          light_active: state.light_active,
          control_mode: state.control_mode,
          light_mode: state.light_mode,
          drying_seconds: state.drying_seconds,
          batch_id: state.batch_id,
          batch_seq: state.batch_seq,
          session_id: state.session_id,
          fan_timer_sec: fanTimerSeconds,
          saved_at_ms: Date.now()
        }));
      } catch (_) {}
    }
  }

  scope.$watch('msg', function(msg) {
    if (!msg?.payload || typeof msg.payload !== 'object') return;
    const p = msg.payload;
    if (p.kind === 'auth') {
      const btn = el('ad-btn-login-submit');
      if (btn) { btn.disabled = false; btn.style.opacity = '1'; }
      state.authenticated = p.ok === true;
      if (p.ok) {
        resetDeviceState();
        state.authenticated = true;
        state.email = p.email || state.loginEmailAttempt || (el('ad-login-email') ? el('ad-login-email').value : '') || 'Tài khoản';
        state.deviceId = p.deviceId || 'esp32_01';
        state.role = p.role || 'customer';
        try { localStorage.setItem('aerodry_user_role', state.role); } catch (_) {}
        try {
          localStorage.setItem('aerodry_user_email', state.email);
          localStorage.setItem('aerodry_device_id', state.deviceId);
        } catch (_) {}
        text('ad-user-name', state.email);

        // Hydrate Device Shadow (Khôi phục trạng thái nút bấm từ Server hoặc Cache)
        const ds = (p.device_state && typeof p.device_state === 'object') ? p.device_state : null;
        let cached = null;
        try {
          const raw = localStorage.getItem('aerodry_shadow_' + state.deviceId);
          if (raw) cached = JSON.parse(raw);
        } catch (_) {}

        const src = ds || cached;
        if (src && typeof src === 'object') {
          if (src.rack_state !== undefined) state.rack_state = src.rack_state;
          if (src.fan_active !== undefined) state.fan_active = Boolean(src.fan_active);
          if (src.light_active !== undefined) state.light_active = Boolean(src.light_active);
          if (src.control_mode) state.control_mode = src.control_mode;
          if (src.light_mode) state.light_mode = src.light_mode;
          if (src.drying_seconds !== undefined) {
            let baseSec = Number(src.drying_seconds || 0);
            if (cached?.saved_at_ms && state.rack_state === 1) {
              const diffSec = Math.max(0, Math.floor((Date.now() - cached.saved_at_ms) / 1000));
              baseSec += diffSec;
            }
            state.drying_seconds = baseSec;
          }
          if (src.demo_fast_dry !== undefined) state.demo_fast_dry = Boolean(src.demo_fast_dry);
          if (src.batch_id) state.batch_id = src.batch_id;
          if (src.batch_seq != null) state.batch_seq = Number(src.batch_seq) || 1;
          if (src.session_id != null) state.session_id = Number(src.session_id) || 0;
          if (src.temperature != null) state.temperature = src.temperature;
          if (src.humidity != null) state.humidity = src.humidity;
          if (src.rain_percent != null) state.rain_percent = src.rain_percent;
          if (src.weather_type) state.weather_type = src.weather_type;

          const remainFanSec = ds?.fan_remaining_sec || (cached?.fan_timer_sec && cached?.saved_at_ms ? Math.max(0, cached.fan_timer_sec - Math.floor((Date.now() - cached.saved_at_ms) / 1000)) : 0);
          if (state.fan_active && remainFanSec > 0) {
            fanTimerSeconds = remainFanSec;
            if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'block';
            if (el('ad-fan-countdown')) text('ad-fan-countdown', formatHms(fanTimerSeconds));
          } else if (remainFanSec <= 0 && cached?.fan_timer_sec) {
            state.fan_active = false;
            fanTimerSeconds = 0;
            if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
          }
        }

        if (state.role === 'admin') {
          state.activeView = 'admin';
          window.adRefreshAdminOverview();
        } else {
          state.activeView = 'dashboard';
          window.adLoadFirestoreHistory(false);
        }
        window.adClearLoginError();
        window.adShowToast(p.message || 'Đăng nhập thành công!', 'success');
      } else {
        state.simulation = false;
        const errMsg = getFriendlyAuthMessage(p.reason, p.message);
        if (el('ad-login-error')) {
          el('ad-login-error').style.display = 'flex';
          text('ad-login-error-text', errMsg);
        }
        window.adShowToast(errMsg, 'error');
      }
    } else if (p.kind === 'simulation') {
      if (p.device_id && state.deviceId && p.device_id !== state.deviceId) return;
      if (state.simulation !== p.enabled) {
        const exitingSim = state.simulation && !p.enabled;
        state.simulation = p.enabled;
        state.temperature = state.humidity = state.rain_percent = state.light_percent = state.is_dark = state.dht_valid = state.weather_type = state.rack_state = null;
        window.adCloseConfirmDialog();
        state.drying_seconds = 0;
        state.batch_id = null;
        state.session_id = 0;
        state.session_name = null;
        state.fan_active = false;
        fanTimerSeconds = 0;
        simDark = false;
        if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        if (exitingSim && state.authenticated && state.online) {
          const mode = state.control_mode || 'AUTO';
          enqueueHardwareCommand('SET_MODE', { mode });
          enqueueHardwareCommand('SET_LIGHT', mode === 'AUTO' ? { mode: 'AUTO' } : { mode: 'MANUAL', state: state.light_active ? 'ON' : 'OFF' });
        }
      }
    } else if (p.kind === 'connection') {
      if (p.device_id && state.deviceId && p.device_id !== state.deviceId) return;
      lastConnectionAt = Date.now();
      Object.assign(state, { online: p.online, last_seen_ms: p.last_seen_ms, rssi: p.rssi, ip: p.ip });
      if (!p.online) { state.pending = false; hwQueue.length = 0; }
    } else if (p.kind === 'command_result') {
      if (p.device_id && state.deviceId && p.device_id !== state.deviceId) return;
      state.pending = p.status === 'PENDING';
      if (p.reason === 'UNAUTHENTICATED') {
        state.authenticated = false;
        resetDeviceState();
        window.adShowToast('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.', 'error');
      }
      text('ad-command-status', p.status === 'PENDING' ? 'Đang gửi — chờ phản hồi' : p.status === 'ACCEPTED' ? 'Thiết bị đã tiếp nhận lệnh' : p.status+': '+p.reason);
      if (p.status === 'ACCEPTED' && p.resulting_state && !state.simulation) {
        lastAckAt = Date.now();
        const a = p.resulting_state;
        Object.assign(state, { rack_state: a.rod_state==='EXTENDED' ? 1 : 0, fan_active: a.fan_state==='ON',
          light_active: a.light_state==='ON', light_mode: a.light_mode, control_mode: a.control_mode,
          drying_seconds: a.total_drying_sec, demo_fast_dry: a.demo_fast_dry });
        if (!state.fan_active) {
          fanTimerSeconds = 0;
          if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        }
      }
      if (!state.pending) flushHwQueue();
    } else if (p.kind === 'device_alert') {
      if (p.device_id && state.deviceId && p.device_id !== state.deviceId) return;
      if (!state.simulation && state.authenticated && state.role !== 'admin') {
        if (p.event_code === 'HIGH_HUMIDITY_PROLONGED') {
          const humStr = p.humidity_pct != null ? ` (${p.humidity_pct}%)` : '';
          if (!state.fan_active) {
            window.adShowToast(`🌫️ Độ ẩm cao kéo dài${humStr}! Đã gửi Email cảnh báo — vui lòng bật quạt sấy.`, 'warning');
            if (el('ad-humidity-dialog')) el('ad-humidity-dialog').style.display = 'flex';
          } else {
            window.adShowToast(`🌫️ Độ ẩm cao kéo dài${humStr}! Quạt sấy đối lưu đang hoạt động.`, 'info');
          }
        } else if (p.event_code === 'AUTO_RAIN_RETRACT' || p.event_code === 'MANUAL_RAIN_WARNING') {
          window.adShowToast('⛈️ ' + (p.text || 'Phát hiện mưa! Hệ thống đã phát cảnh báo.'), 'warning');
        }
      }
    } else if ('temperature' in p && Boolean(p.is_simulation) === state.simulation) {
      if (p.device_id && state.deviceId && p.device_id !== state.deviceId) return;
      if (!state.simulation && (state.pending || Date.now() - lastAckAt < 2500)) {
        const { rack_state, fan_active, light_active, light_mode, control_mode, demo_fast_dry, ...sensorOnly } = p;
        Object.assign(state, sensorOnly);
      } else {
        Object.assign(state, p);
      }
    }
    render();
  });

  const init = setTimeout(() => {
    try {
      const savedEmail = localStorage.getItem('aerodry_user_email');
      if (savedEmail) {
        state.email = savedEmail;
        if (el('ad-login-email') && !el('ad-login-email').value) el('ad-login-email').value = savedEmail;
        text('ad-user-name', savedEmail);
      }
      const savedDevice = localStorage.getItem('aerodry_device_id');
      if (savedDevice) {
        state.deviceId = savedDevice;
        text('ad-device-badge', 'Thiết bị: ' + savedDevice);
        try {
          const raw = localStorage.getItem('aerodry_shadow_' + savedDevice);
          if (raw) {
            const cached = JSON.parse(raw);
            if (cached && typeof cached === 'object') {
              if (cached.rack_state !== undefined) state.rack_state = cached.rack_state;
              if (cached.fan_active !== undefined) state.fan_active = Boolean(cached.fan_active);
              if (cached.light_active !== undefined) state.light_active = Boolean(cached.light_active);
              if (cached.control_mode) state.control_mode = cached.control_mode;
              if (cached.light_mode) state.light_mode = cached.light_mode;
              if (cached.drying_seconds !== undefined) state.drying_seconds = Number(cached.drying_seconds);
            }
          }
        } catch (_) {}
      }
      const savedRole = localStorage.getItem('aerodry_user_role');
      if (savedRole) state.role = savedRole;
      if (state.role === 'admin') {
        window.adRefreshAdminOverview();
      }
    } catch (_) {}
    theme();
    render();
  }, 30);
  const watchdog = setInterval(() => {
    if (fanTimerSeconds > 0) {
      fanTimerSeconds--;
      if (el('ad-fan-countdown')) text('ad-fan-countdown', formatHms(fanTimerSeconds));
      if (fanTimerSeconds <= 0) {
        if (state.simulation) {
          state.fan_active = false;
        }
        command('SET_FAN', { state: 'OFF' });
        if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        window.adShowToast('✅ Hết thời gian hẹn giờ sấy! Đã tự động tắt quạt để tiết kiệm điện.', 'success');
        render();
      }
    }
    if (state.simulation && state.rack_state === 1) {
      state.drying_seconds = (state.drying_seconds || 0) + 1;
      text('ad-timer-clock', formatHms(state.drying_seconds));
    }
    if (state.authenticated && state.role !== 'admin' && state.activeView === 'thingspeak') {
      tsCountdownSec--;
      if (tsCountdownSec <= 0) {
        tsCountdownSec = 15;
        text('ad-ts-countdown', '15s');
        window.adRefreshThingSpeak(false);
      } else {
        text('ad-ts-countdown', tsCountdownSec + 's');
      }
    } else if (state.authenticated && state.role !== 'admin' && state.activeView === 'dashboard') {
      firestoreRefreshTick++;
      if (firestoreRefreshTick >= 60) {
        firestoreRefreshTick = 0;
        window.adLoadFirestoreHistory(false);
      }
    }
    if (state.online && Date.now() - lastConnectionAt > 5000) { state.online = false; state.pending = false; render(); }
  }, 1000);
  scope.$on('$destroy', () => {
    clearInterval(watchdog);
    clearTimeout(init);
    clearTimeout(toastTimer);
    clearInterval(otpCountdownTimer);
    if (dbTempHumChart) { dbTempHumChart.destroy(); dbTempHumChart = null; }
    if (dbSessionsChart) { dbSessionsChart.destroy(); dbSessionsChart = null; }
    if (tsTempHumChart) { tsTempHumChart.destroy(); tsTempHumChart = null; }
    if (tsRainChart) { tsRainChart.destroy(); tsRainChart = null; }
    if (tsLightChart) { tsLightChart.destroy(); tsLightChart = null; }
    root?.remove();
  });
})(scope);
