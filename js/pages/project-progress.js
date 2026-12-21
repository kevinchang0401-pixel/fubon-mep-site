import { getState } from '../storage.js';
import { escapeHtml } from '../utils.js';
import { navigate } from '../app.js';

export const EQUIP_STATUS_OPTIONS = [
  '未進貨',
  '已訂購排程',
  '部分到貨',
  '已到貨待裝',
  '施工安裝中',
  '已安裝完成'
];

export const EQUIP_STATUS_WEIGHT = {
  '未進貨': 0,
  '已訂購排程': 10,
  '部分到貨': 35,
  '已到貨待裝': 60,
  '施工安裝中': 80,
  '已安裝完成': 100
};

export const PROGRESS_SYSTEMS = [
  '電力系統', '空調排煙', '消防系統', '給排水', '弱電監控', '防火填塞'
];

const FLOOR_ORDER = [
  'R3F', 'R2F', 'R1F',
  '27F', '26F', '25F', '24F', '23F', '22F', '21F', '20F', '19F', '18F',
  '17F', '16F', '15F', '14F', '13F', '12F', '11F', '10F', '9F', '8F',
  '7F', '6F', '5F', '4F', '3F', '2F', '1F',
  'BF', 'B1F', 'B2F', 'B3F', 'B4F', 'B5F', '立管'
];

const ui = {
  activeSystem: '電力系統'
};

export function getEquipItemProgressPct(eq, rec) {
  const costQty = Math.max(0, Number(eq.qty100R2 || 0) + Number(eq.qtyAdd || 0));
  if (!rec) return 0;
  if (rec.status && EQUIP_STATUS_WEIGHT[rec.status] !== undefined && rec.status !== '未進貨') {
    const stPct = EQUIP_STATUS_WEIGHT[rec.status];
    if (rec.status === '部分到貨' && costQty > 0 && Number(rec.deliveredQty || 0) > 0) {
      return Math.min(100, Number(((Number(rec.deliveredQty) / costQty) * 100).toFixed(1)));
    }
    return stPct;
  }
  if (rec.checked) return 100;
  if (costQty > 0 && Number(rec.deliveredQty || 0) > 0) {
    return Math.min(100, Number(((Number(rec.deliveredQty) / costQty) * 100).toFixed(1)));
  }
  return 0;
}

export function getEquipFloorPct(eq, fl, rec) {
  if (!rec) return 0;
  if (rec.floorDone && rec.floorDone[fl] !== undefined) {
    return rec.floorDone[fl] ? 100 : 0;
  }
  return getEquipItemProgressPct(eq, rec);
}

export function computeEquipProgressMatrix(floorEquipment = [], deliveryLogs = {}, systemFilter = '電力系統') {
  const logs = (deliveryLogs && typeof deliveryLogs === 'object') ? deliveryLogs : {};
  const items = (floorEquipment || []).filter((eq) => systemFilter === 'ALL' || eq.system === systemFilter);

  const subSystems = Array.from(new Set(items.map((eq) => eq.subSystem || eq.category || '其他').filter(Boolean)));
  const cellAgg = new Map(); // `${fl}|${sub}` -> { wSum, pSum, count }
  const flAgg = new Map();
  const subAgg = new Map();
  let totalW = 0;
  let totalP = 0;

  items.forEach((eq) => {
    const sub = eq.subSystem || eq.category || '其他';
    const rec = logs[eq.id] || null;
    const floorsObj = eq.floors && typeof eq.floors === 'object' ? eq.floors : {};
    const flEntries = Object.entries(floorsObj).filter(([, qty]) => Number(qty || 0) > 0);
    if (!flEntries.length) return;

    flEntries.forEach(([fl, qty]) => {
      const w = Math.max(1, Number(qty || 1));
      const pct = getEquipFloorPct(eq, fl, rec);

      const ck = `${fl}|${sub}`;
      const cb = cellAgg.get(ck) || { wSum: 0, pSum: 0, count: 0 };
      cb.wSum += w;
      cb.pSum += w * pct;
      cb.count += 1;
      cellAgg.set(ck, cb);

      const fb = flAgg.get(fl) || { wSum: 0, pSum: 0, count: 0 };
      fb.wSum += w;
      fb.pSum += w * pct;
      fb.count += 1;
      flAgg.set(fl, fb);

      const sb = subAgg.get(sub) || { wSum: 0, pSum: 0, count: 0 };
      sb.wSum += w;
      sb.pSum += w * pct;
      sb.count += 1;
      subAgg.set(sub, sb);

      totalW += w;
      totalP += w * pct;
    });
  });

  const extraFloors = Array.from(flAgg.keys()).filter((f) => !FLOOR_ORDER.includes(f));
  const floors = [...FLOOR_ORDER, ...extraFloors].filter((f) => flAgg.has(f));

  const pctOf = (b) => (b && b.wSum > 0 ? Number((b.pSum / b.wSum).toFixed(1)) : 0);

  const rows = floors.map((fl) => {
    const cells = {};
    subSystems.forEach((sub) => {
      const b = cellAgg.get(`${fl}|${sub}`);
      cells[sub] = b ? { pct: pctOf(b), count: b.count } : null;
    });
    return {
      floor: fl,
      cells,
      totalPct: pctOf(flAgg.get(fl))
    };
  });

  const subTotals = {};
  subSystems.forEach((sub) => {
    subTotals[sub] = pctOf(subAgg.get(sub));
  });

  const overallPct = totalW > 0 ? Number((totalP / totalW).toFixed(1)) : 0;

  return {
    system: systemFilter,
    subSystems,
    rows,
    subTotals,
    overallPct,
    itemCount: items.length
  };
}

export function renderProjectProgressTab(hostEl, state, onPickCell) {
  if (!hostEl) return;
  const latest = getState();
  const matrix = computeEquipProgressMatrix(latest.floorEquipment || [], latest.deliveryLogs || {}, ui.activeSystem);

  const heatBg = (pct) => {
    if (pct === null || pct === undefined) return '#f8fafc';
    if (pct <= 0) return '#ffffff';
    const alpha = (0.14 + (Math.min(100, pct) / 100) * 0.56).toFixed(2);
    return `rgba(16, 185, 129, ${alpha})`;
  };

  hostEl.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-top:3px solid var(--brand-ark);">
      <div class="card-header" style="padding:10px 14px;flex-wrap:wrap;gap:8px;">
        <div>
          <h3 class="card-title" style="font-size:1rem;">📊 項目工程進度表（依 100R2 成本數量 Check List 彙算）</h3>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:2px;">
            左側為樓層、上方為各系統管線與設備分項；於「樓層設備知識庫 Check List」勾選到貨樓層、輸入進貨數量或更新狀態後，此表即時連動計算進度百分比。
          </div>
        </div>
        <div class="chips-row">
          <span class="pill pill-green mono" style="font-size:0.8rem;">${escapeHtml(ui.activeSystem)} 整體：${matrix.overallPct.toFixed(1)}%</span>
          <a href="#/specs" class="btn btn-sm btn-primary">📚 前往 Check List 登記 →</a>
        </div>
      </div>
      <div class="card-body" style="padding:8px 14px;border-top:1px solid var(--border);">
        <div class="chips-row scroll-strip" style="gap:6px;">
          ${PROGRESS_SYSTEMS.map((sys) => {
            const m = computeEquipProgressMatrix(latest.floorEquipment || [], latest.deliveryLogs || {}, sys);
            return `
              <button type="button" class="chip-btn ${ui.activeSystem === sys ? 'active' : ''}" data-pp-sys="${escapeHtml(sys)}">
                ${escapeHtml(sys)} <span class="mono" style="font-weight:800;">(${m.overallPct.toFixed(1)}%)</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header" style="padding:8px 12px;">
        <h3 class="card-title" style="font-size:0.9rem;">🏢 ${escapeHtml(ui.activeSystem)} — 各樓層 × 管線／設備分項進度（共 ${matrix.itemCount} 項設備管材）</h3>
        <span style="font-size:0.74rem;color:var(--text-muted);">點擊任一格可直達「設備知識庫 Check List」更新該樓層到貨與施工狀態</span>
      </div>
      <div class="table-scroll-wrap" style="max-height:520px;border:none;">
        <table class="data-table" style="font-size:0.76rem;">
          <thead style="position:sticky;top:0;z-index:2;background:#1e293b;color:#fff;">
            <tr>
              <th style="position:sticky;left:0;z-index:3;background:#0f172a;color:#fff;min-width:64px;">樓層</th>
              ${matrix.subSystems.map((sub) => `<th style="text-align:center;min-width:96px;background:#1e293b;color:#fff;">${escapeHtml(sub)}</th>`).join('')}
              <th style="text-align:center;min-width:78px;background:#0f172a;color:#fff;">樓層合計</th>
            </tr>
          </thead>
          <tbody>
            ${matrix.rows.length ? matrix.rows.map((r) => `
              <tr>
                <td class="mono" style="position:sticky;left:0;background:#f1f5f9;font-weight:800;cursor:pointer;" data-pp-cell="${escapeHtml(r.floor)}|ALL">${escapeHtml(r.floor)}</td>
                ${matrix.subSystems.map((sub) => {
                  const c = r.cells[sub];
                  if (!c) return `<td style="text-align:center;background:#f8fafc;color:#cbd5e1;">—</td>`;
                  return `<td class="mono" style="text-align:center;background:${heatBg(c.pct)};font-weight:${c.pct > 0 ? '800' : '500'};cursor:pointer;" data-pp-cell="${escapeHtml(r.floor)}|${escapeHtml(sub)}" title="${escapeHtml(r.floor)} · ${escapeHtml(sub)}（${c.count}項）">${c.pct.toFixed(1)}%</td>`;
                }).join('')}
                <td class="mono" style="text-align:center;background:${heatBg(r.totalPct)};font-weight:800;border-left:2px solid #cbd5e1;">${r.totalPct.toFixed(1)}%</td>
              </tr>
            `).join('') : `<tr><td colspan="${2 + matrix.subSystems.length}" style="text-align:center;padding:24px;color:var(--text-muted);">此系統尚無分層項目</td></tr>`}
          </tbody>
          <tfoot style="position:sticky;bottom:0;z-index:2;background:#e2e8f0;font-weight:800;">
            <tr>
              <td style="position:sticky;left:0;background:#cbd5e1;">分項合計</td>
              ${matrix.subSystems.map((sub) => `<td class="mono" style="text-align:center;">${(matrix.subTotals[sub] ?? 0).toFixed(1)}%</td>`).join('')}
              <td class="mono" style="text-align:center;background:#0f766e;color:#fff;">${matrix.overallPct.toFixed(1)}%</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  `;

  hostEl.querySelectorAll('[data-pp-sys]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.activeSystem = btn.dataset.ppSys;
      renderProjectProgressTab(hostEl, getState(), onPickCell);
    });
  });

  hostEl.querySelectorAll('[data-pp-cell]').forEach((cell) => {
    cell.addEventListener('click', () => {
      const [fl, sub] = cell.dataset.ppCell.split('|');
      if (onPickCell) {
        onPickCell({ floor: fl, system: ui.activeSystem, subSystem: sub === 'ALL' ? '' : sub });
      } else {
        navigate('/specs');
      }
    });
  });
}
