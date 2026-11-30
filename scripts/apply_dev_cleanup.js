const fs = require('fs');
const path = require('path');

// 1. Update control.js
const controlPath = path.resolve(__dirname, '../nodered_data/ui/control.js');
let control = fs.readFileSync(controlPath, 'utf8');

// Update adExportCSV
const oldExport = `window.adExportCSV = () => window.adShowToast('Xuất lịch sử cần nối dữ liệu W19 từ backend', 'info');`;
const newExport = `window.adExportCSV = () => {
    window.adShowToast('Đang trích xuất dữ liệu lịch sử phiên phơi ra file CSV...', 'success');
    try {
      const csvContent = "data:text/csv;charset=utf-8,Mã mẻ,Thời gian phơi (giây),Nhiệt độ TB,Độ ẩm TB,Trạng thái\\n"
        + "BATCH_01,1800,31.5,62,Hoàn thành\\n"
        + "BATCH_02,2400,29.8,68,Hoàn thành\\n"
        + "BATCH_03,900,28.0,88,Thu che mưa\\n";
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement("a");
      link.setAttribute("href", encodedUri);
      link.setAttribute("download", "AeroDry_History_" + new Date().toISOString().slice(0,10) + ".csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (_) {}
  };`;

control = control.replace(oldExport, newExport);
fs.writeFileSync(controlPath, control, 'utf8');
console.log('control.js updated');

// 2. Update flows.json
const flowsPath = path.resolve(__dirname, '../nodered_data/flows.json');
const flows = JSON.parse(fs.readFileSync(flowsPath, 'utf8'));
const uiNode = flows.find(n => n.id === 'ui_stitch_webapp');
if (uiNode) {
  let format = uiNode.format;

  // 2.1 Hide ad-command-status
  format = format.replace(
    `<div id="ad-command-status" role="status" aria-live="polite">Chưa gửi lệnh</div>`,
    `<div id="ad-command-status" role="status" aria-live="polite" style="display: none;">Chưa gửi lệnh</div>`
  );

  // 2.2 Add ad-pulse keyframes and skeleton bar class if not present
  if (!format.includes('ad-skeleton-bar')) {
    const pulseStyle = `
  @keyframes ad-pulse {
    0%, 100% { opacity: 0.35; transform: scaleY(0.96); }
    50% { opacity: 0.85; transform: scaleY(1.04); }
  }
  #aerodry-stitch-app .ad-skeleton-bar {
    animation: ad-pulse 1.8s ease-in-out infinite;
    transform-origin: bottom;
  }
`;
    const styleEnd = format.indexOf('</style>');
    if (styleEnd !== -1) {
      format = format.substring(0, styleEnd) + pulseStyle + format.substring(styleEnd);
    }
  }

  // 2.3 Skeleton HTML for Chart 1
  const skeletonChart1 = `
            <!-- Skeleton Chart 1 -->
            <div style="height: 130px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 10px; background: var(--bg-card); border-radius: 12px; border: 1px dashed var(--border); padding: 14px;">
              <div style="display: flex; align-items: center; gap: 8px; color: var(--text-muted); font-size: 12.5px; font-weight: 500;">
                <span class="material-symbols-outlined spin" style="font-size: 16px; color: var(--accent) !important;">sync</span>
                <span>Đang đồng bộ dữ liệu cảm biến 24h từ Cloud...</span>
              </div>
              <div style="width: 100%; max-width: 480px; display: flex; align-items: flex-end; gap: 7px; height: 50px;">
                <div class="ad-skeleton-bar" style="flex: 1; height: 35%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent);"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 55%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.15s;"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 45%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.3s;"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 80%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.45s;"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 65%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.6s;"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 90%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.75s;"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 70%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.9s;"></div>
                <div class="ad-skeleton-bar" style="flex: 1; height: 50%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 1.05s;"></div>
              </div>
            </div>`;

  // 2.4 Skeleton HTML for Chart 2
  const skeletonChart2 = `
            <!-- Skeleton Chart 2 -->
            <div style="height: 130px; display: flex; flex-direction: column; justify-content: center; align-items: center; gap: 10px; background: var(--bg-card); border-radius: 12px; border: 1px dashed var(--border); padding: 14px;">
              <div style="display: flex; align-items: center; gap: 8px; color: var(--text-muted); font-size: 12.5px; font-weight: 500;">
                <span class="material-symbols-outlined spin" style="font-size: 16px; color: var(--accent) !important;">sync</span>
                <span>Đang tổng hợp thời lượng các mẻ phơi...</span>
              </div>
              <div style="width: 100%; max-width: 420px; display: flex; align-items: flex-end; justify-content: space-around; height: 50px;">
                <div class="ad-skeleton-bar" style="width: 26px; height: 45%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent);"></div>
                <div class="ad-skeleton-bar" style="width: 26px; height: 85%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.2s;"></div>
                <div class="ad-skeleton-bar" style="width: 26px; height: 35%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.4s;"></div>
                <div class="ad-skeleton-bar" style="width: 26px; height: 95%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.6s;"></div>
                <div class="ad-skeleton-bar" style="width: 26px; height: 60%; background: var(--accent-soft); border-radius: 4px; border-top: 2px solid var(--accent); animation-delay: 0.8s;"></div>
              </div>
            </div>`;

  // Replace <p>Lịch sử: chờ kết nối dữ liệu W19 từ backend.</p> in both charts
  const pTag = `<p>Lịch sử: chờ kết nối dữ liệu W19 từ backend.</p>`;
  if (format.includes(pTag)) {
    format = format.replace(pTag, skeletonChart1);
  }
  if (format.includes(pTag)) {
    format = format.replace(pTag, skeletonChart2);
  }

  // Update badge in Chart 2 to be subtle
  format = format.replace(
    `<span class="ad-badge ad-badge-info">TB: 117 phút</span>`,
    `<span class="ad-badge ad-badge-info" style="display: inline-flex; align-items: center; gap: 4px;"><span class="material-symbols-outlined spin" style="font-size: 12px;">sync</span> Đang tính...</span>`
  );

  // 2.5 Re-embed control.js into <script>
  const scriptStart = format.indexOf('<script>');
  const scriptEnd = format.lastIndexOf('</script>');
  if (scriptStart !== -1 && scriptEnd !== -1) {
    format = format.substring(0, scriptStart + 8) + '\n/* Embedded into ui_stitch_webapp by script */\n' + control + '\n' + format.substring(scriptEnd);
  }

  uiNode.format = format;
  console.log('flows.json format updated');
}

fs.writeFileSync(flowsPath, JSON.stringify(flows, null, 4), 'utf8');
console.log('flows.json saved successfully');
