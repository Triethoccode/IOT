const fs = require('fs');
const path = require('path');

const controlPath = path.resolve(__dirname, '../nodered_data/ui/control.js');
let control = fs.readFileSync(controlPath, 'utf8');

// 1. Update rack status badge rendering
const oldRackBadge = `text('ad-rack-badge', state.rack_state == null ? 'Chưa có trạng thái' : state.rack_state===1 ? 'Yêu cầu phơi (90°)' : 'Yêu cầu thu (0°)');`;
const newRackBadge = `const rackBadge = el('ad-rack-badge');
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
    }`;

control = control.replace(oldRackBadge, newRackBadge);

// 2. Update command() for SET_FAN and SET_ROD
const oldSetFanSim = `} else if (action === 'SET_FAN') {
        state.fan_active = params.state === 'ON';
        window.adShowToast(state.fan_active ? 'Đã bật quạt sấy đối lưu' : 'Đã tắt quạt sấy', 'info');`;

const newSetFanSim = `} else if (action === 'SET_FAN') {
        if (params.state === 'ON' && state.rack_state === 1) {
          window.adShowToast('⚠️ Quạt chỉ có thể bật khi sào ở trong mái hiên!', 'warning');
          return;
        }
        state.fan_active = params.state === 'ON';
        if (!state.fan_active) {
          fanTimerSeconds = 0;
          if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        }
        window.adShowToast(state.fan_active ? 'Đã bật quạt sấy đối lưu' : 'Đã tắt quạt sấy', 'info');`;

control = control.replace(oldSetFanSim, newSetFanSim);

const oldSetRodSim = `if (action === 'SET_ROD') {
        state.rack_state = params.target === 'EXTENDED' ? 1 : 0;
        window.adShowToast(state.rack_state === 1 ? 'Đã mở sào đón nắng (90°)' : 'Đã thu sào vào mái hiên (0°)', 'success');`;

const newSetRodSim = `if (action === 'SET_ROD') {
        state.rack_state = params.target === 'EXTENDED' ? 1 : 0;
        if (state.rack_state === 1 && state.fan_active) {
          state.fan_active = false;
          fanTimerSeconds = 0;
          if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        }
        window.adShowToast(state.rack_state === 1 ? 'Đã mở sào đón nắng' : 'Đã thu sào vào mái hiên', 'success');`;

control = control.replace(oldSetRodSim, newSetRodSim);

// 3. Update window.adToggleFan
const oldToggleFan = `window.adToggleFan = () => command('SET_FAN', { state: state.fan_active ? 'OFF' : 'ON' });`;
const newToggleFan = `window.adToggleFan = () => {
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
  };`;

control = control.replace(oldToggleFan, newToggleFan);

// 4. Update window.adControlRack
const oldControlRack = `window.adControlRack = action => {
    if (action === 'RESET_TIMER') { if (window.confirm('Bắt đầu mẻ đồ mới? Lịch sử mẻ cũ được giữ.')) command('RESET_COUNTER', {}, true); }
    else command('SET_ROD', { target: action === 'EXTEND' ? 'EXTENDED' : 'RETRACTED' });
  };`;

const newControlRack = `window.adControlRack = action => {
    if (action === 'RESET_TIMER') { 
      if (window.confirm('Bắt đầu mẻ đồ mới? Lịch sử mẻ cũ được giữ.')) command('RESET_COUNTER', {}, true); 
    } else {
      const target = action === 'EXTEND' ? 'EXTENDED' : 'RETRACTED';
      if (target === 'EXTENDED' && (state.fan_active || fanTimerSeconds > 0)) {
        fanTimerSeconds = 0;
        if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        if (state.simulation) state.fan_active = false;
        command('SET_FAN', { state: 'OFF' });
      }
      command('SET_ROD', { target });
    }
  };`;

control = control.replace(oldControlRack, newControlRack);

// 5. Update window.adConfirmFanTimer to ensure rack is retracted when confirming fan timer
const oldConfirmFan = `window.adConfirmFanTimer = () => {
    const customMin = Number(el('ad-fan-custom-min')?.value || 0);`;

const newConfirmFan = `window.adConfirmFanTimer = () => {
    if (state.rack_state === 1) {
      state.rack_state = 0;
      command('SET_ROD', { target: 'RETRACTED' });
    }
    const customMin = Number(el('ad-fan-custom-min')?.value || 0);`;

control = control.replace(oldConfirmFan, newConfirmFan);

// 6. When resulting_state has fan_state === 'OFF', ensure fanTimerSeconds is cleared
const oldResultingState = `Object.assign(state, { rack_state: a.rod_state==='EXTENDED' ? 1 : 0, fan_active: a.fan_state==='ON',
          light_active: a.light_state==='ON', light_mode: a.light_mode, control_mode: a.control_mode,
          drying_seconds: a.total_drying_sec, demo_fast_dry: a.demo_fast_dry });`;

const newResultingState = `Object.assign(state, { rack_state: a.rod_state==='EXTENDED' ? 1 : 0, fan_active: a.fan_state==='ON',
          light_active: a.light_state==='ON', light_mode: a.light_mode, control_mode: a.control_mode,
          drying_seconds: a.total_drying_sec, demo_fast_dry: a.demo_fast_dry });
        if (!state.fan_active) {
          fanTimerSeconds = 0;
          if (el('ad-fan-timer-banner')) el('ad-fan-timer-banner').style.display = 'none';
        }`;

control = control.replace(oldResultingState, newResultingState);

fs.writeFileSync(controlPath, control, 'utf8');
console.log('control.js successfully updated');

// 7. Update flows.json HTML format
const flowsPath = path.resolve(__dirname, '../nodered_data/flows.json');
const flows = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));
const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
if (uiNode) {
  let format = uiNode.format;

  // Remove redundant sub-texts
  format = format.replace(
    `<div style="font-size: 11.5px; font-weight: 400; color: rgba(255,255,255,0.85) !important;">Mở góc 90° ra ngoài trời</div>`,
    ''
  );
  format = format.replace(
    `<div style="font-size: 11.5px; font-weight: 400; color: var(--text-secondary) !important;">Đóng góc 0° che mưa</div>`,
    ''
  );

  // Update initial rack badge in HTML
  format = format.replace(
    `<span id="ad-rack-badge" class="ad-badge ad-badge-ok">Đang mở (90°)</span>`,
    `<span id="ad-rack-badge" class="ad-badge" style="background-color: rgba(245, 158, 11, 0.15); color: #f59e0b; border: 1px solid #f59e0b; font-weight: 700;">Ngoài trời</span>`
  );

  // Re-embed control.js into <script>
  const scriptStart = format.indexOf('<script>');
  const scriptEnd = format.lastIndexOf('</script>');
  if (scriptStart !== -1 && scriptEnd !== -1) {
    format = format.substring(0, scriptStart + 8) + '\n/* Embedded into ui_stitch_webapp by script */\n' + control + '\n' + format.substring(scriptEnd);
  }

  uiNode.format = format;
  console.log('ui_stitch_webapp format updated in flows.json');
}

fs.writeFileSync(flowsPath, JSON.stringify(flows, null, 4), 'utf8');
console.log('flows.json saved successfully');
