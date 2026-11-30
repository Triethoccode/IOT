const fs = require('fs');
const path = require('path');

// 1. Update control.js
const controlPath = path.resolve(__dirname, '../nodered_data/ui/control.js');
let control = fs.readFileSync(controlPath, 'utf8');

// Update SET_MODE in command
const oldSetMode = `} else if (action === 'SET_MODE') {
        state.control_mode = params.mode;
        window.adShowToast('Chế độ: Đã chuyển sang ' + (state.control_mode === 'AUTO' ? 'Tự động' : 'Thủ công'), 'info');`;

const newSetMode = `} else if (action === 'SET_MODE') {
        state.control_mode = params.mode;
        if (state.control_mode === 'AUTO') {
          state.light_mode = 'AUTO';
          if (state.weather_type === 'NANG_RAO' || (state.humidity != null && state.humidity < 70 && !state.rain_percent)) {
            state.light_active = false;
            state.rack_state = 1;
          } else {
            state.light_active = true;
            if (state.rain_percent >= 30 || state.weather_type === 'DO_AM_CAO' || state.weather_type === 'MUA_RAO_LON') {
              state.rack_state = 0;
            }
          }
        }
        window.adShowToast('Chế độ: Đã chuyển sang ' + (state.control_mode === 'AUTO' ? 'Tự động (theo thời tiết)' : 'Thủ công'), 'info');`;

control = control.replace(oldSetMode, newSetMode);

// Update SUNNY in adSimulateWeather
const oldSunny = `} else if (type === 'SUNNY') {
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
      if (state.control_mode === 'AUTO') {
        state.rack_state = 1;
        state.fan_active = false;
      }
      window.adShowToast('☀️ Trời nắng ráo! Sào mở ra 90° đón nắng.', 'success');
    }`;

const newSunny = `} else if (type === 'SUNNY') {
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
      if (state.control_mode === 'AUTO') {
        state.rack_state = 1;
        state.fan_active = false;
        state.light_active = false;
        state.light_mode = 'AUTO';
      }
      window.adShowToast('☀️ Trời nắng ráo! Sào mở ra ngoài trời đón nắng, tắt đèn và quạt.', 'success');
    }`;

control = control.replace(oldSunny, newSunny);

// Update HEAVY_RAIN / SHOWER in adSimulateWeather to turn on light in AUTO
const oldRainLight = `if (type === 'HEAVY_RAIN' || type === 'SHOWER') {
      state.rack_state = 0;
      state.fan_active = true;`;

const newRainLight = `if (type === 'HEAVY_RAIN' || type === 'SHOWER') {
      state.rack_state = 0;
      state.fan_active = true;
      if (state.control_mode === 'AUTO') {
        state.light_active = true;
        state.light_mode = 'AUTO';
      }`;

control = control.replace(oldRainLight, newRainLight);

// Update HUMIDITY in adSimulateWeather to turn on light in AUTO
const oldHumLight = `} else if (type === 'HUMIDITY') {
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';`;

const newHumLight = `} else if (type === 'HUMIDITY') {
      if (el('ad-rain-banner')) el('ad-rain-banner').style.display = 'none';
      if (state.control_mode === 'AUTO') {
        state.light_active = true;
        state.light_mode = 'AUTO';
      }`;

control = control.replace(oldHumLight, newHumLight);

// Update ad-light-label
const oldLightLabel = `text('ad-light-label', (state.light_active ? 'Đang bật' : 'Đang tắt')+' · '+state.light_mode);`;
const newLightLabel = `text('ad-light-label', state.light_active ? (state.light_mode === 'AUTO' ? 'Đang bật (Tự động)' : 'Đang bật (Thủ công)') : (state.light_mode === 'AUTO' ? 'Đang tắt (Tự động)' : 'Đang tắt (Thủ công)'));`;

control = control.replace(oldLightLabel, newLightLabel);

fs.writeFileSync(controlPath, control, 'utf8');
console.log('control.js logic updated successfully');

// 2. Update flows.json
const flowsPath = path.resolve(__dirname, '../nodered_data/flows.json');
const flows = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));
const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
if (uiNode) {
  let format = uiNode.format;

  // Remove the two buttons
  const btn1 = `<button type="button" class="ad-btn-secondary" data-device-control onclick="window.adSetLightAuto()">Đèn: chuyển về Auto</button>`;
  const btn2 = `<button type="button" class="ad-btn-secondary" data-device-control onclick="window.adToggleFastDry()"><span id="ad-fast-dry-label">Chuẩn: chờ khô 180 giây</span></button>`;

  format = format.replace(btn1, '');
  format = format.replace(btn2, '');

  // Re-embed control.js into <script>
  const scriptStart = format.indexOf('<script>');
  const scriptEnd = format.lastIndexOf('</script>');
  if (scriptStart !== -1 && scriptEnd !== -1) {
    format = format.substring(0, scriptStart + 8) + '\n/* Embedded into ui_stitch_webapp by script */\n' + control + '\n' + format.substring(scriptEnd);
  }

  uiNode.format = format;
  console.log('ui_stitch_webapp format updated');
}

fs.writeFileSync(flowsPath, JSON.stringify(flows, null, 4), 'utf8');
console.log('flows.json saved successfully');
