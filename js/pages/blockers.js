import { getSystemMeta } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, todayIso, exportWorkbook, toast, openModal, closeModal, nowTimestamp } from '../utils.js';

const ui = {
  tab: 'urgent_3w', // urgent_3w | floor_14d | vendor_issue | material_overdue | ALL
  sevFilter: 'ALL',
  statusFilter: 'OPEN', // OPEN | CLOSED | ALL
  search: '',
  selectedIds: new Set()
};

const BLOCKER_STATUS_OPTIONS = [
  '待處理',
  '處理中',
  '待叫料',
  '已叫料待進場',
  '待業主確認',
  '已銷案'
];

export function isBlockerClosed(b) {
  const st = String(b?.status || '').trim();
  return st === '已銷案' || st === '已解決';
}

function splitOutsideParens(txt, { splitCommas = false, splitSlash = false } = {}) {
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
}

function extractSubChecklistItems(item) {
  const raw = String(item?.detail || '').replace(/\r/g, '').trim();
  if (!raw) return [];
  if (item.groupType === 'material_overdue') {
    return splitOutsideParens(raw);
  }
  const lines = raw.split('\n').map((l) => l.trim()).filter((l) => l && !/^【.*】$/.test(l));
  return splitOutsideParens(lines.join('\n'), { splitCommas: item.groupType !== 'floor_14d' });
}

function renderBlockerDetailHtml(item) {
  const raw = String(item.detail || '').replace(/\r/g, '').trim();
  if (!raw) return '<div class="blk-box">尚無詳細說明</div>';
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
}

async function persistBlockerUpdates(updatedRecords) {
  if (!updatedRecords.length) return { ok: 0, queued: 0 };
  let ok = 0;
  let queued = 0;
  for (const rec of updatedRecords) {
    const res = await postToGas({
      action: 'saveRecord',
      sheetName: '阻礙與時程提醒',
      record: {
        id: rec.id,
        groupType: rec.groupType || '',
        severity: rec.severity || '中',
        floor: rec.floor || '',
        system: rec.system || '',
        owner: rec.owner || '',
        vendor: rec.vendor || '',
        title: rec.title || '',
        status: rec.status || '待處理',
        dateWindow: rec.dateWindow || '',
        detail: rec.detail || '',
        latestUpdate: rec.latestUpdate || '',
        closedAt: rec.closedAt || '',
        updatedBy: rec.updatedBy || ''
      }
    });
    if (res.queued) queued += 1;
    else ok += 1;
  }
  return { ok, queued };
}

function applyBlockerChanges(ids, patchFn, container) {
  const actor = getState().settings?.userName || '現場更新';
  const nowStr = nowTimestamp();
  const idSet = new Set(ids);
  const changed = [];

  saveState((prev) => ({
    ...prev,
    blockers: (prev.blockers || []).map((b) => {
      if (!idSet.has(b.id)) return b;
      const patched = patchFn(b, { actor, nowStr });
      const closed = isBlockerClosed(patched);
      const next = {
        ...b,
        ...patched,
        closedAt: closed ? (patched.closedAt || b.closedAt || nowStr) : '',
        updatedBy: patched.updatedBy || actor,
        syncState: 'pending'
      };
      changed.push(next);
      return next;
    })
  }), 'blocker-update');

  changed.forEach((c) => ui.selectedIds.delete(c.id));
  renderBlockers(container, getState());

  persistBlockerUpdates(changed).then(({ queued }) => {
    if (!queued) {
      saveState((prev) => ({
        ...prev,
        blockers: (prev.blockers || []).map((b) => idSet.has(b.id) ? { ...b, syncState: 'synced' } : b)
      }), 'blocker-synced');
      toast(`✅ 已更新 ${changed.length} 筆阻礙進度並同步試算表`, 'success', 2800);
    } else {
      toast(`⏳ 已更新 ${changed.length} 筆（${queued} 筆暫存待補傳）`, 'warn', 3200);
    }
  });
}

function openBlockerEditModal(items, container) {
  const isBatch = items.length > 1;
  const first = items[0];
  const subItems = !isBatch ? extractSubChecklistItems(first) : [];

  openModal({
    title: isBatch
      ? `📝 批次更新阻礙進度（共選取 ${items.length} 筆）`
      : `📝 更新阻礙進度｜${first.title}`,
    maxWidth: '580px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        ${isBatch ? `
          <div style="font-size:0.82rem;background:#f8fafc;border:1px solid var(--border);border-radius:8px;padding:8px 10px;max-height:110px;overflow-y:auto;">
            ${items.map((it) => `<div>・<strong>[${escapeHtml(it.floor || '全區')}]</strong> ${escapeHtml(it.title)}</div>`).join('')}
          </div>
        ` : `
          <div class="chips-row">
            <span class="pill pill-dark mono">${escapeHtml(first.floor || '全區')}</span>
            <span class="pill pill-blue">${escapeHtml(first.system || '綜合')}</span>
            ${first.owner ? `<span class="pill pill-gray">主辦：${escapeHtml(first.owner)}</span>` : ''}
            ${first.vendor ? `<span class="pill pill-gray">廠商：${escapeHtml(first.vendor)}</span>` : ''}
          </div>
        `}
        <div class="field">
          <label for="blk-m-status">狀態更新</label>
          <select id="blk-m-status" class="select">
            ${BLOCKER_STATUS_OPTIONS.map((st) => `<option value="${st}" ${(isBatch ? st === '已銷案' : first.status === st) ? 'selected' : ''}>${st}</option>`).join('')}
          </select>
        </div>
        ${subItems.length > 1 ? `
          <div class="field">
            <label>☑️ 快速勾選已解決／已到料子項（點選自動帶入下方進度欄）</label>
            <div style="max-height:150px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:8px;display:flex;flex-direction:column;gap:5px;background:#f8fafc;">
              ${subItems.map((si, idx) => `
                <label style="display:flex;align-items:flex-start;gap:6px;font-size:0.82rem;cursor:pointer;">
                  <input type="checkbox" class="blk-sub-chk" value="${escapeHtml(si)}" data-sub-idx="${idx}" />
                  <span>${idx + 1}. ${escapeHtml(si)}</span>
                </label>
              `).join('')}
            </div>
          </div>
        ` : ''}
        <div class="field">
          <label for="blk-m-update">最新處置進度 / 銷案備註</label>
          <textarea id="blk-m-update" class="textarea" rows="3" placeholder="例如：已叫料進場、已協調完成界面或已於現場銷案確認...">${!isBatch ? escapeHtml(first.latestUpdate || '') : ''}</textarea>
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="blk-m-cancel">取消</button>
      <button type="button" class="btn btn-success" id="blk-m-quick-close">✅ 直接標記為已銷案</button>
      <button type="button" class="btn btn-primary" id="blk-m-save">💾 儲存進度更新</button>
    `,
    onMount: () => {
      document.getElementById('blk-m-cancel')?.addEventListener('click', closeModal);
      const updBox = document.getElementById('blk-m-update');
      document.querySelectorAll('.blk-sub-chk').forEach((chk) => {
        chk.addEventListener('change', () => {
          const checkedVals = [...document.querySelectorAll('.blk-sub-chk:checked')].map((x) => x.value);
          if (checkedVals.length && updBox) {
            updBox.value = `已追蹤完成 ${checkedVals.length}/${subItems.length} 項：${checkedVals.join('；')}`;
          }
        });
      });

      const submitWithStatus = (forcedStatus = null) => {
        const nextStatus = forcedStatus || document.getElementById('blk-m-status')?.value || '處理中';
        const nextUpdate = (updBox?.value || '').trim();
        closeModal();
        applyBlockerChanges(
          items.map((x) => x.id),
          (orig, { actor, nowStr }) => ({
            status: nextStatus,
            latestUpdate: nextUpdate || (nextStatus === '已銷案' ? `已由 ${actor} 於 ${nowStr} 銷案結清` : orig.latestUpdate || ''),
            closedAt: (nextStatus === '已銷案' || nextStatus === '已解決') ? nowStr : ''
          }),
          container
        );
      };

      document.getElementById('blk-m-save')?.addEventListener('click', () => submitWithStatus(null));
      document.getElementById('blk-m-quick-close')?.addEventListener('click', () => submitWithStatus('已銷案'));
    }
  });
}

export function renderBlockers(container, state) {
  const all = state.blockers || [];
  const openAll = all.filter((b) => !isBlockerClosed(b));
  const closedAll = all.filter((b) => isBlockerClosed(b));
  const cntUrgent = openAll.filter((b) => b.groupType === 'urgent_3w').length;
  const cntFloor = openAll.filter((b) => b.groupType === 'floor_14d').length;
  const cntVendor = openAll.filter((b) => b.groupType === 'vendor_issue').length;
  const cntMat = openAll.filter((b) => b.groupType === 'material_overdue').length;
  const highCnt = openAll.filter((b) => b.severity === '高').length;

  const filtered = all.filter((b) => {
    const closed = isBlockerClosed(b);
    if (ui.statusFilter === 'OPEN' && closed) return false;
    if (ui.statusFilter === 'CLOSED' && !closed) return false;
    if (ui.tab !== 'ALL' && b.groupType !== ui.tab) return false;
    if (ui.sevFilter !== 'ALL' && b.severity !== ui.sevFilter) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${b.title} ${b.floor} ${b.system} ${b.owner} ${b.vendor} ${b.status} ${b.detail} ${b.latestUpdate || ''}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const tabs = [
    { id: 'urgent_3w', label: `🔥 近三週緊急時程 (${cntUrgent})` },
    { id: 'floor_14d', label: `🏢 各樓層 14 天障礙 (${cntFloor})` },
    { id: 'vendor_issue', label: `🏭 各廠商問題歷程 (${cntVendor})` },
    { id: 'material_overdue', label: `📦 逾時叫料追蹤 (${cntMat})` },
    { id: 'ALL', label: `全部阻礙 (${ui.statusFilter === 'OPEN' ? openAll.length : (ui.statusFilter === 'CLOSED' ? closedAll.length : all.length)})` }
  ];

  const selectedVisible = filtered.filter((b) => ui.selectedIds.has(b.id));

  container.innerHTML = `
    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--status-red);">
        <span class="kpi-label">🚨 未銷案高急迫阻礙</span>
        <span class="kpi-value" style="color:var(--status-red);">${highCnt}</span>
        <span class="kpi-foot">須當日優先排除（已銷案 ${closedAll.length} 筆）</span>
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
        <span class="kpi-foot">可勾選叫料單快速更新到料或銷案</span>
      </div>
    </section>

    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <div class="chips-row scroll-strip">
          <button type="button" class="chip-btn ${ui.statusFilter === 'OPEN' ? 'active' : ''}" data-blk-stflt="OPEN">🔴 未銷案 (${openAll.length})</button>
          <button type="button" class="chip-btn ${ui.statusFilter === 'CLOSED' ? 'active' : ''}" data-blk-stflt="CLOSED">✅ 已銷案 (${closedAll.length})</button>
          <button type="button" class="chip-btn ${ui.statusFilter === 'ALL' ? 'active' : ''}" data-blk-stflt="ALL">全部 (${all.length})</button>
          <span style="width:1px;height:18px;background:var(--border);margin:0 4px;"></span>
          <button type="button" class="chip-btn ${ui.sevFilter === 'ALL' ? 'active' : ''}" data-blk-sev="ALL">全部急迫度</button>
          <button type="button" class="chip-btn ${ui.sevFilter === '高' ? 'active' : ''}" data-blk-sev="高">高急迫 (${highCnt})</button>
          <button type="button" class="chip-btn ${ui.sevFilter === '中' ? 'active' : ''}" data-blk-sev="中">一般追蹤</button>
        </div>
        <div class="chips-row no-print">
          <button type="button" class="btn btn-sm" id="btn-blk-select-all">☑️ ${selectedVisible.length && selectedVisible.length === filtered.length ? '取消全選' : '全選目前顯示'}</button>
          <a href="#/board" class="btn btn-sm">📊 前往現場看板紅燈篩選</a>
          <button type="button" class="btn btn-sm btn-success" id="btn-blk-xlsx">📊 匯出阻礙清冊 Excel</button>
        </div>
      </div>
      <div class="filter-row">
        <input id="blk-search" class="input" style="min-width:240px;flex:1;" placeholder="搜尋樓層（如 10F、15F、BF）、廠商、阻礙原因..." value="${escapeHtml(ui.search)}" />
      </div>
    </div>

    ${ui.selectedIds.size > 0 ? `
      <div id="blk-batch-bar" class="card no-print" style="margin-bottom:12px;border:2px solid var(--brand-ark);background:#ecfdf5;">
        <div class="card-body" style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <strong style="color:var(--brand-navy);">☑️ 已勾選 <span class="mono">${ui.selectedIds.size}</span> 筆阻礙／叫料項目：</strong>
          <div class="chips-row">
            <button type="button" class="btn btn-sm btn-success" id="btn-blk-batch-close">✅ 批次銷案 (${ui.selectedIds.size} 筆)</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-blk-batch-edit">📝 批次更新進度 (${ui.selectedIds.size} 筆)</button>
            <button type="button" class="btn btn-sm btn-ghost" id="btn-blk-clear-sel">取消勾選</button>
          </div>
        </div>
      </div>
    ` : ''}

    <div class="tabs-bar">
      ${tabs.map((t) => `
        <button type="button" class="tab-btn ${ui.tab === t.id ? 'active' : ''}" data-blk-tab="${t.id}">${escapeHtml(t.label)}</button>
      `).join('')}
    </div>

    <div style="display:flex;flex-direction:column;gap:12px;">
      ${filtered.length ? filtered.map((b) => {
        const closed = isBlockerClosed(b);
        const isHigh = !closed && b.severity === '高';
        const isChecked = ui.selectedIds.has(b.id);
        const borderCol = closed ? 'var(--status-green)' : (isHigh ? 'var(--status-red)' : 'var(--status-amber)');
        return `
          <div class="card" data-blk-card="${escapeHtml(b.id)}" style="border-left:4px solid ${borderCol};${isChecked ? 'box-shadow:0 0 0 2px rgba(0,184,148,0.45);' : ''}">
            <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                <div style="display:flex;align-items:flex-start;gap:10px;flex:1;min-width:240px;">
                  <input type="checkbox" class="no-print" data-blk-chk="${escapeHtml(b.id)}" ${isChecked ? 'checked' : ''} aria-label="選取此阻礙" style="width:18px;height:18px;margin-top:3px;cursor:pointer;accent-color:var(--brand-ark-dark);" />
                  <div>
                    <div class="chips-row" style="margin-bottom:4px;">
                      <span class="pill ${closed ? 'pill-green' : (isHigh ? 'pill-red' : 'pill-amber')}">${closed ? '✅ 已銷案' : (isHigh ? '🔴 高急迫' : '🟡 追蹤中')}</span>
                      <span class="pill pill-dark mono">${escapeHtml(b.floor || '全區')}</span>
                      <span class="sys-tag ${getSystemMeta(b.system).tagClass}">${escapeHtml(b.system)}</span>
                      ${b.owner ? `<span class="pill pill-gray">主辦：${escapeHtml(b.owner)}</span>` : ''}
                      ${b.vendor ? `<span class="pill pill-blue">廠商：${escapeHtml(b.vendor)}</span>` : ''}
                    </div>
                    <div style="font-weight:800;font-size:0.96rem;color:var(--brand-navy);${closed ? 'text-decoration:line-through;opacity:0.75;' : ''}">${escapeHtml(b.title)}</div>
                  </div>
                </div>
                <div class="chips-row no-print" style="align-items:center;">
                  <span class="pill ${closed ? 'pill-green' : (isHigh ? 'pill-red' : 'pill-gray')}">${escapeHtml(b.status)}</span>
                  <span class="mono" style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(b.dateWindow || '')}</span>
                  <button type="button" class="btn btn-sm btn-primary" data-blk-edit="${escapeHtml(b.id)}">📝 更新進度</button>
                  <button type="button" class="btn btn-sm ${closed ? '' : 'btn-success'}" data-blk-toggle="${escapeHtml(b.id)}">${closed ? '↺ 重開追蹤' : '✅ 一鍵銷案'}</button>
                </div>
              </div>
              <div class="blk-body">
                ${renderBlockerDetailHtml(b)}
              </div>
              ${(b.latestUpdate || b.closedAt) ? `
                <div style="background:${closed ? '#ecfdf5' : '#eff6ff'};border:1px solid ${closed ? '#a7f3d0' : '#bfdbfe'};border-radius:8px;padding:8px 10px;font-size:0.82rem;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;">
                  <div><strong>${closed ? '✅ 銷案說明' : '🔄 最新更新進度'}：</strong>${escapeHtml(b.latestUpdate || '已銷案結清')}</div>
                  <div class="mono" style="font-size:0.74rem;color:var(--text-muted);">
                    ${b.updatedBy ? `${escapeHtml(b.updatedBy)}` : ''}${b.closedAt ? ` · ${escapeHtml(b.closedAt)}` : ''}
                  </div>
                </div>
              ` : ''}
            </div>
          </div>
        `;
      }).join('') : `<div class="card"><div class="card-body" style="text-align:center;padding:28px;color:var(--text-muted);">查無符合篩選條件之阻礙或時程提醒</div></div>`}
    </div>
  `;

  container.querySelectorAll('[data-blk-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.blkTab; renderBlockers(container, state); }));
  container.querySelectorAll('[data-blk-sev]').forEach((b) => b.addEventListener('click', () => { ui.sevFilter = b.dataset.blkSev; renderBlockers(container, state); }));
  container.querySelectorAll('[data-blk-stflt]').forEach((b) => b.addEventListener('click', () => { ui.statusFilter = b.dataset.blkStflt; renderBlockers(container, state); }));
  document.getElementById('blk-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderBlockers(container, state); });

  container.querySelectorAll('[data-blk-chk]').forEach((chk) => {
    chk.addEventListener('change', () => {
      if (chk.checked) ui.selectedIds.add(chk.dataset.blkChk);
      else ui.selectedIds.delete(chk.dataset.blkChk);
      renderBlockers(container, getState());
    });
  });

  document.getElementById('btn-blk-select-all')?.addEventListener('click', () => {
    const allSel = filtered.length > 0 && filtered.every((b) => ui.selectedIds.has(b.id));
    if (allSel) filtered.forEach((b) => ui.selectedIds.delete(b.id));
    else filtered.forEach((b) => ui.selectedIds.add(b.id));
    renderBlockers(container, getState());
  });

  document.getElementById('btn-blk-clear-sel')?.addEventListener('click', () => {
    ui.selectedIds.clear();
    renderBlockers(container, getState());
  });

  document.getElementById('btn-blk-batch-close')?.addEventListener('click', () => {
    const ids = Array.from(ui.selectedIds);
    if (!ids.length) return;
    applyBlockerChanges(
      ids,
      (orig, { actor, nowStr }) => ({
        status: '已銷案',
        latestUpdate: orig.latestUpdate || `已由 ${actor} 於 ${nowStr} 批次銷案結清`,
        closedAt: nowStr
      }),
      container
    );
  });

  document.getElementById('btn-blk-batch-edit')?.addEventListener('click', () => {
    const picked = (getState().blockers || []).filter((b) => ui.selectedIds.has(b.id));
    if (!picked.length) return;
    openBlockerEditModal(picked, container);
  });

  container.querySelectorAll('[data-blk-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = (getState().blockers || []).find((b) => b.id === btn.dataset.blkEdit);
      if (target) openBlockerEditModal([target], container);
    });
  });

  container.querySelectorAll('[data-blk-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = (getState().blockers || []).find((b) => b.id === btn.dataset.blkToggle);
      if (!target) return;
      const closing = !isBlockerClosed(target);
      applyBlockerChanges(
        [target.id],
        (orig, { actor, nowStr }) => ({
          status: closing ? '已銷案' : '追蹤中',
          latestUpdate: closing
            ? (orig.latestUpdate || `已由 ${actor} 於 ${nowStr} 一鍵銷案`)
            : `已於 ${nowStr} 由 ${actor} 重新開啟追蹤`,
          closedAt: closing ? nowStr : ''
        }),
        container
      );
    });
  });

  document.getElementById('btn-blk-xlsx')?.addEventListener('click', () => {
    const rows = [
      ['分類', '急迫度', '樓層', '系統', '主辦', '廠商', '標題', '狀態', '時程窗口', '詳細說明', '最新處置進度', '銷案時間', '更新者'],
      ...all.map((b) => [b.groupType, b.severity, b.floor, b.system, b.owner, b.vendor, b.title, b.status, b.dateWindow, b.detail, b.latestUpdate || '', b.closedAt || '', b.updatedBy || ''])
    ];
    exportWorkbook([{ name: '阻礙與時程提醒', rows }], `YKE_台北富邦Y2225701_阻礙與時程提醒_${todayIso()}.xlsx`);
  });
}
