const fs = require('fs');
const path = require('path');

const flowsPath = path.resolve(__dirname, '../nodered_data/flows.json');
const flows = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));

const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
if (!uiNode) {
  console.error('ui_stitch_webapp not found');
  process.exit(1);
}

let format = uiNode.format;

const dialogHtml = `
  <!-- Humidity Prolonged Fan Offer Dialog -->
  <div id="ad-humidity-dialog" style="display: none; position: fixed; inset: 0; z-index: 9999999; background: rgba(0,0,0,0.65); backdrop-filter: blur(4px); -webkit-backdrop-filter: blur(4px); align-items: center; justify-content: center; padding: 20px;">
    <div style="background: var(--bg-card); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 440px; box-shadow: 0 20px 40px rgba(0,0,0,0.3); overflow: hidden;">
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

// Insert dialog before <!-- Toast -->
const toastIdx = format.indexOf('<!-- Toast -->');
if (toastIdx !== -1) {
  format = format.substring(0, toastIdx) + dialogHtml + '\n  ' + format.substring(toastIdx);
} else {
  const toastDivIdx = format.indexOf('<div id="ad-toast"');
  if (toastDivIdx !== -1) {
    format = format.substring(0, toastDivIdx) + dialogHtml + '\n  ' + format.substring(toastDivIdx);
  }
}

// Also re-embed control.js into <script>
const controlContent = fs.readFileSync(path.resolve(__dirname, '../nodered_data/ui/control.js'), 'utf8');
const scriptStart = format.indexOf('<script>');
const scriptEnd = format.lastIndexOf('</script>');
if (scriptStart !== -1 && scriptEnd !== -1) {
  format = format.substring(0, scriptStart + 8) + '\n/* Embedded into ui_stitch_webapp by script */\n' + controlContent + '\n' + format.substring(scriptEnd);
}

uiNode.format = format;
fs.writeFileSync(flowsPath, JSON.stringify(flows, null, 4), 'utf8');
console.log('flows.json updated with ad-humidity-dialog successfully');
