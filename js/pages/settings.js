import { PROJECT } from '../config.js';
import {
  getState, saveState, resetToDemoState, getStorageStats, exportBackupJson, importBackupJson
} from '../storage.js';
import { syncFromCloud, flushOfflineQueue, verifyEditorPassword } from '../api.js';
import { escapeHtml, toast, copyText, downloadBlob } from '../utils.js';

let cachedGasCode = '';

async function loadGasCodeText() {
  if (cachedGasCode) return cachedGasCode;
  try {
    const res = await fetch('./gas/Code.gs');
    if (res.ok) {
      cachedGasCode = await res.text();
      return cachedGasCode;
    }
  } catch (e) {}
  return '// 請開啟 GitHub 專案中的 gas/Code.gs 檔案';
}

export async function renderSettings(container, state) {
  const stats = getStorageStats();
  const gasCodeText = await loadGasCodeText();
  const baseHref = window.location.href.split('#')[0].split('?')[0];
  const shareUrl = state.settings.gasApiUrl
    ? `${baseHref}?api=${encodeURIComponent(state.settings.gasApiUrl)}`
    : '';

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px;">
      <section class="card">
        <div class="card-header">
          <h3 class="card-title">☁️ 串接您的 Google 試算表後台（台北富邦_工地現況看板）</h3>
          <a href="${PROJECT.sheetUrl}" target="_blank" rel="noopener" class="btn btn-sm">📑 開啟原 Google 試算表 ↗</a>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="form-grid" style="grid-template-columns:2fr 1fr;">
            <div class="field">
              <label for="set-gas-url">Apps Script 網頁應用程式網址 (/exec)</label>
              <input id="set-gas-url" class="input mono" value="${escapeHtml(state.settings.gasApiUrl || '')}"
                placeholder="https://script.google.com/macros/s/AKfycb.../exec" />
            </div>
            <div class="field">
              <label for="set-username">預設填表人員姓名</label>
              <input id="set-username" class="input" value="${escapeHtml(state.settings.userName || '')}" placeholder="例：張瑋哲" />
            </div>
          </div>

          <div class="chips-row">
            <button type="button" class="btn btn-primary" id="btn-save-and-test">🔌 儲存設定並立即同步試算表</button>
            ${shareUrl ? `<button type="button" class="btn btn-navy" id="btn-copy-share">🔗 複製團隊免設定分享連結</button>` : ''}
            ${state.settings.gasApiUrl ? `<button type="button" class="btn btn-ghost" id="btn-clear-api">清除連線</button>` : ''}
          </div>

          ${shareUrl ? `
            <div style="background:var(--bg-muted);border:1px solid var(--border);border-radius:8px;padding:10px;font-size:0.8rem;">
              <strong>團隊專屬連結（傳到 LINE 群組，大家點開即自動連動試算表，不需再貼網址）：</strong>
              <div class="mono" style="word-break:break-all;margin-top:4px;color:var(--brand-navy);">${escapeHtml(shareUrl)}</div>
            </div>
          ` : ''}

          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
            <span class="pill ${state.offlineQueue.length ? 'pill-amber' : 'pill-green'}">
              待補傳離線寫入：${state.offlineQueue.length} 筆
            </span>
            ${state.offlineQueue.length ? `<button type="button" class="btn btn-sm btn-primary" id="btn-set-flush">☁️ 立即補傳至雲端</button>` : ''}
            <span style="font-size:0.8rem;color:var(--text-muted);">最後同步：${escapeHtml(state.settings.lastSyncAt || '尚未同步')}</span>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">📋 1 分鐘完成試算表連線步驟（完全保留原「現況看板 / 地下室看板 / 設定」）</h3>
          <div class="chips-row">
            <button type="button" class="btn btn-sm btn-primary" id="btn-copy-codegs">📋 一鍵複製 Code.gs</button>
            <button type="button" class="btn btn-sm" id="btn-dl-codegs">⬇ 下載 Code.gs</button>
          </div>
        </div>
        <div class="card-body">
          <ol style="margin:0 0 12px;padding-left:20px;font-size:0.88rem;line-height:1.7;">
            <li>開啟您的 Google 試算表「台北富邦_工地現況看板」→ 上方選單點選 <strong>擴充功能 → Apps Script</strong>。</li>
            <li>將下方 <code>Code.gs</code> 完整複製並貼上覆蓋原有內容，按 <strong>Ctrl+S 儲存</strong>。</li>
            <li>點選右上角 <strong>部署 → 新增部署作業 → 類型選「網頁應用程式」</strong>（執行身分選「我」，誰可以存取選「所有人」）。</li>
            <li>完成授權後複製產生的 <code>/exec</code> 網址貼入上方欄位，按「儲存設定並立即同步試算表」即完成！</li>
          </ol>
          <details>
            <summary style="cursor:pointer;font-weight:700;font-size:0.86rem;color:var(--brand-navy);">展開檢視完整 Code.gs 後端程式碼</summary>
            <pre style="margin-top:10px;max-height:320px;overflow:auto;background:#0f172a;color:#e2e8f0;padding:12px;border-radius:8px;font-size:0.76rem;" class="mono">${escapeHtml(gasCodeText)}</pre>
          </details>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">💾 本機儲存空間與完整備份還原</h3>
          <span class="mono" style="font-size:0.8rem;color:var(--text-muted);">已使用：${stats.kb} KB (${stats.mb} MB)</span>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
          <div class="chips-row">
            <select id="set-bak-policy" class="select" style="max-width:260px;">
              <option value="all">全部照片一起匯出</option>
              <option value="recent_30d">僅匯出最近 30 天照片</option>
              <option value="none">僅匯出文字紀錄（不含照片）</option>
            </select>
            <button type="button" class="btn btn-primary" id="btn-set-export">⬇ 匯出備份檔 (.json)</button>
            <label class="btn" style="cursor:pointer;">
              ⬆ 匯入備份檔還原
              <input type="file" id="inp-set-import" accept=".json,application/json" class="hidden" />
            </label>
            <button type="button" class="btn btn-danger" id="btn-set-reset" style="margin-left:auto;">↺ 重置本機示範資料</button>
          </div>
        </div>
      </section>
    </div>
  `;

  document.getElementById('btn-save-and-test')?.addEventListener('click', async () => {
    const url = document.getElementById('set-gas-url').value.trim();
    const userName = document.getElementById('set-username').value.trim() || '現場工程師';
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, gasApiUrl: url, userName }
    }), 'settings-save');

    if (!url) {
      toast('已儲存人員名稱（本機離線模式）', 'info');
      renderSettings(container, getState());
      return;
    }

    toast('正在測試 Google 試算表 API 連線...', 'info', 2000);
    const res = await syncFromCloud({ nocache: true });
    if (res.ok) {
      toast(`連線成功！已同步試算表 (${res.syncedAt})`, 'success');
      if (getState().settings.unlockedPassword) {
        await verifyEditorPassword(getState().settings.unlockedPassword);
      }
      renderSettings(container, getState());
    } else {
      toast(`連線失敗：${res.error || res.reason}（請確認部署權限為「所有人」）`, 'error', 4500);
    }
  });

  document.getElementById('btn-copy-share')?.addEventListener('click', async () => {
    const ok = await copyText(shareUrl);
    toast(ok ? '已複製團隊免設定專屬連結！' : '複製失敗', ok ? 'success' : 'error');
  });

  document.getElementById('btn-clear-api')?.addEventListener('click', () => {
    saveState((prev) => ({ ...prev, settings: { ...prev.settings, gasApiUrl: '', lastSyncAt: '' } }), 'clear-api');
    renderSettings(container, getState());
    toast('已切換回本機離線模式', 'info');
  });

  document.getElementById('btn-set-flush')?.addEventListener('click', async () => {
    const res = await flushOfflineQueue();
    toast(`已補傳 ${res.flushed} 筆，剩餘 ${res.remaining} 筆`, res.remaining === 0 ? 'success' : 'warn');
    renderSettings(container, getState());
  });

  document.getElementById('btn-copy-codegs')?.addEventListener('click', async () => {
    const ok = await copyText(gasCodeText);
    toast(ok ? '已複製完整 Code.gs 程式碼！' : '複製失敗', ok ? 'success' : 'error');
  });

  document.getElementById('btn-dl-codegs')?.addEventListener('click', () => {
    downloadBlob(new Blob([gasCodeText], { type: 'text/plain;charset=utf-8' }), 'Code.gs');
    toast('已下載 Code.gs', 'success');
  });

  document.getElementById('btn-set-export')?.addEventListener('click', () => {
    const policy = document.getElementById('set-bak-policy').value;
    const json = exportBackupJson(policy);
    downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), `Fubon_MEP_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    toast('已匯出 JSON 備份檔', 'success');
  });

  document.getElementById('inp-set-import')?.addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      importBackupJson(await f.text());
      toast('備份檔匯入還原成功！', 'success');
      renderSettings(container, getState());
    } catch (err) {
      toast('匯入失敗：' + err.message, 'error');
    }
  });

  document.getElementById('btn-set-reset')?.addEventListener('click', () => {
    resetToDemoState();
    toast('已重置為初始 Y2225701 示範資料', 'info');
    renderSettings(container, getState());
  });
}
