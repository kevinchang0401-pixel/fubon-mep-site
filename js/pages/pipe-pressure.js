import { getState, saveState } from '../storage.js';
import { postToGas, syncFromCloud } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, exportWorkbook, nowTimestamp, todayIso } from '../utils.js';

export const PIPE_PRESSURE_SYSTEMS = ['空調水', '消防', '消防灑水', '給水', '排水'];

export const PIPE_PRESSURE_FLOORS = [
  'R3F', 'R2F', 'R1F',
  '27F', '26F', '25F', '24F', '23F', '22F', '21F', '20F', '19F', '18F',
  '17F', '16F', '15F', '14F', '13F', '12F', '11F', '10F', '9F', '8F',
  '7F', '6F', '5F', '4F', '3F', '2F', '1F',
  'B1F', 'B2F', 'B3F', 'B4F', 'B5F'
];

export const PIPE_PRESSURE_STATUSES = [
  { label: '未完成', pct: 0, bg: '#ffffff', fg: '#64748b', light: 'gray' },
  { label: '試壓完成', pct: 100, bg: '#dcfce7', fg: '#166534', light: 'green' },
  { label: '有缺失', pct: 0, bg: '#fee2e2', fg: '#991b1b', light: 'red' }
];

function normalizePipeStatus(statusLabel) {
  const s = String(statusLabel || '').trim();
  if (s === '試壓完成' || s === '自主試壓合格' || s === '監造/業主會驗合格') return '試壓完成';
  if (s === '有缺失' || s === '異常/洩壓失敗') return '有缺失';
  return '未完成';
}

function getStatusMeta(statusLabel) {
  const norm = normalizePipeStatus(statusLabel);
  return PIPE_PRESSURE_STATUSES.find((s) => s.label === norm) || PIPE_PRESSURE_STATUSES[0];
}

export function renderPipePressureTab(hostEl, state, onRerender) {
  if (!hostEl) return;
  const grid = (state.pipePressureGrid && typeof state.pipePressureGrid === 'object') ? state.pipePressureGrid : {};

  const getCell = (fl, sys) => {
    const rec = grid[`${fl}|${sys}`];
    if (!rec) return { status: '未完成', pct: 0, pressure: '', date: '', note: '', issueNote: '', issueImpact: '', light: 'gray' };
    const status = normalizePipeStatus(rec.status);
    const meta = getStatusMeta(status);
    return {
      status,
      pct: meta.pct,
      pressure: rec.pressure || '',
      date: rec.date || '',
      note: rec.note || '',
      issueNote: rec.issueNote || '',
      issueImpact: rec.issueImpact || '',
      light: meta.light,
      updatedAt: rec.updatedAt || '',
      updatedBy: rec.updatedBy || ''
    };
  };

  const floorTotals = {};
  const sysTotals = {};
  const lightCounts = { green: 0, amber: 0, red: 0, gray: 0 };
  const redItems = [];
  PIPE_PRESSURE_SYSTEMS.forEach((s) => { sysTotals[s] = 0; });
  let grandSum = 0;
  const totalCells = PIPE_PRESSURE_FLOORS.length * PIPE_PRESSURE_SYSTEMS.length;

  PIPE_PRESSURE_FLOORS.forEach((fl) => {
    let fSum = 0;
    PIPE_PRESSURE_SYSTEMS.forEach((sys) => {
      const c = getCell(fl, sys);
      fSum += c.pct;
      sysTotals[sys] += c.pct;
      grandSum += c.pct;
      lightCounts[c.light] = (lightCounts[c.light] || 0) + 1;
      if (c.light === 'red') redItems.push({ floor: fl, system: sys, ...c });
    });
    floorTotals[fl] = Number((fSum / PIPE_PRESSURE_SYSTEMS.length).toFixed(1));
  });

  PIPE_PRESSURE_SYSTEMS.forEach((s) => {
    sysTotals[s] = Number((sysTotals[s] / PIPE_PRESSURE_FLOORS.length).toFixed(1));
  });
  const overallPct = totalCells > 0 ? Number((grandSum / totalCells).toFixed(1)) : 0;

  const openEditCellModal = (fl, sys) => {
    const cur = getCell(fl, sys);
    openModal({
      title: `🧪 修正／更新管路試壓進度 — ${fl} ${sys}`,
      maxWidth: '500px',
      bodyHtml: `
        <div class="field" style="margin-bottom:10px;">
          <label for="pp-m-status">試壓進度狀態（可直接修正狀態）</label>
          <select id="pp-m-status" class="select">
            ${PIPE_PRESSURE_STATUSES.map((st) => `<option value="${escapeHtml(st.label)}" ${cur.status === st.label ? 'selected' : ''}>${st.light === 'red' ? '🔴 ' : (st.light === 'green' ? '🟢 ' : (st.light === 'amber' ? '🟡 ' : '⚪ '))}${escapeHtml(st.label)} (${st.pct}%)</option>`).join('')}
          </select>
        </div>
        <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px;">
          <div class="field">
            <label for="pp-m-press">試壓壓力 (kg/cm² 或 psi)</label>
            <input id="pp-m-press" class="input mono" placeholder="例如：10.5 kg/cm²" value="${escapeHtml(cur.pressure)}" />
          </div>
          <div class="field">
            <label for="pp-m-date">試壓 / 會驗日期</label>
            <input id="pp-m-date" type="date" class="input mono" value="${escapeHtml(cur.date || todayIso())}" />
          </div>
        </div>
        <div class="field" style="margin-bottom:10px;">
          <label for="pp-m-note">一般備註（分段區域 / 持壓時間）</label>
          <input id="pp-m-note" class="input" placeholder="例如：持壓 2 小時無壓降" value="${escapeHtml(cur.note)}" />
        </div>
        <div style="padding:10px;border-radius:8px;background:#fef2f2;border:1px solid #fecaca;">
          <div style="font-weight:800;font-size:0.8rem;color:#991b1b;margin-bottom:6px;">🚨 異常紀錄（若為紅燈異常，請填寫說明與待解決問題）</div>
          <div class="field" style="margin-bottom:8px;">
            <label for="pp-m-issue">異常原因說明</label>
            <input id="pp-m-issue" class="input" placeholder="例如：B1F 主幹管法蘭接頭滲水洩壓" value="${escapeHtml(cur.issueNote)}" />
          </div>
          <div class="field">
            <label for="pp-m-impact">影響／壞處與需要解決的問題</label>
            <textarea id="pp-m-impact" class="textarea" rows="2" placeholder="例如：影響後續保溫包覆與天花板封板，需立即更換墊片並重新試壓">${escapeHtml(cur.issueImpact)}</textarea>
          </div>
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="pp-m-cancel">取消</button>
        <button type="button" class="btn btn-primary" id="pp-m-save">💾 儲存修正並同步試算表</button>
      `,
      onMount: () => {
        document.getElementById('pp-m-cancel')?.addEventListener('click', closeModal);
        document.getElementById('pp-m-save')?.addEventListener('click', async () => {
          const status = document.getElementById('pp-m-status').value;
          const meta = getStatusMeta(status);
          const pressure = document.getElementById('pp-m-press').value.trim();
          const date = document.getElementById('pp-m-date').value;
          const note = document.getElementById('pp-m-note').value.trim();
          const issueNote = document.getElementById('pp-m-issue').value.trim();
          const issueImpact = document.getElementById('pp-m-impact').value.trim();
          const who = getState().settings?.userName || '現場工程師';
          const ts = nowTimestamp();
          const rec = {
            key: `${fl}|${sys}`,
            floor: fl,
            system: sys,
            status,
            pct: meta.pct,
            pressure,
            date,
            note,
            issueNote,
            issueImpact,
            updatedAt: ts,
            updatedBy: who
          };
          saveState((prev) => ({
            ...prev,
            pipePressureGrid: {
              ...(prev.pipePressureGrid || {}),
              [`${fl}|${sys}`]: rec
            }
          }), 'pipe-pressure-update');
          closeModal();
          onRerender?.();
          toast(`已更新 ${fl} ${sys}：${status} (${meta.pct}%)，正在同步試算表...`, 'info', 2000);
          let res = await postToGas({ action: 'updatePipePressure', record: rec }, { queueOnFailure: false });
          if (!res.ok) {
            res = await postToGas({
              action: 'saveRecord',
              sheetName: '管路試壓進度表',
              record: { id: rec.key, ...rec }
            });
          }
          if (res.ok) {
            toast(`☁️ ${fl} ${sys} 已同步寫入後台試算表！`, 'success', 2600);
          } else {
            toast(`⚠️ ${fl} ${sys} 已儲存於本機（待雲端連線後自動補傳）`, 'warn', 3500);
          }
        });
      }
    });
  };

  hostEl.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-top:3px solid #0284c7;">
      <div class="card-header" style="padding:10px 14px;flex-wrap:wrap;gap:8px;">
        <div>
          <h3 class="card-title" style="font-size:1rem;">🧪 各系統管路試壓進度表（總進度：<span class="mono" style="color:var(--brand-ark-dark);">${overallPct.toFixed(1)}%</span>）</h3>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:2px;">
            左側為樓層、上方為 5 大管路系統（空調水／消防／消防灑水／給水／排水）；點擊任一格即可修正狀態、登記紅燈異常說明與對策，並同步試算表。
          </div>
          <div style="font-size:0.72rem;color:var(--brand-navy);font-weight:700;margin-top:4px;">
            試壓狀態：未完成 → 試壓完成（如有異常請選「有缺失」）
          </div>
        </div>
        <div class="chips-row no-print">
          <button type="button" class="btn btn-sm btn-navy" id="btn-pp-sync-sheet">☁️ 同步寫入後台試算表</button>
          <button type="button" class="btn btn-sm btn-success" id="btn-pp-export">📊 匯出試壓進度表 (.xlsx)</button>
        </div>
      </div>
      <div class="card-body" style="padding:8px 14px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;">
        <div class="chips-row" style="gap:6px;">
          <span class="pill pill-green mono">🟢 試壓完成 ${lightCounts.green}</span>
          <span class="pill pill-red mono">🔴 有缺失 ${lightCounts.red}</span>
          <span class="pill pill-gray mono">⚪ 未完成 ${lightCounts.gray}</span>
        </div>
        <div class="chips-row" style="gap:5px;">
          ${PIPE_PRESSURE_STATUSES.map((st) => `
            <span class="pill mono" style="background:${st.bg};color:${st.fg};border:1px solid #cbd5e1;font-size:0.7rem;">
              ${escapeHtml(st.label)} (${st.pct}%)
            </span>
          `).join('')}
        </div>
      </div>
    </div>

    ${redItems.length ? `
      <div class="card" style="margin-bottom:12px;border-left:4px solid #dc2626;background:#fef2f2;">
        <div class="card-header" style="padding:8px 14px;">
          <h3 class="card-title" style="font-size:0.9rem;color:#991b1b;">🚨 管路試壓異常警示明細（共 ${redItems.length} 處 — 點擊可查看說明與修正狀態）</h3>
        </div>
        <div class="card-body" style="padding:8px 14px;display:flex;flex-direction:column;gap:6px;">
          ${redItems.map((it) => `
            <div data-pp-pressure="${escapeHtml(it.floor)}|${escapeHtml(it.system)}" style="padding:8px 10px;background:#fff;border:1px solid #fecaca;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <strong style="color:#991b1b;">🔴 ${escapeHtml(it.floor)} · ${escapeHtml(it.system)}</strong>
                <div style="font-size:0.8rem;color:var(--text-primary);margin-top:2px;"><strong>異常說明：</strong>${escapeHtml(it.issueNote || it.note || '尚未填寫說明')}</div>
                ${it.issueImpact ? `<div style="font-size:0.76rem;color:#b91c1c;"><strong>影響／待解決：</strong>${escapeHtml(it.issueImpact)}</div>` : ''}
              </div>
              <span class="btn btn-sm btn-primary">✎ 修正狀態 / 查看</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    <div class="card">
      <div class="table-scroll-wrap" style="max-height:560px;border:none;">
        <table class="data-table" style="font-size:0.78rem;">
          <thead style="position:sticky;top:0;z-index:2;background:#1e293b;color:#fff;">
            <tr>
              <th style="position:sticky;left:0;z-index:3;background:#0f172a;color:#fff;min-width:68px;">樓層</th>
              ${PIPE_PRESSURE_SYSTEMS.map((sys) => `<th style="text-align:center;min-width:124px;background:#1e293b;color:#fff;">${escapeHtml(sys)}</th>`).join('')}
              <th style="text-align:center;min-width:84px;background:#0f172a;color:#fff;">樓層合計</th>
            </tr>
          </thead>
          <tbody>
            ${PIPE_PRESSURE_FLOORS.map((fl) => `
              <tr>
                <td class="mono" style="position:sticky;left:0;background:#f1f5f9;font-weight:800;">${escapeHtml(fl)}</td>
                ${PIPE_PRESSURE_SYSTEMS.map((sys) => {
                  const c = getCell(fl, sys);
                  const meta = getStatusMeta(c.status);
                  const dot = meta.light === 'red' ? '🔴 ' : (meta.light === 'green' ? '🟢 ' : (meta.light === 'amber' ? '🟡 ' : ''));
                  return `
                    <td data-pp-pressure="${escapeHtml(fl)}|${escapeHtml(sys)}"
                      style="text-align:center;background:${meta.bg};color:${meta.fg};cursor:pointer;padding:6px 4px;border:1px solid ${meta.light === 'red' ? '#f87171' : '#e2e8f0'};"
                      title="點擊修正 ${escapeHtml(fl)} ${escapeHtml(sys)} 試壓進度${c.issueNote ? `｜異常：${escapeHtml(c.issueNote)}` : ''}">
                      <div style="font-weight:800;font-size:0.74rem;">${dot}${escapeHtml(c.status)}</div>
                      <div class="mono" style="font-size:0.7rem;opacity:0.9;">
                        ${c.pct}%${c.pressure ? ` · ${escapeHtml(c.pressure)}` : ''}
                      </div>
                    </td>
                  `;
                }).join('')}
                <td class="mono" style="text-align:center;font-weight:800;background:${floorTotals[fl] >= 80 ? '#a7f3d0' : (floorTotals[fl] > 0 ? '#fef3c7' : '#f8fafc')};border-left:2px solid #cbd5e1;">
                  ${floorTotals[fl].toFixed(1)}%
                </td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot style="position:sticky;bottom:0;z-index:2;background:#e2e8f0;font-weight:800;">
            <tr>
              <td style="position:sticky;left:0;background:#cbd5e1;">系統合計</td>
              ${PIPE_PRESSURE_SYSTEMS.map((sys) => `<td class="mono" style="text-align:center;">${sysTotals[sys].toFixed(1)}%</td>`).join('')}
              <td class="mono" style="text-align:center;background:#0284c7;color:#fff;">${overallPct.toFixed(1)}%</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  hostEl.querySelectorAll('[data-pp-pressure]').forEach((td) => {
    td.addEventListener('click', () => {
      const [fl, sys] = td.dataset.ppPressure.split('|');
      openEditCellModal(fl, sys);
    });
  });

  document.getElementById('btn-pp-sync-sheet')?.addEventListener('click', async () => {
    toast('正在雙向同步管路試壓進度表與後台試算表...', 'info', 2500);
    const localGrid = getState().pipePressureGrid || {};
    let res = await postToGas({
      action: 'syncPipePressureAll',
      grid: localGrid
    }, { queueOnFailure: false });
    if (!res.ok) {
      const entries = Object.values(localGrid);
      let okCount = 0;
      for (const rec of entries) {
        const r = await postToGas({
          action: 'saveRecord',
          sheetName: '管路試壓進度表',
          record: { id: rec.key, ...rec }
        }, { queueOnFailure: false });
        if (r.ok) okCount += 1;
      }
      if (okCount === entries.length && entries.length > 0) res = { ok: true };
    }
    const pull = await syncFromCloud({ nocache: true });
    onRerender?.();
    if (res.ok || pull.ok) {
      toast('✅ 已完成管路試壓進度表雙向同步！', 'success', 3200);
    } else {
      toast('⚠️ 雲端連線異常或 Apps Script 尚未更新，已保留本機最新紀錄，可點「匯出試壓進度表 (.xlsx)」備份。', 'warning', 4200);
    }
  });

  document.getElementById('btn-pp-export')?.addEventListener('click', () => {
    const matrixRows = [
      ['樓層', ...PIPE_PRESSURE_SYSTEMS, '樓層合計 (%)'],
      ...PIPE_PRESSURE_FLOORS.map((fl) => [
        fl,
        ...PIPE_PRESSURE_SYSTEMS.map((sys) => {
          const c = getCell(fl, sys);
          return `${c.status} (${c.pct}%)${c.pressure ? ` ${c.pressure}` : ''}${c.issueNote ? ` [異常:${c.issueNote}]` : ''}`;
        }),
        `${floorTotals[fl].toFixed(1)}%`
      ]),
      ['系統合計', ...PIPE_PRESSURE_SYSTEMS.map((sys) => `${sysTotals[sys].toFixed(1)}%`), `${overallPct.toFixed(1)}%`]
    ];
    const detailRows = [
      ['樓層', '系統', '試壓狀態', '燈號', '進度%', '試壓壓力', '試壓日期', '備註', '異常說明', '影響與待解決問題', '更新時間', '更新者'],
      ...Object.values(getState().pipePressureGrid || {}).map((r) => [
        r.floor, r.system, r.status, getStatusMeta(r.status).light, r.pct, r.pressure, r.date, r.note, r.issueNote || '', r.issueImpact || '', r.updatedAt, r.updatedBy
      ])
    ];
    exportWorkbook([
      { name: '管路試壓進度表', rows: matrixRows },
      { name: '試壓明細紀錄', rows: detailRows }
    ], `YKE_台北富邦_管路試壓進度表_${todayIso()}.xlsx`);
    toast('已匯出「管路試壓進度表 (.xlsx)」', 'success');
  });
}
