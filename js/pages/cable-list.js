import {
  CABLE_UNLOCK_PASSWORD, CABLE_SYSTEMS, CABLE_STAGES, CABLE_STATUS_OPTIONS,
  getMergedCableItems, deriveCableStatus, computeCableFloorMatrix
} from '../cable-engine.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, exportWorkbook, nowTimestamp, todayIso } from '../utils.js';

const ui = {
  unlocked: false,
  sysFilter: 'ALL',
  srcFlFilter: 'ALL',
  dstFlFilter: 'ALL',
  statusFilter: 'ALL',
  search: '',
  limit: 80
};

export function setCableFilter({ sys = 'ALL', dstFl = 'ALL' } = {}) {
  ui.sysFilter = sys || 'ALL';
  ui.dstFlFilter = dstFl || 'ALL';
  ui.srcFlFilter = 'ALL';
  ui.statusFilter = 'ALL';
  ui.limit = 80;
}

function statusPillClass(st) {
  if (st === '異常待處理') return 'pill-red';
  if (st === '已送電' || st === '結線完成') return 'pill-green';
  if (st === '配管中' || st === '拉線完成' || st === '高阻測試') return 'pill-amber';
  return 'pill-gray';
}

function openCableUnlockModal(onSuccess) {
  openModal({
    title: '🔐 解鎖「電力-Cable list」狀態編輯',
    maxWidth: '400px',
    bodyHtml: `
      <div style="font-size:0.86rem;color:var(--text-secondary);margin-bottom:10px;">
        未解鎖前僅供工程人員瀏覽查詢；輸入工程部授權密碼後即可勾選「配管／拉線／高阻測試／結線／送電」與更新目前狀態。
      </div>
      <div class="field">
        <label for="cable-pwd-input">編輯密碼</label>
        <input id="cable-pwd-input" type="password" class="input mono" placeholder="請輸入密碼" autocomplete="off" />
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="cable-pwd-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="cable-pwd-ok">🔓 解鎖編輯</button>
    `,
    onMount: () => {
      const inp = document.getElementById('cable-pwd-input');
      inp?.focus();
      const submit = () => {
        if ((inp?.value || '').trim() === CABLE_UNLOCK_PASSWORD) {
          ui.unlocked = true;
          closeModal();
          toast('🔓 已解鎖「電力-Cable list」狀態更新權限', 'success');
          onSuccess?.();
        } else {
          toast('密碼錯誤，請確認工程部授權密碼', 'error');
        }
      };
      document.getElementById('cable-pwd-cancel')?.addEventListener('click', closeModal);
      document.getElementById('cable-pwd-ok')?.addEventListener('click', submit);
      inp?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submit();
      });
    }
  });
}

export function renderCableListTab(hostEl, state, onRerender) {
  if (!hostEl) return;
  const items = getMergedCableItems(state.cableProgress);
  const matrix = computeCableFloorMatrix(items);
  const lc = { green: 0, amber: 0, red: 0, gray: 0 };
  items.forEach((it) => {
    if (it.st === '異常待處理') lc.red += 1;
    else if (it.st === '已送電' || it.st === '結線完成') lc.green += 1;
    else if (it.st === '配管中' || it.st === '拉線完成' || it.st === '高阻測試') lc.amber += 1;
    else lc.gray += 1;
  });

  const srcFloors = Array.from(new Set(items.map((x) => x.srcFl).filter(Boolean)));
  const dstFloors = Array.from(new Set(items.map((x) => x.dstFl).filter(Boolean)));

  const q = ui.search.trim().toLowerCase();
  const filtered = items.filter((it) => {
    if (ui.sysFilter !== 'ALL' && it.sys !== ui.sysFilter) return false;
    if (ui.srcFlFilter !== 'ALL' && it.srcFl !== ui.srcFlFilter) return false;
    if (ui.dstFlFilter !== 'ALL' && it.dstFl !== ui.dstFlFilter) return false;
    if (ui.statusFilter !== 'ALL' && it.st !== ui.statusFilter) return false;
    if (q) {
      const hay = `${it.sys} ${it.dwg} ${it.src} ${it.dst} ${it.srcFl} ${it.dstFl} ${it.wire} ${it.conduit} ${it.st}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const shown = filtered.slice(0, ui.limit);

  hostEl.innerHTML = `
    <div class="card" style="margin-bottom:12px;border-left:4px solid ${ui.unlocked ? 'var(--status-green)' : 'var(--status-amber)'};">
      <div class="card-body" style="padding:10px 14px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
        <div>
          <div style="font-weight:800;font-size:0.95rem;color:var(--brand-navy);">
            ⚡ 電力-Cable list（共 ${items.length} 迴路 ｜ 整體進度：<span class="mono" style="color:var(--brand-ark-dark);">${matrix.overallPct.toFixed(1)}%</span>）
          </div>
          <div class="chips-row" style="margin-top:4px;gap:6px;">
            <span class="pill pill-green mono" style="font-size:0.71rem;">🟢 完成/送電 ${lc.green}</span>
            <span class="pill pill-amber mono" style="font-size:0.71rem;">🟡 施工中 ${lc.amber}</span>
            <span class="pill pill-red mono" style="font-size:0.71rem;">🔴 異常 ${lc.red}</span>
            <span class="pill pill-gray mono" style="font-size:0.71rem;">⚪ 未施工 ${lc.gray}</span>
          </div>
          <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:4px;">
            ${ui.unlocked
              ? '🔓 <strong>已解鎖編輯模式</strong>：可直接勾選「配管 / 拉線 / 高阻測試 / 結線 / 送電」或修正狀態，自動連動首頁樓層進度。'
              : '🔒 <strong>唯讀瀏覽模式</strong>：可依系統、圖號、一/二次側設備與樓層查詢；更新施工進度需輸入密碼解鎖。'}
          </div>
        </div>
        <div class="chips-row no-print">
          ${ui.unlocked
            ? `<button type="button" class="btn btn-sm" id="btn-cb-lock">🔒 鎖定唯讀</button>
               <button type="button" class="btn btn-sm btn-navy" id="btn-cb-sync-sheet">☁️ 同步寫入後台試算表</button>`
            : `<button type="button" class="btn btn-sm btn-primary" id="btn-cb-unlock">🔓 輸入密碼解鎖更新</button>`}
          <button type="button" class="btn btn-sm btn-success" id="btn-cb-export">📊 匯出 Cable List + 樓層進度 (.xlsx)</button>
        </div>
      </div>
    </div>

    <div class="filter-toolbar" style="margin-bottom:10px;">
      <div class="filter-row" style="flex-wrap:wrap;gap:6px;">
        <select id="cb-sys" class="select" style="max-width:140px;">
          <option value="ALL">系統：全部 (${items.length})</option>
          ${CABLE_SYSTEMS.map((s) => `<option value="${escapeHtml(s)}" ${ui.sysFilter === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
        </select>
        <select id="cb-src-fl" class="select" style="max-width:145px;">
          <option value="ALL">一次側樓層：全部</option>
          ${srcFloors.map((f) => `<option value="${escapeHtml(f)}" ${ui.srcFlFilter === f ? 'selected' : ''}>一次：${escapeHtml(f)}</option>`).join('')}
        </select>
        <select id="cb-dst-fl" class="select" style="max-width:145px;">
          <option value="ALL">二次側樓層：全部</option>
          ${dstFloors.map((f) => `<option value="${escapeHtml(f)}" ${ui.dstFlFilter === f ? 'selected' : ''}>二次：${escapeHtml(f)}</option>`).join('')}
        </select>
        <select id="cb-status" class="select" style="max-width:145px;">
          <option value="ALL">目前狀態：全部</option>
          ${CABLE_STATUS_OPTIONS.map((st) => `<option value="${escapeHtml(st)}" ${ui.statusFilter === st ? 'selected' : ''}>${escapeHtml(st)}</option>`).join('')}
        </select>
        <input id="cb-search" type="search" class="input" style="min-width:210px;flex:1;" placeholder="🔍 搜尋圖號、一次/二次盤名、線徑、管徑..." value="${escapeHtml(ui.search)}" />
        ${(ui.sysFilter !== 'ALL' || ui.srcFlFilter !== 'ALL' || ui.dstFlFilter !== 'ALL' || ui.statusFilter !== 'ALL' || ui.search)
          ? `<button type="button" class="btn btn-sm" id="btn-cb-reset">↺ 重設</button>` : ''}
      </div>
    </div>

    <div class="card">
      <div class="card-header" style="padding:8px 12px;">
        <h3 class="card-title" style="font-size:0.9rem;">📋 電力迴路施工追蹤明細（符合 ${filtered.length} / ${items.length} 筆）</h3>
        <span style="font-size:0.74rem;color:var(--text-muted);">勾選階段後將自動推進「目前狀態」並同步至首頁各樓層進度表</span>
      </div>
      <div class="desktop-only">
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead>
              <tr>
                <th>系統</th>
                <th>圖號</th>
                <th>一次 (盤名/設備)</th>
                <th>二次 (盤名/設備)</th>
                <th>一次側樓層</th>
                <th>二次側樓層</th>
                <th>動力線徑</th>
                <th>電管管徑 φ</th>
                ${CABLE_STAGES.map((st) => `<th style="text-align:center;">${escapeHtml(st)}</th>`).join('')}
                <th style="min-width:108px;">目前狀態</th>
              </tr>
            </thead>
            <tbody>
              ${shown.length ? shown.map((it) => `
                <tr>
                  <td><span class="pill pill-blue">${escapeHtml(it.sys)}</span></td>
                  <td class="mono" style="font-size:0.78rem;">${escapeHtml(it.dwg)}</td>
                  <td style="font-weight:700;font-size:0.82rem;">${escapeHtml(it.src)}</td>
                  <td style="font-weight:700;font-size:0.82rem;color:var(--brand-navy);">${escapeHtml(it.dst)}</td>
                  <td class="mono" style="font-size:0.78rem;">${escapeHtml(it.srcFl)}</td>
                  <td class="mono" style="font-size:0.78rem;"><strong>${escapeHtml(it.dstFl)}</strong></td>
                  <td class="mono" style="font-size:0.76rem;">${escapeHtml(it.wire)}</td>
                  <td class="mono" style="font-size:0.76rem;">${escapeHtml(it.conduit)}</td>
                  ${CABLE_STAGES.map((st, idx) => `
                    <td style="text-align:center;">
                      <input type="checkbox" data-cb-chk="${escapeHtml(it.id)}:${idx}" ${it.p[idx] ? 'checked' : ''} ${ui.unlocked ? '' : 'disabled'} style="width:16px;height:16px;cursor:${ui.unlocked ? 'pointer' : 'not-allowed'};" title="${escapeHtml(st)}" />
                    </td>
                  `).join('')}
                  <td>
                    ${ui.unlocked
                      ? `<select class="select" data-cb-st="${escapeHtml(it.id)}" style="padding:2px 6px;min-height:26px;font-size:0.75rem;">
                          ${CABLE_STATUS_OPTIONS.map((opt) => `<option value="${escapeHtml(opt)}" ${it.st === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                        </select>`
                      : `<span class="pill ${statusPillClass(it.st)}" style="font-size:0.72rem;">${escapeHtml(it.st)}</span>`}
                  </td>
                </tr>
              `).join('') : `<tr><td colspan="14" style="text-align:center;padding:24px;color:var(--text-muted);">查無符合篩選條件之迴路</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
        <div class="m-card-list">
          ${shown.length ? shown.map((it) => `
            <article class="m-card m-accent-navy">
              <div class="m-card-head">
                <div class="chips-row">
                  <span class="pill pill-blue">${escapeHtml(it.sys)}</span>
                  <span class="mono" style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(it.dwg)}</span>
                </div>
                <span class="pill ${statusPillClass(it.st)}">${escapeHtml(it.st)}</span>
              </div>
              <div class="m-card-title">${escapeHtml(it.src)} → ${escapeHtml(it.dst)}</div>
              <div class="m-card-meta">
                樓層：<strong class="mono">${escapeHtml(it.srcFl)} → ${escapeHtml(it.dstFl)}</strong><br/>
                線徑：<span class="mono">${escapeHtml(it.wire || '-')}</span> ｜ 管徑：<span class="mono">${escapeHtml(it.conduit || '-')}</span>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;padding:6px 8px;background:#f8fafc;border-radius:8px;border:1px solid var(--border);">
                ${CABLE_STAGES.map((st, idx) => `
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:0.76rem;font-weight:700;">
                    <input type="checkbox" data-cb-chk="${escapeHtml(it.id)}:${idx}" ${it.p[idx] ? 'checked' : ''} ${ui.unlocked ? '' : 'disabled'} />
                    ${escapeHtml(st)}
                  </label>
                `).join('')}
              </div>
            </article>
          `).join('') : `<div class="m-card" style="text-align:center;color:var(--text-muted);padding:18px;">查無符合條件之迴路</div>`}
        </div>
      </div>

      ${filtered.length > ui.limit ? `
        <div style="padding:12px;text-align:center;border-top:1px solid var(--border);">
          <button type="button" class="btn btn-navy" id="btn-cb-more">載入更多迴路（目前顯示 ${shown.length} / ${filtered.length}）</button>
        </div>
      ` : ''}
    </div>
  `;

  document.getElementById('btn-cb-unlock')?.addEventListener('click', () => {
    openCableUnlockModal(() => onRerender?.());
  });
  document.getElementById('btn-cb-lock')?.addEventListener('click', () => {
    ui.unlocked = false;
    toast('已鎖定為唯讀瀏覽模式', 'info');
    onRerender?.();
  });

  document.getElementById('cb-sys')?.addEventListener('change', (e) => { ui.sysFilter = e.target.value; ui.limit = 80; onRerender?.(); });
  document.getElementById('cb-src-fl')?.addEventListener('change', (e) => { ui.srcFlFilter = e.target.value; ui.limit = 80; onRerender?.(); });
  document.getElementById('cb-dst-fl')?.addEventListener('change', (e) => { ui.dstFlFilter = e.target.value; ui.limit = 80; onRerender?.(); });
  document.getElementById('cb-status')?.addEventListener('change', (e) => { ui.statusFilter = e.target.value; ui.limit = 80; onRerender?.(); });
  document.getElementById('cb-search')?.addEventListener('input', (e) => { ui.search = e.target.value; ui.limit = 80; onRerender?.(); });
  document.getElementById('btn-cb-reset')?.addEventListener('click', () => {
    ui.sysFilter = 'ALL'; ui.srcFlFilter = 'ALL'; ui.dstFlFilter = 'ALL'; ui.statusFilter = 'ALL'; ui.search = ''; ui.limit = 80;
    onRerender?.();
  });
  document.getElementById('btn-cb-more')?.addEventListener('click', () => { ui.limit += 120; onRerender?.(); });

  hostEl.querySelectorAll('[data-cb-chk]').forEach((chk) => {
    chk.addEventListener('change', async () => {
      if (!ui.unlocked) return;
      const [id, idxStr] = chk.dataset.cbChk.split(':');
      const idx = Number(idxStr);
      const curItem = items.find((x) => x.id === id);
      if (!curItem) return;
      const nextP = [...curItem.p];
      nextP[idx] = chk.checked ? 1 : 0;
      const nextSt = deriveCableStatus(nextP);
      const ts = nowTimestamp();
      const who = getState().settings?.userName || '工程部';

      saveState((prev) => ({
        ...prev,
        cableProgress: {
          ...(prev.cableProgress || {}),
          [id]: { p: nextP, st: nextSt, updatedAt: ts, updatedBy: who }
        }
      }), 'cable-check');

      onRerender?.();
      await postToGas({
        action: 'updateCableStatus',
        cable: { id, ...curItem, p: nextP, st: nextSt, updatedAt: ts, updatedBy: who }
      });
    });
  });

  hostEl.querySelectorAll('[data-cb-st]').forEach((sel) => {
    sel.addEventListener('change', async () => {
      if (!ui.unlocked) return;
      const id = sel.dataset.cbSt;
      const curItem = items.find((x) => x.id === id);
      if (!curItem) return;
      const nextSt = sel.value;
      const ts = nowTimestamp();
      const who = getState().settings?.userName || '工程部';
      saveState((prev) => ({
        ...prev,
        cableProgress: {
          ...(prev.cableProgress || {}),
          [id]: { p: curItem.p, st: nextSt, updatedAt: ts, updatedBy: who }
        }
      }), 'cable-status');
      onRerender?.();
      await postToGas({
        action: 'updateCableStatus',
        cable: { id, ...curItem, st: nextSt, updatedAt: ts, updatedBy: who }
      });
    });
  });

  document.getElementById('btn-cb-sync-sheet')?.addEventListener('click', async () => {
    toast('正在將 Cable List 與各樓層進度表同步寫入後台試算表...', 'info', 3000);
    const res = await postToGas({
      action: 'syncCableAll',
      cableProgress: getState().cableProgress || {},
      summaryMatrix: matrix
    }, { queueOnFailure: false });
    if (res.ok) {
      toast('✅ 已成功同步寫入後台試算表（電力-Cable list / 電力-各樓層進度表）', 'success', 3800);
    } else {
      toast('試算表 Apps Script 尚未更新支援 Cable List，您可先點右側「匯出 (.xlsx)」直接貼入試算表。', 'warning', 4500);
    }
  });

  document.getElementById('btn-cb-export')?.addEventListener('click', () => {
    const cableRows = [
      ['ID', '系統', '圖號', '一次', '二次', '一次側樓層', '二次側樓層', '動力線徑', '電管管徑φ', '配管', '拉線', '高阻測試', '結線', '送電', '目前狀態'],
      ...items.map((it) => [
        it.id, it.sys, it.dwg, it.src, it.dst, it.srcFl, it.dstFl, it.wire, it.conduit,
        it.p[0] ? 'V' : '', it.p[1] ? 'V' : '', it.p[2] ? 'V' : '', it.p[3] ? 'V' : '', it.p[4] ? 'V' : '', it.st
      ])
    ];
    const floorRows = [
      ['樓層', ...matrix.systems.map((s) => `${s} (%)`), '全樓層合計 (%)'],
      ...matrix.rows.map((r) => [
        r.floor,
        ...matrix.systems.map((s) => (r.cells[s] ? `${r.cells[s].pct.toFixed(1)}%` : '—')),
        `${r.totalPct.toFixed(1)}%`
      ]),
      ['樓層合計', ...matrix.systems.map((s) => `${matrix.sysTotals[s].pct.toFixed(1)}%`), `${matrix.overallPct.toFixed(1)}%`]
    ];
    exportWorkbook([
      { name: '電力-Cable list', rows: cableRows },
      { name: '電力-各樓層進度表', rows: floorRows }
    ], `YKE_台北富邦_電力Cable_List與樓層進度_${todayIso()}.xlsx`);
    toast('已匯出「電力-Cable list」與「電力-各樓層進度表」Excel', 'success');
  });
}
