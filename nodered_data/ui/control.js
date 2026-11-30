/* Embedded into ui_stitch_webapp by scripts/build-control-flow.js. */
(function(scope) {
  const state = { online: false, authenticated: false, email: null, deviceId: 'esp32_01', pending: false, simulation: false,
    temperature: null, humidity: null, rain_percent: null, drying_seconds: 0,
    rack_state: null, fan_active: false, light_active: false, control_mode: 'AUTO', light_mode: 'AUTO' };
  const root = document.getElementById('aerodry-stitch-app');
  if (root && root.parentElement !== document.body) document.body.appendChild(root);
  const el = id => document.getElementById(id);
  const text = (id, value) => { if (el(id)) el(id).textContent = value; };
  let toastTimer, lastConnectionAt = 0, otpCountdownTimer = null;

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

  window.adToggleTheme = () => { localStorage.setItem('aerodry_theme', root.classList.contains('dark-mode') ? 'light' : 'dark'); theme(); };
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

  window.adLogout = () => {
    state.authenticated = false;
    state.email = null;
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

  function command(action, params = {}, confirmed = false) {
    if (!state.authenticated || !state.online || state.pending || state.simulation) {
      window.adShowToast(state.simulation ? 'Mô phỏng: điều khiển thiết bị thật đã khóa' : 'Thiết bị chưa sẵn sàng hoặc đang chờ phản hồi', 'error'); return;
    }
    state.pending = true; text('ad-command-status', 'Đang gửi — chờ thiết bị tiếp nhận'); render();
    send('device_command', { action, params, confirmed });
  }

  window.adControlRack = action => {
    if (action === 'RESET_TIMER') { if (window.confirm('Bắt đầu mẻ đồ mới? Lịch sử mẻ cũ được giữ.')) command('RESET_COUNTER', {}, true); }
    else command('SET_ROD', { target: action === 'EXTEND' ? 'EXTENDED' : 'RETRACTED' });
  };
  window.adToggleFan = () => command('SET_FAN', { state: state.fan_active ? 'OFF' : 'ON' });
  window.adToggleLight = () => command('SET_LIGHT', { mode: 'MANUAL', state: state.light_active ? 'OFF' : 'ON' });
  window.adSetLightAuto = () => command('SET_LIGHT', { mode: 'AUTO' });
  window.adToggleAutoMode = () => command('SET_MODE', { mode: state.control_mode === 'AUTO' ? 'MANUAL' : 'AUTO' });
  window.adToggleFastDry = () => command('SET_DEMO_CONFIG', { demo_fast_dry: !state.demo_fast_dry });
  window.adToggleSimMode = () => send('simulation_mode', !state.simulation);
  window.adSimulateWeather = type => {
    if (!state.simulation) return;
    const values = {
      SUNNY: [33.5, 58, 0, 'NANG_RAO'],
      HUMIDITY: [28.0, 88, 0, 'DO_AM_CAO'],
      SHOWER: [28.0, 88, 0, 'DO_AM_CAO'],
      HEAVY_RAIN: [26.0, 90, 82, 'MUA_RAO_LON']
    }[type];
    if (!values) return;
    send('aerodry/g21/sim/esp32_01/telemetry', {
      temp: values[0],
      hum: values[1],
      rain_pct: values[2],
      weather_type: values[3],
      rack_state: state.rack_state ?? 1,
      drying_sec: state.drying_seconds || 4200,
      mode: state.control_mode
    });
  };

  window.adExportCSV = () => window.adShowToast('Xuất lịch sử cần nối dữ liệu W19 từ backend', 'info');

  function formatHms(seconds) {
    return [Math.floor(seconds/3600), Math.floor(seconds/60)%60, Math.floor(seconds)%60].map(n => String(n).padStart(2,'0')).join(':');
  }

  function render() {
    el('view-login').style.display = state.authenticated ? 'none' : 'flex';
    el('view-dashboard').style.display = state.authenticated ? 'block' : 'none';
    let displayEmail = state.email;
    if (!displayEmail) {
      try { displayEmail = localStorage.getItem('aerodry_user_email'); } catch (_) {}
    }
    if (displayEmail) text('ad-user-name', displayEmail);
    let displayDeviceId = state.deviceId;
    if (!displayDeviceId) {
      try { displayDeviceId = localStorage.getItem('aerodry_device_id'); } catch (_) {}
    }
    if (displayDeviceId) text('ad-device-badge', 'Thiết bị: ' + displayDeviceId);
    text('ad-connection', state.simulation ? 'MÔ PHỎNG — khóa tải thật' : state.online ? 'ONLINE' : 'OFFLINE / dữ liệu cũ');
    text('ad-last-seen', state.last_seen_ms ? new Date(state.last_seen_ms).toLocaleTimeString('vi-VN') : 'Chưa nhận heartbeat');
    text('ad-rssi-val', state.rssi ?? '—'); text('ad-ip-val', state.ip || '—');
    text('ad-temp-val', state.temperature == null ? '—' : Number(state.temperature).toFixed(1)+'°C');
    text('ad-hum-val', state.humidity == null ? '—' : state.humidity+'%');
    text('ad-rain-val', state.rain_percent == null ? '—' : state.rain_percent+'% · '+(state.rain_percent<15 ? 'Khô' : state.rain_percent<50 ? 'Đang ướt' : 'Ướt nhiều'));
    if (el('ad-rain-bar')) el('ad-rain-bar').style.width = (state.rain_percent || 0)+'%';
    for (const [id, value, max, length] of [['ad-rssi-arc',state.rssi == null ? null : state.rssi+100,70,251.3],['ad-temp-arc',state.temperature,50,188.5],['ad-hum-arc',state.humidity,100,188.5]]) {
      if (el(id)) el(id).setAttribute('stroke-dashoffset', length * (1 - Math.max(0, Math.min(1, (value || 0)/max))));
    }
    text('ad-weather-badge', state.simulation ? 'Dữ liệu mô phỏng' : state.temperature == null ? 'Dữ liệu cảm biến chưa hợp lệ' : state.weather_type === 'BAN_DEM' ? 'Tối / ẩm cao' : state.rain_percent>=30 ? 'Cảm biến báo ướt' : 'Theo dõi môi trường');
    text('ad-rack-badge', state.rack_state == null ? 'Chưa có trạng thái' : state.rack_state===1 ? 'Yêu cầu phơi (90°)' : 'Yêu cầu thu (0°)');
    text('ad-timer-clock', formatHms(state.drying_seconds));
    text('ad-ext-time', state.extended_at || '—'); text('ad-ret-time', state.retracted_at || '—');
    text('ad-auto-label', state.control_mode === 'AUTO' ? 'Tự động' : 'Thủ công');
    text('ad-sim-label', state.simulation ? 'Đang bật' : 'Đang tắt');
    text('ad-fan-label', state.fan_active ? 'Đang bật' : 'Đang tắt');
    text('ad-light-label', (state.light_active ? 'Đang bật' : 'Đang tắt')+' · '+state.light_mode);
    text('ad-fast-dry-label', state.demo_fast_dry ? 'Demo: chờ khô 10 giây' : 'Chuẩn: chờ khô 180 giây');
    for (const [id, on] of [['ad-sw-auto',state.control_mode==='AUTO'],['ad-sw-sim',state.simulation],['ad-sw-fan',state.fan_active],['ad-sw-light',state.light_active]]) el(id)?.classList.toggle('on',on);
    el('ad-fan-icon')?.classList.toggle('spin',state.fan_active);
    const locked = !state.authenticated || !state.online || state.pending || state.simulation;
    root.querySelectorAll('[data-device-control]').forEach(e => {
      e.disabled = locked; e.setAttribute('aria-disabled',String(locked)); e.style.pointerEvents = locked ? 'none' : ''; e.style.opacity = locked ? '0.45' : '';
    });
    if (el('ad-sim-panel')) { el('ad-sim-panel').style.opacity = state.simulation ? '1' : '0.4'; el('ad-sim-panel').style.pointerEvents = state.simulation ? 'auto' : 'none'; }
    text('ad-advice-text', state.simulation ? 'Mô phỏng giao diện, không tác động thiết bị thật' : !state.online ? 'Thiết bị Offline. Trạng thái cuối có thể đã cũ.' : 'Vị trí hiển thị là yêu cầu điều khiển; servo không có cảm biến phản hồi.');
  }

  scope.$watch('msg', function(msg) {
    if (!msg?.payload || typeof msg.payload !== 'object') return;
    const p = msg.payload;
    if (p.kind === 'auth') {
      const btn = el('ad-btn-login-submit');
      if (btn) { btn.disabled = false; btn.style.opacity = '1'; }
      state.authenticated = p.ok === true;
      if (p.ok) {
        state.email = p.email || state.loginEmailAttempt || (el('ad-login-email') ? el('ad-login-email').value : '') || 'Tài khoản';
        state.deviceId = p.deviceId || 'esp32_01';
        try {
          localStorage.setItem('aerodry_user_email', state.email);
          localStorage.setItem('aerodry_device_id', state.deviceId);
        } catch (_) {}
        text('ad-user-name', state.email);
        text('ad-device-badge', 'Thiết bị: ' + state.deviceId);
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
      state.simulation = p.enabled;
      state.temperature = state.humidity = state.rain_percent = state.rack_state = null;
      state.drying_seconds = 0;
    } else if (p.kind === 'connection') {
      lastConnectionAt = Date.now();
      Object.assign(state, { online: p.online, last_seen_ms: p.last_seen_ms, rssi: p.rssi, ip: p.ip });
      if (!p.online) state.pending = false;
    } else if (p.kind === 'command_result') {
      state.pending = p.status === 'PENDING';
      if (p.reason === 'UNAUTHENTICATED') {
        state.authenticated = false;
        window.adShowToast('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.', 'error');
      }
      text('ad-command-status', p.status === 'PENDING' ? 'Đang gửi — chờ phản hồi' : p.status === 'ACCEPTED' ? 'Thiết bị đã tiếp nhận lệnh' : p.status+': '+p.reason);
      if (p.status === 'ACCEPTED' && p.resulting_state) {
        const a = p.resulting_state;
        Object.assign(state, { rack_state: a.rod_state==='EXTENDED' ? 1 : 0, fan_active: a.fan_state==='ON',
          light_active: a.light_state==='ON', light_mode: a.light_mode, control_mode: a.control_mode,
          drying_seconds: a.total_drying_sec, demo_fast_dry: a.demo_fast_dry });
      }
    } else if ('temperature' in p && Boolean(p.is_simulation) === state.simulation) {
      Object.assign(state,p);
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
      }
    } catch (_) {}
    theme();
    render();
  }, 30);
  const watchdog = setInterval(() => {
    if (state.online && Date.now() - lastConnectionAt > 5000) { state.online = false; state.pending = false; render(); }
  }, 1000);
  scope.$on('$destroy', () => {
    clearInterval(watchdog);
    clearTimeout(init);
    clearTimeout(toastTimer);
    clearInterval(otpCountdownTimer);
    root?.remove();
  });
})(scope);
