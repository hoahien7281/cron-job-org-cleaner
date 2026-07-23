export function renderDashboard(): string {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>cron-job.org Cleaner</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
         max-width: 720px; margin: 40px auto; padding: 0 16px; line-height: 1.5; }
  h1 { font-size: 1.4rem; }
  fieldset { border: 1px solid #8883; border-radius: 8px; padding: 16px; margin-bottom: 16px; }
  legend { padding: 0 6px; font-weight: 600; }
  label { display: block; margin: 10px 0 4px; font-size: 0.9rem; }
  input[type=text], input[type=password], input[type=number] {
    width: 100%; padding: 8px; box-sizing: border-box; border-radius: 6px; border: 1px solid #8886;
  }
  .row { display: flex; align-items: center; gap: 8px; margin: 8px 0; }
  button { padding: 8px 14px; border-radius: 6px; border: 1px solid #8886; cursor: pointer; font-weight: 600; }
  button.primary { background: #2563eb; color: white; border: none; }
  button.danger { background: #dc2626; color: white; border: none; }
  #status { font-size: 0.85rem; opacity: 0.8; min-height: 1.2em; margin-top: 8px; }
  table { width: 100%; border-collapse: collapse; font-size: 0.85rem; margin-top: 10px; }
  th, td { text-align: left; padding: 6px 4px; border-bottom: 1px solid #8883; }
  .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.75rem; }
  .pill.dry { background: #f59e0b33; }
  .pill.live { background: #dc262633; }
  .hint { font-size: 0.8rem; opacity: 0.7; }
</style>
</head>
<body>
  <h1>🧹 cron-job.org Cleaner</h1>
  <p class="hint">Tự động xóa các cron job đã bị tắt (disabled) hoặc bị cron-job.org tự vô hiệu hóa do lỗi liên tục.</p>

  <fieldset>
    <legend>Đăng nhập</legend>
    <label for="token">Admin token</label>
    <input type="password" id="token" placeholder="Nhập ADMIN_TOKEN bạn đã cấu hình khi deploy" />
    <div class="row">
      <button class="primary" onclick="loadConfig()">Đăng nhập / Tải cấu hình</button>
    </div>
    <div id="status"></div>
  </fieldset>

  <fieldset id="configBox" style="display:none">
    <legend>Cấu hình</legend>
    <div class="row"><input type="checkbox" id="enabled" /> <label for="enabled" style="margin:0">Bật dọn dẹp tự động (theo lịch cron)</label></div>
    <div class="row"><input type="checkbox" id="dryRun" /> <label for="dryRun" style="margin:0">Chế độ thử (dry-run) — chỉ liệt kê, KHÔNG xóa thật</label></div>
    <div class="row"><input type="checkbox" id="deleteDisabled" /> <label for="deleteDisabled" style="margin:0">Xóa job đang bị tắt (enabled = false)</label></div>

    <label for="maxDeletes">Số job xóa tối đa mỗi lần chạy (giới hạn an toàn Cloudflare Free: ≤ 45)</label>
    <input type="number" id="maxDeletes" min="1" max="45" />

    <label for="keepPrefix">Bỏ qua job có tiêu đề bắt đầu bằng (để trống nếu không cần)</label>
    <input type="text" id="keepPrefix" placeholder="VD: [GIU-LAI] " />

    <div class="row" style="margin-top:14px">
      <button class="primary" onclick="saveConfig()">Lưu cấu hình</button>
      <button onclick="runNow()">▶ Chạy ngay</button>
    </div>
    <div id="saveStatus" class="hint"></div>
  </fieldset>

  <fieldset id="logsBox" style="display:none">
    <legend>Lịch sử chạy gần nhất</legend>
    <table id="logsTable">
      <thead><tr><th>Thời gian</th><th>Chế độ</th><th>Tổng job</th><th>Ứng viên</th><th>Đã xóa</th><th>Lỗi</th></tr></thead>
      <tbody></tbody>
    </table>
  </fieldset>

<script>
function authHeaders() {
  const t = document.getElementById('token').value.trim();
  return { 'Authorization': 'Bearer ' + t, 'Content-Type': 'application/json' };
}

async function loadConfig() {
  const statusEl = document.getElementById('status');
  statusEl.textContent = 'Đang tải...';
  try {
    const res = await fetch('/api/config', { headers: authHeaders() });
    if (res.status === 401) { statusEl.textContent = '❌ Token sai.'; return; }
    if (!res.ok) { statusEl.textContent = '❌ Lỗi tải cấu hình: ' + res.status; return; }
    const cfg = await res.json();
    document.getElementById('enabled').checked = cfg.enabled;
    document.getElementById('dryRun').checked = cfg.dryRun;
    document.getElementById('deleteDisabled').checked = cfg.deleteDisabled;
    document.getElementById('maxDeletes').value = cfg.maxDeletesPerRun;
    document.getElementById('keepPrefix').value = cfg.keepPrefix || '';
    document.getElementById('configBox').style.display = 'block';
    document.getElementById('logsBox').style.display = 'block';
    statusEl.textContent = '✅ Đã đăng nhập.';
    localStorage.setItem('cjc_token', document.getElementById('token').value.trim());
    loadLogs();
  } catch (e) {
    statusEl.textContent = '❌ ' + e;
  }
}

async function saveConfig() {
  const body = {
    enabled: document.getElementById('enabled').checked,
    dryRun: document.getElementById('dryRun').checked,
    deleteDisabled: document.getElementById('deleteDisabled').checked,
    maxDeletesPerRun: Math.min(45, Math.max(1, parseInt(document.getElementById('maxDeletes').value || '40', 10))),
    keepPrefix: document.getElementById('keepPrefix').value,
  };
  const saveStatus = document.getElementById('saveStatus');
  saveStatus.textContent = 'Đang lưu...';
  const res = await fetch('/api/config', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
  saveStatus.textContent = res.ok ? '✅ Đã lưu.' : '❌ Lỗi lưu: ' + res.status;
}

async function runNow() {
  const saveStatus = document.getElementById('saveStatus');
  saveStatus.textContent = 'Đang chạy dọn dẹp...';
  const res = await fetch('/api/run', { method: 'POST', headers: authHeaders() });
  if (!res.ok) { saveStatus.textContent = '❌ Lỗi: ' + res.status; return; }
  const result = await res.json();
  saveStatus.textContent = '✅ Xong: ' + result.deleted.length + ' job đã ' + (result.dryRun ? '(mô phỏng) ' : '') + 'xóa.';
  loadLogs();
}

async function loadLogs() {
  const res = await fetch('/api/logs', { headers: authHeaders() });
  if (!res.ok) return;
  const logs = await res.json();
  const tbody = document.querySelector('#logsTable tbody');
  tbody.innerHTML = '';
  for (const l of logs.slice().reverse()) {
    const tr = document.createElement('tr');
    const date = new Date(l.timestamp).toLocaleString('vi-VN');
    tr.innerHTML = \`<td>\${date}</td>
      <td><span class="pill \${l.dryRun ? 'dry' : 'live'}">\${l.dryRun ? 'Thử' : 'Thật'}</span></td>
      <td>\${l.totalJobs}</td><td>\${l.candidates}</td><td>\${l.deleted.length}</td>
      <td>\${l.errors.length ? '⚠️ ' + l.errors.length : '—'}</td>\`;
    tbody.appendChild(tr);
  }
}

// auto-fill token if remembered in this browser
const saved = localStorage.getItem('cjc_token');
if (saved) { document.getElementById('token').value = saved; loadConfig(); }
</script>
</body>
</html>`;
}
