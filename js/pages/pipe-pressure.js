import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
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
  { label: '未試壓', pct: 0, bg: '#ffffff', fg: '#64748b' },
  { label: '配管準備中', pct: 25, bg: '#fef3c7', fg: '#92400e' },
  { label: '分段試壓中', pct: 50, bg: '#fde68a', fg: '#92400e' },
  { label: '自主試壓合格', pct: 80, bg: '#a7f3d0', fg: '#065f46' },
  { label: '監造/業主會驗合格', pct: 100, bg: '#34d399', fg: '#064e3b' }
];

function getStatusMeta(statusLabel) {
  return PIPE_PRESSURE_STATUSES.find((s) => s.label === statusLabel) || PIPE_PRESSURE_STATUSES[0];
}

export function renderPipePressureTab(hostEl, state, onRerender) {
  if (!hostEl) return;
  const grid = (state.pipePressureGrid && typeof state.pipePressureGrid === 'object') ? state.pipePressureGrid : {};

  const getCell = (fl, sys) => {
    const rec = grid[`${fl}|${sys}`];
    if (!rec) return { status: '未試壓', pct: 0, pressure: '', date: '', note: '' };
    const meta = getStatusMeta(rec.status);
    return {
      status: rec.status || '未試壓',
      pct: rec.pct !== undefined ? Number(rec.pct) : meta.pct,
      pressure: rec.pressure || '',
      date: rec.date || '',
      note: rec.note || '',
      updatedAt: rec.updatedAt || '',
      updatedBy: rec.updatedBy || ''
    };
  };

  const floorTotals = {};
  const sysTotals = {};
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
    });
    floorTotals[fl] = Number((fSum / PIPE_PRESSURE_SYSTEMS.length).toFixed(1));
  });

  PIPE_PRESSURE_SYSTEMS.forEach((s) => {
    sysTotals[s] = Number((sysTotals[s] / PIPE_PRESSURE_FLOORS.length).toFixed(1));
  });
  const overallPct = totalCells > 0 ? Number((grandSum / totalCells).toFixed(1)) : 0;

  hostEl.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-top:3px solid #0284c7;">
      <div class="card-header" style="padding:10px 14px;flex-wrap:wrap;gap:8px;">
        <div>
          <h3 class="card-title" style="font-size:1rem;">🧪 各系統管路試壓進度表（整體進度：<span class="mono" style="color:var(--brand-ark-dark);">${overallPct.toFixed(1)}%</span>）</h3>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:2px;">
            左側為樓層、上方為 5 大管路系統（空調水／消防／消防灑水／給水／排水）；點擊任一格即可更新試壓狀態、壓力值與會驗日期，並同步試算表。
          </div>
        </div>
        <div class="chips-row no-print">
          <button type="button" class="btn btn-sm btn-navy" id="btn-pp-sync-sheet">☁️ 同步寫入後台試算表</button>
          <button type="button" class="btn btn-sm btn-success" id="btn-pp-export">📊 匯出試壓進度表 (.xlsx)</button>
        </div>
      </div>
      <div class="card-body" style="padding:8px 14px;border-top:1px solid var(--border);display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <span style="font-size:0.76rem;font-weight:700;color:var(--text-secondary);">進度圖例：</span>
        ${PIPE_PRESSURE_STATUSES.map((st) => `
          <span class="pill mono" style="background:${st.bg};color:${st.fg};border:1px solid #cbd5e1;font-size:0.72rem;">
            ${escapeHtml(st.label)} (${st.pct}%)
          </span>
        `).join('')}
      </div>
    </div>

    <div class="card">
      <div class="table-scroll-wrap" style="max-height:560px;border:none;">
        <table class="data-table" style="font-size:0.78rem;">
          <thead style="position:sticky;top:0;z-index:2;background:#1e293b;color:#fff;">
            <tr>
              <th style="position:sticky;left:0;z-index:3;background:#0f172a;color:#fff;min-width:68px;">樓層</th>
              ${PIPE_PRESSURE_SYSTEMS.map((sys) => `<th style="text-align:center;min-width:118px;background:#1e293b;color:#fff;">${escapeHtml(sys)}</th>`).join('')}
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
                  return `
                    <td data-pp-pressure="${escapeHtml(fl)}|${escapeHtml(sys)}"
                      style="text-align:center;background:${meta.bg};color:${meta.fg};cursor:pointer;padding:6px 4px;border:1px solid #e2e8f0;"
                      title="點擊更新 ${escapeHtml(fl)} ${escapeHtml(sys)} 試壓進度">
                      <div style="font-weight:800;font-size:0.75rem;">${escapeHtml(c.status)}</div>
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
      const cur = getCell(fl, sys);
      openModal({
        title: `🧪 更新管路試壓進度 — ${fl} ${sys}`,
        maxWidth: '460px',
        bodyHtml: `
          <div class="field" style="margin-bottom:10px;">
            <label for="pp-m-status">試壓進度狀態</label>
            <select id="pp-m-status" class="select">
              ${PIPE_PRESSURE_STATUSES.map((st) => `<option value="${escapeHtml(st.label)}" ${cur.status === st.label ? 'selected' : ''}>${escapeHtml(st.label)} (${st.pct}%)</option>`).join('')}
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
          <div class="field">
            <label for="pp-m-note">備註（分段區域 / 持壓時間）</label>
            <input id="pp-m-note" class="input" placeholder="例如：持壓 2 小時無壓降" value="${escapeHtml(cur.note)}" />
          </div>
        `,
        footerHtml: `
          <button type="button" class="btn" id="pp-m-cancel">取消</button>
          <button type="button" class="btn btn-primary" id="pp-m-save">💾 儲存並同步試算表</button>
        `,
        onMount: () => {
          document.getElementById('pp-m-cancel')?.addEventListener('click', closeModal);
          document.getElementById('pp-m-save')?.addEventListener('click', async () => {
            const status = document.getElementById('pp-m-status').value;
            const meta = getStatusMeta(status);
            const pressure = document.getElementById('pp-m-press').value.trim();
            const date = document.getElementById('pp-m-date').value;
            const note = document.getElementById('pp-m-note').value.trim();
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
            toast(`已更新 ${fl} ${sys}：${status} (${meta.pct}%)`, 'success');
            await postToGas({ action: 'updatePipePressure', record: rec });
          });
        }
      });
    });
  });

  document.getElementById('btn-pp-sync-sheet')?.addEventListener('click', async () => {
    toast('正在將管路試壓進度表同步寫入後台試算表...', 'info', 2500);
    const res = await postToGas({
      action: 'syncPipePressureAll',
      grid: getState().pipePressureGrid || {}
    }, { queueOnFailure: false });
    if (res.ok) {
      toast('✅ 已同步寫入後台試算表「管路試壓進度表」！', 'success', 3500);
    } else {
      toast('試算表 Apps Script 尚未更新，可先點「匯出試壓進度表 (.xlsx)」直接下載貼上。', 'warning', 4200);
    }
  });

  document.getElementById('btn-pp-export')?.addEventListener('click', () => {
    const matrixRows = [
      ['樓層', ...PIPE_PRESSURE_SYSTEMS, '樓層合計 (%)'],
      ...PIPE_PRESSURE_FLOORS.map((fl) => [
        fl,
        ...PIPE_PRESSURE_SYSTEMS.map((sys) => {
          const c = getCell(fl, sys);
          return `${c.status} (${c.pct}%)${c.pressure ? ` ${c.pressure}` : ''}`;
        }),
        `${floorTotals[fl].toFixed(1)}%`
      ]),
      ['系統合計', ...PIPE_PRESSURE_SYSTEMS.map((sys) => `${sysTotals[sys].toFixed(1)}%`), `${overallPct.toFixed(1)}%`]
    ];
    const detailRows = [
      ['樓層', '系統', '試壓狀態', '進度%', '試壓壓力', '試壓日期', '備註', '更新時間', '更新者'],
      ...Object.values(getState().pipePressureGrid || {}).map((r) => [
        r.floor, r.system, r.status, r.pct, r.pressure, r.date, r.note, r.updatedAt, r.updatedBy
      ])
    ];
    exportWorkbook([
      { name: '管路試壓進度表', rows: matrixRows },
      { name: '試壓明細紀錄', rows: detailRows }
    ], `YKE_台北富邦_管路試壓進度表_${todayIso()}.xlsx`);
    toast('已匯出「管路試壓進度表 (.xlsx)」', 'success');
  });
}
