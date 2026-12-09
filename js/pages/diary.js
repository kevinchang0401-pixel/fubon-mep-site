import { MEP_TRADES, MEP_MACHINERY } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, todayIso, nowTimestamp, compressImageFile, exportWorkbook
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';

const WEATHERS = ['晴', '多雲', '陰', '雨', '大雨', '颱風'];
const WORK_STATES = ['正常施工', '上午停工', '下午停工', '全天停工'];

let draft = null;
let selectedId = '';

function makeEmptyDiary(dateStr, userName) {
  return {
    id: `DIARY-${dateStr}`,
    date: dateStr,
    weatherAM: '晴',
    weatherPM: '多雲',
    workStatus: '正常施工',
    workforce: {},
    machinery: [],
    workDone: '',
    issues: '',
    tomorrowPlan: '',
    reporter: userName || '機電現場工程師',
    photos: [],
    updatedAt: nowTimestamp()
  };
}

function buildDiaryEmailHtml(d) {
  const tradeRows = Object.entries(d.workforce || {})
    .filter(([, n]) => Number(n) > 0)
    .map(([k, n]) => `${escapeHtml(k)}：${n} 人`)
    .join('、') || '無出工紀錄';
  const totalMen = Object.values(d.workforce || {}).reduce((acc, v) => acc + Number(v || 0), 0);
  return `
    <h2>台北富邦產險總部 (Y2225701) — 機電工程每日施工紀錄</h2>
    <p><strong>施工日期：</strong>${escapeHtml(d.date)} ｜ <strong>天候：</strong>上午 ${escapeHtml(d.weatherAM)} ／ 下午 ${escapeHtml(d.weatherPM)} ｜ <strong>工況：</strong>${escapeHtml(d.workStatus)}</p>
    <p><strong>本日總出工：</strong>${totalMen} 人（${tradeRows}）</p>
    <p><strong>使用機具：</strong>${escapeHtml((d.machinery || []).join('、') || '無')}</p>
    <hr/>
    <h3>一、今日機電施作項目</h3>
    <pre style="font-family:inherit;white-space:pre-wrap;">${escapeHtml(d.workDone || '尚無填寫')}</pre>
    <h3>二、界面異常與待土建／平行包配合事項</h3>
    <pre style="font-family:inherit;white-space:pre-wrap;">${escapeHtml(d.issues || '無')}</pre>
    <h3>三、明日預定進場與查驗項目</h3>
    <pre style="font-family:inherit;white-space:pre-wrap;">${escapeHtml(d.tomorrowPlan || '無')}</pre>
    <p style="color:#64748b;font-size:12px;">填寫人：${escapeHtml(d.reporter)} ｜ 更新時間：${escapeHtml(d.updatedAt)}</p>
  `;
}

export function renderDiary(container, state) {
  const sorted = [...state.diaries].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!draft) {
    const initial = sorted[0] || makeEmptyDiary(todayIso(), state.settings.userName);
    draft = JSON.parse(JSON.stringify(initial));
    selectedId = draft.id;
  }

  const totalMen = Object.values(draft.workforce || {}).reduce((acc, v) => acc + Number(v || 0), 0);

  container.innerHTML = `
    <div class="split-2col">
      <div class="card sticky-panel no-print">
        <div class="card-header">
          <h3 class="card-title">📅 每日紀錄清單 (${sorted.length})</h3>
          <button type="button" class="btn btn-sm btn-primary" id="btn-new-diary">＋ 新增今日</button>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
          <div class="field" style="margin-bottom:6px;">
            <label for="diary-jump-date">切換／建立指定日期紀錄</label>
            <input type="date" id="diary-jump-date" class="input mono" value="${escapeHtml(draft.date)}" />
          </div>
          ${sorted.map((item) => {
            const men = Object.values(item.workforce || {}).reduce((a, b) => a + Number(b || 0), 0);
            const active = item.id === selectedId;
            return `
              <button type="button" class="btn" data-diary-id="${escapeHtml(item.id)}"
                style="justify-content:space-between;width:100%;text-align:left;${active ? 'border-color:var(--brand-blue);background:var(--brand-blue-soft);' : ''}">
                <span><strong class="mono">${escapeHtml(item.date)}</strong> · ${escapeHtml(item.workStatus)}</span>
                <span class="pill pill-gray">${men} 人</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">📝 機電工程施工日誌 — <span class="mono">${escapeHtml(draft.date)}</span></h3>
            <div style="font-size:0.78rem;color:var(--text-muted);">Y2225701 台北富邦產險總部新建機電工程</div>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm" id="btn-diary-print">🖨 列印 A4</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-diary-xlsx">📊 匯出 Excel</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-diary-email">📧 寄出日報</button>
          </div>
        </div>

        <div class="card-body" style="display:flex;flex-direction:column;gap:16px;">
          <div class="form-grid">
            <div class="field">
              <label>上午天候</label>
              <div class="chips-row">
                ${WEATHERS.map((w) => `<button type="button" class="chip-btn ${draft.weatherAM === w ? 'active' : ''}" data-wam="${w}">${w}</button>`).join('')}
              </div>
            </div>
            <div class="field">
              <label>下午天候</label>
              <div class="chips-row">
                ${WEATHERS.map((w) => `<button type="button" class="chip-btn ${draft.weatherPM === w ? 'active' : ''}" data-wpm="${w}">${w}</button>`).join('')}
              </div>
            </div>
            <div class="field">
              <label>工況狀態</label>
              <div class="chips-row">
                ${WORK_STATES.map((ws) => `<button type="button" class="chip-btn ${draft.workStatus === ws ? 'active' : ''}" data-ws="${ws}">${ws}</button>`).join('')}
              </div>
            </div>
          </div>

          <div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg-muted);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;flex-wrap:wrap;gap:6px;">
              <strong>👷 機電各工種出工人數統計</strong>
              <span class="pill pill-blue">本日總出工：${totalMen} 人</span>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;">
              ${MEP_TRADES.map((trade) => {
                const cnt = Number(draft.workforce?.[trade] || 0);
                return `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:#fff;border:1px solid var(--border);border-radius:8px;padding:6px 10px;">
                    <span style="font-size:0.82rem;font-weight:600;">${escapeHtml(trade)}</span>
                    <div style="display:flex;align-items:center;gap:4px;">
                      <button type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;" data-trade-dec="${escapeHtml(trade)}">−</button>
                      <span class="mono" style="min-width:22px;text-align:center;font-weight:700;">${cnt}</span>
                      <button type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;" data-trade-inc="${escapeHtml(trade)}">＋</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div class="field">
            <label>🛠 今日進場機具與檢測儀器（點擊快速切換）</label>
            <div class="chips-row">
              ${MEP_MACHINERY.map((m) => {
                const active = (draft.machinery || []).includes(m);
                return `<button type="button" class="chip-btn ${active ? 'active' : ''}" data-mach="${escapeHtml(m)}">${escapeHtml(m)}</button>`;
              }).join('')}
            </div>
          </div>

          <div class="field">
            <label for="d-workdone">一、今日機電施作項目（樓層／系統／位置）</label>
            <textarea id="d-workdone" class="textarea" rows="4" placeholder="例如：10F 空調冰水保溫進場、15F 消防撒水支管施工...">${escapeHtml(draft.workDone || '')}</textarea>
          </div>

          <div class="field">
            <label for="d-issues">二、介面異常與待總包／平行包配合事項</label>
            <textarea id="d-issues" class="textarea" rows="3" placeholder="例如：B1F 電盤室滲水、3F 廁所輕隔間單面板進度追蹤...">${escapeHtml(draft.issues || '')}</textarea>
          </div>

          <div class="field">
            <label for="d-tomorrow">三、明日預定進場與查驗／吊裝計畫</label>
            <textarea id="d-tomorrow" class="textarea" rows="3" placeholder="例如：RF 冷卻水塔吊裝管制、13F–16F 消防試壓會驗...">${escapeHtml(draft.tomorrowPlan || '')}</textarea>
          </div>

          <div class="form-grid" style="grid-template-columns:1fr 1fr;">
            <div class="field">
              <label for="d-reporter">填寫人員</label>
              <input id="d-reporter" class="input" value="${escapeHtml(draft.reporter || '')}" />
            </div>
            <div class="field">
              <label>📷 現場施工照片（自動壓縮）</label>
              <label class="btn" style="cursor:pointer;">
                📷 新增現場照片 (${(draft.photos || []).length})
                <input type="file" id="d-photo-input" accept="image/*" multiple class="hidden" />
              </label>
            </div>
          </div>

          ${(draft.photos || []).length ? `
            <div class="photo-grid">
              ${draft.photos.map((src, idx) => `
                <div class="photo-thumb-card">
                  <img src="${escapeHtml(src)}" alt="日誌照片 ${idx + 1}" />
                  <div class="photo-thumb-caption" style="display:flex;justify-content:space-between;align-items:center;">
                    <span>照片 #${idx + 1}</span>
                    <button type="button" class="btn btn-sm btn-ghost no-print" style="min-height:24px;padding:0 6px;color:var(--status-red);" data-del-dphoto="${idx}">刪除</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <div class="no-print" style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
            <button type="button" class="btn btn-primary" id="btn-save-diary">💾 儲存每日施工紀錄</button>
          </div>
        </div>
      </div>
    </div>
  `;

  function syncDraftInputs() {
    draft.workDone = document.getElementById('d-workdone')?.value || '';
    draft.issues = document.getElementById('d-issues')?.value || '';
    draft.tomorrowPlan = document.getElementById('d-tomorrow')?.value || '';
    draft.reporter = document.getElementById('d-reporter')?.value || '現場人員';
  }

  document.getElementById('btn-new-diary')?.addEventListener('click', () => {
    const today = todayIso();
    const existing = getState().diaries.find((d) => d.date === today);
    draft = existing ? JSON.parse(JSON.stringify(existing)) : makeEmptyDiary(today, state.settings.userName);
    selectedId = draft.id;
    renderDiary(container, getState());
  });

  document.getElementById('diary-jump-date')?.addEventListener('change', (e) => {
    const dt = e.target.value;
    if (!dt) return;
    const existing = getState().diaries.find((d) => d.date === dt);
    draft = existing ? JSON.parse(JSON.stringify(existing)) : makeEmptyDiary(dt, state.settings.userName);
    selectedId = draft.id;
    renderDiary(container, getState());
  });

  container.querySelectorAll('[data-diary-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = getState().diaries.find((d) => d.id === btn.dataset.diaryId);
      if (found) {
        draft = JSON.parse(JSON.stringify(found));
        selectedId = draft.id;
        renderDiary(container, getState());
      }
    });
  });

  container.querySelectorAll('[data-wam]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); draft.weatherAM = b.dataset.wam; renderDiary(container, getState()); }));
  container.querySelectorAll('[data-wpm]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); draft.weatherPM = b.dataset.wpm; renderDiary(container, getState()); }));
  container.querySelectorAll('[data-ws]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); draft.workStatus = b.dataset.ws; renderDiary(container, getState()); }));

  container.querySelectorAll('[data-trade-inc]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const k = b.dataset.tradeInc;
    draft.workforce[k] = Number(draft.workforce[k] || 0) + 1;
    renderDiary(container, getState());
  }));
  container.querySelectorAll('[data-trade-dec]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const k = b.dataset.tradeDec;
    draft.workforce[k] = Math.max(0, Number(draft.workforce[k] || 0) - 1);
    renderDiary(container, getState());
  }));

  container.querySelectorAll('[data-mach]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const m = b.dataset.mach;
    const set = new Set(draft.machinery || []);
    if (set.has(m)) set.delete(m); else set.add(m);
    draft.machinery = Array.from(set);
    renderDiary(container, getState());
  }));

  document.getElementById('d-photo-input')?.addEventListener('change', async (e) => {
    syncDraftInputs();
    const files = Array.from(e.target.files || []);
    for (const f of files.slice(0, 6)) {
      try {
        const b64 = await compressImageFile(f, 1200, 0.75);
        draft.photos = [...(draft.photos || []), b64];
      } catch (err) {}
    }
    renderDiary(container, getState());
  });

  container.querySelectorAll('[data-del-dphoto]').forEach((b) => {
    b.addEventListener('click', () => {
      syncDraftInputs();
      const idx = Number(b.dataset.delDphoto);
      draft.photos = (draft.photos || []).filter((_, i) => i !== idx);
      renderDiary(container, getState());
    });
  });

  document.getElementById('btn-diary-print')?.addEventListener('click', () => window.print());
  document.getElementById('btn-diary-xlsx')?.addEventListener('click', () => {
    syncDraftInputs();
    const rows = [
      ['日期', '上午天候', '下午天候', '工況', '總人數', '工種明細', '機具', '今日施作', '異常待辦', '明日計畫', '填寫人'],
      ...getState().diaries.map((d) => [
        d.date, d.weatherAM, d.weatherPM, d.workStatus,
        Object.values(d.workforce || {}).reduce((a, b) => a + Number(b || 0), 0),
        Object.entries(d.workforce || {}).filter(([, n]) => n > 0).map(([k, n]) => `${k}:${n}`).join('、'),
        (d.machinery || []).join('、'), d.workDone, d.issues, d.tomorrowPlan, d.reporter
      ])
    ];
    exportWorkbook([{ name: '機電每日紀錄', rows }], `台北富邦Y2225701_機電每日施工日誌_${draft.date}.xlsx`);
  });

  document.getElementById('btn-diary-email')?.addEventListener('click', () => {
    syncDraftInputs();
    openEmailDispatchModal({
      reportType: '機電每日施工日誌',
      subject: `【Y2225701 台北富邦機電】施工日報 (${draft.date})`,
      htmlBody: buildDiaryEmailHtml(draft)
    });
  });

  document.getElementById('btn-save-diary')?.addEventListener('click', async () => {
    syncDraftInputs();
    draft.updatedAt = nowTimestamp();
    const toSave = JSON.parse(JSON.stringify(draft));
    saveState((prev) => {
      const idx = prev.diaries.findIndex((d) => d.id === toSave.id);
      const nextDiaries = [...prev.diaries];
      if (idx >= 0) nextDiaries[idx] = toSave;
      else nextDiaries.unshift(toSave);
      return { ...prev, diaries: nextDiaries };
    }, 'diary-save');

    const res = await postToGas({
      action: 'saveRecord',
      sheetName: '每日紀錄',
      record: {
        id: toSave.id,
        date: toSave.date,
        weatherAM: toSave.weatherAM,
        weatherPM: toSave.weatherPM,
        workStatus: toSave.workStatus,
        workforceJson: JSON.stringify(toSave.workforce || {}),
        machineryJson: JSON.stringify(toSave.machinery || []),
        workDone: toSave.workDone,
        issues: toSave.issues,
        tomorrowPlan: toSave.tomorrowPlan,
        reporter: toSave.reporter,
        photosJson: JSON.stringify((toSave.photos || []).slice(0, 3))
      }
    });
    toast(res.localOnly ? '已儲存每日施工日誌（本機）' : (res.queued ? '已離線暫存日誌，連網自動同步' : '已儲存並同步至 Google 試算表！'), res.queued ? 'warn' : 'success');
  });
}
