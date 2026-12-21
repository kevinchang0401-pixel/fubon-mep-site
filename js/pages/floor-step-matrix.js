import {
  BOARD_FLOORS, BOARD_COLUMNS, CEILING_AREAS,
  getStatusLightDetail, getBoardStepIndex, getAreaStatusOptions,
  parseScheduleDateRange
} from '../config.js';
import { escapeHtml, exportWorkbook, todayIso, openModal, closeModal, copyText, toast } from '../utils.js';

const ui = {
  scope: 'ALL', // ALL | standard | basement
  floor: 'ALL',
  area: 'ALL',
  light: 'ALL',
  search: '',
  cols: {
    s1: true,
    s2: true,
    s3: true,
    s5: true,
    s6: true,
    c1: true,
    c2: true,
    c3: true,
    note: false
  }
};

// Trade definitions matching the sequential Check List order (with -> arrows in header)
const TRADE_DEFS = [
  { key: 's1', label: '單面板',     field: '達欣單面板',   stepPrefix: '單面板',         ceilingOnly: false },
  { key: 's2', label: '機電配管',   field: '洋基機電配管', stepPrefix: '機電配管',       ceilingOnly: false },
  { key: 's3', label: '雙面板',     field: '達欣雙面板',   stepPrefix: '雙面板',         ceilingOnly: false },
  { key: 's5', label: '批土',       field: '達欣批土',     stepPrefix: '批土',           ceilingOnly: false },
  { key: 's6', label: '移交匯僑',   field: '移交匯僑時間', stepPrefix: '移交匯僑',       ceilingOnly: false },
  { key: 'c1', label: '天花板骨架', field: '',             stepPrefix: '天花板骨架',     ceilingOnly: true },
  { key: 'c2', label: '天花板器具', field: '',             stepPrefix: '天花板器具安裝', ceilingOnly: true },
  { key: 'c3', label: '天花板蓋板', field: '',             stepPrefix: '天花板蓋板',     ceilingOnly: true }
];

function getTradeCellMeta(row, trade, refDate = new Date()) {
  const area = row['區域'] || '';
  if (trade.ceilingOnly && !CEILING_AREAS.includes(area)) {
    return { na: true, label: '—', bg: '#f8fafc', fg: '#cbd5e1', border: '#e2e8f0', light: 'gray' };
  }

  const list = getAreaStatusOptions(area);
  const stepIdx = getBoardStepIndex(row['目前現況'], area);
  const firstIdx = list.findIndex((s) => s.startsWith(trade.stepPrefix + '-'));
  const lastIdx = (() => {
    let last = -1;
    list.forEach((s, i) => { if (s.startsWith(trade.stepPrefix + '-')) last = i; });
    return last;
  })();

  const schedStr = trade.field ? String(row[trade.field] || '').trim() : '';
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const range = parseScheduleDateRange(schedStr, today);
  const isOverdue = Boolean(range && today > range.end);

  // Completed this stage (either step moved past it or schedule explicitly says 完成)
  if ((lastIdx >= 0 && stepIdx > lastIdx) || (stepIdx === lastIdx && lastIdx >= 0) || schedStr === '完成') {
    return {
      na: false,
      code: 'done',
      label: '查驗完成',
      bg: '#dcfce7',
      fg: '#166534',
      border: '#86efac',
      light: 'green'
    };
  }

  // Currently inside this stage
  if (firstIdx >= 0 && stepIdx >= firstIdx && stepIdx <= lastIdx) {
    const curOpt = list[stepIdx] || '';
    const subLabel = curOpt.split('-')[1] || '進行中';
    if (isOverdue) {
      return {
        na: false,
        code: 'overdue',
        label: `${subLabel}(逾期)`,
        bg: '#fee2e2',
        fg: '#991b1b',
        border: '#f87171',
        light: 'red'
      };
    }
    return {
      na: false,
      code: subLabel === '未完成' ? 'todo' : 'doing',
      label: subLabel,
      bg: subLabel === '未完成' ? '#f1f5f9' : '#fef3c7',
      fg: subLabel === '未完成' ? '#475569' : '#92400e',
      border: subLabel === '未完成' ? '#cbd5e1' : '#fcd34d',
      light: subLabel === '未完成' ? 'gray' : 'amber'
    };
  }

  // Future stage relative to current step
  if (isOverdue) {
    return {
      na: false,
      code: 'overdue',
      label: '未進場(逾期)',
      bg: '#fee2e2',
      fg: '#991b1b',
      border: '#f87171',
      light: 'red'
    };
  }
  return {
    na: false,
    code: 'wait',
    label: '未完成',
    bg: '#f8fafc',
    fg: '#64748b',
    border: '#e2e8f0',
    light: 'gray'
  };
}

function buildDelayReportText(state, refDate = new Date()) {
  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const d1 = []; // 輕隔間單封延遲樓層
  const d2 = []; // 洋基配管延遲樓層
  const d3 = []; // 雙面板/批土延遲樓層
  const d4 = []; // 匯僑延遲樓層 (移交/天花板)
  const dBase = []; // 地下室/機房

  (state.boardRows || []).forEach((r) => {
    const area = r['區域'] || '';
    const detail = getStatusLightDetail(r['目前現況'], r, refDate);
    const stepIdx = getBoardStepIndex(r['目前現況'], area);
    const list = getAreaStatusOptions(area);

    const checkOverdue = (field, prefix) => {
      const sched = String(r[field] || '').trim();
      if (!sched || sched === '完成') return false;
      const range = parseScheduleDateRange(sched, today);
      if (!range || today <= range.end) return false;
      const lastIdx = (() => {
        let l = -1;
        list.forEach((s, i) => { if (s.startsWith(prefix + '-')) l = i; });
        return l;
      })();
      return lastIdx >= 0 ? stepIdx < lastIdx : true;
    };

    const tag = `${r['樓層']} ${r['分區']}·${area}`;
    if (checkOverdue('達欣單面板', '單面板')) {
      d1.push(`${tag}：單面板排程 ${r['達欣單面板']}｜現況：${r['目前現況'] || '未設定'}`);
    }
    if (checkOverdue('洋基機電配管', '機電配管')) {
      d2.push(`${tag}：配管排程 ${r['洋基機電配管']}｜現況：${r['目前現況'] || '未設定'}`);
    }
    if (checkOverdue('達欣雙面板', '雙面板') || checkOverdue('達欣批土', '批土')) {
      d3.push(`${tag}：雙面板 ${r['達欣雙面板'] || '-'} / 批土 ${r['達欣批土'] || '-'}｜現況：${r['目前現況'] || '未設定'}`);
    }
    if (checkOverdue('移交匯僑時間', '移交匯僑')) {
      d4.push(`${tag}：移交匯僑 ${r['移交匯僑時間']}｜現況：${r['目前現況'] || '未設定'}`);
    } else if (detail.light === 'red' && /天花板|移交|匯僑/.test(r['目前現況'] || '')) {
      d4.push(`${tag}：${detail.reason}｜現況：${r['目前現況']}`);
    }
  });

  (state.basementRows || []).forEach((b) => {
    const detail = getStatusLightDetail(b['目前現況'], b, refDate);
    if (detail.light === 'red') {
      dBase.push(`${b['樓層']} ${b['區域']}：${detail.reason}｜現況：${b['目前現況'] || '未設定'}`);
    }
  });

  const fmtSection = (title, items) =>
    `■ ${title}（${items.length} 處）：\n` + (items.length ? items.map((x, i) => `${i + 1}. ${x}`).join('\n') : '（無延遲項目）');

  return [
    `【台北富邦 Y2225701 裝修介面延遲狀態彙整】${todayIso()}`,
    '',
    fmtSection('輕隔間單封延遲樓層（達欣）', d1),
    '',
    fmtSection('洋基配管延遲樓層（洋基）', d2),
    '',
    fmtSection('雙面板／批土延遲樓層（達欣）', d3),
    '',
    fmtSection('匯僑延遲樓層（移交匯僑／天花板）', d4),
    '',
    fmtSection('地下室與機房延遲區', dBase)
  ].join('\n');
}

function openDelayCopyModal(state) {
  const txt = buildDelayReportText(state);
  openModal({
    title: '🚨 裝修介面延遲狀態彙整（可一鍵複製條列文字）',
    maxWidth: '720px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div style="font-size:0.8rem;color:var(--text-secondary);">
          自動依「排程到期日 vs 今日日期」與「施工步驟狀態」分組列出輕隔間單封、洋基配管、雙面板/批土與匯僑延遲樓層（純條列文字，可直接貼至 LINE 群組或郵件）。
        </div>
        <textarea id="fsm-delay-text" class="textarea mono" rows="16" style="font-size:0.8rem;line-height:1.5;">${escapeHtml(txt)}</textarea>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm btn-primary" id="btn-fsm-copy-delay">📋 複製全部條列文字</button>
      <button type="button" class="btn btn-sm" id="btn-fsm-close-delay">關閉</button>
    `,
    onMount: () => {
      document.getElementById('btn-fsm-close-delay')?.addEventListener('click', closeModal);
      document.getElementById('btn-fsm-copy-delay')?.addEventListener('click', async () => {
        const val = document.getElementById('fsm-delay-text')?.value || txt;
        await copyText(val);
        toast('✅ 已複製全部延遲樓層條列文字！', 'success');
      });
    }
  });
}

export function renderFloorStepMatrixTab(hostEl, state, onEditRow) {
  if (!hostEl) return;

  const stdRows = (state.boardRows || []).map((r) => ({ ...r, _isBasement: false }));
  const baseRows = (state.basementRows || []).map((b) => ({ ...b, _isBasement: true, '分區': '地下室/機房' }));
  const combinedAll = ui.scope === 'standard'
    ? stdRows
    : (ui.scope === 'basement' ? baseRows : [...stdRows, ...baseRows]);

  const allFloors = Array.from(new Set([
    ...BOARD_FLOORS,
    ...baseRows.map((b) => b['樓層']).filter(Boolean)
  ])).filter((fl) => combinedAll.some((r) => r['樓層'] === fl));

  const allAreas = Array.from(new Set([
    ...BOARD_COLUMNS.map((c) => c.area),
    ...baseRows.map((b) => b['區域']).filter(Boolean)
  ]));

  const preLight = combinedAll.filter((r) => {
    if (ui.floor !== 'ALL' && r['樓層'] !== ui.floor) return false;
    if (ui.area !== 'ALL' && r['區域'] !== ui.area) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      const hay = `${r['樓層']} ${r['分區'] || ''} ${r['區域']} ${r['目前現況']} ${r['達欣單面板'] || ''} ${r['洋基機電配管'] || ''} ${r['達欣雙面板'] || ''} ${r['達欣批土'] || ''} ${r['移交匯僑時間'] || ''} ${r['土建移交時間'] || ''} ${r['備註'] || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const lightCounts = { red: 0, amber: 0, green: 0, gray: 0 };
  const tradeDoneCounts = Object.fromEntries(TRADE_DEFS.map((t) => [t.key, 0]));
  let totalStepPct = 0;

  preLight.forEach((r) => {
    const d = getStatusLightDetail(r['目前現況'], r);
    lightCounts[d.light] += 1;
    const area = r['區域'] || '';
    const list = getAreaStatusOptions(area);
    const sIdx = getBoardStepIndex(r['目前現況'], area);
    totalStepPct += Math.max(0, ((sIdx + 1) / list.length) * 100);
    if (!r._isBasement) {
      TRADE_DEFS.forEach((t) => {
        if (getTradeCellMeta(r, t).code === 'done') tradeDoneCounts[t.key] += 1;
      });
    }
  });

  const avgPct = preLight.length ? (totalStepPct / preLight.length) : 0;
  const shownRows = preLight.filter((r) => ui.light === 'ALL' || getStatusLightDetail(r['目前現況'], r).light === ui.light);

  const floorOrderMap = new Map(allFloors.map((f, i) => [f, i]));
  const areaOrderMap = new Map(BOARD_COLUMNS.map((c, i) => [c.area, i]));
  const sortedRows = [...shownRows].sort((a, b) => {
    if (a._isBasement !== b._isBasement) return a._isBasement ? 1 : -1;
    const fa = floorOrderMap.get(a['樓層']) ?? 999;
    const fb = floorOrderMap.get(b['樓層']) ?? 999;
    if (fa !== fb) return fa - fb;
    return (areaOrderMap.get(a['區域']) ?? 99) - (areaOrderMap.get(b['區域']) ?? 99);
  });

  const isMobile = typeof window !== 'undefined' && window.innerWidth <= 767;
  const stickyStyle = isMobile
    ? 'margin-bottom:10px;border-top:3px solid var(--brand-ark);'
    : 'position:sticky;top:8px;z-index:6;margin-bottom:10px;border-top:3px solid var(--brand-ark);box-shadow:0 6px 18px rgba(15,23,42,0.10);';

  const activeTrades = TRADE_DEFS.filter((t) => ui.cols[t.key]);
  let lastFloorGroup = '';

  hostEl.innerHTML = `
    <div class="card" id="fsm-sticky-summary" style="${stickyStyle}">
      <div class="card-body" style="padding:10px 14px;display:flex;flex-direction:column;gap:8px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <strong style="font-size:0.92rem;color:var(--brand-navy);">🪜 裝修介面控管表</strong>
            <span class="pill pill-dark mono">總進度 ${avgPct.toFixed(1)}% (${preLight.length} 區)</span>
            <div style="width:100px;height:8px;background:#e2e8f0;border-radius:99px;overflow:hidden;">
              <div style="width:${Math.min(100, avgPct).toFixed(1)}%;height:100%;background:linear-gradient(90deg,#0f766e,#16a34a);"></div>
            </div>
          </div>
          <div class="chips-row">
            <button type="button" class="pill pill-red" data-fsm-light="red" style="cursor:pointer;${ui.light === 'red' ? 'outline:2px solid var(--status-red);' : ''}">🔴 延遲/異常 ${lightCounts.red}</button>
            <button type="button" class="pill pill-amber" data-fsm-light="amber" style="cursor:pointer;${ui.light === 'amber' ? 'outline:2px solid var(--status-amber);' : ''}">🟡 進行中 ${lightCounts.amber}</button>
            <button type="button" class="pill pill-green" data-fsm-light="green" style="cursor:pointer;${ui.light === 'green' ? 'outline:2px solid var(--status-green);' : ''}">🟢 查驗完成 ${lightCounts.green}</button>
            <button type="button" class="pill pill-gray" data-fsm-light="gray" style="cursor:pointer;${ui.light === 'gray' ? 'outline:2px solid var(--text-muted);' : ''}">⚪ 未完成 ${lightCounts.gray}</button>
          </div>
        </div>
        <div class="chips-row scroll-strip" style="font-size:0.72rem;gap:5px;">
          ${TRADE_DEFS.map((t, idx) => `
            <span class="pill pill-gray mono" style="background:#f8fafc;">${escapeHtml(t.label)} <strong>${tradeDoneCounts[t.key]}</strong></span>${idx < TRADE_DEFS.length - 1 ? '<span style="color:#94a3b8;font-weight:800;">→</span>' : ''}
          `).join('')}
        </div>
      </div>
    </div>

    <div class="card" style="margin-bottom:10px;">
      <div class="card-body" style="padding:10px 14px;display:flex;flex-direction:column;gap:8px;">
        <div class="chips-row scroll-strip" style="gap:6px;">
          <button type="button" class="chip-btn ${ui.scope === 'ALL' ? 'active' : ''}" data-fsm-scope="ALL">全部區域 (${stdRows.length + baseRows.length})</button>
          <button type="button" class="chip-btn ${ui.scope === 'standard' ? 'active' : ''}" data-fsm-scope="standard">🏢 標準層 1F–27F (${stdRows.length})</button>
          <button type="button" class="chip-btn ${ui.scope === 'basement' ? 'active' : ''}" data-fsm-scope="basement">🏭 地下室與機房 (${baseRows.length})</button>
          <button type="button" class="btn btn-sm btn-danger" id="btn-fsm-delay-modal" style="margin-left:auto;">🚨 一鍵彙整延遲狀態 (複製條列)</button>
        </div>

        <div class="filter-row" style="gap:8px;">
          <select id="fsm-flt-floor" class="select" style="min-width:120px;">
            <option value="ALL">全部樓層 (${allFloors.length})</option>
            ${allFloors.map((fl) => `<option value="${escapeHtml(fl)}" ${ui.floor === fl ? 'selected' : ''}>${escapeHtml(fl)}</option>`).join('')}
          </select>
          <select id="fsm-flt-area" class="select" style="min-width:130px;">
            <option value="ALL">全部小區域</option>
            ${allAreas.map((ar) => `<option value="${escapeHtml(ar)}" ${ui.area === ar ? 'selected' : ''}>${escapeHtml(ar)}</option>`).join('')}
          </select>
          <input id="fsm-search" class="input" style="min-width:170px;flex:1;" placeholder="搜尋樓層、區域、日期、備註..." value="${escapeHtml(ui.search)}" />
          <button type="button" class="btn btn-sm btn-primary" id="btn-fsm-export">📊 匯出裝修介面控管表 (.xlsx)</button>
        </div>

        <div class="chips-row" style="font-size:0.76rem;gap:10px;flex-wrap:wrap;">
          <span style="font-weight:700;color:var(--text-secondary);">指定顯示／匯出項目：</span>
          ${TRADE_DEFS.map((t) => `
            <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
              <input type="checkbox" data-fsm-col="${t.key}" ${ui.cols[t.key] ? 'checked' : ''} /> ${escapeHtml(t.label)}
            </label>
          `).join('')}
          <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;">
            <input type="checkbox" data-fsm-col="note" ${ui.cols.note ? 'checked' : ''} /> 備註
          </label>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="table-scroll-wrap" style="max-height:620px;border:none;">
        <table class="data-table" style="font-size:0.75rem;">
          <thead style="position:sticky;top:0;z-index:3;background:#0f172a;color:#fff;">
            <tr>
              <th style="position:sticky;left:0;z-index:4;background:#0f172a;color:#fff;min-width:54px;">樓層</th>
              <th style="position:sticky;left:54px;z-index:4;background:#1e293b;color:#fff;min-width:108px;">小區域</th>
              ${activeTrades.map((t, idx) => `
                <th style="text-align:center;min-width:96px;background:#1e293b;color:#fff;">
                  ${escapeHtml(t.label)}${idx < activeTrades.length - 1 ? ' <span style="color:#38bdf8;">→</span>' : ''}
                </th>
              `).join('')}
              ${ui.cols.note ? '<th style="min-width:150px;background:#1e293b;color:#fff;">備註</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${sortedRows.length ? sortedRows.map((r) => {
              const flKey = `${r._isBasement ? 'B' : 'S'}|${r['樓層']}`;
              const isNewFloor = flKey !== lastFloorGroup;
              lastFloorGroup = flKey;
              const borderTop = isNewFloor ? 'border-top:2px solid #94a3b8;' : '';
              const detail = getStatusLightDetail(r['目前現況'], r);
              const rowKey = `${r._isBasement ? 'B' : 'S'}|${r['樓層']}|${r['分區'] || ''}|${r['區域']}`;

              if (r._isBasement) {
                const bg = detail.light === 'green' ? '#dcfce7' : (detail.light === 'red' ? '#fee2e2' : (detail.light === 'amber' ? '#fef3c7' : '#f8fafc'));
                const fg = detail.light === 'green' ? '#166534' : (detail.light === 'red' ? '#991b1b' : (detail.light === 'amber' ? '#92400e' : '#475569'));
                return `
                  <tr data-fsm-row="${escapeHtml(rowKey)}" style="cursor:pointer;${borderTop}">
                    <td class="mono" style="position:sticky;left:0;z-index:2;background:#f1f5f9;font-weight:800;${borderTop}">${isNewFloor ? escapeHtml(r['樓層']) : ''}</td>
                    <td style="position:sticky;left:54px;z-index:2;background:#fff;font-weight:700;${borderTop}">
                      <span style="font-size:0.68rem;color:#0369a1;">機房·</span>${escapeHtml(r['區域'])}
                    </td>
                    <td colspan="${Math.max(1, activeTrades.length)}" style="background:${bg};color:${fg};padding:6px 10px;${borderTop}">
                      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
                        <span><strong>目前現況：</strong>${escapeHtml(r['目前現況'] || '未設定')}（${escapeHtml(detail.reason)}）</span>
                        <span class="mono" style="font-size:0.72rem;">土建移交：${escapeHtml(r['土建移交時間'] || '—')}</span>
                      </div>
                    </td>
                    ${ui.cols.note ? `<td style="font-size:0.72rem;color:var(--text-secondary);${borderTop}">${escapeHtml(r['備註'] || '—')}</td>` : ''}
                  </tr>
                `;
              }

              return `
                <tr data-fsm-row="${escapeHtml(rowKey)}" style="cursor:pointer;${borderTop}">
                  <td class="mono" style="position:sticky;left:0;z-index:2;background:#f1f5f9;font-weight:800;${borderTop}">${isNewFloor ? escapeHtml(r['樓層']) : ''}</td>
                  <td style="position:sticky;left:54px;z-index:2;background:#fff;font-weight:700;${borderTop}">
                    <span style="font-size:0.68rem;color:var(--text-muted);">${escapeHtml(r['分區'])}·</span>${escapeHtml(r['區域'])}
                  </td>
                  ${activeTrades.map((t) => {
                    const meta = getTradeCellMeta(r, t);
                    if (meta.na) {
                      return `<td style="text-align:center;background:#f8fafc;color:#cbd5e1;${borderTop}">—</td>`;
                    }
                    const dt = t.field ? (r[t.field] || '—') : '';
                    return `
                      <td style="text-align:center;background:${meta.bg};color:${meta.fg};padding:5px 4px;border-left:1px solid ${meta.border};${borderTop}">
                        <div style="font-size:0.68rem;font-weight:700;opacity:0.85;">${escapeHtml(t.label)}</div>
                        ${dt ? `<div class="mono" style="font-size:0.71rem;font-weight:700;">${escapeHtml(dt)}</div>` : ''}
                        <div style="font-size:0.72rem;font-weight:800;">"${escapeHtml(meta.label)}"</div>
                      </td>
                    `;
                  }).join('')}
                  ${ui.cols.note ? `<td style="font-size:0.72rem;color:var(--text-secondary);${borderTop}">${escapeHtml(r['備註'] || '—')}</td>` : ''}
                </tr>
              `;
            }).join('') : `<tr><td colspan="${2 + activeTrades.length + (ui.cols.note ? 1 : 0)}" style="text-align:center;padding:28px;color:var(--text-muted);">無符合篩選條件的樓層小區域</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;

  hostEl.querySelectorAll('[data-fsm-light]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.light = ui.light === btn.dataset.fsmLight ? 'ALL' : btn.dataset.fsmLight;
      renderFloorStepMatrixTab(hostEl, state, onEditRow);
    });
  });

  hostEl.querySelectorAll('[data-fsm-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.scope = btn.dataset.fsmScope;
      ui.floor = 'ALL';
      ui.area = 'ALL';
      renderFloorStepMatrixTab(hostEl, state, onEditRow);
    });
  });

  document.getElementById('fsm-flt-floor')?.addEventListener('change', (e) => {
    ui.floor = e.target.value;
    renderFloorStepMatrixTab(hostEl, state, onEditRow);
  });
  document.getElementById('fsm-flt-area')?.addEventListener('change', (e) => {
    ui.area = e.target.value;
    renderFloorStepMatrixTab(hostEl, state, onEditRow);
  });
  document.getElementById('fsm-search')?.addEventListener('input', (e) => {
    ui.search = e.target.value.trim();
    renderFloorStepMatrixTab(hostEl, state, onEditRow);
  });
  hostEl.querySelectorAll('[data-fsm-col]').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      ui.cols[cb.dataset.fsmCol] = e.target.checked;
      renderFloorStepMatrixTab(hostEl, state, onEditRow);
    });
  });

  document.getElementById('btn-fsm-delay-modal')?.addEventListener('click', () => {
    openDelayCopyModal(state);
  });

  hostEl.querySelectorAll('[data-fsm-row]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const [kind, fl, zn, ar] = tr.dataset.fsmRow.split('|');
      const row = kind === 'B'
        ? (state.basementRows || []).find((b) => b['樓層'] === fl && b['區域'] === ar)
        : (state.boardRows || []).find((r) => r['樓層'] === fl && r['分區'] === zn && r['區域'] === ar);
      if (row && onEditRow) onEditRow({ ...row, _isBasement: kind === 'B' });
    });
  });

  document.getElementById('btn-fsm-export')?.addEventListener('click', () => {
    const stdExport = sortedRows.filter((r) => !r._isBasement);
    const baseExport = sortedRows.filter((r) => r._isBasement);

    const stdHeader = ['樓層', '分區', '小區域'];
    activeTrades.forEach((t) => {
      if (t.field) stdHeader.push(`${t.label}_時間`);
      stdHeader.push(`${t.label}_狀態`);
    });
    stdHeader.push('目前現況', '紅黃綠燈', '燈號說明');
    if (ui.cols.note) stdHeader.push('備註', '更新時間', '更新者');

    const stdData = stdExport.map((r) => {
      const detail = getStatusLightDetail(r['目前現況'], r);
      const lightLabel = detail.light === 'red' ? '🔴 紅燈' : (detail.light === 'amber' ? '🟡 黃燈' : (detail.light === 'green' ? '🟢 綠燈' : '⚪ 灰燈'));
      const out = [r['樓層'], r['分區'], r['區域']];
      activeTrades.forEach((t) => {
        const meta = getTradeCellMeta(r, t);
        if (t.field) out.push(r[t.field] || '');
        out.push(meta.label);
      });
      out.push(r['目前現況'] || '未設定', lightLabel, detail.reason);
      if (ui.cols.note) out.push(r['備註'] || '', r['更新時間'] || '', r['更新者'] || '');
      return out;
    });

    const baseHeader = ['樓層', '區域', '土建移交時間', '目前現況', '紅黃綠燈', '燈號說明', '備註', '更新時間', '更新者'];
    const baseData = (baseExport.length ? baseExport : baseRows).map((b) => {
      const detail = getStatusLightDetail(b['目前現況'], b);
      const lightLabel = detail.light === 'red' ? '🔴 紅燈' : (detail.light === 'amber' ? '🟡 黃燈' : (detail.light === 'green' ? '🟢 綠燈' : '⚪ 灰燈'));
      return [b['樓層'], b['區域'], b['土建移交時間'] || '', b['目前現況'] || '未設定', lightLabel, detail.reason, b['備註'] || '', b['更新時間'] || '', b['更新者'] || ''];
    });

    const summaryRows = [
      ['YKE 工程助理 — 裝修介面控管表統計摘要', `匯出日期：${todayIso()}`],
      ['檢視範圍', ui.scope, '篩選樓層', ui.floor, '篩選小區域', ui.area, '總平均進度', `${avgPct.toFixed(1)}%`],
      [],
      ['工項名稱', '查驗完成數', '總數', '達標率'],
      ...TRADE_DEFS.map((t) => [
        t.label,
        tradeDoneCounts[t.key],
        preLight.length,
        preLight.length ? `${((tradeDoneCounts[t.key] / preLight.length) * 100).toFixed(1)}%` : '0%'
      ]),
      [],
      ['紅黃綠燈統計', '數量'],
      ['🔴 紅燈 (延遲/異常)', lightCounts.red],
      ['🟡 黃燈 (進行中/改善中)', lightCounts.amber],
      ['🟢 綠燈 (查驗完成)', lightCounts.green],
      ['⚪ 灰燈 (未完成/未到期)', lightCounts.gray]
    ];

    exportWorkbook(
      [
        { name: '標準層裝修介面控管表', rows: [stdHeader, ...stdData] },
        { name: '地下室與機房控管表', rows: [baseHeader, ...baseData] },
        { name: '各工項統計摘要', rows: summaryRows }
      ],
      `YKE_台北富邦_裝修介面控管表_${todayIso()}.xlsx`
    );
  });
}
