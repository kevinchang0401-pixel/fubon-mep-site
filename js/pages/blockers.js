import { getSystemMeta } from '../config.js';
import { escapeHtml, todayIso, exportWorkbook } from '../utils.js';

const ui = {
  tab: 'urgent_3w', // urgent_3w | floor_14d | vendor_issue | material_overdue | ALL
  sevFilter: 'ALL',
  search: ''
};

export function renderBlockers(container, state) {
  const all = state.blockers || [];
  const cntUrgent = all.filter((b) => b.groupType === 'urgent_3w').length;
  const cntFloor = all.filter((b) => b.groupType === 'floor_14d').length;
  const cntVendor = all.filter((b) => b.groupType === 'vendor_issue').length;
  const cntMat = all.filter((b) => b.groupType === 'material_overdue').length;
  const highCnt = all.filter((b) => b.severity === '高').length;

  const filtered = all.filter((b) => {
    if (ui.tab !== 'ALL' && b.groupType !== ui.tab) return false;
    if (ui.sevFilter !== 'ALL' && b.severity !== ui.sevFilter) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${b.title} ${b.floor} ${b.system} ${b.owner} ${b.vendor} ${b.status} ${b.detail}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const tabs = [
    { id: 'urgent_3w', label: `🔥 近三週緊急時程 (${cntUrgent})` },
    { id: 'floor_14d', label: `🏢 各樓層 14 天障礙 (${cntFloor})` },
    { id: 'vendor_issue', label: `🏭 各廠商問題歷程 (${cntVendor})` },
    { id: 'material_overdue', label: `📦 逾時叫料追蹤 (${cntMat})` },
    { id: 'ALL', label: `全部阻礙 (${all.length})` }
  ];

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--status-red);">
        <span class="kpi-label">🚨 高急迫阻礙／今日到期</span>
        <span class="kpi-value" style="color:var(--status-red);">${highCnt}</span>
        <span class="kpi-foot">須當日優先排除與協調</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
        <span class="kpi-label">🏢 樓層 14 天障礙追蹤</span>
        <span class="kpi-value" style="color:var(--status-amber);">${cntFloor} 層</span>
        <span class="kpi-foot">BF ～ RF 雙週關鍵節點</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #0284c7;">
        <span class="kpi-label">🏭 協力廠商阻礙專案</span>
        <span class="kpi-value" style="color:#0284c7;">${cntVendor}</span>
        <span class="kpi-foot">旭恩/樺憶/台信/宏旺/森築/上豐</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--brand-navy);">
        <span class="kpi-label">📦 待叫料／逾時警告</span>
        <span class="kpi-value" style="color:var(--brand-navy);">${cntMat} 張</span>
        <span class="kpi-foot">P1–P3 / P7–P8 逾時列管中</span>
      </div>
    </section>

    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;">
        <div class="chips-row">
          <button type="button" class="chip-btn ${ui.sevFilter === 'ALL' ? 'active' : ''}" data-blk-sev="ALL">全部急迫度</button>
          <button type="button" class="chip-btn ${ui.sevFilter === '高' ? 'active' : ''}" data-blk-sev="高">🔴 高急迫 (${highCnt})</button>
          <button type="button" class="chip-btn ${ui.sevFilter === '中' ? 'active' : ''}" data-blk-sev="中">🟡 一般追蹤</button>
        </div>
        <div class="chips-row no-print">
          <a href="#/board" class="btn btn-sm">📊 前往現場看板紅燈篩選</a>
          <button type="button" class="btn btn-sm btn-success" id="btn-blk-xlsx">📊 匯出阻礙清冊 Excel</button>
        </div>
      </div>
      <div class="filter-row">
        <input id="blk-search" class="input" style="min-width:240px;flex:1;" placeholder="搜尋樓層（如 10F、15F、BF）、廠商、阻礙原因..." value="${escapeHtml(ui.search)}" />
      </div>
    </div>

    <div class="tabs-bar">
      ${tabs.map((t) => `
        <button type="button" class="tab-btn ${ui.tab === t.id ? 'active' : ''}" data-blk-tab="${t.id}">${escapeHtml(t.label)}</button>
      `).join('')}
    </div>

    <div style="display:flex;flex-direction:column;gap:12px;">
      ${filtered.length ? filtered.map((b) => {
        const isHigh = b.severity === '高';
        return `
          <div class="card" style="border-left:4px solid ${isHigh ? 'var(--status-red)' : 'var(--status-amber)'};">
            <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;">
                <div>
                  <div class="chips-row" style="margin-bottom:4px;">
                    <span class="pill ${isHigh ? 'pill-red' : 'pill-amber'}">${isHigh ? '🔴 高急迫' : '🟡 追蹤中'}</span>
                    <span class="pill pill-dark mono">${escapeHtml(b.floor || '全區')}</span>
                    <span class="sys-tag ${getSystemMeta(b.system).tagClass}">${escapeHtml(b.system)}</span>
                    ${b.owner ? `<span class="pill pill-gray">主辦：${escapeHtml(b.owner)}</span>` : ''}
                    ${b.vendor ? `<span class="pill pill-blue">廠商：${escapeHtml(b.vendor)}</span>` : ''}
                  </div>
                  <div style="font-weight:800;font-size:0.96rem;color:var(--brand-navy);">${escapeHtml(b.title)}</div>
                </div>
                <div class="chips-row">
                  <span class="pill ${isHigh ? 'pill-red' : 'pill-gray'}">${escapeHtml(b.status)}</span>
                  <span class="mono" style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(b.dateWindow || '')}</span>
                </div>
              </div>
              <div class="blk-body">
                ${((item) => {
                  const raw = String(item.detail || '').replace(/\r/g, '').trim();
                  if (!raw) return '<div class="blk-box">尚無詳細說明</div>';

                  const splitOutsideParens = (txt, { splitCommas = false, splitSlash = false } = {}) => {
                    const out = [];
                    let buf = '';
                    let depth = 0;
                    const src = String(txt || '');
                    const flush = () => {
                      const c = buf.replace(/^[•●▪▸\-\s]+/, '').replace(/^\d+\.\s*/, '').trim();
                      if (c) out.push(c);
                      buf = '';
                    };
                    for (let i = 0; i < src.length; i++) {
                      const ch = src[i];
                      if (ch === '（' || ch === '(') { depth += 1; buf += ch; continue; }
                      if (ch === '）' || ch === ')') { depth = Math.max(0, depth - 1); buf += ch; continue; }
                      if (depth === 0) {
                        if (ch === '\n' || ch === '；' || ch === ';' || ch === '。') {
                          flush();
                          continue;
                        }
                        if (splitSlash && ch === '/' && !(/\d/.test(src[i - 1] || '') && /\d/.test(src[i + 1] || ''))) {
                          flush();
                          continue;
                        }
                        if (ch === '、' && i > 0 && (src[i - 1] === '）' || src[i - 1] === ')')) {
                          const tail = src.slice(i + 1).trim();
                          if (tail.length >= 8) {
                            flush();
                            continue;
                          }
                        }
                        if (splitCommas && ch === '，') {
                          const leftClean = buf.trim();
                          const rest = src.slice(i + 1);
                          const rightClause = rest.split(/[；;\n。]/)[0].trim();
                          if (leftClean.length >= 10 && rightClause.length >= 8) {
                            flush();
                            continue;
                          }
                        }
                      }
                      buf += ch;
                    }
                    flush();
                    return out;
                  };

                  const renderOl = (items) => items.length
                    ? `<ol class="blk-list">${items.map((t, idx) => `<li><span class="blk-idx">${idx + 1}</span><span>${escapeHtml(t)}</span></li>`).join('')}</ol>`
                    : '';

                  if (item.groupType === 'material_overdue') {
                    const items = splitOutsideParens(raw);
                    return `<div class="blk-box"><div class="blk-section-label">📦 待叫料清單（一行一項）</div>${renderOl(items)}</div>`;
                  }

                  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
                  let windowText = '';
                  const obstacleLines = [];
                  const schedLines = [];
                  const latestLines = [];
                  let mode = 'obs';

                  lines.forEach((line) => {
                    if (/^【未解決障礙】$/.test(line)) { mode = 'obs'; return; }
                    if (/^【未來\s*14\s*天排程節點】$/.test(line)) { mode = 'sched'; return; }
                    if (/^【時程窗口】$/.test(line)) { mode = 'win'; return; }
                    if (/^【追蹤過程】$/.test(line)) { mode = 'obs'; return; }
                    if (/^【最新狀態】$/.test(line)) { mode = 'latest'; return; }
                    if (/^時程窗口[：:]/.test(line)) {
                      windowText = line.replace(/^時程窗口[：:]\s*/, '').trim();
                      return;
                    }
                    if (/^(?:➔|->)?\s*最新狀態[：:]/.test(line)) {
                      latestLines.push(line.replace(/^(?:➔|->)?\s*最新狀態[：:]\s*/, '').trim());
                      mode = 'latest';
                      return;
                    }
                    if (/^過程[：:]/.test(line)) {
                      obstacleLines.push(line.replace(/^過程[：:]\s*/, '').trim());
                      mode = 'obs';
                      return;
                    }
                    if (mode === 'win') {
                      windowText = windowText ? `${windowText} / ${line.replace(/^[•●▪▸\-]\s*/, '')}` : line.replace(/^[•●▪▸\-]\s*/, '');
                    } else if (mode === 'sched') {
                      schedLines.push(line);
                    } else if (mode === 'latest') {
                      latestLines.push(line);
                    } else {
                      obstacleLines.push(line);
                    }
                  });

                  const parts = [];
                  if (windowText) {
                    const winPills = splitOutsideParens(windowText, { splitSlash: true });
                    parts.push(
                      `<div class="blk-window-row">${(winPills.length ? winPills : [windowText]).map((w) => `<span class="blk-window-pill">⏱️ ${escapeHtml(w)}</span>`).join('')}</div>`
                    );
                  }
                  const isFloor14 = item.groupType === 'floor_14d';
                  const obsBullets = splitOutsideParens(obstacleLines.join('\n'), { splitCommas: !isFloor14 });
                  if (obsBullets.length) {
                    const obsTitle = isFloor14 ? '🚧 未解決障礙' : '📌 追蹤過程與問題點';
                    parts.push(`<div class="blk-box"><div class="blk-section-label">${obsTitle}</div>${renderOl(obsBullets)}</div>`);
                  }
                  const schedBullets = splitOutsideParens(schedLines.join('\n'), { splitCommas: false });
                  if (schedBullets.length) {
                    parts.push(`<div class="blk-sched-box"><div class="blk-section-label">🗓️ 未來 14 天排程節點</div>${renderOl(schedBullets)}</div>`);
                  }
                  const latestBullets = splitOutsideParens(latestLines.join('\n'), { splitCommas: true });
                  if (latestBullets.length) {
                    parts.push(`<div class="blk-latest-box"><div class="blk-section-label">🎯 最新狀態／處置對策</div>${renderOl(latestBullets)}</div>`);
                  }
                  if (!parts.length) {
                    parts.push(`<div class="blk-box">${renderOl(splitOutsideParens(raw, { splitCommas: true }))}</div>`);
                  }
                  return parts.join('');
                })(b)}
              </div>
            </div>
          </div>
        `;
      }).join('') : `<div class="card"><div class="card-body" style="text-align:center;color:var(--text-muted);">查無符合篩選條件之阻礙或時程提醒</div></div>`}
    </div>
  `;

  container.querySelectorAll('[data-blk-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.blkTab; renderBlockers(container, state); }));
  container.querySelectorAll('[data-blk-sev]').forEach((b) => b.addEventListener('click', () => { ui.sevFilter = b.dataset.blkSev; renderBlockers(container, state); }));
  document.getElementById('blk-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderBlockers(container, state); });
  document.getElementById('btn-blk-xlsx')?.addEventListener('click', () => {
    const rows = [
      ['分類', '急迫度', '樓層', '系統', '主辦', '廠商', '標題', '狀態', '時程窗口', '詳細說明'],
      ...all.map((b) => [b.groupType, b.severity, b.floor, b.system, b.owner, b.vendor, b.title, b.status, b.dateWindow, b.detail])
    ];
    exportWorkbook([{ name: '阻礙與時程提醒', rows }], `YKE_台北富邦Y2225701_阻礙與時程提醒_${todayIso()}.xlsx`);
  });
}
