import { DEFAULT_GAS_API_URL, PROJECT } from '../config.js';
import { EPC_TEMPLATES, getTemplateMeta } from '../templates.js';
import {
  getState, saveState, resetToDemoState, getStorageStats, exportBackupJson, importBackupJson, DEFAULT_FIELD_PERMISSIONS
} from '../storage.js';
import { syncFromCloud, flushOfflineQueue, verifyEditorPassword, postToGas, getCloudApiStatus, saveBillingToCloud } from '../api.js';
import { escapeHtml, toast, copyText, downloadBlob, nowTimestamp } from '../utils.js';
import { openUnlockModal } from '../app.js';
import { getBatchStaffList } from '../photo-batch-ai.js';

let cachedGasCode = '';

async function loadGasCodeText() {
  if (cachedGasCode) return cachedGasCode;
  try {
    const mod = await import('../gas-source.js');
    if (mod && mod.GAS_CODE_SOURCE) {
      cachedGasCode = mod.GAS_CODE_SOURCE;
      return cachedGasCode;
    }
  } catch (e) {}
  try {
    const res = await fetch('./gas/Code.gs');
    if (res.ok) {
      cachedGasCode = await res.text();
      return cachedGasCode;
    }
  } catch (e) {}
  return '// 請檢視 GitHub 專案中的 gas/Code.gs 檔案';
}

export async function renderSettings(container, state) {
  const isAdmin = Boolean(state.settings.isAdminUnlocked);
  const activeTplId = state.settings.activeTemplate || 'office_mep';
  const activeTplMeta = getTemplateMeta(activeTplId);
  const cloudStatus = getCloudApiStatus();

  if (!isAdmin) {
    const offlineCount = state.offlineQueue?.length || 0;
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px;">
        <section class="card" style="border:2px solid var(--brand-navy);">
          <div class="card-header" style="background:linear-gradient(90deg, #0b151e, #132333);color:#f8fafc;">
            <h3 class="card-title" style="color:#ffffff;">🔒 主系統設置已鎖定 — 僅限管理者修改</h3>
            <span class="pill pill-amber">現場人員唯讀保護中</span>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:14px;">
            <div style="padding:12px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:0.88rem;line-height:1.6;">
              本頁包含 <strong>EPC 專案模板切換、試算表雲端連線與 /exec 設定、Gmail 自動同步與 Drive 權限鎖定、預設人員／寄信名單、資料備份還原與重置快照</strong>，僅限專案管理者輸入密碼解鎖後檢視與修改。一般現場人員請直接使用左側選單進行現場拍照、待辦結案、日報出工、自主檢查與進料登記。
            </div>
            <div class="chips-row">
              <span class="pill pill-blue">目前專案模板：${activeTplMeta.icon} ${escapeHtml(activeTplMeta.name)}</span>
              <span class="pill ${cloudStatus === 'connected' ? 'pill-green' : 'pill-gray'}">同步狀態：${cloudStatus === 'connected' ? '🟢 雲端雙向連線正常' : (cloudStatus === 'offline' ? '📡 本機離線模式' : '🟢 已綁定專案後端')}</span>
              <span class="pill ${offlineCount ? 'pill-amber' : 'pill-green'}">待補傳離線紀錄：${offlineCount} 筆</span>
            </div>
            <div class="chips-row">
              <button type="button" class="btn btn-primary" id="btn-set-unlock-main">🔑 管理者密碼驗證解鎖</button>
              ${offlineCount ? `<button type="button" class="btn btn-navy" id="btn-set-flush">☁️ 立即補傳至雲端</button>` : ''}
            </div>
          </div>
        </section>
      </div>
    `;

    document.getElementById('btn-set-unlock-main')?.addEventListener('click', openUnlockModal);
    document.getElementById('btn-set-flush')?.addEventListener('click', async () => {
      const res = await flushOfflineQueue();
      toast(`已補傳 ${res.flushed} 筆，剩餘 ${res.remaining} 筆`, res.remaining === 0 ? 'success' : 'warn');
      renderSettings(container, getState());
    });
    return;
  }

  const stats = getStorageStats();
  const gasCodeText = await loadGasCodeText();
  const gmailMeta = state.settings.gmailSyncMeta || {};

  const statusBadge = cloudStatus === 'connected'
    ? '<span class="pill pill-green">🟢 雲端雙向連線正常</span>'
    : (cloudStatus === 'offline'
      ? '<span class="pill pill-gray">📡 本機離線模式</span>'
      : '<span class="pill pill-blue">☁️ 已固定指定官方試算表 /exec 引擎（免貼網址）</span>');

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:16px;">

      <section class="card" style="border:2px solid var(--status-green);background:#ecfdf5;">
        <div class="card-header" style="background:#d1fae5;">
          <h3 class="card-title" style="color:#065f46;">🔓 管理者已解鎖 — 可修改主系統設置</h3>
          <button type="button" class="btn btn-sm btn-navy" id="btn-set-relock-main">🔒 立即鎖定並返回現場人員模式</button>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">🎛️ EPC 統包專案模板模式（目前：${activeTplMeta.icon} ${escapeHtml(activeTplMeta.name)}）</h3>
          ${isAdmin
            ? `<span class="pill pill-green">🔓 管理者已解鎖（可切換模板）</span>`
            : `<button type="button" class="btn btn-sm btn-navy" id="btn-set-unlock-tpl">🔑 管理者解鎖切換</button>`}
        </div>
        <div class="card-body">
          <p style="margin-top:0;font-size:0.84rem;color:var(--text-secondary);">
            切換不同工程模板時，系統將動態調整對應的「工程系統別、設備規格庫、自主檢查表範本、施工日誌工種與機具」；此設定僅管理者可切換。
          </p>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
            ${Object.values(EPC_TEMPLATES).map((tpl) => {
              const isSelected = tpl.id === activeTplId;
              return `
                <button type="button" class="card" data-switch-tpl="${tpl.id}" ${isAdmin ? '' : 'disabled'}
                  style="text-align:left;padding:12px 14px;cursor:${isAdmin ? 'pointer' : 'not-allowed'};border:2px solid ${isSelected ? 'var(--brand-ark-dark)' : 'var(--border)'};background:${isSelected ? 'var(--brand-ark-soft)' : '#ffffff'};opacity:${isAdmin || isSelected ? '1' : '0.72'};">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
                    <strong style="font-size:0.95rem;">${tpl.icon} ${escapeHtml(tpl.name)}</strong>
                    ${isSelected ? `<span class="pill pill-blue" style="font-size:0.7rem;">使用中</span>` : ''}
                  </div>
                  <div style="font-size:0.76rem;color:var(--text-secondary);line-height:1.4;">${escapeHtml(tpl.tagline)}</div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      </section>

      ${isAdmin ? `
        <section class="card" id="admin-permissions-section" style="border:2px solid var(--brand-navy);">
          <div class="card-header" style="background:linear-gradient(90deg,#0b151e,#162a3d);color:#fff;flex-wrap:wrap;gap:8px;">
            <div>
              <h3 class="card-title" style="color:#ffffff;">🔐 現場人員編輯權限控管（管理者可隨時開關哪些項目開放人改）</h3>
              <div style="font-size:0.78rem;color:#cbd5e1;margin-top:2px;">管理者本人解鎖後永遠可編輯全系統；此處決定「未解鎖的現場同仁」可否修改各模組</div>
            </div>
            <div class="chips-row">
              <button type="button" class="btn btn-sm" id="btn-perm-lock-all">🔒 全部鎖定為僅管理者</button>
              <button type="button" class="btn btn-sm" id="btn-perm-default">↺ 恢復標準權限</button>
              <button type="button" class="btn btn-sm btn-primary" id="btn-perm-sync-cloud">☁️ 同步權限至雲端</button>
            </div>
          </div>
          <div class="card-body" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:10px;">
            ${[
              { key: 'boardEdit', icon: '📊', title: '工地現況看板：照片上傳與狀態更新', desc: '控制外部／現場人員是否可編輯看板現況、備註與上傳現場照片' },
              { key: 'todosEdit', icon: '📌', title: '會議與待辦追蹤：狀態更新與結案', desc: '控制現場人員是否可於手機/電腦更新待辦進度與標記結案' },
              { key: 'calendarEdit', icon: '📅', title: '進料與施工月曆：新增／編輯改期／刪除', desc: '控制現場人員是否可登記進料、改期協調或刪除排程' },
              { key: 'diaryEdit', icon: '👷', title: '每日施工與出工：日報與出工數登記', desc: '控制現場人員是否可填寫每日施工日誌與廠商出工人數' },
              { key: 'billingCells', icon: '💰', title: '工程計價：樓層格點選模擬 ＆ 畫筆記憶', desc: '關閉時僅您本人可點選記憶；開啟後現場人員也可模擬著色' },
              { key: 'billingPlanControls', icon: '🗓️', title: '工程計價：三個月標籤 ＆ 管理費連動', desc: '控制未解鎖人員是否可更改月份標籤與管理費自動連動開關' },
              { key: 'blockersEdit', icon: '🚨', title: '阻礙與時程提醒：進度更新與銷案', desc: '控制現場人員是否可更新阻礙處置說明或執行銷案' },
              { key: 'docsEdit', icon: '📁', title: '圖面・規範・週報：新增／編輯文件連結', desc: '控制現場人員是否可新增或修改圖面、規範與週報文件連結' },
              { key: 'specsEdit', icon: '📚', title: '樓層設備知識庫：編輯設備基準值', desc: '預設鎖定為唯讀防誤改，開啟後現場人員可修改設備規格數量' },
              { key: 'submittalsEdit', icon: '📑', title: '送審追蹤與歷程：新增／更新送審狀態', desc: '控制現場人員是否可登記送審紀錄與更新核定狀態' },
              { key: 'qaFieldEdit', icon: '✅', title: '自主檢查表：填寫檢查與照片上傳', desc: '控制現場人員是否可填寫自主檢查表 (✓/✗) 與簽名存檔' },
              { key: 'qaCenterEdit', icon: '🛡️', title: '品管管制中心：新增／更新品管追蹤', desc: '控制現場人員是否可修改品管管制項目與追蹤狀態' },
              { key: 'inspectEdit', icon: '📋', title: 'WIR 查驗與試壓：登記查驗與試壓紀錄', desc: '控制現場人員是否可新增或更新 WIR 查驗與試壓紀錄' },
              { key: 'defectsEdit', icon: '⚠️', title: '缺失改善 NCR：缺失登記與改善結案', desc: '控制現場人員是否可開立缺失、上傳改善照片與結案' },
              { key: 'plansEdit', icon: '📐', title: '平面圖巡查疊圖：手繪標註與缺失照片', desc: '控制現場人員是否可於平面圖手繪標註、定位銷案與附圖' },
              { key: 'reportsEdit', icon: '📧', title: '報表產出與寄送：產生報表與寄出信件', desc: '控制現場人員是否可使用報表產出與寄信功能' }
            ].map((item) => {
              const perms = { ...DEFAULT_FIELD_PERMISSIONS, ...(state.settings.fieldPermissions || {}) };
              const enabled = Boolean(perms[item.key]);
              return `
                <div style="border:1.5px solid ${enabled ? '#10b981' : '#cbd5e1'};background:${enabled ? '#ecfdf5' : '#f8fafc'};border-radius:10px;padding:10px 12px;display:flex;flex-direction:column;justify-content:space-between;gap:8px;">
                  <div>
                    <div style="font-weight:800;font-size:0.86rem;color:var(--brand-navy);">${item.icon} ${escapeHtml(item.title)}</div>
                    <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:3px;line-height:1.4;">${escapeHtml(item.desc)}</div>
                  </div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <span class="pill ${enabled ? 'pill-green' : 'pill-red'}" style="font-size:0.74rem;">
                      ${enabled ? '🟢 開放現場人員編輯' : '🔒 僅管理者可編輯'}
                    </span>
                    <button type="button" class="btn btn-sm ${enabled ? 'btn-navy' : 'btn-primary'}" data-perm-toggle="${item.key}">
                      ${enabled ? '改為僅管理者' : '開放給大家改'}
                    </button>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </section>

        <section class="card" id="admin-ai-batch-section" style="border:2px solid #059669;">
          <div class="card-header" style="background:#ecfdf5;flex-wrap:wrap;gap:8px;">
            <div>
              <h3 class="card-title" style="color:#065f46;">📷 照片牆 AI 批次上傳｜授權名單與費用紀錄（管理者專屬）</h3>
              <div style="font-size:0.76rem;color:#047857;">API Key 僅存各裝置本機瀏覽器，絕不寫入 GitHub 或試算表；預設已納入周春琛、丁旭坤、吳育穎</div>
            </div>
            ${(() => {
              const logs = state.aiUsageLogs || [];
              const totalTwd = logs.reduce((a, x) => a + Number(x.costTwd || 0), 0);
              const totalPhotos = logs.reduce((a, x) => a + Number(x.totalPhotos || 0), 0);
              return `<span class="pill pill-green mono">累計 ${totalPhotos} 張 ｜ NT$ ${totalTwd.toFixed(4)}</span>`;
            })()}
          </div>
          <div class="card-body" style="display:grid;gap:12px;">
            <div style="padding:10px 12px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <div>
                <div style="font-weight:800;font-size:0.84rem;color:var(--brand-navy);">批次辨識模式切換（可隨時切換）：</div>
                <div style="font-size:0.74rem;color:var(--text-secondary);">預設「方案 1 免費本機 OCR → 未辨識轉方案 2 Gemini 訂閱任務（NT$ 0）」；方案 3 API 保留於此供您隨時開啟。</div>
              </div>
              <div class="chips-row">
                ${(() => {
                  const curMode = state.settings.batchPhotoMode === 'gemini_api' ? 'gemini_api' : 'free_ocr';
                  return `
                    <button type="button" class="btn btn-sm ${curMode === 'free_ocr' ? 'btn-success' : ''}" data-batch-mode="free_ocr">🆓 方案 1 免費 OCR（預設）</button>
                    <button type="button" class="btn btn-sm ${curMode === 'gemini_api' ? 'btn-primary' : ''}" data-batch-mode="gemini_api">⚡ 方案 3 Gemini API</button>
                  `;
                })()}
              </div>
            </div>
            <div>
              <div style="font-weight:700;font-size:0.84rem;margin-bottom:6px;">允許使用 AI 批次上傳之洋基同仁名單：</div>
              <div class="chips-row" style="margin-bottom:8px;flex-wrap:wrap;">
                ${getBatchStaffList(state).map((name) => `
                  <span class="pill pill-blue" style="display:inline-flex;align-items:center;gap:4px;">
                    ${escapeHtml(name)}
                    <button type="button" data-ai-staff-del="${escapeHtml(name)}" style="border:none;background:transparent;cursor:pointer;color:#1e3a8a;font-weight:800;padding:0 2px;">×</button>
                  </span>
                `).join('')}
              </div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input id="inp-ai-staff-add" class="input" style="max-width:200px;" placeholder="輸入同仁姓名新增..." />
                <button type="button" class="btn btn-sm btn-primary" id="btn-ai-staff-add">＋ 新增授權同仁</button>
              </div>
            </div>
            <div>
              <div style="font-weight:700;font-size:0.84rem;margin-bottom:6px;">最近批次辨識費用明細（同步寫入試算表「AI辨識費用紀錄」）：</div>
              ${(state.aiUsageLogs || []).length ? `
                <div class="table-wrap" style="max-height:220px;overflow-y:auto;">
                  <table class="data-table" style="font-size:0.78rem;">
                    <thead><tr><th>時間</th><th>同仁</th><th>模型</th><th>張數 (成/敗)</th><th>Token (入/出)</th><th>費用 (NT$)</th></tr></thead>
                    <tbody>
                      ${(state.aiUsageLogs || []).slice(0, 30).map((lg) => `
                        <tr>
                          <td class="mono">${escapeHtml(lg.timestamp || '')}</td>
                          <td><strong>${escapeHtml(lg.operator || '')}</strong></td>
                          <td class="mono">${escapeHtml(lg.modelId || '')}</td>
                          <td class="mono">${lg.totalPhotos} (${lg.matchedCount}/${lg.failedCount})</td>
                          <td class="mono">${Number(lg.inputTokens || 0).toLocaleString()} / ${Number(lg.outputTokens || 0).toLocaleString()}</td>
                          <td class="mono" style="font-weight:700;color:#059669;">NT$ ${Number(lg.costTwd || 0).toFixed(4)}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              ` : `<div class="muted" style="font-size:0.82rem;">尚無批次 AI 辨識紀錄。</div>`}
            </div>
          </div>
        </section>

        <section class="card" id="admin-audit-section" style="border:2px solid var(--status-amber);background:#fffdf7;">
          <div class="card-header" style="background:#fef3c7;flex-wrap:wrap;gap:8px;">
            <h3 class="card-title">🔐 管理者專屬｜引用數據異常校正警示（一般現場人員完全不可見）</h3>
            <div class="chips-row">
              ${(() => {
                const pendingCnt = (state.adminAuditItems || []).filter((a) => a.status !== '已確認').length;
                return `<span class="pill ${pendingCnt ? 'pill-red' : 'pill-green'}">${pendingCnt ? `${pendingCnt} 項待確認` : '✓ 已全數確認'}</span>`;
              })()}
              <button type="button" class="btn btn-sm btn-success" id="btn-audit-confirm-all">✓ 全部標記已確認</button>
            </div>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
            <div style="padding:10px 12px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:0.82rem;line-height:1.55;">
              <strong>✅ 系統自動校正說明：</strong>前 3 項資料源差異（Drive 舊檔落差、491 列電子報雜訊、看板空白列）已於系統端與新版 Code.gs 自動過濾校正，前台統計與顯示皆不受影響；僅第 4 項「15F/16F 冰水幹管與 100R2 數量」屬工程設計會議追蹤事項。
            </div>
            ${(state.adminAuditItems || []).map((a) => `
              <div style="border:1px solid ${a.status === '已確認' ? '#a7f3d0' : 'var(--status-amber-border)'};border-radius:8px;padding:10px 12px;background:#ffffff;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
                  <strong>${escapeHtml(a.source)}</strong>
                  <div class="chips-row">
                    <span class="pill ${a.severity === '高' ? 'pill-red' : 'pill-amber'}">嚴重度：${escapeHtml(a.severity)}</span>
                    <button type="button" class="btn btn-sm ${a.status === '已確認' ? 'btn-success' : ''}" data-audit-toggle="${escapeHtml(a.id)}">
                      ${a.status === '已確認' ? '✓ 已確認處理' : '標記已校正'}
                    </button>
                  </div>
                </div>
                <div style="font-size:0.84rem;color:${a.status === '已確認' ? 'var(--text-secondary)' : '#991b1b'};margin-bottom:3px;"><strong>異常說明：</strong>${escapeHtml(a.issue)}</div>
                <div style="font-size:0.82rem;color:var(--text-secondary);"><strong>校正方案：</strong>${escapeHtml(a.suggestion)}</div>
              </div>
            `).join('')}
          </div>
        </section>

        <section class="card" style="border:1px solid var(--brand-ark);">
          <div class="card-header" style="background:var(--brand-ark-soft);">
            <h3 class="card-title">🤖 管理者專屬｜試算表擁有者寄信自動更新（近 2 日 8 類報告全自動解析）</h3>
            <span class="pill pill-blue">每 10 分鐘自動偵測近 2 日報告</span>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
            <p style="margin:0;font-size:0.85rem;color:var(--text-secondary);">
              當試算表擁有者寄出彙整報告信件時，系統每 10 分鐘自動偵測近 2 日報告信件並更新試算表（含每日 09:00 備援），完整解析 <code>2A/2B 全員待辦</code>、<code>會議與週報追蹤</code>、<code>送審紀錄</code>、<code>YKE 每日廠商出工比對</code>、<code>進料與設備月曆</code>、<code>品管管制 (NCR/WIR)</code> 與 <code>14 日阻礙與催料</code>；<strong>手機標記「已結案」或誤開自檢刪除均自動保留</strong>。
            </p>
            ${(gmailMeta.lastSyncAt || gmailMeta.triggerEnabledAt) ? `
              <div style="padding:9px 12px;border-radius:8px;background:var(--bg-muted);border:1px solid var(--border);font-size:0.8rem;display:flex;flex-direction:column;gap:3px;">
                <div>
                  ${gmailMeta.triggerEnabledAt ? `<span class="pill pill-green" style="font-size:0.72rem;">⚡ 已啟用自動偵測 (${escapeHtml(gmailMeta.triggerEnabledAt)})</span>` : `<span class="pill pill-gray" style="font-size:0.72rem;">尚未啟用背景觸發器</span>`}
                  ${gmailMeta.lastSyncAt ? `<span class="mono" style="margin-left:8px;">最近更新：${escapeHtml(gmailMeta.lastSyncAt)}</span>` : ''}
                </div>
                ${gmailMeta.lastSyncCounts ? `<div style="color:var(--text-secondary);">同步摘要：${escapeHtml(gmailMeta.lastSyncCounts)}</div>` : ''}
                ${gmailMeta.lastMtgSubject ? `<div style="color:var(--text-muted);">會議來源：${escapeHtml(gmailMeta.lastMtgSubject)}</div>` : ''}
                ${gmailMeta.lastTodoSubject ? `<div style="color:var(--text-muted);">待辦來源：${escapeHtml(gmailMeta.lastTodoSubject)}</div>` : ''}
              </div>
            ` : ''}
            <div class="chips-row">
              <button type="button" class="btn btn-primary" id="btn-admin-sync-gmail">📥 立即偵測最新寄信並更新試算表</button>
              <button type="button" class="btn btn-navy" id="btn-admin-setup-trigger">⚡ 啟用寄信自動更新（每 10 分鐘偵測）</button>
              <button type="button" class="btn" id="btn-admin-lock-drive">🔒 鎖定雲端圖面／規範禁止下載</button>
            </div>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h3 class="card-title">📋 管理者後台｜原地更新 Code.gs（保留完全相同 /exec 網址）</h3>
            <div class="chips-row">
              <button type="button" class="btn btn-sm btn-primary" id="btn-copy-codegs">📋 一鍵複製新版 Code.gs</button>
              <button type="button" class="btn btn-sm" id="btn-dl-codegs">⬇ 下載 Code.gs</button>
            </div>
          </div>
          <div class="card-body">
            <div style="padding:10px 12px;border-radius:8px;background:#ecfdf5;border:1px solid #a7f3d0;font-size:0.84rem;margin-bottom:10px;color:#065f46;">
              <strong>重要：</strong>本系統已永久綁定您原有的 <code>/exec</code> 網址，<strong>請務必使用「編輯原部署 → 建立新版本」</strong>，切勿按成新增部署，即可在不變更網址的情況下直接啟用雙向同步、樓層設備知識庫與每 10 分鐘寄信自動更新！
            </div>
            <ol style="margin:0 0 12px;padding-left:20px;font-size:0.86rem;line-height:1.7;">
              <li>開啟 Google 試算表「台北富邦_工地現況看板」→ <strong>擴充功能 → Apps Script</strong>。</li>
              <li>點擊上方「一鍵複製新版 Code.gs」，全選覆蓋原程式並按存檔 (Ctrl+S)。</li>
              <li>點選右上角 <strong>部署 → 管理部署作業 → 點擊原部署右側「編輯（鉛筆）」→ 版本選「建立新版本」→ 部署</strong>。</li>
              <li>重新整理 Google 試算表後，上方工具列會出現 <strong>「🏗️ YKE 工程助理」</strong> 選單，點擊 <strong>「⚡ 啟用寄信自動更新（每 10 分鐘偵測）」</strong> 完成一次性 Gmail 授權，之後每次寄出彙整報告信件即自動更新試算表與網站！</li>
            </ol>
            <details>
              <summary style="cursor:pointer;font-weight:700;font-size:0.85rem;color:var(--brand-navy);">展開檢視完整新版 Code.gs 後端程式碼</summary>
              <pre style="margin-top:10px;max-height:320px;overflow:auto;background:#0b151e;color:#d1fae5;padding:12px;border-radius:8px;font-size:0.76rem;" class="mono">${escapeHtml(gasCodeText)}</pre>
            </details>
          </div>
        </section>

        <section class="card">
          <div class="card-header">
            <h3 class="card-title">🛡️ 後台防篡改歷史快照紀錄 (${(state.auditLogs || []).length} 筆)</h3>
          </div>
          <div class="desktop-only">
            <div class="table-scroll-wrap" style="border:none;">
              <table class="data-table">
                <thead><tr><th>備份時間</th><th>工作表</th><th>鍵值</th><th>動作</th><th>操作角色 / 人員</th><th>變更前後摘要</th></tr></thead>
                <tbody>
                  ${(state.auditLogs || []).slice(0, 30).map((l) => `
                    <tr>
                      <td class="mono">${escapeHtml(l['備份時間'])}</td>
                      <td>${escapeHtml(l['工作表'])}</td>
                      <td class="mono">${escapeHtml(l['鍵值'])}</td>
                      <td><strong>${escapeHtml(l['動作'])}</strong></td>
                      <td>${escapeHtml(l['操作角色'])} · ${escapeHtml(l['操作者'])}</td>
                      <td style="font-size:0.78rem;">${escapeHtml(l['變更前舊值'] || '')} → ${escapeHtml(l['變更後新值'] || '')}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
            <div class="m-card-list">
              ${(state.auditLogs || []).slice(0, 30).map((l) => `
                <article class="m-card">
                  <div class="m-card-head">
                    <span class="pill pill-blue">${escapeHtml(l['工作表'])}</span>
                    <span class="mono" style="font-size:0.73rem;color:var(--text-muted);">${escapeHtml(l['備份時間'])}</span>
                  </div>
                  <div class="m-card-title">${escapeHtml(l['動作'])} · <span class="mono">${escapeHtml(l['鍵值'])}</span></div>
                  <div class="m-card-meta">${escapeHtml(l['操作角色'])} · ${escapeHtml(l['操作者'])}</div>
                  <div class="m-card-rule">${escapeHtml(l['變更前舊值'] || '')} → ${escapeHtml(l['變更後新值'] || '')}</div>
                </article>
              `).join('')}
            </div>
          </div>
        </section>
      ` : ''}

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">☁️ 試算表雲端連線與人員設定</h3>
          <a href="${PROJECT.sheetUrl}" target="_blank" rel="noopener" class="btn btn-sm">📑 開啟原 Google 試算表 ↗</a>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 12px;background:var(--bg-muted);border:1px solid var(--border);border-radius:8px;">
            <div>
              <div style="font-weight:700;font-size:0.86rem;">${statusBadge}</div>
              <div class="mono" style="font-size:0.73rem;color:var(--text-secondary);margin-top:4px;word-break:break-all;">綁定試算表 ID：${escapeHtml(PROJECT.sheetId)}</div>
              <div class="mono" style="font-size:0.73rem;color:var(--text-muted);margin-top:2px;word-break:break-all;">已指定唯一定址：${escapeHtml(DEFAULT_GAS_API_URL)}</div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" id="btn-save-and-test">↻ 立即同步試算表</button>
          </div>

          <div class="form-grid" style="grid-template-columns:1fr auto;align-items:end;">
            <div class="field">
              <label for="set-username">預設填寫人員姓名（記錄於現況更新、自主檢查與歷史備份）</label>
              <input id="set-username" class="input" value="${escapeHtml(state.settings.userName || '')}" placeholder="例：現場工程師" />
            </div>
            <button type="button" class="btn btn-navy" id="btn-save-username">💾 儲存人員姓名</button>
          </div>

          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
            <span class="pill ${state.offlineQueue.length ? 'pill-amber' : 'pill-green'}">待補傳離線寫入：${state.offlineQueue.length} 筆</span>
            ${state.offlineQueue.length ? `<button type="button" class="btn btn-sm btn-primary" id="btn-set-flush">☁️ 立即補傳至雲端</button>` : ''}
            <span style="font-size:0.8rem;color:var(--text-muted);">最後同步：${escapeHtml(state.settings.lastSyncAt || '已內建 12/15 v4.4 實料快照 (171圖 + 445待辦 + 37樓設備)')}</span>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">📧 個人本機預設寄信設定（免公開個資）</h3>
          <span class="pill pill-gray">僅存於本裝置與私人試算表</span>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
          <p style="margin:0;font-size:0.82rem;color:var(--text-secondary);">
            公開版網頁不預載個人 Email；可在此設定您常用的預設收件／副本信箱（亦會讀取私人試算表「寄件名單」分頁）。點擊「本機預設信箱寄出」時，會直接喚起您手機或電腦已登入的預設郵件程式寄信。
          </p>
          <div class="form-grid">
            <div class="field">
              <label for="set-mail-to">預設收件人 Email (To，多位以逗號分隔)</label>
              <input id="set-mail-to" class="input" value="${escapeHtml(state.settings.defaultMailTo || '')}" placeholder="請輸入預設收件信箱（例如公司信箱或專案主收件信箱）" />
            </div>
            <div class="field">
              <label for="set-mail-cc">預設副本 Email (Cc，選填)</label>
              <input id="set-mail-cc" class="input" value="${escapeHtml(state.settings.defaultMailCc || '')}" placeholder="選填（可留空或填個人備份信箱）" />
            </div>
          </div>
          <div>
            <button type="button" class="btn btn-navy" id="btn-save-mail-defaults">💾 儲存本機預設寄信名單</button>
          </div>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">💾 本機儲存空間與完整備份還原</h3>
          <span class="mono" style="font-size:0.8rem;color:var(--text-muted);">已使用：${stats.kb} KB (${stats.mb} MB)</span>
        </div>
        <div class="card-body">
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
            <button type="button" class="btn btn-danger" id="btn-set-reset" style="margin-left:auto;">↺ 重置本機資料快照</button>
          </div>
        </div>
      </section>
    </div>
  `;

  document.getElementById('btn-set-unlock-tpl')?.addEventListener('click', openUnlockModal);
  document.getElementById('btn-set-relock-main')?.addEventListener('click', () => {
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, unlockedPassword: '', isAdminUnlocked: false }
    }), 'auth');
    toast('已鎖定主系統設置並切換回現場人員保護模式', 'info');
  });

  container.querySelectorAll('[data-switch-tpl]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
      const nextTpl = btn.dataset.switchTpl;
      const meta = getTemplateMeta(nextTpl);
      saveState((prev) => ({
        ...prev,
        settings: { ...prev.settings, activeTemplate: nextTpl },
        auditLogs: [{
          備份時間: nowTimestamp(),
          工作表: '設定',
          鍵值: '系統模板模式',
          動作: '切換 EPC 模板',
          操作角色: '管理者',
          操作者: prev.settings.userName || '管理者',
          變更前舊值: prev.settings.activeTemplate,
          變更後新值: nextTpl
        }, ...(prev.auditLogs || [])]
      }), 'template-switch');

      await postToGas({ action: 'adminSaveTemplate', template: nextTpl });
      toast(`已切換為【${meta.name}】模板！`, 'success');
      renderSettings(container, getState());
    });
  });

  container.querySelectorAll('[data-perm-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
      const key = btn.dataset.permToggle;
      let nextEnabled = false;
      saveState((prev) => {
        const curPerms = { ...DEFAULT_FIELD_PERMISSIONS, ...(prev.settings?.fieldPermissions || {}) };
        nextEnabled = !curPerms[key];
        return {
          ...prev,
          settings: {
            ...prev.settings,
            fieldPermissions: { ...curPerms, [key]: nextEnabled }
          }
        };
      }, 'perm-toggle');
      toast(nextEnabled ? '🟢 已開放現場人員編輯此項目' : '🔒 已鎖定為僅管理者可編輯', 'info');
      renderSettings(container, getState());
    });
  });

  document.getElementById('btn-perm-lock-all')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const allLocked = Object.keys(DEFAULT_FIELD_PERMISSIONS).reduce((acc, k) => {
      acc[k] = false;
      return acc;
    }, {});
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, fieldPermissions: allLocked }
    }), 'perm-lock-all');
    toast('🔒 已將所有模組設為「僅管理者解鎖可編輯」', 'info');
    renderSettings(container, getState());
  });

  document.getElementById('btn-perm-default')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, fieldPermissions: { ...DEFAULT_FIELD_PERMISSIONS } }
    }), 'perm-default');
    toast('↺ 已恢復標準權限（計價僅管理者，現場進度開放同仁填寫）', 'info');
    renderSettings(container, getState());
  });

  document.getElementById('btn-perm-sync-cloud')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    toast('正在將權限設定同步至雲端試算表...', 'info', 2000);
    const st = getState();
    const res = await saveBillingToCloud({ ...st.billing, fieldPermissions: st.settings.fieldPermissions });
    if (res.ok) {
      toast('✅ 權限設定已同步至雲端！其他人重新整理或同步後將自動套用', 'success', 4200);
    } else {
      toast(`本機已儲存權限；雲端同步回應：${res.error || '請更新新版 Code.gs'}`, 'warn', 4200);
    }
  });

  document.getElementById('btn-audit-confirm-all')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    saveState((prev) => ({
      ...prev,
      adminAuditItems: (prev.adminAuditItems || []).map((a) => ({ ...a, status: '已確認' }))
    }), 'audit-update');
    toast('✅ 已將所有引用數據校正警示標記為已確認', 'success');
    renderSettings(container, getState());
  });

  container.querySelectorAll('[data-audit-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
      const id = btn.dataset.auditToggle;
      let target = null;
      saveState((prev) => ({
        ...prev,
        adminAuditItems: (prev.adminAuditItems || []).map((a) => {
          if (a.id !== id) return a;
          target = { ...a, status: a.status === '已確認' ? '待處理' : '已確認' };
          return target;
        })
      }), 'audit-update');
      if (target) await postToGas({ action: 'adminSaveAudit', item: target });
      renderSettings(container, getState());
    });
  });

  document.getElementById('btn-admin-sync-gmail')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    toast('正在從 Gmail 偵測最新寄信報告並寫入試算表...', 'info', 2500);
    const res = await postToGas({ action: 'adminSyncGmailReports' }, { queueOnFailure: false });
    if (res.ok) {
      await syncFromCloud({ nocache: true });
      toast(
        `已完成寄信同步（會議 ${res.meetingsUpdated || 0} 場、待辦 ${res.todosMerged || 0} 筆、群組 ${res.groupRowsUpdated || 0} 筆）`,
        'success',
        4200
      );
      renderSettings(container, getState());
    } else {
      toast(res.error || '請先於 Apps Script 原地更新新版 Code.gs', 'warn', 4200);
    }
  });

  document.getElementById('btn-admin-setup-trigger')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const res = await postToGas({ action: 'adminSetupDailyTrigger' }, { queueOnFailure: false });
    if (res.ok) {
      await syncFromCloud({ nocache: true });
      toast('已啟用寄信自動更新（每 10 分鐘偵測新報告＋每日 09:00 備援），之後寄信即自動更新試算表！', 'success', 4800);
      renderSettings(container, getState());
    } else {
      toast(res.error || '請先於 Apps Script 原地更新新版 Code.gs', 'warn', 4200);
    }
  });

  document.getElementById('btn-admin-lock-drive')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    toast('正在檢查並批次鎖定 Google Drive 圖面／規範／送審／計畫書禁止下載權限...', 'info', 3000);
    const res = await postToGas({ action: 'adminLockDriveReadOnly' }, { queueOnFailure: false });
    if (res.ok) {
      toast(res.message || `已完成鎖定 ${res.locked || 0} 份檔案禁止下載／複製！`, 'success', 5200);
    } else {
      toast(res.error || '請先於 Apps Script 原地更新新版 Code.gs', 'warn', 4200);
    }
  });

  document.getElementById('btn-save-username')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const userName = document.getElementById('set-username').value.trim() || '現場工程師';
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, userName }
    }), 'settings-save');
    toast(`已更新預設人員姓名為「${userName}」`, 'success');
  });

  document.getElementById('btn-save-mail-defaults')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const defaultMailTo = document.getElementById('set-mail-to')?.value.trim() || '';
    const defaultMailCc = document.getElementById('set-mail-cc')?.value.trim() || '';
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, defaultMailTo, defaultMailCc }
    }), 'mail-defaults');
    toast('已儲存本機預設寄件名單（僅存本機）', 'success');
  });

  document.getElementById('btn-save-and-test')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const userName = document.getElementById('set-username').value.trim() || '現場工程師';
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, userName }
    }), 'settings-save');

    toast('正在同步官方 Google 試算表...', 'info', 2000);
    const res = await syncFromCloud({ nocache: true });
    if (res.ok) {
      toast(`同步完成！已連線官方試算表 (${res.syncedAt})`, 'success');
      if (getState().settings.unlockedPassword) {
        await verifyEditorPassword(getState().settings.unlockedPassword);
      }
      renderSettings(container, getState());
    } else if (res.reason === 'pending_upgrade') {
      toast('已載入內建 12/15 v4.4 實料快照；請管理者於 Apps Script 原地更新新版 Code.gs 以啟用即時雙向 API。', 'info', 4800);
      renderSettings(container, getState());
    } else {
      toast(`同步失敗：${res.error || res.reason}`, 'error', 4200);
    }
  });

  document.getElementById('btn-set-flush')?.addEventListener('click', async () => {
    const res = await flushOfflineQueue();
    if (res.pendingUpgrade) {
      toast(`Apps Script 尚未更新新版 Code.gs，${res.remaining} 筆已去重並保留於本機`, 'warn', 4800);
    } else {
      toast(`已補傳 ${res.flushed} 筆，剩餘 ${res.remaining} 筆`, res.remaining === 0 ? 'success' : 'warn');
    }
    renderSettings(container, getState());
  });

  document.getElementById('btn-copy-codegs')?.addEventListener('click', async () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const ok = await copyText(gasCodeText);
    toast(ok ? '已複製完整新版 Code.gs 程式碼！' : '複製失敗', ok ? 'success' : 'error');
  });

  document.getElementById('btn-dl-codegs')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    downloadBlob(new Blob([gasCodeText], { type: 'text/plain;charset=utf-8' }), 'Code.gs');
    toast('已下載 Code.gs', 'success');
  });

  document.getElementById('btn-set-export')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const policy = document.getElementById('set-bak-policy').value;
    const json = exportBackupJson(policy);
    downloadBlob(new Blob([json], { type: 'application/json;charset=utf-8' }), `YKE_EPC_Backup_${new Date().toISOString().slice(0, 10)}.json`);
    toast('已匯出 JSON 備份檔', 'success');
  });

  document.getElementById('inp-set-import')?.addEventListener('change', async (e) => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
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

  container.querySelectorAll('[data-batch-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
      const nextMode = btn.dataset.batchMode === 'gemini_api' ? 'gemini_api' : 'free_ocr';
      const prev = getState();
      saveState({ ...prev, settings: { ...prev.settings, batchPhotoMode: nextMode } });
      toast(nextMode === 'free_ocr' ? '已切回「🆓 方案 1 免費本機 OCR（NT$ 0）」' : '已開啟「⚡ 方案 3 雲端 Gemini API」', 'success');
      renderSettings(container, getState());
    });
  });

  document.getElementById('btn-ai-staff-add')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    const name = document.getElementById('inp-ai-staff-add')?.value.trim();
    if (!name) return;
    const prev = getState();
    const nextList = Array.from(new Set([...getBatchStaffList(prev), name]));
    saveState({ ...prev, settings: { ...prev.settings, batchPhotoStaff: nextList } });
    toast(`已新增 AI 批次上傳授權同仁：${name}`, 'success');
    renderSettings(container, getState());
  });

  container.querySelectorAll('[data-ai-staff-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
      const target = btn.dataset.aiStaffDel;
      const prev = getState();
      const nextList = getBatchStaffList(prev).filter((n) => n !== target);
      saveState({ ...prev, settings: { ...prev.settings, batchPhotoStaff: nextList } });
      toast(`已移除授權同仁：${target}`, 'info');
      renderSettings(container, getState());
    });
  });

  document.getElementById('btn-set-reset')?.addEventListener('click', () => {
    if (!getState().settings.isAdminUnlocked) { openUnlockModal(); return; }
    resetToDemoState();
    toast('已還原為初始 171 張照片與 12/15 v4.4 專案實料快照', 'info');
    renderSettings(container, getState());
  });
}
