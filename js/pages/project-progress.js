import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, todayIso } from '../utils.js';
import { navigate } from '../app.js';

export const EQUIP_STATUS_OPTIONS = [
  '未進貨',
  '已訂購排程',
  '部分到貨',
  '已到貨待裝',
  '施工安裝中',
  '已安裝完成',
  '異常卡關'
];

export const EQUIP_STATUS_WEIGHT = {
  '未進貨': 0,
  '已訂購排程': 10,
  '部分到貨': 35,
  '已到貨待裝': 60,
  '施工安裝中': 80,
  '已安裝完成': 100,
  '異常卡關': 0
};

export function getEquipLight(status, pct = 0) {
  if (status === '異常卡關') return 'red';
  if (status === '已安裝完成' || status === '已到貨待裝' || pct >= 60) return 'green';
  if (status === '已訂購排程' || status === '部分到貨' || status === '施工安裝中' || pct > 0) return 'amber';
  return 'gray';
}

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
  if (rec.status === '異常卡關') return 0;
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
  if (rec.status === '異常卡關') return 0;
  if (rec.floorDone && rec.floorDone[fl] !== undefined) {
    return rec.floorDone[fl] ? 100 : 0;
  }
  return getEquipItemProgressPct(eq, rec);
}

export function computeEquipProgressMatrix(floorEquipment = [], deliveryLogs = {}, systemFilter = '電力系統') {
  const logs = (deliveryLogs && typeof deliveryLogs === 'object') ? deliveryLogs : {};
  const items = (floorEquipment || []).filter((eq) => systemFilter === 'ALL' || eq.system === systemFilter);

  const subSystems = Array.from(new Set(items.map((eq) => eq.subSystem || eq.category || '其他').filter(Boolean)));
  const cellAgg = new Map();
  const flAgg = new Map();
  const subAgg = new Map();
  const lightCounts = { green: 0, amber: 0, red: 0, gray: 0 };
  const redItems = [];
  let totalW = 0;
  let totalP = 0;

  items.forEach((eq) => {
    const sub = eq.subSystem || eq.category || '其他';
    const rec = logs[eq.id] || null;
    const itemPct = getEquipItemProgressPct(eq, rec);
    const light = getEquipLight(rec?.status || '未進貨', itemPct);
    lightCounts[light] = (lightCounts[light] || 0) + 1;
    if (light === 'red') {
      redItems.push({ eq, rec: rec || {} });
    }

    const floorsObj = eq.floors && typeof eq.floors === 'object' ? eq.floors : {};
    const flEntries = Object.entries(floorsObj).filter(([, qty]) => Number(qty || 0) > 0);
    if (!flEntries.length) return;

    flEntries.forEach(([fl, qty]) => {
      const w = Math.max(1, Number(qty || 1));
      const pct = getEquipFloorPct(eq, fl, rec);
      const isRed = rec?.status === '異常卡關';

      const ck = `${fl}|${sub}`;
      const cb = cellAgg.get(ck) || { wSum: 0, pSum: 0, count: 0, hasRed: false };
      cb.wSum += w;
      cb.pSum += w * pct;
      cb.count += 1;
      if (isRed) cb.hasRed = true;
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
      cells[sub] = b ? { pct: pctOf(b), count: b.count, hasRed: b.hasRed } : null;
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
    itemCount: items.length,
    lightCounts,
    redItems
  };
}

export function openEquipIssueModal(eq, onSaved) {
  const cur = (getState().deliveryLogs || {})[eq.id] || {};
  openModal({
    title: `🚨 修正狀態／異常說明 — ${eq.system}`,
    maxWidth: '520px',
    bodyHtml: `
      <div style="font-weight:800;font-size:0.92rem;margin-bottom:8px;">${escapeHtml(eq.spec || eq.name)}</div>
      <div class="field" style="margin-bottom:10px;">
        <label for="eq-i-status">目前狀態（可直接修正）</label>
        <select id="eq-i-status" class="select">
          ${EQUIP_STATUS_OPTIONS.map((opt) => `<option value="${escapeHtml(opt)}" ${(cur.status || '未進貨') === opt ? 'selected' : ''}>${opt === '異常卡關' ? '🔴 ' : ''}${escapeHtml(opt)}</option>`).join('')}
        </select>
      </div>
      <div class="field" style="margin-bottom:10px;">
        <label for="eq-i-note">異常原因說明</label>
        <input id="eq-i-note" class="input" placeholder="例如：原廠交期延誤／現場基礎座尚未完成" value="${escapeHtml(cur.issueNote || '')}" />
      </div>
      <div class="field">
        <label for="eq-i-impact">影響／壞處與需要解決的問題</label>
        <textarea id="eq-i-impact" class="textarea" rows="3" placeholder="例如：影響 15F 空調箱接管與送電時程，需請業主/達欣優先完成基礎台">${escapeHtml(cur.issueImpact || '')}</textarea>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="eq-i-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="eq-i-save">💾 儲存修正並同步</button>
    `,
    onMount: () => {
      document.getElementById('eq-i-cancel')?.addEventListener('click', closeModal);
      document.getElementById('eq-i-save')?.addEventListener('click', async () => {
        const status = document.getElementById('eq-i-status').value;
        const issueNote = document.getElementById('eq-i-note').value.trim();
        const issueImpact = document.getElementById('eq-i-impact').value.trim();
        const who = getState().settings?.userName || '現場工程師';
        const costQty = Math.max(0, Number(eq.qty100R2 || 0) + Number(eq.qtyAdd || 0));
        const nextRec = {
          ...cur,
          status,
          checked: status === '已安裝完成' || status === '已到貨待裝' ? true : (status === '異常卡關' ? false : Boolean(cur.checked)),
          issueNote,
          issueImpact,
          updatedAt: todayIso(),
          updatedBy: who
        };
        saveState((prev) => ({
          ...prev,
          deliveryLogs: {
            ...(prev.deliveryLogs || {}),
            [eq.id]: nextRec
          }
        }), 'delivery-issue-update');
        closeModal();
        toast(`已更新 ${eq.spec || eq.name} 狀態為「${status}」`, 'success');
        onSaved?.();
        await postToGas({
          action: 'updateDeliveryLog',
          record: { id: eq.id, system: eq.system, subSystem: eq.subSystem, name: eq.spec || eq.name, costQty, ...nextRec }
        });
      });
    }
  });
}

export function renderProjectProgressTab(hostEl, state, onPickCell) {
  if (!hostEl) return;
  const latest = getState();
  const matrix = computeEquipProgressMatrix(latest.floorEquipment || [], latest.deliveryLogs || {}, ui.activeSystem);
  const allMatrix = computeEquipProgressMatrix(latest.floorEquipment || [], latest.deliveryLogs || {}, 'ALL');

  const heatBg = (cell) => {
    if (!cell) return '#f8fafc';
    if (cell.hasRed) return '#fee2e2';
    const pct = cell.pct;
    if (pct <= 0) return '#ffffff';
    const alpha = (0.14 + (Math.min(100, pct) / 100) * 0.56).toFixed(2);
    return `rgba(16, 185, 129, ${alpha})`;
  };

  hostEl.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-top:3px solid var(--brand-ark);">
      <div class="card-header" style="padding:10px 14px;flex-wrap:wrap;gap:8px;">
        <div>
          <h3 class="card-title" style="font-size:1rem;">📊 項目工程進度表（全案總進度：<span class="mono" style="color:var(--brand-ark-dark);">${allMatrix.overallPct.toFixed(1)}%</span>）</h3>
          <div style="font-size:0.76rem;color:var(--text-secondary);margin-top:2px;">
            左側為樓層、上方為各系統管線與設備分項；支援紅黃綠燈狀態警示與異常原因說明，點擊任一格可修正狀態或更新 Check List。
          </div>
          <div style="font-size:0.72rem;color:var(--brand-navy);font-weight:700;margin-top:4px;">
            流程步驟：未進貨 → 已訂購排程 → 部分到貨 → 已到貨待裝 → 施工安裝中 → 查驗完成
          </div>
        </div>
        <div class="chips-row">
          <span class="pill pill-green mono">🟢 正常/完成 ${matrix.lightCounts.green}</span>
          <span class="pill pill-amber mono">🟡 進行中 ${matrix.lightCounts.amber}</span>
          <span class="pill pill-red mono">🔴 異常 ${matrix.lightCounts.red}</span>
          <span class="pill pill-gray mono">⚪ 未進貨 ${matrix.lightCounts.gray}</span>
          <a href="#/specs" class="btn btn-sm btn-primary">📚 前往 Check List →</a>
        </div>
      </div>
      <div class="card-body" style="padding:8px 14px;border-top:1px solid var(--border);">
        <div class="chips-row scroll-strip" style="gap:6px;">
          ${PROGRESS_SYSTEMS.map((sys) => {
            const m = computeEquipProgressMatrix(latest.floorEquipment || [], latest.deliveryLogs || {}, sys);
            return `
              <button type="button" class="chip-btn ${ui.activeSystem === sys ? 'active' : ''}" data-pp-sys="${escapeHtml(sys)}">
                ${escapeHtml(sys)} <span class="mono" style="font-weight:800;">(${m.overallPct.toFixed(1)}%)</span>
                ${m.lightCounts.red > 0 ? `<span style="color:#dc2626;font-weight:800;"> 🔴${m.lightCounts.red}</span>` : ''}
              </button>
            `;
          }).join('')}
        </div>
      </div>
    </div>

    ${matrix.redItems.length ? `
      <div class="card" style="margin-bottom:12px;border-left:4px solid #dc2626;background:#fef2f2;">
        <div class="card-header" style="padding:8px 14px;">
          <h3 class="card-title" style="font-size:0.9rem;color:#991b1b;">🚨 ${escapeHtml(ui.activeSystem)} 異常卡關明細（共 ${matrix.redItems.length} 項 — 點擊可查看壞處／解決問題並修正狀態）</h3>
        </div>
        <div class="card-body" style="padding:8px 14px;display:flex;flex-direction:column;gap:6px;">
          ${matrix.redItems.map(({ eq, rec }) => `
            <div data-pp-fix-eq="${escapeHtml(eq.id)}" style="padding:8px 10px;background:#fff;border:1px solid #fecaca;border-radius:8px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <strong style="color:#991b1b;">🔴 ${escapeHtml(eq.subSystem)} · ${escapeHtml(eq.spec || eq.name)}</strong>
                <div style="font-size:0.8rem;color:var(--text-primary);margin-top:2px;"><strong>異常說明：</strong>${escapeHtml(rec.issueNote || '尚未填寫異常原因')}</div>
                ${rec.issueImpact ? `<div style="font-size:0.76rem;color:#b91c1c;"><strong>影響／待解決：</strong>${escapeHtml(rec.issueImpact)}</div>` : ''}
              </div>
              <span class="btn btn-sm btn-primary">✎ 修正狀態 / 說明</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    <div class="card">
      <div class="card-header" style="padding:8px 12px;">
        <h3 class="card-title" style="font-size:0.9rem;">🏢 ${escapeHtml(ui.activeSystem)}（系統進度 ${matrix.overallPct.toFixed(1)}% · ${matrix.itemCount} 項）</h3>
        <span style="font-size:0.74rem;color:var(--text-muted);">點擊任一格可直達「設備知識庫 Check List」更新該樓層到貨、異常與施工狀態</span>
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
                  return `<td class="mono" style="text-align:center;background:${heatBg(c)};color:${c.hasRed ? '#991b1b' : 'inherit'};font-weight:${c.pct > 0 || c.hasRed ? '800' : '500'};cursor:pointer;border:1px solid ${c.hasRed ? '#f87171' : '#e2e8f0'};" data-pp-cell="${escapeHtml(r.floor)}|${escapeHtml(sub)}" title="${escapeHtml(r.floor)} · ${escapeHtml(sub)}（${c.count}項）">${c.hasRed ? '🔴 ' : ''}${c.pct.toFixed(1)}%</td>`;
                }).join('')}
                <td class="mono" style="text-align:center;background:${heatBg({ pct: r.totalPct })};font-weight:800;border-left:2px solid #cbd5e1;">${r.totalPct.toFixed(1)}%</td>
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

  hostEl.querySelectorAll('[data-pp-fix-eq]').forEach((el) => {
    el.addEventListener('click', () => {
      const eq = (getState().floorEquipment || []).find((x) => x.id === el.dataset.ppFixEq);
      if (eq) openEquipIssueModal(eq, () => renderProjectProgressTab(hostEl, getState(), onPickCell));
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
