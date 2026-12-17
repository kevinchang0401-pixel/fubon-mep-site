import { getState, saveState, canEditFeature } from '../storage.js';
import { saveBillingToCloud, syncFromCloud } from '../api.js';
import {
  BILLING_STATUSES, BILLING_PALETTE_ORDER,
  computeItemMetrics, computeBillingSummary, parseBillingXlsxFile, isFeeItem,
  computeSystemDeliveryStats
} from '../billing-engine.js';
import { escapeHtml, toast, exportWorkbook, todayIso } from '../utils.js';
import { openUnlockModal, openSyncGuideModal } from '../app.js';

const ui = {
  brush: 'current',
  majorFilter: 'ALL',
  statusFilter: 'ALL',
  search: '',
  limitSubGroup: ''
};

function statusPillHtml(stKey, count) {
  if (!count) return '';
  const st = BILLING_STATUSES[stKey];
  if (!st) return '';
  return `<span class="pill" style="background:${st.bg};color:${st.fg};border:1px solid ${st.border};font-size:0.7rem;padding:1px 6px;">${st.short} ${count}</span>`;
}

function renderCellButton(item, cell, idx) {
  const st = BILLING_STATUSES[cell.status] || BILLING_STATUSES.none;
  const isGray = cell.status === 'billed';
  const hatchStyle = isGray
    ? 'background:repeating-linear-gradient(135deg,#64748b,#64748b 3px,#475569 3px,#475569 6px);color:#fff;cursor:not-allowed;'
    : `background:${st.bg};color:${st.fg};cursor:pointer;`;
  const titleTxt = `${item.subName} - ${item.itemName}｜${cell.label}：${st.label}${isGray ? '（前期已計價鎖定，不可修改）' : ''}`;
  return `<button type="button" class="bill-cell" data-bill-cell="${escapeHtml(item.id)}:${idx}" title="${escapeHtml(titleTxt)}" style="${hatchStyle}border:1px solid ${st.border};border-radius:4px;min-width:29px;height:24px;padding:0 5px;font-size:0.72rem;font-weight:700;line-height:1;">${escapeHtml(cell.label)}</button>`;
}

function renderItemCellsHtml(item) {
  const cells = Array.isArray(item.cells) ? item.cells : [];
  if (!cells.length) return '<span style="color:var(--text-muted);font-size:0.76rem;">無分段格</span>';
  const bCells = [];
  const fCells = [];
  const otherCells = [];
  cells.forEach((c, idx) => {
    if (c.zone === 'B') bCells.push({ c, idx });
    else if (c.zone === 'F' || c.zone === 'R') fCells.push({ c, idx });
    else otherCells.push({ c, idx });
  });

  const parts = [];
  if (bCells.length) {
    parts.push(`<div style="display:flex;align-items:center;gap:3px;flex-wrap:wrap;"><span style="font-size:0.68rem;font-weight:800;color:#475569;background:#e2e8f0;padding:2px 5px;border-radius:4px;">地下</span>${bCells.map((x) => renderCellButton(item, x.c, x.idx)).join('')}</div>`);
  }
  if (fCells.length) {
    parts.push(`<div style="display:flex;align-items:center;gap:3px;flex-wrap:wrap;"><span style="font-size:0.68rem;font-weight:800;color:#0f766e;background:#ccfbf1;padding:2px 5px;border-radius:4px;">地上</span>${fCells.map((x) => renderCellButton(item, x.c, x.idx)).join('')}</div>`);
  }
  if (otherCells.length) {
    parts.push(`<div style="display:flex;align-items:center;gap:3px;flex-wrap:wrap;">${otherCells.map((x) => renderCellButton(item, x.c, x.idx)).join('')}</div>`);
  }
  return `<div style="display:flex;flex-direction:column;gap:4px;">${parts.join('')}</div>`;
}

export function renderBilling(container, state) {
  const billing = state.billing || { periodLabel: '第 31 期 (2026/12)', planMonths: ['2027/01', '2027/02', '2027/03'], items: [] };
  const items = Array.isArray(billing.items) ? billing.items : [];
  const summary = computeBillingSummary(billing);
  const unlocked = Boolean(state.settings?.isAdminUnlocked);
  const canEditCells = canEditFeature(state, 'billingCells');
  const canEditPlans = canEditFeature(state, 'billingPlanControls');
  const activeBrush = BILLING_STATUSES[ui.brush] || BILLING_STATUSES.current;
  const planMonths = summary.planMonths;
  const diffSign = summary.planVsActualDiffPct >= 0 ? '+' : '';
  const deliveryStats = computeSystemDeliveryStats(state.floorEquipment, state.deliveryLogs);
  const varianceRows = deliveryStats.bySystem.map((s) => {
    const matched = summary.majorBreakdown.filter((mj) => s.majorHints.some((h) => mj.majorName.includes(h)));
    const wSum = matched.reduce((acc, mj) => acc + mj.weightPct, 0);
    const billedSum = matched.reduce((acc, mj) => acc + mj.prevPct + mj.currentPct, 0);
    const billingPct = wSum > 0 ? Number(((billedSum / wSum) * 100).toFixed(2)) : 0;
    const diffPct = Number((billingPct - s.pct).toFixed(2));
    let badge = { cls: 'pill-green', text: `🟢 同步 (${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(1)}%)` };
    if (s.pct === 0 && billingPct === 0) {
      badge = { cls: 'pill-gray', text: '⚪ 尚未進貨/計價' };
    } else if (diffPct > 15) {
      badge = { cls: 'pill-red', text: `🔴 計價超前進貨 (+${diffPct.toFixed(1)}%)` };
    } else if (diffPct < -15) {
      badge = { cls: 'pill-amber', text: `🟡 已進貨待請款 (${diffPct.toFixed(1)}%)` };
    }
    return { ...s, billingPct, diffPct, badge };
  });
  const overallVarDiff = Number(((summary.cumWithCurrentPct || 0) - deliveryStats.overallPct).toFixed(2));

  const majors = [];
  const seenMj = new Set();
  items.forEach((it) => {
    const k = `${it.part}|${it.majorNo}|${it.majorName}`;
    if (!seenMj.has(k)) {
      seenMj.add(k);
      majors.push({ key: k, label: `${it.part === '貳' ? '貳' : it.majorNo} ${it.majorName}` });
    }
  });

  const q = ui.search.trim().toLowerCase();
  const filteredItems = items.filter((it) => {
    const mKey = `${it.part}|${it.majorNo}|${it.majorName}`;
    if (ui.majorFilter !== 'ALL' && mKey !== ui.majorFilter) return false;
    const m = computeItemMetrics(it);
    if (ui.statusFilter === 'current' && !m.counts.current) return false;
    if (ui.statusFilter === 'plan3m' && !(m.counts.plan_m1 || m.counts.plan_m2 || m.counts.plan_m3)) return false;
    if (ui.statusFilter === 'inspected' && !m.counts.inspected) return false;
    if (ui.statusFilter === 'uninspected' && !m.counts.built_uninspected) return false;
    if (ui.statusFilter === 'disputed' && !m.counts.disputed) return false;
    if (ui.statusFilter === 'unbilled' && m.cumCount >= it.totalPeriods - 0.001) return false;
    if (q) {
      const hay = `${it.majorNo} ${it.majorName} ${it.subNo} ${it.subName} ${it.itemNo} ${it.itemName} ${it.note || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="card" style="margin-bottom:14px;border-left:4px solid var(--brand-ark);">
      <div class="card-header" style="flex-wrap:wrap;gap:10px;">
        <div>
          <h3 class="card-title">💰 工程計價百分比與三個月請款模擬表（純比例・嚴格無金額）</h3>
          <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">
            現行基準：<strong class="mono">${escapeHtml(billing.periodLabel || '第 31 期')}</strong>
            ｜ 共 <strong>${items.length}</strong> 項計價節點
            ｜ 更新：${escapeHtml(billing.updatedAt || '2026/12/15')} (${escapeHtml(billing.updatedBy || '基準匯入')})
          </div>
        </div>
        <div class="chips-row no-print">
          ${unlocked ? `
            <button type="button" class="btn btn-sm btn-primary" id="btn-billing-upload-xlsx">📤 上傳每月估驗 Excel (.xlsx)</button>
            <input type="file" id="billing-xlsx-input" accept=".xlsx" class="hidden" />
            <button type="button" class="btn btn-sm btn-navy" id="btn-billing-publish">☁️ 同步更新至試算表</button>
          ` : `
            <button type="button" class="btn btn-sm btn-primary" id="btn-billing-unlock" title="管理者解鎖後可記憶點選計價、上傳 Excel 與調整開放權限">🔑 管理者解鎖編輯</button>
          `}
          <button type="button" class="btn btn-sm btn-success" id="btn-billing-export">📊 匯出百分比報表</button>
          ${canEditCells ? `<button type="button" class="btn btn-sm" id="btn-billing-reset-sim">↺ 清除模擬色格</button>` : ''}
        </div>
      </div>
      ${!unlocked ? `
        <div style="padding:8px 16px;background:${canEditCells ? '#ecfdf5' : '#fffbeb'};border-top:1px solid var(--border);font-size:0.78rem;color:${canEditCells ? '#065f46' : '#92400e'};">
          ${canEditCells
            ? '🔓 <strong>管理者已開放現場協作</strong>：現場同仁目前可使用下方畫筆點選模擬計價／三個月預測；每月估驗 Excel 上傳與試算表基準發布仍僅限管理者。'
            : '🔒 <strong>管理者專屬記憶模式</strong>：目前僅管理者解鎖後可點選與記憶計價項目，現場同仁為唯讀檢視（可篩選與匯出報表）。如需開放現場人員點選，請管理者於「主系統設置」開啟權限。'}
        </div>
      ` : ''}
    </div>

    <div class="card" style="margin-bottom:8px;">
      <div class="card-header" style="padding:5px 10px;flex-wrap:wrap;gap:6px;">
        <h3 class="card-title" style="font-size:0.82rem;">📊 各系統大項進度（點選篩選）</h3>
        <div class="chips-row" style="font-size:0.71rem;gap:4px;">
          <span>三個月：</span>
          ${planMonths.map((m, idx) => `
            <input type="text" class="input mono" data-plan-month="${idx}" value="${escapeHtml(m)}" style="width:66px;min-height:22px;padding:1px 4px;font-size:0.7rem;" title="第 ${idx + 1} 個月標籤" ${canEditPlans ? '' : 'readonly'} />
          `).join('')}
        </div>
      </div>
      <div class="card-body" style="padding:6px 8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:4px;">
        ${summary.majorBreakdown.map((mj) => {
          const k = `${mj.part}|${mj.majorNo}|${mj.majorName}`;
          const active = ui.majorFilter === k;
          const w = Math.max(mj.weightPct, 0.0001);
          const pGray = Math.min(100, (mj.prevPct / w) * 100);
          const pOrg = Math.min(100 - pGray, (mj.currentPct / w) * 100);
          const pGrn = Math.min(100 - pGray - pOrg, (mj.plan3mPct / w) * 100);
          const pBlu = Math.min(100 - pGray - pOrg - pGrn, (mj.inspectedPct / w) * 100);
          const pRed = Math.min(100 - pGray - pOrg - pGrn - pBlu, (mj.disputedPct / w) * 100);
          return `
            <button type="button" data-pick-major="${escapeHtml(k)}" style="text-align:left;background:${active ? '#ecfdf5' : '#fff'};border:1.5px solid ${active ? 'var(--brand-ark-dark)' : 'var(--border)'};border-radius:6px;padding:4px 6px;cursor:pointer;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:3px;margin-bottom:2px;">
                <strong style="font-size:0.71rem;color:var(--brand-navy);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(mj.part === '貳' ? '貳' : mj.majorNo)} ${escapeHtml(mj.majorName)}</strong>
                <span class="mono" style="font-size:0.66rem;color:var(--text-muted);flex-shrink:0;">${mj.weightPct.toFixed(1)}%</span>
              </div>
              <div style="height:4px;background:#e2e8f0;border-radius:99px;overflow:hidden;display:flex;margin-bottom:2px;">
                ${pGray > 0 ? `<div style="width:${pGray.toFixed(2)}%;background:#64748b;"></div>` : ''}
                ${pOrg > 0 ? `<div style="width:${pOrg.toFixed(2)}%;background:#f59e0b;"></div>` : ''}
                ${pGrn > 0 ? `<div style="width:${pGrn.toFixed(2)}%;background:#10b981;"></div>` : ''}
                ${pBlu > 0 ? `<div style="width:${pBlu.toFixed(2)}%;background:#2563eb;"></div>` : ''}
                ${pRed > 0 ? `<div style="width:${pRed.toFixed(2)}%;background:#dc2626;"></div>` : ''}
              </div>
              <div class="mono" style="font-size:0.65rem;color:var(--text-secondary);display:flex;justify-content:space-between;gap:2px;">
                <span>已${mj.prevPct.toFixed(1)}%${mj.currentPct > 0 ? `<strong style="color:#d97706;">+${mj.currentPct.toFixed(1)}</strong>` : ''}${mj.plan3mPct > 0 ? `<strong style="color:#059669;"> 3m+${mj.plan3mPct.toFixed(1)}</strong>` : ''}</span>
                <span>${mj.completionPct.toFixed(0)}%</span>
              </div>
            </button>
          `;
        }).join('')}
      </div>
    </div>

    <details class="card" style="margin-bottom:8px;border-left:4px solid #6366f1;" id="billing-delivery-variance-card">
      <summary style="padding:8px 12px;cursor:pointer;font-weight:800;font-size:0.84rem;color:var(--brand-navy);display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;list-style:none;">
        <span>🔍 計價 / 進貨差異比智能診斷（點擊展開各系統對比）</span>
        <span class="mono" style="font-size:0.78rem;">
          整體進貨 <strong style="color:var(--status-green);">${deliveryStats.overallPct.toFixed(1)}%</strong>
          vs 累計計價 <strong style="color:var(--brand-navy);">${(summary.cumWithCurrentPct || 0).toFixed(1)}%</strong>
          ｜ 差異 <strong style="color:${overallVarDiff > 15 ? '#dc2626' : (overallVarDiff < -15 ? '#d97706' : '#059669')};">${overallVarDiff >= 0 ? '+' : ''}${overallVarDiff.toFixed(1)}%</strong>
        </span>
      </summary>
      <div class="card-body" style="padding:8px 12px;border-top:1px solid var(--border);">
        <div style="font-size:0.74rem;color:var(--text-secondary);margin-bottom:8px;">
          自動比對「設備知識庫（成本數量實際進貨 %）」與「工程計價系統大項完成度 %」，即時發現計價超前進貨或已進貨尚未請款項目。
        </div>
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead>
              <tr>
                <th>系統</th>
                <th>已登記進貨項數</th>
                <th>實際進貨比 %</th>
                <th>計價完成度 %</th>
                <th>差異比 (計價−進貨)</th>
                <th>智能診斷</th>
              </tr>
            </thead>
            <tbody>
              ${varianceRows.map((vr) => `
                <tr>
                  <td><strong>${escapeHtml(vr.system)}</strong></td>
                  <td class="mono">${vr.deliveredItemCount} / ${vr.itemCount}</td>
                  <td class="mono"><strong>${vr.pct.toFixed(1)}%</strong></td>
                  <td class="mono"><strong>${vr.billingPct.toFixed(1)}%</strong></td>
                  <td class="mono" style="color:${vr.diffPct > 15 ? '#dc2626' : (vr.diffPct < -15 ? '#d97706' : '#059669')};font-weight:800;">
                    ${vr.diffPct >= 0 ? '+' : ''}${vr.diffPct.toFixed(1)}%
                  </td>
                  <td><span class="pill ${vr.badge.cls}" style="font-size:0.73rem;">${escapeHtml(vr.badge.text)}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </details>

    <div id="billing-sticky-dock" class="billing-sticky-dock">
      <section class="kpi-grid" style="margin-bottom:5px;gap:6px;">
        <div class="kpi-card" style="border-top:2.5px solid #64748b;padding:6px 10px;gap:1px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px;">
            <span class="kpi-label" style="font-size:0.71rem;">⬛ 至上期已請</span>
            <span class="kpi-value mono" style="color:var(--brand-navy);font-size:1.12rem;">${summary.prevPct.toFixed(2)}%</span>
          </div>
          <span class="kpi-foot" style="font-size:0.68rem;">壹 ${summary.part1PrevPct.toFixed(2)}% ＋ 貳 ${summary.part2PrevPct.toFixed(2)}%</span>
        </div>
        <div class="kpi-card" style="border-top:2.5px solid #f59e0b;padding:6px 10px;gap:1px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px;">
            <span class="kpi-label" style="font-size:0.71rem;">🟧 本次模擬</span>
            <span class="kpi-value mono" style="color:#d97706;font-size:1.12rem;">+${summary.currentPct.toFixed(2)}%</span>
          </div>
          <span class="kpi-foot" style="font-size:0.68rem;">累計：<strong>${summary.cumWithCurrentPct.toFixed(2)}%</strong>（未請 ${(Math.max(0, 100 - summary.cumWithCurrentPct)).toFixed(2)}%）</span>
        </div>
        <div class="kpi-card" style="border-top:2.5px solid #10b981;padding:6px 10px;gap:2px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px;">
            <span class="kpi-label" style="font-size:0.71rem;">🗓️ 3 個月預計</span>
            <span class="kpi-value mono" style="color:#059669;font-size:1.12rem;">+${summary.plan3mPct.toFixed(2)}%</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:3px;font-size:0.65rem;">
            <span class="pill mono" style="background:#10b981;color:#fff;padding:0 5px;">${escapeHtml(planMonths[0].replace(/^\d{4}\//, ''))} +${summary.m1Pct.toFixed(2)}%</span>
            <span class="pill mono" style="background:#0d9488;color:#fff;padding:0 5px;">${escapeHtml(planMonths[1].replace(/^\d{4}\//, ''))} +${summary.m2Pct.toFixed(2)}%</span>
            <span class="pill mono" style="background:#65a30d;color:#fff;padding:0 5px;">${escapeHtml(planMonths[2].replace(/^\d{4}\//, ''))} +${summary.m3Pct.toFixed(2)}%</span>
          </div>
        </div>
        <div class="kpi-card" style="border-top:2.5px solid #2563eb;padding:6px 10px;gap:2px;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px;">
            <span class="kpi-label" style="font-size:0.71rem;">🎯 執行差異</span>
            <span class="kpi-value mono" style="color:${summary.planVsActualDiffPct >= 0 ? '#059669' : '#dc2626'};font-size:1.12rem;">${diffSign}${summary.planVsActualDiffPct.toFixed(2)}%</span>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:3px;font-size:0.65rem;">
            <span class="pill mono" style="background:#2563eb;color:#fff;padding:0 5px;">🟦 ${summary.inspectedPct.toFixed(2)}%</span>
            <span class="pill mono" style="background:#eab308;color:#1e293b;padding:0 5px;">🟨 ${summary.uninspectedPct.toFixed(2)}%</span>
            <span class="pill mono" style="background:#dc2626;color:#fff;padding:0 5px;">🟥 ${summary.disputedPct.toFixed(2)}%</span>
          </div>
        </div>
      </section>

      <div class="card" style="margin-bottom:5px;box-shadow:var(--shadow-sm);border:1px solid #cbd5e1;">
        <div class="card-body" style="padding:5px 10px;display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0;overflow-x:auto;">
            <span style="font-size:0.74rem;font-weight:800;color:var(--brand-navy);white-space:nowrap;">🖌️ 畫筆：</span>
            <div class="chips-row scroll-strip" style="gap:4px;flex-wrap:nowrap;">
              ${BILLING_PALETTE_ORDER.filter((k) => k !== 'billed').map((k) => {
                const st = BILLING_STATUSES[k];
                const isSel = ui.brush === k;
                const labelTxt = k === 'plan_m1' ? `M1(${planMonths[0].replace(/^\d{4}\//, '')})` : (k === 'plan_m2' ? `M2(${planMonths[1].replace(/^\d{4}\//, '')})` : (k === 'plan_m3' ? `M3(${planMonths[2].replace(/^\d{4}\//, '')})` : st.label));
                return `
                  <button type="button" class="btn btn-sm" data-brush="${k}" style="min-height:24px;padding:1px 7px;font-size:0.71rem;background:${st.bg};color:${st.fg};border:${isSel ? '2px solid #0f172a' : `1px solid ${st.border}`};box-shadow:${isSel ? '0 0 0 1.5px rgba(0,184,148,0.45)' : 'none'};font-weight:${isSel ? '800' : '600'};white-space:nowrap;">
                    ${st.icon} ${escapeHtml(labelTxt)}
                  </button>
                `;
              }).join('')}
            </div>
          </div>
          ${unlocked ? `
            <button type="button" class="btn btn-sm ${billing.hasLocalDraft ? 'btn-primary' : 'btn-navy'}" id="btn-billing-quick-save" style="min-height:26px;padding:2px 10px;font-size:0.74rem;white-space:nowrap;" title="立即暫存並同步至 Google 試算表，讓同事重新整理即可看到">
              💾 暫存並同步給同事${billing.hasLocalDraft ? ' ●' : ' ✓'}
            </button>
          ` : ''}
        </div>
      </div>

      <div class="filter-toolbar" style="margin-bottom:0;padding:5px 10px;">
        <div class="filter-row" style="justify-content:space-between;flex-wrap:wrap;gap:5px;">
          <div class="chips-row" style="gap:5px;">
            <select id="billing-major-flt" class="select" style="max-width:175px;min-height:28px;padding:2px 8px;font-size:0.75rem;">
              <option value="ALL">全部大項 (${items.length})</option>
              ${majors.map((m) => `<option value="${escapeHtml(m.key)}" ${ui.majorFilter === m.key ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
            </select>
            <input type="search" id="billing-search" class="input" placeholder="🔍 搜尋子項..." value="${escapeHtml(ui.search)}" style="max-width:165px;min-height:28px;padding:2px 8px;font-size:0.75rem;" />
            <button type="button" class="chip-btn ${summary.autoFeeByProgress ? 'active' : ''}" id="btn-toggle-auto-fee" style="padding:2px 8px;font-size:0.72rem;" title="開啟時，管理費(FEE)會依壹項機電工程進度比例自動計算連動">
              🔗 管理費連動：${summary.autoFeeByProgress ? '開' : '關'}
            </button>
          </div>
          <div class="chips-row scroll-strip" style="gap:4px;">
            ${[
              { k: 'ALL', lbl: `全部(${items.length})` },
              { k: 'current', lbl: '🟧 本期' },
              { k: 'plan3m', lbl: '🟢 3個月' },
              { k: 'inspected', lbl: '🟦 已查驗' },
              { k: 'uninspected', lbl: '🟨 做未驗' },
              { k: 'disputed', lbl: '🟥 不同意' },
              { k: 'unbilled', lbl: '⬜ 未計' }
            ].map((f) => `<button type="button" class="chip-btn ${ui.statusFilter === f.k ? 'active' : ''}" data-bill-stflt="${f.k}" style="padding:2px 8px;font-size:0.72rem;">${f.lbl}</button>`).join('')}
          </div>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">📋 分項計價百分比與樓層狀態明細 (${filteredItems.length} / ${items.length} 項)</h3>
        <span style="font-size:0.78rem;color:var(--text-muted);">單格佔比 ＝ 子項合約% × 階段% ÷ 總期數；點擊每列「🎨 全列未計」可批次填色</span>
      </div>
      <div class="table-scroll-wrap" style="border:none;">
        <table class="data-table">
          <thead>
            <tr>
              <th style="min-width:250px;">系統 / 子項 / 計價節點</th>
              <th style="width:95px;">合約 × 階段</th>
              <th style="width:125px;">上期 / 本期 / 累計</th>
              <th style="min-width:360px;">地下層 ＆ 地上層計價狀態格（點擊即模擬計算）</th>
            </tr>
          </thead>
          <tbody>
            ${filteredItems.length ? filteredItems.map((it) => {
              const feeLinked = isFeeItem(it) && summary.autoFeeByProgress && summary.feeAutoMetrics;
              const m = computeItemMetrics(it);
              const dispCur = feeLinked ? summary.feeAutoMetrics.currentPct : m.currentPct;
              const dispCum = feeLinked ? summary.feeAutoMetrics.cumPct : m.cumPct;
              const dispPlan3m = feeLinked ? summary.feeAutoMetrics.plan3mPct : m.plan3mPct;
              const statusBadges = [
                statusPillHtml('plan_m1', m.m1Count),
                statusPillHtml('plan_m2', m.m2Count),
                statusPillHtml('plan_m3', m.m3Count),
                statusPillHtml('inspected', m.inspectedCount),
                statusPillHtml('built_uninspected', m.uninspectedCount),
                statusPillHtml('disputed', m.disputedCount)
              ].filter(Boolean).join(' ');
              return `
                <tr data-bill-row="${escapeHtml(it.id)}">
                  <td style="vertical-align:top;">
                    <div style="font-size:0.72rem;color:var(--text-muted);margin-bottom:2px;">
                      <span class="pill pill-gray" style="font-size:0.68rem;padding:0 5px;">${escapeHtml(it.majorNo)} ${escapeHtml(it.majorName)}</span>
                      <span>› ${escapeHtml(it.subNo)}・${escapeHtml(it.subName)}</span>
                    </div>
                    <div style="font-weight:700;font-size:0.86rem;color:var(--brand-navy);">
                      ${it.itemNo !== '-' ? `<span class="mono" style="color:var(--brand-ark-dark);">${escapeHtml(it.itemNo)}.</span> ` : ''}${escapeHtml(it.itemName)}
                    </div>
                    <div class="mono" style="font-size:0.71rem;color:var(--text-muted);margin-top:3px;">
                      期數 ${m.effPrev.toFixed(m.effPrev % 1 ? 2 : 0)} / ${it.totalPeriods} · 每格 +${m.unitPct.toFixed(4)}%
                    </div>
                    ${feeLinked ? `<div style="margin-top:4px;"><span class="pill pill-green" style="font-size:0.7rem;">🔗 依壹項總工程進度比例自動連動（工程 +${summary.feeAutoMetrics.part1CurProgressPct.toFixed(2)}% → 管理費 +${dispCur.toFixed(4)}%）</span></div>` : ''}
                    ${statusBadges ? `<div style="display:flex;flex-wrap:wrap;gap:3px;margin-top:4px;">${statusBadges}</div>` : ''}
                  </td>
                  <td class="mono" style="vertical-align:top;font-size:0.8rem;">
                    <div><strong>${Number(it.subWeightPct).toFixed(2)}%</strong></div>
                    <div style="color:#0284c7;">× ${Number(it.stagePct).toFixed(0)}%</div>
                    <div style="font-size:0.7rem;color:var(--text-muted);">小計 ${m.stageSharePct.toFixed(3)}%</div>
                  </td>
                  <td class="mono" style="vertical-align:top;font-size:0.78rem;">
                    <div>上期 <strong>${m.prevPct.toFixed(4)}%</strong></div>
                    ${dispCur > 0 ? `<div style="color:#d97706;">本期 +${dispCur.toFixed(4)}%</div>` : ''}
                    <div style="color:var(--brand-ark-dark);">累計 <strong>${dispCum.toFixed(4)}%</strong></div>
                    ${dispPlan3m > 0 ? `<div style="color:#059669;">3月 +${dispPlan3m.toFixed(4)}%</div>` : ''}
                    ${feeLinked
                      ? `<span class="pill pill-gray" style="margin-top:4px;font-size:0.68rem;">🔗 自動連動中</span>`
                      : `<button type="button" class="btn btn-sm no-print" data-fill-row="${escapeHtml(it.id)}" style="margin-top:4px;min-height:24px;padding:1px 6px;font-size:0.7rem;" title="將本列所有未計價(白)格子套用目前畫筆">🎨 全列未計</button>`
                    }
                  </td>
                  <td style="vertical-align:top;">
                    ${renderItemCellsHtml(it)}
                  </td>
                </tr>
              `;
            }).join('') : `
              <tr><td colspan="4" style="text-align:center;padding:28px;color:var(--text-muted);">沒有符合條件的計價項目，請調整篩選或搜尋關鍵字。</td></tr>
            `}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const syncBillingNow = async (silent = false) => {
    if (!getState().settings?.isAdminUnlocked) {
      if (!silent) toast('請先解鎖管理者密碼再同步給同事', 'warn');
      return;
    }
    const cur = getState().billing;
    if (!silent) toast('正在暫存並同步計價比例至雲端試算表...', 'info', 2000);
    const res = await saveBillingToCloud(cur);
    if (res.ok) {
      saveState((prev) => ({
        ...prev,
        billing: prev.billing ? { ...prev.billing, hasLocalDraft: false } : prev.billing
      }), 'billing-synced');
      if (!silent) toast('✅ 已暫存並同步至試算表！同事重新整理或點「已連線」即可看到最新進度', 'success', 4200);
      renderBilling(container, getState());
    } else if (!silent) {
      const errStr = String(res.error || '');
      if (errStr.includes('Unsupported POST action') || res.pendingUpgrade) {
        toast('⚠️ 試算表 Apps Script 尚未更新新版 Code.gs，計價已暫存於本機；請依視窗貼上新版 Code.gs 並「建立新版本」部署！', 'warn', 5500);
        openSyncGuideModal();
      } else {
        toast(`暫存失敗：${errStr || '請確認網路或 Apps Script'}`, 'warn', 4200);
      }
    }
  };

  let autoSyncTimer = null;
  const mutateBilling = (mutatorFn, reason = 'billing-edit') => {
    saveState((prev) => {
      const cur = prev.billing || billing;
      const cloned = JSON.parse(JSON.stringify(cur));
      mutatorFn(cloned);
      cloned.hasLocalDraft = true;
      return { ...prev, billing: cloned };
    }, reason);
    renderBilling(container, getState());
    if (getState().settings?.isAdminUnlocked && navigator.onLine) {
      clearTimeout(autoSyncTimer);
      autoSyncTimer = setTimeout(() => { syncBillingNow(true); }, 2500);
    }
  };

  document.getElementById('btn-billing-quick-save')?.addEventListener('click', () => {
    clearTimeout(autoSyncTimer);
    syncBillingNow(false);
  });

  // Paint brush picker
  container.querySelectorAll('[data-brush]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.brush = btn.dataset.brush;
      renderBilling(container, getState());
    });
  });

  // Individual cell toggle click
  container.querySelectorAll('[data-bill-cell]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!canEditCells) {
        toast('🔒 目前「計價點選記憶」為管理者專屬模式；請點右上「解鎖」或由管理者於主系統設置開放', 'warn', 3600);
        return;
      }
      const [itemId, idxStr] = btn.dataset.billCell.split(':');
      const idx = Number(idxStr);
      const curItem = (getState().billing?.items || []).find((x) => x.id === itemId);
      if (curItem?.cells?.[idx]?.status === 'billed') {
        toast('🔒 前期已計價（灰格）已鎖定，不可修改或取消', 'warn', 2800);
        return;
      }
      mutateBilling((b) => {
        const it = (b.items || []).find((x) => x.id === itemId);
        if (!it || !it.cells?.[idx] || it.cells[idx].status === 'billed') return;
        it.cells[idx].status = it.cells[idx].status === ui.brush ? 'none' : ui.brush;
      });
    });
  });

  // Batch fill unbilled cells in row
  container.querySelectorAll('[data-fill-row]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!canEditCells) {
        toast('🔒 目前「計價點選記憶」為管理者專屬模式；請先解鎖管理者密碼', 'warn', 3200);
        return;
      }
      const itemId = btn.dataset.fillRow;
      mutateBilling((b) => {
        const it = (b.items || []).find((x) => x.id === itemId);
        if (!it || !Array.isArray(it.cells)) return;
        it.cells.forEach((c) => {
          if (c.status === 'billed') return;
          if (c.status === 'none' || ui.brush === 'none') {
            if (ui.brush === 'none') c.status = 'none';
            else if (c.status === 'none') c.status = ui.brush;
          }
        });
      });
    });
  });

  // Major card quick pick
  container.querySelectorAll('[data-pick-major]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.pickMajor;
      ui.majorFilter = ui.majorFilter === k ? 'ALL' : k;
      renderBilling(container, getState());
    });
  });

  document.getElementById('billing-major-flt')?.addEventListener('change', (e) => {
    ui.majorFilter = e.target.value;
    renderBilling(container, getState());
  });

  document.getElementById('billing-search')?.addEventListener('input', (e) => {
    ui.search = e.target.value;
    renderBilling(container, getState());
  });

  document.getElementById('btn-toggle-auto-fee')?.addEventListener('click', () => {
    if (!canEditPlans) {
      toast('🔒 「管理費連動切換」目前僅限管理者操作，請先解鎖或於主系統設置開放', 'warn', 3200);
      return;
    }
    const nextVal = summary.autoFeeByProgress === false;
    mutateBilling((b) => {
      b.autoFeeByProgress = nextVal;
    }, 'billing-auto-fee');
    toast(nextVal ? '🔗 已開啟：管理費(FEE)依壹項機電工程進度比例自動連動' : '已切換為手動點選管理費(FEE)', 'info');
  });

  container.querySelectorAll('[data-bill-stflt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.statusFilter = btn.dataset.billStflt;
      renderBilling(container, getState());
    });
  });

  // Editable 3-month labels
  container.querySelectorAll('[data-plan-month]').forEach((inp) => {
    inp.addEventListener('change', () => {
      if (!canEditPlans) {
        toast('🔒 「三個月月份標籤」目前僅限管理者修改', 'warn', 3000);
        renderBilling(container, getState());
        return;
      }
      const mIdx = Number(inp.dataset.planMonth);
      const val = inp.value.trim() || `2027/0${mIdx + 1}`;
      mutateBilling((b) => {
        b.planMonths = Array.isArray(b.planMonths) && b.planMonths.length === 3
          ? b.planMonths
          : ['2027/01', '2027/02', '2027/03'];
        b.planMonths[mIdx] = val;
      }, 'billing-months');
    });
  });

  // Reset simulated markings
  document.getElementById('btn-billing-reset-sim')?.addEventListener('click', () => {
    mutateBilling((b) => {
      (b.items || []).forEach((it) => {
        (it.cells || []).forEach((c) => {
          if (c.status !== 'billed') c.status = 'none';
        });
      });
    }, 'billing-reset');
    toast('已清除所有模擬／預估著色，保留官方已計價(灰)基準', 'info');
  });

  // Export exact original 2-sheet format (strictly percentage, zero money amounts)
  document.getElementById('btn-billing-export')?.addEventListener('click', () => {
    const part1Cur = Math.max(0, summary.currentPct - (summary.feeAutoMetrics?.currentPct || 0));
    const part2Cur = summary.feeAutoMetrics ? summary.feeAutoMetrics.currentPct : (summary.currentPct - part1Cur);
    const sheet1Rows = [
      ['', '機電工程估驗表'],
      ['', '業\u3000\u3000主：富邦綜合證券股份有限公司 / 富邦產物保險股份有限公司'],
      ['', '工程名稱：富邦產物保險總部大樓新建總包工程', '', '', '', '', '', '', '', '', '', `估 驗 期 數：${billing.periodLabel || '第 31 期'}`],
      ['', '監造單位：薛昭信建築師事務所', '', '', '(純百分比無金額)'],
      ['', '項次', '', '原合約', '', '', '實際發包', '至上期累計', '', '本期估驗', '', '至本期累計', '', '備  註'],
      ['', '', '', '單位', '數量', '單  價', '複  價', '比例%', '佔比說明', '比例%', '佔比說明', '比例%', '佔比說明', ''],
      ['', '壹', '估驗比例合計', '式', 1, '', '', Number((summary.prevPct / 100).toFixed(6)), '', Number((summary.currentPct / 100).toFixed(6)), '', Number((summary.cumWithCurrentPct / 100).toFixed(6)), '', '10%保留款'],
      ['', '(1)', '工程估驗比例', '', '', '', '', Number((summary.part1PrevPct / 100).toFixed(6)), '', Number((part1Cur / 100).toFixed(6)), '', Number(((summary.part1PrevPct + part1Cur) / 100).toFixed(6)), '', '10%預付款扣回'],
      ['', '(2)', '工程管理利潤費', '', '', '', '', Number((summary.part2PrevPct / 100).toFixed(6)), '', Number((part2Cur / 100).toFixed(6)), '', Number(((summary.part2PrevPct + part2Cur) / 100).toFixed(6)), '', summary.autoFeeByProgress ? '依工程進度連動' : '']
    ];

    const floorCols = ['B5', 'B4', 'B3', 'B2', 'B1', '地上層', '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '9F', '10F', '11F', '12F', '13F', '14F', '15F', '16F', '17F', '18F', '19F', '20F', '21F', '22F', '23F', '24F', '25F', '26F', '27F', 'R1'];
    const detailRows = [
      ['     工程估驗明細表      '],
      ['工程名稱：富邦產物保險總部大樓新建工程之主體水電消防空調工程'],
      ['項次', '說        明', '估驗期數', '合      約', '', '每小項分攤比例', '', '總金額計價比例', '', '每格佔比%', '至上期累計', '', '本期估驗', '', '至本期累計', '', '備註'],
      ['', '', '', '比例', '總價(無金額)', '計價比例', '金額(無金額)', '計價總比例', '金額(無金額)', '', '期數', '佔比%', '期數', '佔比%', '期數', '佔比%', '地下層', ...floorCols, `M1(${planMonths[0]})%`, `M2(${planMonths[1]})%`, `M3(${planMonths[2]})%`, '已查驗%', '做未驗%', '不同意%', '樓層狀態摘要'],
      ['', '合約總比例(未稅・無金額)', '', 1, '', '', '', '', '', '', '', Number(summary.prevPct.toFixed(4)), '', Number(summary.currentPct.toFixed(4)), '', Number(summary.cumWithCurrentPct.toFixed(4))],
      [],
      ['壹', '機電、消防及空調設備工程']
    ];

    const majorByKey = new Map();
    summary.majorBreakdown.forEach((mj) => majorByKey.set(`${mj.part}|${mj.majorNo}|${mj.majorName}`, mj));
    let lastPart = '壹';
    let lastMajorKey = '';
    let lastSubKey = '';

    items.forEach((it) => {
      if (it.part === '貳' && lastPart !== '貳') {
        lastPart = '貳';
        detailRows.push(['貳', '工程管理利潤費']);
      }
      const mjKey = `${it.part}|${it.majorNo}|${it.majorName}`;
      if (mjKey !== lastMajorKey) {
        lastMajorKey = mjKey;
        const mj = majorByKey.get(mjKey);
        if (it.part !== '貳') {
          detailRows.push([
            it.majorNo, it.majorName, '',
            Number((Number(it.majorWeightPct || mj?.weightPct || 0) / 100).toFixed(6)), '', '', '', '', '', '',
            '', mj ? Number(mj.prevPct.toFixed(4)) : 0,
            '', mj ? Number(mj.currentPct.toFixed(4)) : 0,
            '', mj ? Number(mj.cumPct.toFixed(4)) : 0
          ]);
        }
      }
      const subKey = `${mjKey}|${it.subNo}|${it.subName}`;
      if (subKey !== lastSubKey) {
        lastSubKey = subKey;
        detailRows.push([
          it.subNo, it.subName, '',
          Number((Number(it.subWeightPct || 0) / 100).toFixed(6))
        ]);
      }

      const feeLinked = isFeeItem(it) && summary.autoFeeByProgress && summary.feeAutoMetrics;
      const m = computeItemMetrics(it);
      const dispCur = feeLinked ? summary.feeAutoMetrics.currentPct : m.currentPct;
      const dispCum = feeLinked ? summary.feeAutoMetrics.cumPct : m.cumPct;
      const dispM1 = feeLinked ? summary.feeAutoMetrics.m1Pct : m.m1Pct;
      const dispM2 = feeLinked ? summary.feeAutoMetrics.m2Pct : m.m2Pct;
      const dispM3 = feeLinked ? summary.feeAutoMetrics.m3Pct : m.m3Pct;

      const cellMap = new Map();
      (it.cells || []).forEach((c) => {
        const lbl = String(c.label || '').replace(/F$/i, '').toUpperCase();
        const key = lbl === 'R1' ? 'R1' : (/^B\d$/.test(lbl) ? lbl : (/^\d+$/.test(lbl) ? `${lbl}F` : c.label));
        cellMap.set(key, c.status);
      });
      const floorCellsOut = floorCols.map((fc) => {
        if (fc === '地上層') return '';
        const stKey = cellMap.get(fc);
        if (!stKey || stKey === 'none') return '';
        return BILLING_STATUSES[stKey]?.short || stKey;
      });
      const tagSummary = Object.keys(BILLING_STATUSES)
        .filter((k) => k !== 'none' && k !== 'billed')
        .map((k) => {
          const lbls = (it.cells || []).filter((c) => c.status === k).map((c) => c.label);
          return lbls.length ? `${BILLING_STATUSES[k].short}:${lbls.join(',')}` : '';
        }).filter(Boolean).join('；');

      detailRows.push([
        it.itemNo, it.itemName, it.totalPeriods, '', '', '', '', Number((Number(it.stagePct) / 100).toFixed(4)), '',
        Number(m.unitPct.toFixed(5)),
        Number(m.effPrev.toFixed(2)), Number(m.prevPct.toFixed(4)),
        m.currentCount, Number(dispCur.toFixed(4)),
        Number((m.effPrev + m.currentCount).toFixed(2)), Number(dispCum.toFixed(4)),
        it.cells?.length === 1 ? it.cells[0].label : '地下層',
        ...floorCellsOut,
        Number(dispM1.toFixed(4)), Number(dispM2.toFixed(4)), Number(dispM3.toFixed(4)),
        Number(m.inspectedPct.toFixed(4)), Number(m.uninspectedPct.toFixed(4)), Number(m.disputedPct.toFixed(4)),
        tagSummary
      ]);
    });

    const summaryRows = [
      ['系統大項', '合約佔比%', '上期已請%', '本次模擬%', '預估累計%', '3個月目標%', '已查驗%', '已做未驗%', '業主不同意%', '完成度%'],
      ...summary.majorBreakdown.map((mj) => [
        `${mj.part === '貳' ? '貳' : mj.majorNo} ${mj.majorName}`,
        Number(mj.weightPct.toFixed(4)),
        Number(mj.prevPct.toFixed(4)),
        Number(mj.currentPct.toFixed(4)),
        Number(mj.cumPct.toFixed(4)),
        Number(mj.plan3mPct.toFixed(4)),
        Number(mj.inspectedPct.toFixed(4)),
        Number(mj.uninspectedPct.toFixed(4)),
        Number(mj.disputedPct.toFixed(4)),
        Number(mj.completionPct.toFixed(2))
      ]),
      [
        '全案合計', 100,
        Number(summary.prevPct.toFixed(4)),
        Number(summary.currentPct.toFixed(4)),
        Number(summary.cumWithCurrentPct.toFixed(4)),
        Number(summary.plan3mPct.toFixed(4)),
        Number(summary.inspectedPct.toFixed(4)),
        Number(summary.uninspectedPct.toFixed(4)),
        Number(summary.disputedPct.toFixed(4)),
        Number(summary.cumWithCurrentPct.toFixed(2))
      ]
    ];

    exportWorkbook([
      { name: '(洋基)工程估驗總表', rows: sheet1Rows },
      { name: '主體水電消防工程(工程總成本)', rows: detailRows },
      { name: '系統大項佔比總表', rows: summaryRows }
    ], `富邦產險-計價百分比(無金額)_${todayIso()}.xlsx`);
  });

  // Admin unlock
  document.getElementById('btn-billing-unlock')?.addEventListener('click', openUnlockModal);

  // Admin Excel Upload
  const uploadInput = document.getElementById('billing-xlsx-input');
  document.getElementById('btn-billing-upload-xlsx')?.addEventListener('click', () => uploadInput?.click());
  uploadInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!getState().settings?.isAdminUnlocked) {
      toast('請先解鎖管理者密碼再上傳', 'warn');
      return;
    }
    toast(`正在解析「${file.name}」並換算純百分比（嚴格移除金額）...`, 'info', 2600);
    try {
      const parsed = await parseBillingXlsxFile(file, getState().billing);
      const sum = computeBillingSummary(parsed);
      saveState((prev) => ({ ...prev, billing: parsed }), 'billing-upload');
      renderBilling(container, getState());
      const res = await saveBillingToCloud(parsed);
      if (res.ok) {
        await syncFromCloud({ nocache: true });
        toast(`✅ 已匯入 ${parsed.periodLabel}（${parsed.items.length} 項，累計已請 ${sum.prevPct.toFixed(2)}%）並同步至 Google 試算表！`, 'success', 4800);
      } else {
        toast(`已匯入本機 ${parsed.periodLabel}（累計 ${sum.prevPct.toFixed(2)}%）；雲端同步回應：${res.error || '請確認 Apps Script'}`, 'warn', 4800);
      }
    } catch (err) {
      toast(`Excel 解析失敗：${err.message || err}`, 'error', 4800);
    }
  });

  // Admin publish current state to Google Sheets
  document.getElementById('btn-billing-publish')?.addEventListener('click', () => {
    clearTimeout(autoSyncTimer);
    syncBillingNow(false);
  });
}
