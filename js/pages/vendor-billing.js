import { getState, saveState, canEditFeature } from '../storage.js';
import {
  BILLING_STATUSES, BILLING_PALETTE_ORDER, unzipXmlMap
} from '../billing-engine.js';
import { escapeHtml, toast, exportWorkbook, todayIso } from '../utils.js';
import { openUnlockModal } from '../app.js';

const ui = {
  vendorId: '',
  sectionId: 'ALL',
  brush: 'current',
  search: '',
  statusFilter: 'ALL'
};

function computeVendorStats(vendor) {
  let prevPct = 0;
  let currentPct = 0;
  let plan3mPct = 0;
  let inspectedPct = 0;
  let uninspectedPct = 0;
  let disputedPct = 0;
  let totalWeight = 0;

  (vendor?.sections || []).forEach((sec) => {
    (sec.rows || []).forEach((row) => {
      Object.values(row.cells || {}).forEach((cell) => {
        const w = Number(cell.w || 0);
        totalWeight += w;
        if (cell.s === 'billed') prevPct += w;
        else if (cell.s === 'current') currentPct += w;
        else if (cell.s === 'plan_m1' || cell.s === 'plan_m2' || cell.s === 'plan_m3') plan3mPct += w;
        else if (cell.s === 'inspected') inspectedPct += w;
        else if (cell.s === 'built_uninspected') uninspectedPct += w;
        else if (cell.s === 'disputed') disputedPct += w;
      });
    });
  });

  return {
    totalWeight: Number(totalWeight.toFixed(4)),
    prevPct: Number(prevPct.toFixed(4)),
    currentPct: Number(currentPct.toFixed(4)),
    cumPct: Number((prevPct + currentPct).toFixed(4)),
    plan3mPct: Number(plan3mPct.toFixed(4)),
    inspectedPct: Number(inspectedPct.toFixed(4)),
    uninspectedPct: Number(uninspectedPct.toFixed(4)),
    disputedPct: Number(disputedPct.toFixed(4))
  };
}

function parseRowsFromSheetXml(xmlStr, sst) {
  const dom = new DOMParser();
  const doc = dom.parseFromString(xmlStr, 'application/xml');
  const rows = {};
  doc.querySelectorAll('sheetData > row').forEach((rEl) => {
    const rn = Number(rEl.getAttribute('r') || 0);
    if (!rn) return;
    const rowMap = {};
    rEl.querySelectorAll('c').forEach((cEl) => {
      const ref = cEl.getAttribute('r') || '';
      const m = ref.match(/^([A-Za-z]+)(\d+)$/);
      if (!m) return;
      const col = m[1].toUpperCase();
      const t = cEl.getAttribute('t') || '';
      const vEl = cEl.querySelector('v');
      let val = vEl ? (vEl.textContent || '') : '';
      if (t === 's' && val !== '') val = sst[Number(val)] ?? '';
      else if (t === 'inlineStr') val = cEl.textContent || '';
      rowMap[col] = val;
    });
    if (Object.keys(rowMap).length) rows[rn] = rowMap;
  });
  return rows;
}

async function parseVendorBillingXlsxFile(file, targetVendor) {
  const buf = await file.arrayBuffer();
  const xmlFiles = await unzipXmlMap(buf);
  const dom = new DOMParser();

  const sst = [];
  if (xmlFiles['xl/sharedStrings.xml']) {
    const sstDoc = dom.parseFromString(xmlFiles['xl/sharedStrings.xml'], 'application/xml');
    sstDoc.querySelectorAll('si').forEach((si) => {
      let txt = '';
      si.querySelectorAll('t').forEach((t) => { txt += t.textContent || ''; });
      sst.push(txt);
    });
  }

  const wbDoc = dom.parseFromString(xmlFiles['xl/workbook.xml'], 'application/xml');
  const relsDoc = dom.parseFromString(xmlFiles['xl/_rels/workbook.xml.rels'], 'application/xml');
  const relMap = {};
  relsDoc.querySelectorAll('Relationship').forEach((r) => {
    relMap[r.getAttribute('Id')] = r.getAttribute('Target');
  });

  const sheetXmlByName = {};
  wbDoc.querySelectorAll('sheets > sheet').forEach((sh) => {
    const name = sh.getAttribute('name') || '';
    const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let target = `xl/${String(relMap[rid] || '').replace(/^\/+/, '')}`;
    if (target.startsWith('xl/xl/')) target = target.slice(3);
    if (xmlFiles[target]) sheetXmlByName[name] = xmlFiles[target];
  });

  const sheetNames = Object.keys(sheetXmlByName);
  if (!sheetNames.length) throw new Error('Excel 檔案內無有效工作表');

  // Update existing vendor sections by matching floor/code/name while strictly ignoring all money columns
  const firstSheetRows = parseRowsFromSheetXml(sheetXmlByName[sheetNames[0]], sst);
  const latestSheetName = sheetNames[sheetNames.length - 1];
  const latestSheetRows = parseRowsFromSheetXml(sheetXmlByName[latestSheetName], sst);

  const fnum = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  let updatedCount = 0;
  const nextSections = (targetVendor.sections || []).map((sec) => {
    if (sec.kind === 'floor_stage') {
      const matchedName = sheetNames.find((sn) => sec.title.includes(sn)) || sheetNames[0];
      const rows = parseRowsFromSheetXml(sheetXmlByName[matchedName], sst);
      const rowByFloor = new Map();
      Object.entries(rows).forEach(([rnStr, r]) => {
        if (Number(rnStr) < 6) return;
        const fl = String(r.A || '').trim();
        if (fl) rowByFloor.set(fl, r);
      });
      const stageCols = [
        ['B', 'C', 'D'],
        ['E', 'F', 'G'],
        ['H', 'I', 'J'],
        ['K', 'L', 'M'],
        ['N', 'O', 'P']
      ];
      return {
        ...sec,
        rows: (sec.rows || []).map((row) => {
          const xlRow = rowByFloor.get(row.name);
          if (!xlRow) return row;
          const nextCells = { ...row.cells };
          (sec.stages || []).forEach((stName, idx) => {
            if (!nextCells[stName] || !stageCols[idx]) return;
            const [, pc, cc] = stageCols[idx];
            const prevV = fnum(xlRow[pc]);
            const curV = fnum(xlRow[cc]);
            if (prevV > 0.000001) {
              nextCells[stName] = { ...nextCells[stName], s: 'billed' };
              updatedCount += 1;
            } else if (curV > 0.000001) {
              nextCells[stName] = { ...nextCells[stName], s: 'current' };
              updatedCount += 1;
            }
          });
          return { ...row, cells: nextCells };
        })
      };
    }

    // item_list: match by item name or code on latest sheet (or first sheet)
    const srcRows = Object.keys(latestSheetRows).length > 10 ? latestSheetRows : firstSheetRows;
    const byName = new Map();
    Object.values(srcRows).forEach((r) => {
      const nm = String(r.B || '').trim().replace(/\s+/g, ' ');
      if (nm) byName.set(nm, r);
    });
    return {
      ...sec,
      rows: (sec.rows || []).map((row) => {
        const nm = String(row.name || '').trim().replace(/\s+/g, ' ');
        const xlRow = byName.get(nm);
        if (!xlRow) return row;
        const prevPct = fnum(xlRow.F ?? xlRow.I ?? 0);
        const curPct = fnum(xlRow.H ?? xlRow.K ?? 0);
        const nextCells = { ...row.cells };
        const firstKey = Object.keys(nextCells)[0];
        if (firstKey) {
          if (prevPct > 0.000001) {
            nextCells[firstKey] = { ...nextCells[firstKey], s: 'billed' };
            updatedCount += 1;
          } else if (curPct > 0.000001) {
            nextCells[firstKey] = { ...nextCells[firstKey], s: 'current' };
            updatedCount += 1;
          }
        }
        return { ...row, cells: nextCells };
      })
    };
  });

  return {
    ...targetVendor,
    periodLabel: `${todayIso().slice(0, 7)} (匯入更新)`,
    sections: nextSections,
    _updatedCells: updatedCount
  };
}

export function renderVendorBilling(container, state) {
  const vb = state.vendorBilling || { activeVendorId: 'haida', vendors: [] };
  const vendors = Array.isArray(vb.vendors) ? vb.vendors : [];
  if (!ui.vendorId || !vendors.some((v) => v.id === ui.vendorId)) {
    ui.vendorId = vb.activeVendorId || vendors[0]?.id || 'haida';
  }

  const vendor = vendors.find((v) => v.id === ui.vendorId) || vendors[0];
  if (!vendor) {
    container.innerHTML = `<div class="card"><div class="card-body">尚未載入廠商計價百分比資料。</div></div>`;
    return;
  }

  const unlocked = Boolean(state.settings?.isAdminUnlocked);
  const canEditCells = unlocked || canEditFeature(state, 'billingCells');
  const stats = computeVendorStats(vendor);
  const sections = vendor.sections || [];
  if (ui.sectionId !== 'ALL' && !sections.some((s) => s.id === ui.sectionId)) {
    ui.sectionId = 'ALL';
  }

  const activeSections = ui.sectionId === 'ALL' ? sections : sections.filter((s) => s.id === ui.sectionId);
  const q = ui.search.trim().toLowerCase();

  function renderCellChip(secId, rowId, stageKey, cell) {
    const st = BILLING_STATUSES[cell.s] || BILLING_STATUSES.none;
    const isLocked = cell.s === 'billed';
    return `
      <button type="button"
        class="vb-cell-btn"
        data-vb-sec="${escapeHtml(secId)}"
        data-vb-row="${escapeHtml(rowId)}"
        data-vb-stage="${escapeHtml(stageKey)}"
        title="${escapeHtml(stageKey)}｜佔合約 ${Number(cell.w || 0).toFixed(3)}%｜${escapeHtml(st.label)}${isLocked ? '（前期已計價鎖定）' : ''}"
        style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;min-width:68px;padding:4px 6px;border-radius:6px;background:${st.bg};color:${st.fg};border:1.5px solid ${st.border};font-size:0.72rem;font-weight:700;cursor:${isLocked ? 'not-allowed' : (canEditCells ? 'pointer' : 'default')};line-height:1.2;">
        <span style="font-size:0.68rem;">${st.icon} ${escapeHtml(st.short)}</span>
        <span class="mono" style="font-size:0.68rem;">${Number(cell.w || 0).toFixed(2)}%</span>
      </button>
    `;
  }

  container.innerHTML = `
    <div class="card" style="margin-bottom:10px;border-top:3px solid var(--brand-navy);">
      <div class="card-header" style="padding:10px 14px;flex-wrap:wrap;gap:8px;">
        <div>
          <h2 class="card-title" style="font-size:1.05rem;">🏭 廠商計價百分比模擬與進度管理（純百分比・無金額）</h2>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:2px;">
            已匯入 6 家協力廠商請款比例（海達 / 森築 / 旭恩 / 樺憶 / 台信 / 和典），全程僅顯示 <strong>% 比例</strong>（嚴格隱藏所有合約金額與單價）。
          </div>
        </div>
        <div class="chips-row no-print">
          ${unlocked ? `
            <button type="button" class="btn btn-sm btn-primary" id="btn-vb-upload-xlsx">📤 匯入廠商最新 Excel (.xlsx)</button>
            <input type="file" id="vb-xlsx-input" accept=".xlsx" class="hidden" />
          ` : `
            <button type="button" class="btn btn-sm btn-primary" id="btn-vb-unlock">🔑 管理者解鎖編輯</button>
          `}
          <button type="button" class="btn btn-sm btn-success" id="btn-vb-export">📊 匯出 ${escapeHtml(vendor.name)} 百分比 (.xlsx)</button>
          ${canEditCells ? `<button type="button" class="btn btn-sm" id="btn-vb-reset-sim">↺ 清除模擬色格</button>` : ''}
        </div>
      </div>
      <div class="card-body" style="padding:8px 14px;border-top:1px solid var(--border);">
        <div class="chips-row scroll-strip" style="gap:6px;">
          ${vendors.map((v) => {
            const vs = computeVendorStats(v);
            const active = v.id === vendor.id;
            return `
              <button type="button" class="chip-btn ${active ? 'active' : ''}" data-vb-vendor="${escapeHtml(v.id)}" style="padding:6px 12px;font-size:0.8rem;">
                <strong>${escapeHtml(v.name)}</strong>
                <span style="opacity:0.85;">(${escapeHtml(v.system)})</span>
                <span class="mono" style="margin-left:4px;font-weight:800;">${vs.cumPct.toFixed(1)}%</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    </div>

    <section class="kpi-grid" style="margin-bottom:8px;gap:8px;">
      <div class="kpi-card" style="border-top:3px solid #64748b;padding:10px 12px;">
        <span class="kpi-label">⬛ 上期累計已請 (${escapeHtml(vendor.name)})</span>
        <span class="kpi-value mono" style="color:var(--brand-navy);">${stats.prevPct.toFixed(2)}%</span>
        <span class="kpi-sub">灰色已計價格鎖定不可更改</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #f59e0b;padding:10px 12px;">
        <span class="kpi-label">🟧 本次模擬請款</span>
        <span class="kpi-value mono" style="color:#d97706;">+${stats.currentPct.toFixed(2)}%</span>
        <span class="kpi-sub">期別：${escapeHtml(vendor.periodLabel || '2025-10')}</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--brand-ark-dark);padding:10px 12px;">
        <span class="kpi-label">📈 預估累計請款進度</span>
        <span class="kpi-value mono" style="color:var(--brand-ark-dark);">${stats.cumPct.toFixed(2)}%</span>
        <span class="kpi-sub">合約總權重校核：${stats.totalWeight.toFixed(1)}%</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #10b981;padding:10px 12px;">
        <span class="kpi-label">🟢 未來3個月 / 查驗狀態</span>
        <span class="kpi-value mono" style="color:#059669;">+${stats.plan3mPct.toFixed(2)}%</span>
        <span class="kpi-sub">🟦已驗 ${stats.inspectedPct.toFixed(1)}% ｜ 🟥爭議 ${stats.disputedPct.toFixed(1)}%</span>
      </div>
    </section>

    <div class="card no-print" style="margin-bottom:8px;">
      <div class="card-body" style="padding:8px 12px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;">
        <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;overflow-x:auto;">
          <span style="font-size:0.78rem;font-weight:800;color:var(--brand-navy);white-space:nowrap;">🖌️ 模擬畫筆：</span>
          <div class="chips-row scroll-strip" style="gap:4px;flex-wrap:nowrap;">
            ${BILLING_PALETTE_ORDER.filter((k) => k !== 'billed').map((k) => {
              const st = BILLING_STATUSES[k];
              const isSel = ui.brush === k;
              return `
                <button type="button" class="btn btn-sm" data-vb-brush="${k}" style="min-height:26px;padding:2px 8px;font-size:0.73rem;background:${st.bg};color:${st.fg};border:${isSel ? '2px solid #0f172a' : `1px solid ${st.border}`};font-weight:${isSel ? '800' : '600'};white-space:nowrap;">
                  ${st.icon} ${escapeHtml(st.label)}
                </button>
              `;
            }).join('')}
          </div>
        </div>
        <div class="chips-row" style="gap:6px;">
          ${sections.length > 1 ? `
            <select id="vb-sec-filter" class="select" style="max-width:190px;min-height:28px;padding:2px 8px;font-size:0.76rem;">
              <option value="ALL">全部分項工作表 (${sections.length})</option>
              ${sections.map((s) => `<option value="${escapeHtml(s.id)}" ${ui.sectionId === s.id ? 'selected' : ''}>${escapeHtml(s.title)}</option>`).join('')}
            </select>
          ` : ''}
          <input type="search" id="vb-search" class="input" placeholder="🔍 搜尋樓層或工項..." value="${escapeHtml(ui.search)}" style="max-width:170px;min-height:28px;padding:2px 8px;font-size:0.76rem;" />
          <select id="vb-status-filter" class="select" style="max-width:130px;min-height:28px;padding:2px 8px;font-size:0.76rem;">
            <option value="ALL" ${ui.statusFilter === 'ALL' ? 'selected' : ''}>全部狀態</option>
            <option value="billed" ${ui.statusFilter === 'billed' ? 'selected' : ''}>⬛ 上期已請</option>
            <option value="current" ${ui.statusFilter === 'current' ? 'selected' : ''}>🟧 本期模擬</option>
            <option value="none" ${ui.statusFilter === 'none' ? 'selected' : ''}>⬜ 尚有未計</option>
          </select>
        </div>
      </div>
    </div>

    ${activeSections.map((sec) => {
      const rows = (sec.rows || []).filter((row) => {
        if (q) {
          const hay = `${row.code || ''} ${row.group || ''} ${row.name || ''} ${row.note || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (ui.statusFilter !== 'ALL') {
          const cells = Object.values(row.cells || {});
          if (!cells.some((c) => c.s === ui.statusFilter)) return false;
        }
        return true;
      });

      if (sec.kind === 'floor_stage') {
        return `
          <div class="card" style="margin-bottom:10px;">
            <div class="card-header" style="padding:8px 12px;">
              <h3 class="card-title" style="font-size:0.9rem;">📋 ${escapeHtml(sec.title)}（共 ${rows.length} 層）</h3>
              <span style="font-size:0.74rem;color:var(--text-muted);">點擊階段色塊切換模擬狀態（灰色已計價格鎖定）</span>
            </div>
            <div class="table-scroll-wrap" style="border:none;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="min-width:78px;">樓層</th>
                    <th style="width:82px;">樓層佔比</th>
                    ${(sec.stages || []).map((st) => `<th style="text-align:center;min-width:90px;">${escapeHtml(st)}</th>`).join('')}
                    <th>備註</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows.length ? rows.map((row) => `
                    <tr>
                      <td><strong class="mono">${escapeHtml(row.name)}</strong></td>
                      <td class="mono">${Number(row.w || 0).toFixed(2)}%</td>
                      ${(sec.stages || []).map((st) => `
                        <td style="text-align:center;padding:4px;">
                          ${row.cells?.[st] ? renderCellChip(sec.id, row.id, st, row.cells[st]) : '<span style="color:#cbd5e1;">—</span>'}
                        </td>
                      `).join('')}
                      <td style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(row.note || '')}</td>
                    </tr>
                  `).join('') : `<tr><td colspan="${3 + (sec.stages || []).length}" style="text-align:center;padding:18px;color:var(--text-muted);">無符合條件之樓層</td></tr>`}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      return `
        <div class="card" style="margin-bottom:10px;">
          <div class="card-header" style="padding:8px 12px;">
            <h3 class="card-title" style="font-size:0.9rem;">📋 ${escapeHtml(sec.title)}（共 ${rows.length} 項）</h3>
            <span style="font-size:0.74rem;color:var(--text-muted);">點擊右側比例方塊模擬本期請款（灰色已計價格鎖定）</span>
          </div>
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width:76px;">項次</th>
                  <th>工項名稱 / 分類</th>
                  <th style="width:92px;">佔合約 %</th>
                  ${(sec.stages || []).map((st) => `<th style="text-align:center;min-width:96px;">${escapeHtml(st)}</th>`).join('')}
                </tr>
              </thead>
              <tbody>
                ${rows.length ? rows.map((row) => `
                  <tr>
                    <td class="mono" style="font-size:0.78rem;">${escapeHtml(row.code || '-')}</td>
                    <td>
                      ${row.group ? `<div style="font-size:0.7rem;color:var(--text-muted);">${escapeHtml(row.group)}</div>` : ''}
                      <div style="font-weight:700;font-size:0.84rem;color:var(--brand-navy);">${escapeHtml(row.name)}</div>
                      ${row.note ? `<div style="font-size:0.72rem;color:var(--text-secondary);">${escapeHtml(row.note)}</div>` : ''}
                    </td>
                    <td class="mono"><strong>${Number(row.w || 0).toFixed(3)}%</strong></td>
                    ${(sec.stages || []).map((st) => `
                      <td style="text-align:center;padding:4px;">
                        ${row.cells?.[st] ? renderCellChip(sec.id, row.id, st, row.cells[st]) : '<span style="color:#cbd5e1;">—</span>'}
                      </td>
                    `).join('')}
                  </tr>
                `).join('') : `<tr><td colspan="${3 + (sec.stages || []).length}" style="text-align:center;padding:18px;color:var(--text-muted);">無符合條件之工項</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }).join('')}
  `;

  container.querySelectorAll('[data-vb-vendor]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.vendorId = btn.dataset.vbVendor;
      ui.sectionId = 'ALL';
      ui.search = '';
      saveState((prev) => ({
        ...prev,
        vendorBilling: { ...(prev.vendorBilling || {}), activeVendorId: ui.vendorId }
      }), 'vendor-billing-tab');
      renderVendorBilling(container, getState());
    });
  });

  container.querySelectorAll('[data-vb-brush]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.brush = btn.dataset.vbBrush;
      renderVendorBilling(container, getState());
    });
  });

  document.getElementById('vb-sec-filter')?.addEventListener('change', (e) => {
    ui.sectionId = e.target.value;
    renderVendorBilling(container, getState());
  });

  document.getElementById('vb-search')?.addEventListener('input', (e) => {
    ui.search = e.target.value;
    renderVendorBilling(container, getState());
  });

  document.getElementById('vb-status-filter')?.addEventListener('change', (e) => {
    ui.statusFilter = e.target.value;
    renderVendorBilling(container, getState());
  });

  document.getElementById('btn-vb-unlock')?.addEventListener('click', () => openUnlockModal());

  container.querySelectorAll('.vb-cell-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const secId = btn.dataset.vbSec;
      const rowId = btn.dataset.vbRow;
      const stageKey = btn.dataset.vbStage;
      const curState = getState();
      const curEditable = Boolean(curState.settings?.isAdminUnlocked) || canEditFeature(curState, 'billingCells');
      if (!curEditable) {
        toast('目前為唯讀檢視模式（請管理者解鎖或於主系統設置開放）', 'warning');
        return;
      }
      let blocked = false;
      saveState((prev) => {
        const prevVb = prev.vendorBilling || { activeVendorId: vendor.id, vendors: [] };
        const nextVendors = (prevVb.vendors || []).map((v) => {
          if (v.id !== vendor.id) return v;
          return {
            ...v,
            sections: (v.sections || []).map((sec) => {
              if (sec.id !== secId) return sec;
              return {
                ...sec,
                rows: (sec.rows || []).map((r) => {
                  if (r.id !== rowId) return r;
                  const cell = r.cells?.[stageKey];
                  if (!cell) return r;
                  if (cell.s === 'billed') {
                    blocked = true;
                    return r;
                  }
                  const nextStatus = cell.s === ui.brush ? 'none' : ui.brush;
                  return {
                    ...r,
                    cells: {
                      ...r.cells,
                      [stageKey]: { ...cell, s: nextStatus }
                    }
                  };
                })
              };
            })
          };
        });
        return { ...prev, vendorBilling: { ...prevVb, vendors: nextVendors } };
      }, 'vendor-billing-cell');

      if (blocked) {
        toast('前期已計價項目（灰色）已鎖定不可修改', 'warning');
        return;
      }
      renderVendorBilling(container, getState());
    });
  });

  document.getElementById('btn-vb-reset-sim')?.addEventListener('click', () => {
    saveState((prev) => {
      const prevVb = prev.vendorBilling || { activeVendorId: vendor.id, vendors: [] };
      const nextVendors = (prevVb.vendors || []).map((v) => {
        if (v.id !== vendor.id) return v;
        return {
          ...v,
          sections: (v.sections || []).map((sec) => ({
            ...sec,
            rows: (sec.rows || []).map((r) => {
              const nextCells = {};
              Object.entries(r.cells || {}).forEach(([k, c]) => {
                nextCells[k] = c.s === 'billed' ? c : { ...c, s: 'none' };
              });
              return { ...r, cells: nextCells };
            })
          }))
        };
      });
      return { ...prev, vendorBilling: { ...prevVb, vendors: nextVendors } };
    }, 'vendor-billing-reset');
    toast(`已清除 ${vendor.name} 模擬色格（保留灰色已計價項目）`, 'success');
    renderVendorBilling(container, getState());
  });

  const fileInp = document.getElementById('vb-xlsx-input');
  document.getElementById('btn-vb-upload-xlsx')?.addEventListener('click', () => fileInp?.click());
  fileInp?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const updatedVendor = await parseVendorBillingXlsxFile(file, vendor);
      const count = updatedVendor._updatedCells || 0;
      delete updatedVendor._updatedCells;
      saveState((prev) => {
        const prevVb = prev.vendorBilling || { activeVendorId: vendor.id, vendors: [] };
        return {
          ...prev,
          vendorBilling: {
            ...prevVb,
            vendors: (prevVb.vendors || []).map((v) => (v.id === vendor.id ? updatedVendor : v))
          }
        };
      }, 'vendor-billing-import');
      toast(`已匯入 ${vendor.name} 最新計價比例（更新 ${count} 格，已自動略過所有金額欄位）`, 'success');
      renderVendorBilling(container, getState());
    } catch (err) {
      toast(`Excel 匯入失敗：${err.message}`, 'error');
    } finally {
      fileInp.value = '';
    }
  });

  document.getElementById('btn-vb-export')?.addEventListener('click', () => {
    const sheets = (vendor.sections || []).map((sec) => {
      const stageCols = sec.stages || [];
      const header = sec.kind === 'floor_stage'
        ? ['樓層', '樓層權重%', ...stageCols.flatMap((st) => [`${st}_權重%`, `${st}_狀態`]), '備註']
        : ['項次', '分類', '工項名稱', '佔合約%', ...stageCols.flatMap((st) => [`${st}_權重%`, `${st}_狀態`]), '備註'];
      const rows = [
        header,
        ...(sec.rows || []).map((r) => {
          const cellVals = stageCols.flatMap((st) => {
            const c = r.cells?.[st];
            const lbl = c ? (BILLING_STATUSES[c.s]?.label || '未計價') : '-';
            return [c ? Number(c.w || 0).toFixed(4) : '', lbl];
          });
          return sec.kind === 'floor_stage'
            ? [r.name, Number(r.w || 0).toFixed(4), ...cellVals, r.note || '']
            : [r.code || '', r.group || '', r.name, Number(r.w || 0).toFixed(4), ...cellVals, r.note || ''];
        })
      ];
      return { name: sec.title.slice(0, 28), rows };
    });
    exportWorkbook(sheets, `YKE_${vendor.name}_計價百分比_${todayIso()}.xlsx`);
    toast(`已匯出 ${vendor.name} 純百分比報表（無金額）`, 'success');
  });
}
