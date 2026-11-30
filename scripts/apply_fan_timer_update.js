const fs = require('fs');
const path = require('path');

// 1. Update fn_alert_demo in flows.json
const flowsPath = path.resolve(__dirname, '../nodered_data/flows.json');
const flows = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));

const alertNode = flows.find(n => n.id === 'fn_alert_demo');
if (alertNode) {
  alertNode.name = 'Gửi Email cảnh báo Demo Web';
  alertNode.func = `const backend = global.get("aeroDryBackend");
const body = msg.payload || msg.req?.body || {};
const deviceId = body.device_id || 'esp32_01';
const eventCode = body.event_code || 'AUTO_RAIN_RETRACT';
const msgText = body.message_vi || (eventCode === 'HIGH_HUMIDITY_PROLONGED' ? 'Độ ẩm môi trường cao kéo dài (Demo Web)!' : 'Phát hiện trời mưa lớn (Demo Web)! Đã tự động thu sào.');
const nowMs = Date.now();

const alert = {
    event_id: 'EVT_DEMO_' + nowMs,
    device_id: deviceId,
    event_code: eventCode,
    message_vi: msgText,
    sensors: {
        temperature_c: body.temp ?? 28.0,
        humidity_pct: body.hum ?? 88,
        wet_percent: body.rain_pct ?? (eventCode === 'HIGH_HUMIDITY_PROLONGED' ? 0 : 35)
    },
    formatted_time: '00:15:00',
    is_simulation: false
};

if (backend && backend.notificationService) {
    backend.notificationService.processAlertEvent(alert, nowMs)
        .then(() => {
            msg.payload = { ok: true, message: 'Đã gửi email cảnh báo demo thành công!' };
            msg.statusCode = 200;
            node.send(msg);
            node.done();
        })
        .catch(err => {
            msg.payload = { ok: false, message: err.message };
            msg.statusCode = 500;
            node.send(msg);
            node.done();
        });
} else {
    msg.payload = { ok: false, message: 'NotificationService chưa sẵn sàng' };
    msg.statusCode = 500;
    return msg;
}`;
}

// 2. Read control.js
const controlPath = path.resolve(__dirname, '../nodered_data/ui/control.js');
let controlContent = fs.readFileSync(controlPath, 'utf8');

// Insert fan timer state and functions
const fanTimerCode = `
  let fanTimerSeconds = 0;
  let selectedFanSeconds = 60;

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
  };

  window.adConfirmFanTimer = () => {
    const customMin = Number(el('ad-fan-custom-min')?.value || 0);
    const totalSec = customMin > 0 ? customMin * 60 : (selectedFanSeconds || 60);

    fanTimerSeconds = totalSec;
    if (state.simulation) {
      state.fan_active = true;
    }
    command('SET_FAN', { state: 'ON' });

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
`;

// Insert fan timer helper code before window.adSimulateWeather
if (!controlContent.includes('fanTimerSeconds')) {
  controlContent = controlContent.replace(
    'window.adSimulateWeather = type => {',
    fanTimerCode + '\n  window.adSimulateWeather = type => {'
  );
}

// Update adSimulateWeather to handle HUMIDITY
const oldHumidityBlock = `    } else if (type === 'SUNNY') {`;
const newHumidityBlock = `    } else if (type === 'HUMIDITY') {
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
      window.adShowToast('🌫️ Độ ẩm cao kéo dài (88%)! Đang gửi Email cảnh báo...', 'info');

      try {
        fetch('/api/alert/demo', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            device_id: state.deviceId || 'esp32_01',
            event_code: 'HIGH_HUMIDITY_PROLONGED',
            message_vi: 'Độ ẩm môi trường cao kéo dài (88%)! Khuyến nghị kiểm tra đồ phơi và cân nhắc bật quạt sấy.',
            rain_pct: 0,
            temp: values[0],
            hum: values[1]
          })
        }).then(r => r.json()).then(res => {
          if (res.ok) window.adShowToast('✉️ Đã gửi Email cảnh báo độ ẩm cao về Gmail của bạn!', 'success');
        }).catch(() => {});
      } catch (_) {}

      if (el('ad-humidity-dialog')) el('ad-humidity-dialog').style.display = 'flex';
    } else if (type === 'SUNNY') {`;

if (!controlContent.includes(`type === 'HUMIDITY'`)) {
  controlContent = controlContent.replace(oldHumidityBlock, newHumidityBlock);
}

// Update watchdog to handle fanTimerSeconds countdown
const oldWatchdog = `  const watchdog = setInterval(() => {
    if (state.simulation && state.rack_state === 1) {
      state.drying_seconds = (state.drying_seconds || 0) + 1;
      text('ad-timer-clock', formatHms(state.drying_seconds));
    }
    if (state.online && Date.now() - lastConnectionAt > 5000) { state.online = false; state.pending = false; render(); }
  }, 1000);`;

const newWatchdog = `  const watchdog = setInterval(() => {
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
    if (state.online && Date.now() - lastConnectionAt > 5000) { state.online = false; state.pending = false; render(); }
  }, 1000);`;

if (!controlContent.includes('fanTimerSeconds--')) {
  controlContent = controlContent.replace(oldWatchdog, newWatchdog);
}

fs.writeFileSync(controlPath, controlContent, 'utf8');
console.log('control.js updated successfully');

// 3. Update ui_stitch_webapp format in flows.json
const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
if (uiNode) {
  let format = uiNode.format;

  // Insert fan timer banner after ad-rain-banner
  const fanBannerHtml = `\n      <!-- Fan Timer Banner -->
      <div id="ad-fan-timer-banner" style="display: none; background: linear-gradient(90deg, #0284c7, #0369a1) !important; color: #ffffff !important; padding: 9px 24px; font-size: 13px; font-weight: 600; box-shadow: 0 2px 8px rgba(2, 132, 199, 0.25);">
        <div style="max-width: 1240px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 10px;">
          <span style="color: #ffffff !important; display: inline-flex; align-items: center; gap: 8px;">
            <span class="material-symbols-outlined" style="font-size: 18px; color: #ffffff !important; animation: spin 2s linear infinite;">mode_fan</span>
            <span>Quạt đang sấy đối lưu hẹn giờ: Còn lại <b id="ad-fan-countdown" class="mono" style="color: #ffffff !important; font-size: 14px; background: rgba(0,0,0,0.2); padding: 2px 7px; border-radius: 4px;">01:00</b></span>
          </span>
          <button type="button" onclick="window.adCancelFanTimer()" style="background: rgba(255,255,255,0.2) !important; color: #ffffff !important; border: 1px solid rgba(255,255,255,0.4); border-radius: 6px; padding: 3px 10px; font-size: 12px; font-weight: 600; cursor: pointer;">
            Tắt quạt sớm
          </button>
        </div>
      </div>\n`;

  const rainBannerEnd = `</div>\n      </div>`;
  if (!format.includes('id="ad-fan-timer-banner"') && format.includes(rainBannerEnd)) {
    const rainBannerIdx = format.indexOf('id="ad-rain-banner"');
    if (rainBannerIdx !== -1) {
      const closeDivIdx = format.indexOf(rainBannerEnd, rainBannerIdx);
      if (closeDivIdx !== -1) {
        format = format.substring(0, closeDivIdx + rainBannerEnd.length) + fanBannerHtml + format.substring(closeDivIdx + rainBannerEnd.length);
      }
    }
  }

  // Insert humidity dialog before ad-toast-toast or end of app
  const humidityDialogHtml = `\n    <!-- Humidity Prolonged Fan Offer Dialog -->
    <div id="ad-humidity-dialog" style="display: none; position: fixed; inset: 0; z-index: 1000000; background: rgba(0,0,0,0.65); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); align-items: center; justify-content: center; padding: 20px;">
      <div style="background: var(--bg-card); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 440px; box-shadow: 0 20px 40px rgba(0,0,0,0.3); overflow: hidden; animation: fadeIn 0.2s ease;">
        <div style="padding: 18px 22px; border-bottom: 1px solid var(--border); display: flex; align-items: center; gap: 12px; background: rgba(245, 158, 11, 0.1);">
          <div style="width: 38px; height: 38px; border-radius: 10px; background: #f59e0b; color: #ffffff; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
            <span class="material-symbols-outlined" style="font-size: 22px; color: #ffffff !important;">water_drop</span>
          </div>
          <div>
            <h3 style="margin: 0; font-size: 16px; font-weight: 800; color: var(--text-primary);">Độ ẩm cao kéo dài (88%)</h3>
            <p style="margin: 2px 0 0; font-size: 12px; color: var(--text-muted);">Cảnh báo từ hệ thống AeroDry IoT</p>
          </div>
        </div>
        <div style="padding: 20px 22px;">
          <p style="margin: 0 0 16px; font-size: 13.5px; line-height: 1.5; color: var(--text-secondary);">
            Độ ẩm môi trường đang duy trì ở mức cao <b>(88%)</b>. Đồ phơi dưới mái hiên khó tự khô và dễ bị ẩm mốc.
            <br><br>
            Bạn có muốn <b>bật quạt đối lưu</b> để hỗ trợ làm khô đồ không?
          </p>
          
          <div style="margin-bottom: 14px;">
            <label style="display: block; font-size: 12px; font-weight: 700; color: var(--text-muted); margin-bottom: 8px; text-transform: uppercase;">Chọn thời gian hẹn giờ quạt:</label>
            <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px;">
              <button type="button" id="ad-fan-btn-60" class="ad-btn-fan-time" onclick="window.adSelectFanDuration(60, this)" style="padding: 9px 6px; border-radius: 8px; border: 1px solid var(--accent); background: var(--accent-soft); font-size: 12.5px; font-weight: 700; cursor: pointer; color: var(--accent);">1 phút (Demo)</button>
              <button type="button" id="ad-fan-btn-900" class="ad-btn-fan-time" onclick="window.adSelectFanDuration(900, this)" style="padding: 9px 6px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-well); font-size: 12.5px; font-weight: 600; cursor: pointer; color: var(--text-primary);">15 phút</button>
              <button type="button" id="ad-fan-btn-1800" class="ad-btn-fan-time" onclick="window.adSelectFanDuration(1800, this)" style="padding: 9px 6px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-well); font-size: 12.5px; font-weight: 600; cursor: pointer; color: var(--text-primary);">30 phút</button>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <input type="number" id="ad-fan-custom-min" placeholder="Hoặc nhập số phút..." min="1" max="180" oninput="window.adOnCustomMinInput(this.value)" style="flex: 1; padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-well); color: var(--text-primary); font-size: 13px;">
              <span style="font-size: 13px; color: var(--text-muted);">phút</span>
            </div>
          </div>
        </div>
        <div style="padding: 14px 22px; border-top: 1px solid var(--border); display: flex; justify-content: flex-end; gap: 10px; background: var(--bg-well);">
          <button type="button" onclick="window.adCloseHumidityDialog()" style="padding: 9px 16px; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-card); color: var(--text-secondary); font-size: 13px; font-weight: 600; cursor: pointer;">
            Không, cảm ơn
          </button>
          <button type="button" onclick="window.adConfirmFanTimer()" style="padding: 9px 18px; border-radius: 8px; border: none; background: #0284c7; color: #ffffff; font-size: 13px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 6px;">
            <span class="material-symbols-outlined" style="font-size: 17px; color: #ffffff !important;">mode_fan</span>
            Bật quạt hẹn giờ
          </button>
        </div>
      </div>
    </div>\n`;

  if (!format.includes('id="ad-humidity-dialog"')) {
    const toastIdx = format.indexOf('<div id="ad-toast-toast"');
    if (toastIdx !== -1) {
      format = format.substring(0, toastIdx) + humidityDialogHtml + format.substring(toastIdx);
    }
  }

  // Replace embedded script with updated control.js
  const scriptStart = format.indexOf('<script>');
  const scriptEnd = format.lastIndexOf('</script>');
  if (scriptStart !== -1 && scriptEnd !== -1) {
    format = format.substring(0, scriptStart + 8) + '\n/* Embedded into ui_stitch_webapp by script */\n' + controlContent + '\n' + format.substring(scriptEnd);
  }

  uiNode.format = format;
  console.log('ui_stitch_webapp format updated');
}

fs.writeFileSync(flowsPath, JSON.stringify(flows, null, 4), 'utf8');
console.log('flows.json updated successfully');
