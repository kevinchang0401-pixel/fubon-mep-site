import { NAV_ROUTES, PROJECT, getStatusLight, isPublicBoardOnly } from './config.js';
import { getTemplateMeta } from './templates.js';
import { getState, saveState, subscribeState, exportBackupJson, importBackupJson, canEditFeature } from './storage.js';
import { syncFromCloud, flushOfflineQueue, verifyEditorPassword, isSyncing, getCloudApiStatus, probeCloudApi, removeOfflineQueueItem, clearOfflineQueue } from './api.js';
import { escapeHtml, toast, openModal, closeModal, downloadBlob, copyText } from './utils.js';

import { renderHome } from './pages/home.js';
import { renderAssistant } from './pages/assistant.js';
import { renderBoard } from './pages/board.js';
import { renderTracker } from './pages/tracker.js';
import { renderDocs } from './pages/docs.js';
import { renderSpecs } from './pages/specs.js';
import { renderDiary } from './pages/diary.js';
import { renderSelfCheck } from './pages/self-check.js';
import { renderInspect } from './pages/inspect.js';
import { renderDefects } from './pages/defects.js';
import { renderPlans } from './pages/plans.js';
import { renderCalc } from './pages/calc.js';
import { renderReports } from './pages/reports.js';
import { renderSettings } from './pages/settings.js';
import { renderCalendar } from './pages/calendar.js';
import { renderQa } from './pages/qa.js';
import { renderSubmittals } from './pages/submittals.js';
import { renderBlockers, isBlockerClosed } from './pages/blockers.js';
import { renderBilling } from './pages/billing.js';
import { renderVendorBilling } from './pages/vendor-billing.js';
import { renderCommandHub } from './pages/command-hub.js';
import { computeBillingSummary } from './billing-engine.js';

const ROUTE_HANDLERS = {
  '/': renderHome,
  '/assistant': renderAssistant,
  '/blockers': renderBlockers,
  '/board': renderBoard,
  '/tracker': renderTracker,
  '/calendar': renderCalendar,
  '/docs': renderDocs,
  '/specs': renderSpecs,
  '/submittals': renderSubmittals,
  '/diary': renderDiary,
  '/billing': renderBilling,
  '/vendor-billing': renderVendorBilling,
  '/self-check': renderSelfCheck,
  '/qa': renderQa,
  '/inspect': renderInspect,
  '/defects': renderDefects,
  '/plans': renderPlans,
  '/calc': renderCalc,
  '/command-hub': renderCommandHub,
  '/reports': renderReports,
  '/settings': renderSettings
};

const ROUTE_PERM_MAP = {
  '/tracker': 'todosEdit',
  '/diary': 'diaryEdit',
  '/blockers': 'blockersEdit',
  '/docs': 'docsEdit',
  '/specs': 'specsEdit',
  '/submittals': 'submittalsEdit',
  '/self-check': 'qaFieldEdit',
  '/qa': 'qaCenterEdit',
  '/inspect': 'inspectEdit',
  '/defects': 'defectsEdit',
  '/plans': 'plansEdit',
  '/reports': 'reportsEdit'
};

function applyRoutePermissionGuard(main, routePath, state) {
  const permKey = ROUTE_PERM_MAP[routePath];
  if (!main || !permKey || canEditFeature(state, permKey)) return;

  if (!main.querySelector('.perm-readonly-banner')) {
    const banner = document.createElement('div');
    banner.className = 'perm-readonly-banner';
    banner.style.cssText = 'margin-bottom:12px;padding:9px 14px;border-radius:10px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:0.84rem;font-weight:700;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;';
    banner.innerHTML = '<span>🔒 此模組目前由管理者設定為「僅管理者可編輯」（唯讀檢視中）</span>';
    main.prepend(banner);
  }

  const isFilterControl = (el) => Boolean(
    el.closest('.filter-toolbar') ||
    el.closest('.tabs-bar') ||
    /^(flt-|photo-flt-|mtx-|cal-flt|doc-|spec-|search|filter)/i.test(el.id || '') ||
    el.dataset?.filter !== undefined ||
    el.dataset?.dlFilter !== undefined ||
    (canEditFeature(state, 'diaryEdit') && (
      el.dataset?.dlChk !== undefined ||
      el.dataset?.dlQty !== undefined ||
      el.dataset?.dlDate !== undefined ||
      el.dataset?.dlPlanDate !== undefined ||
      el.dataset?.dlStatus !== undefined ||
      el.dataset?.dlFlChk !== undefined
    ))
  );

  main.querySelectorAll('input, select, textarea').forEach((el) => {
    if (isFilterControl(el)) return;
    el.disabled = true;
    el.readOnly = true;
  });

  main.querySelectorAll('button, label.btn').forEach((btn) => {
    if (isFilterControl(btn)) return;
    const txt = (btn.textContent || '').trim();
    const isMutate = btn.type === 'submit' || /(儲存|新增|建立|刪除|移除|結案|銷案|寄出|上傳|拍照|編輯|標記|簽名|清除|覆寫|復原|送出|存檔|更新)/.test(txt);
    if (isMutate) {
      btn.disabled = true;
      btn.style.opacity = '0.45';
      btn.style.pointerEvents = 'none';
      btn.title = '僅管理者可編輯';
    }
  });
}

let currentRoutePath = '/';

export function parseHashRoute() {
  if (isPublicBoardOnly()) {
    if (window.location.hash !== '#/board') {
      try {
        window.history.replaceState(null, '', '#/board');
      } catch (_) {
        window.location.hash = '#/board';
      }
    }
    return '/board';
  }
  let raw = window.location.hash || '#/';
  if (raw.startsWith('#')) raw = raw.slice(1);
  const pathPart = raw.split('?')[0] || '/';
  const normalized = pathPart.startsWith('/') ? pathPart : '/' + pathPart;
  return ROUTE_HANDLERS[normalized] ? normalized : '/';
}

export function navigate(path) {
  if (isPublicBoardOnly()) {
    window.location.hash = '#/board';
    return;
  }
  window.location.hash = '#' + path;
}

function getLiveBadges(state) {
  const redCount = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'red').length;
  const activeTodos = state.todos.filter((t) => t.status !== '已結案').length;
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  const urgentBlk = (state.blockers || []).filter((b) => !isBlockerClosed(b) && b.severity === '高').length;
  const pendingSub = (state.submittals || []).filter((s) => s.statusCategory !== '已完成').length;
  const billingPct = state.billing ? computeBillingSummary(state.billing).prevPct : 0;
  return {
    '/blockers': urgentBlk > 0 ? `🔥 ${urgentBlk}` : '',
    '/board': redCount > 0 ? `🔴 ${redCount}` : '',
    '/tracker': activeTodos > 0 ? `${activeTodos}` : '',
    '/calendar': (state.calendarEvents || []).length ? `${state.calendarEvents.length}` : '',
    '/billing': billingPct > 0 ? `${billingPct.toFixed(1)}%` : '',
    '/docs': state.docsCatalog.length ? `${state.docsCatalog.length}` : '',
    '/submittals': pendingSub > 0 ? `${pendingSub}` : '',
    '/qa': (state.qaItems || []).length ? `${state.qaItems.length}` : '',
    '/defects': openNcr > 0 ? `${openNcr}` : '',
    '/settings': state.settings.isAdminUnlocked ? '🔓' : '🔒'
  };
}

function renderSidebar(activePath, state) {
  if (isPublicBoardOnly()) return;
  const sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;
  const badges = getLiveBadges(state);
  const tplMeta = getTemplateMeta(state.settings.activeTemplate);
  const sections = [];
  let lastSec = '';
  NAV_ROUTES.forEach((item) => {
    if (item.section !== lastSec) {
      lastSec = item.section;
      sections.push(`<div class="sidebar-section-label">${escapeHtml(item.section)}</div>`);
    }
    const badge = badges[item.path] ? `<span class="nav-item-badge">${escapeHtml(badges[item.path])}</span>` : '';
    sections.push(`
      <a href="#${item.path}" class="nav-item ${activePath === item.path ? 'active' : ''}">
        <span class="nav-item-icon">${item.icon}</span>
        <span>${escapeHtml(item.label)}</span>
        ${badge}
      </a>
    `);
  });

  const cloudStatus = getCloudApiStatus();
  const statusLabel = cloudStatus === 'connected'
    ? '🟢 雲端雙向已連線'
    : (cloudStatus === 'offline'
      ? '📡 本機離線快取中'
      : (cloudStatus === 'pending_upgrade' ? '🟠 待更新 Apps Script（僅暫存本機）' : '🔄 檢測雲端連線中...'));

  sidebar.innerHTML = `
    <div class="sidebar-brand">
      <a href="#/" style="display:flex;align-items:center;gap:12px;color:#fff;text-decoration:none;flex:1;min-width:0;">
        <img src="./assets/yke-logo.png?v=4.1.2" alt="洋基工程 YKE" />
        <div>
          <div class="sidebar-brand-title">${PROJECT.brandName}</div>
          <div class="sidebar-brand-sub">洋基工程 × YKE ARK</div>
        </div>
      </a>
      <button type="button" class="btn btn-sm btn-ghost tablet-drawer-btn" id="btn-sidebar-close" aria-label="關閉選單" style="color:#f8fafc;border-color:rgba(255,255,255,0.2);min-width:34px;min-height:34px;padding:0;">✕</button>
    </div>
    <nav class="sidebar-nav">${sections.join('')}</nav>
    <div class="sidebar-footer">
      <div style="font-weight:700;color:#6ee7b7;margin-bottom:3px;">${tplMeta.icon} ${escapeHtml(tplMeta.name)}</div>
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:2px;">
        <span>${statusLabel}</span>
        <span class="mono">${PROJECT.version}</span>
      </div>
      <div style="opacity:0.78;">${state.settings.lastSyncAt ? `同步：${escapeHtml(state.settings.lastSyncAt)}` : '已匯入 171 張現場照片'}</div>
    </div>
  `;

  document.getElementById('btn-sidebar-close')?.addEventListener('click', () => {
    document.body.classList.remove('drawer-open');
  });
  sidebar.querySelectorAll('.nav-item').forEach((link) => {
    link.addEventListener('click', () => {
      document.body.classList.remove('drawer-open');
    });
  });
}

function renderTopbar(activePath, state) {
  const header = document.getElementById('app-header');
  if (!header) return;
  const publicMode = isPublicBoardOnly();
  const meta = NAV_ROUTES.find((r) => r.path === activePath) || NAV_ROUTES[0];
  const tplMeta = getTemplateMeta(state.settings.activeTemplate);
  const online = navigator.onLine;
  const cloudStatus = getCloudApiStatus();
  const unlocked = state.settings.isAdminUnlocked;

  if (publicMode) {
    header.innerHTML = `
      <div class="topbar-left">
        <a href="#/board" class="mobile-brand-link" style="display:inline-flex;" aria-label="工地現況看板">
          <img src="./assets/yke-logo.png?v=4.1.2" alt="洋基工程 YKE" />
        </a>
        <div class="page-title-block">
          <h1 class="page-title">📊 工地現況看板</h1>
          <div class="page-subtitle hide-mobile">${escapeHtml(PROJECT.companyName)} ・ ${escapeHtml(PROJECT.name)} (${PROJECT.code})</div>
        </div>
      </div>
      <div class="topbar-actions">
        <span class="pill pill-green" style="font-size:0.78rem;">📊 外部看板協作</span>
        <button type="button" class="btn btn-sm" id="btn-top-sync" title="與官方 Google 試算表同步">
          ${isSyncing() ? '⏳' : (!online ? '📡' : '↻')} <span class="full-label">${isSyncing() ? '同步中' : (!online ? '離線' : '同步資料')}</span><span class="compact-label">${isSyncing() ? '同步中' : (!online ? '離線' : '同步')}</span>
        </button>
      </div>
    `;
    document.getElementById('btn-top-sync')?.addEventListener('click', handleManualSync);
    return;
  }

  header.innerHTML = `
    <div class="topbar-left">
      <button type="button" class="btn btn-sm sidebar-toggle-btn desktop-collapse-btn" id="btn-sidebar-collapse" aria-label="收合或展開側邊選單" title="收合／展開側邊選單">☰</button>
      <button type="button" class="btn btn-sm sidebar-toggle-btn tablet-drawer-btn" id="btn-tablet-drawer" aria-label="開啟全模組選單" title="開啟全模組選單">☰</button>
      <a href="#/" class="mobile-brand-link" aria-label="回首頁">
        <img src="./assets/yke-logo.png?v=4.1.2" alt="洋基工程 YKE" />
      </a>
      <div class="page-title-block">
        <h1 class="page-title">${meta.icon} ${escapeHtml(meta.label)}</h1>
        <div class="page-subtitle hide-mobile">${escapeHtml(PROJECT.companyName)} ・ ${escapeHtml(PROJECT.name)} (${PROJECT.code})</div>
      </div>
    </div>
    <div class="topbar-actions">
      <span class="template-badge hide-mobile" title="目前 EPC 模板">${tplMeta.icon} ${escapeHtml(tplMeta.name)}</span>
      <a href="#/assistant" class="btn btn-sm btn-primary hide-tablet-down">🤖 問助理</a>
      <button type="button" class="btn btn-sm" id="btn-top-sync" title="與官方 Google 試算表同步">
        ${isSyncing() ? '⏳' : (!online ? '📡' : '↻')} <span class="full-label">${isSyncing() ? '同步中' : (!online ? '離線' : (cloudStatus === 'connected' ? '已連線' : '同步試算表'))}</span><span class="compact-label">${isSyncing() ? '同步中' : (!online ? '離線' : '同步')}</span>
      </button>
      <button type="button" class="btn btn-sm ${unlocked ? 'btn-success' : ''}" id="btn-top-auth" title="管理者驗證解鎖">
        ${unlocked ? '🔓 <span class="full-label">管理者</span>' : '🔑 <span class="full-label">解鎖</span>'}
      </button>
      ${unlocked ? `<button type="button" class="btn btn-sm hide-tablet-down" id="btn-top-backup" title="匯出或還原備份">💾 備份</button>` : ''}
    </div>
  `;

  document.getElementById('btn-sidebar-collapse')?.addEventListener('click', () => {
    document.body.classList.toggle('sidebar-collapsed');
  });
  document.getElementById('btn-tablet-drawer')?.addEventListener('click', () => {
    document.body.classList.toggle('drawer-open');
  });
  document.getElementById('btn-top-sync')?.addEventListener('click', handleManualSync);
  document.getElementById('btn-top-auth')?.addEventListener('click', openUnlockModal);
  document.getElementById('btn-top-backup')?.addEventListener('click', openQuickBackupModal);
}

function renderBottomNav(activePath) {
  if (isPublicBoardOnly()) return;
  const nav = document.getElementById('app-bottom-nav');
  if (!nav) return;
  const items = [
    { path: '/', icon: '🏠', label: '首頁' },
    { path: '/assistant', icon: '🤖', label: '問助理' },
    { path: '/board', icon: '📊', label: '看板' },
    { path: '/tracker', icon: '📌', label: '待辦' }
  ];
  const isMoreActive = !items.some((i) => i.path === activePath);

  nav.innerHTML = `
    ${items.map((it) => `
      <a href="#${it.path}" class="bottom-nav-item ${activePath === it.path ? 'active' : ''}">
        <span class="bottom-nav-icon">${it.icon}</span>
        <span>${it.label}</span>
      </a>
    `).join('')}
    <button type="button" id="btn-mobile-more" class="bottom-nav-item ${isMoreActive ? 'active' : ''}">
      <span class="bottom-nav-icon">☰</span>
      <span>更多功能</span>
    </button>
  `;

  document.getElementById('btn-mobile-more')?.addEventListener('click', () => {
    const groups = [];
    const seenSec = new Map();
    NAV_ROUTES.forEach((r) => {
      if (!seenSec.has(r.section)) {
        const g = { section: r.section, items: [] };
        seenSec.set(r.section, g);
        groups.push(g);
      }
      seenSec.get(r.section).items.push(r);
    });

    openModal({
      title: '🧭 YKE 工程助理 — 全模組快速選單',
      maxWidth: '500px',
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:12px;">
          ${groups.map((g) => `
            <div>
              <div style="font-size:0.74rem;font-weight:800;color:var(--brand-ark-dark);letter-spacing:0.04em;margin-bottom:6px;">${escapeHtml(g.section)}</div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                ${g.items.map((r) => `
                  <a href="#${r.path}" class="btn ${activePath === r.path ? 'btn-navy' : ''}" style="justify-content:flex-start;min-height:44px;font-size:0.84rem;border-radius:10px;" data-more-link>
                    <span>${r.icon}</span><span>${escapeHtml(r.short)}</span>
                  </a>
                `).join('')}
              </div>
            </div>
          `).join('')}
        </div>
      `,
      onMount: () => {
        document.querySelectorAll('[data-more-link]').forEach((a) => {
          a.addEventListener('click', () => closeModal());
        });
      }
    });
  });
}

export function openSyncGuideModal() {
  const state = getState();
  const isAdmin = Boolean(state.settings.isAdminUnlocked);
  const qLen = state.offlineQueue?.length || 0;
  const cloudStatus = getCloudApiStatus();

  openModal({
    title: '🛠️ 開通 Google 試算表即時雙向同步（30 秒一次性設定）',
    maxWidth: '600px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;font-size:0.86rem;line-height:1.6;">
        <div style="padding:10px 12px;border-radius:8px;background:${cloudStatus === 'connected' ? '#ecfdf5' : '#fffbeb'};border:1px solid ${cloudStatus === 'connected' ? '#a7f3d0' : '#fde68a'};">
          <strong>目前連線狀態：</strong>
          ${cloudStatus === 'connected'
            ? '<span style="color:#065f46;font-weight:700;">🟢 雲端 JSON API 已開通並完成雙向連動！</span>'
            : '<span style="color:#92400e;font-weight:700;">🟠 試算表原 /exec 網址目前仍回傳舊版網頁 HTML，尚未更新新版 Code.gs API。</span>'}
          ${qLen > 0 ? `<div style="margin-top:4px;color:var(--text-secondary);">目前本機共有 <strong>${qLen} 筆</strong>待補傳變更，更新 Apps Script 後點擊下方補傳即可一次全數寫入 Google 試算表。</div>` : ''}
        </div>
        <ol style="margin:0;padding-left:1.25rem;display:flex;flex-direction:column;gap:6px;color:var(--text-primary);">
          <li>開啟官方試算表 <strong>「台北富邦_工地現況看板」</strong>，點上方選單 <strong>擴充功能 → Apps Script</strong>。</li>
          <li>全選清空右側舊版 <span class="mono">Code.gs</span>，貼上最新 <strong>v4.4 Code.gs</strong> 後按儲存（Ctrl+S / Cmd+S）。</li>
          <li>點右上角 <strong>部署 → 管理部署作業 → 點擊原部署右側「✏️ 編輯（鉛筆）」→ 版本選「建立新版本」→ 點「部署」</strong>（網址維持完全不變！）。</li>
        </ol>
        ${isAdmin ? `
          <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:4px;">
            <button type="button" class="btn btn-primary" id="btn-sg-copy-code">📋 一鍵複製最新版 Code.gs (v4.4)</button>
            <a href="${escapeHtml(PROJECT.sheetUrl)}" target="_blank" rel="noopener" class="btn">📑 開啟官方試算表 ↗</a>
          </div>
        ` : `
          <div style="padding:10px 12px;border-radius:8px;background:var(--bg-muted);border:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <span style="font-size:0.82rem;color:var(--text-secondary);">🔒 複製新版 Code.gs 與開啟後台試算表僅限管理者操作，請先驗證管理者密碼。</span>
            <button type="button" class="btn btn-sm btn-navy" id="btn-sg-unlock">🔑 管理者解鎖</button>
          </div>
        `}
        <div id="sg-probe-result" style="font-size:0.8rem;color:var(--text-muted);"></div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="btn-sg-close">關閉</button>
      <button type="button" class="btn btn-navy" id="btn-sg-test">☁️ 立即重新檢測並補傳</button>
    `,
    onMount: () => {
      document.getElementById('btn-sg-close')?.addEventListener('click', closeModal);
      document.getElementById('btn-sg-unlock')?.addEventListener('click', () => {
        closeModal();
        openUnlockModal();
      });
      document.getElementById('btn-sg-copy-code')?.addEventListener('click', async () => {
        try {
          const { GAS_CODE_SOURCE } = await import('./gas-source.js');
          const ok = await copyText(GAS_CODE_SOURCE);
          toast(ok ? '已複製最新版 v4.4 Code.gs 完整程式碼！請至 Apps Script 貼上並「建立新版本」部署。' : '複製失敗', ok ? 'success' : 'error', 4800);
        } catch (err) {
          toast('載入 Code.gs 失敗：' + (err.message || err), 'error');
        }
      });
      document.getElementById('btn-sg-test')?.addEventListener('click', async () => {
        const resEl = document.getElementById('sg-probe-result');
        if (resEl) resEl.textContent = '⏳ 正在檢測原 /exec API 連線狀態...';
        const p = await probeCloudApi();
        renderSidebar(currentRoutePath, getState());
        renderTopbar(currentRoutePath, getState());
        renderSyncBanner(getState());
        if (!p.ok) {
          if (resEl) resEl.innerHTML = '<span style="color:#b45309;font-weight:700;">⚠️ 目前 /exec 仍回傳舊版網頁 HTML，請確認 Apps Script 已點選「建立新版本」並按下「部署」。</span>';
          toast('Apps Script 尚未切換至新版本', 'warn', 3600);
          return;
        }
        const curQ = getState().offlineQueue?.length || 0;
        if (curQ > 0) {
          const f = await flushOfflineQueue();
          toast(`🎉 連線成功！已自動補傳 ${f.flushed} 筆變更至 Google 試算表`, f.remaining === 0 ? 'success' : 'warn', 4200);
        } else {
          await syncFromCloud({ nocache: true });
          toast(`🎉 已連線新版雲端 API（${p.service || 'v4.4'}）`, 'success', 3600);
        }
        closeModal();
      });
    }
  });
}

function describeQueueItem(item) {
  const p = item?.payload || {};
  const act = String(p.action || '').trim();
  if (act === 'updateTodoStatus') {
    const td = p.todo || {};
    return {
      kind: '待辦狀態更新',
      title: `${td.owner || '主辦'}｜${td.title || td.id || '待辦項目'}`,
      detail: `目標狀態：${td.status || '—'}${td.latestUpdate ? ` · ${String(td.latestUpdate).slice(0, 48)}` : ''}`
    };
  }
  if (act === 'updateBoardCell') {
    return { kind: '現況看板更新', title: `${p['樓層'] || ''} ${p['區域'] || ''}`, detail: p['目前現況'] || p['備註'] || '' };
  }
  if (act === 'updateBasementCell') {
    return { kind: '地下室看板更新', title: `${p['樓層'] || ''} ${p['區域'] || ''}`, detail: p['目前現況'] || p['備註'] || '' };
  }
  if (act === 'saveRecord') {
    return { kind: `儲存 ${p.sheetName || p.sheet || '紀錄'}`, title: p.record?.title || p.record?.id || p.record?.date || '工地紀錄', detail: p.record?.status || '' };
  }
  if (act === 'deleteSelfCheck') {
    return { kind: '刪除自主檢查', title: p.id || '檢查表', detail: p.createdBy || '' };
  }
  return { kind: act || '離線操作', title: item?.qid || '暫存項目', detail: '' };
}

export function openPendingQueueModal() {
  const renderList = () => {
    const curState = getState();
    const q = curState.offlineQueue || [];
    const isAdmin = Boolean(curState.settings.isAdminUnlocked);
    const hasAdminErr = q.some((it) => String(it.lastError || '').includes('管理者'));
    openModal({
      title: `📋 待同步試算表明細（共 ${q.length} 筆）`,
      maxWidth: '640px',
      bodyHtml: `
        <div style="display:flex;flex-direction:column;gap:10px;font-size:0.85rem;">
          <div style="padding:10px 12px;border-radius:8px;background:#f8fafc;border:1px solid var(--border);color:var(--text-secondary);line-height:1.55;">
            這裡列出尚未成功寫入 Google 試算表的本機變更與失敗原因。若為舊版已移出清單的歷史待辦或需管理者權限的項目，您可先解鎖管理者、或直接移除單筆／清空無效暫存。
          </div>
          ${q.length ? q.map((item) => {
            const info = describeQueueItem(item);
            return `
              <div style="border:1px solid var(--border);border-radius:10px;padding:10px 12px;background:#fff;display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
                <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <span class="pill pill-blue">${escapeHtml(info.kind)}</span>
                    <span class="mono" style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(item.queuedAt || '')}</span>
                  </div>
                  <div style="font-weight:700;color:var(--brand-navy);">${escapeHtml(info.title)}</div>
                  ${info.detail ? `<div style="font-size:0.8rem;color:var(--text-secondary);">${escapeHtml(info.detail)}</div>` : ''}
                  ${item.lastError ? `<div style="font-size:0.78rem;color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:4px 8px;border-radius:6px;">⚠️ 失敗原因：${escapeHtml(item.lastError)}</div>` : ''}
                </div>
                <button type="button" class="btn btn-sm btn-ghost" data-rm-qid="${escapeHtml(item.qid)}" title="移除此筆暫存">🗑️ 移除</button>
              </div>
            `;
          }).join('') : '<div style="text-align:center;padding:24px;color:var(--text-muted);">✅ 目前已無任何待補傳暫存！</div>'}
        </div>
      `,
      footerHtml: `
        <button type="button" class="btn" id="btn-pq-close">關閉</button>
        ${q.length ? `<button type="button" class="btn btn-danger" id="btn-pq-clear">🗑️ 清空失效暫存</button>` : ''}
        ${(!isAdmin && hasAdminErr) ? `<button type="button" class="btn btn-navy" id="btn-pq-unlock">🔑 管理者解鎖</button>` : ''}
        ${q.length ? `<button type="button" class="btn btn-primary" id="btn-pq-retry">☁️ 重新補傳全部</button>` : ''}
      `,
      onMount: () => {
        document.getElementById('btn-pq-close')?.addEventListener('click', closeModal);
        document.getElementById('btn-pq-unlock')?.addEventListener('click', () => { closeModal(); openUnlockModal(); });
        document.querySelectorAll('[data-rm-qid]').forEach((btn) => {
          btn.addEventListener('click', () => {
            removeOfflineQueueItem(btn.dataset.rmQid);
            toast('已從待補傳明細移除該筆項目', 'info', 2400);
            if (getState().offlineQueue?.length) renderList();
            else closeModal();
          });
        });
        document.getElementById('btn-pq-clear')?.addEventListener('click', () => {
          clearOfflineQueue();
          toast('已清空本機待補傳暫存（不影響試算表已寫入資料）', 'info', 3000);
          closeModal();
        });
        document.getElementById('btn-pq-retry')?.addEventListener('click', async () => {
          const r = await flushOfflineQueue();
          if (r.remaining === 0) {
            toast(`🎉 已全數補傳 ${r.flushed} 筆至 Google 試算表！`, 'success', 3600);
            closeModal();
          } else {
            toast(`已補傳 ${r.flushed} 筆，仍有 ${r.remaining} 筆失敗（請見下方紅色原因）`, 'warn', 4200);
            renderList();
          }
        });
      }
    });
  };
  renderList();
}

function renderSyncBanner(state) {
  const banner = document.getElementById('sync-banner');
  if (!banner) return;
  if (isPublicBoardOnly()) {
    if (navigator.onLine) {
      banner.classList.add('hidden');
      return;
    }
    banner.classList.remove('hidden');
    banner.innerHTML = `<div>📡 <strong>目前無網路連線</strong>：目前顯示本機快取之看板資料。</div>`;
    return;
  }
  const qLen = state.offlineQueue?.length || 0;
  const cloudStatus = getCloudApiStatus();
  if (qLen === 0 && navigator.onLine) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div>
      ${!navigator.onLine ? '📡 <strong>目前無網路連線</strong>：您的紀錄與照片已安全暫存於本機。' : ''}
      ${qLen > 0
        ? (cloudStatus === 'pending_upgrade'
          ? `⏳ 尚有 <strong>${qLen} 筆</strong>待辦／工地變更暫存本機（試算表 Apps Script 尚未更新新版 Code.gs，暫無法寫回雲端）。`
          : (cloudStatus === 'connected'
            ? `⚠️ 尚有 <strong>${qLen} 筆</strong>本機變更尚未寫入 Google 試算表（可能項目已由新版彙報結案移出或需檢視失敗原因）。`
            : `⏳ 尚有 <strong>${qLen} 筆</strong>離線變更待同步至 Google 試算表。`))
        : ''}
    </div>
    ${qLen > 0 && navigator.onLine ? `
      <div class="chips-row">
        <button type="button" class="btn btn-sm btn-navy" id="btn-flush-queue">☁️ ${cloudStatus === 'connected' ? '立即重試補傳' : '測試連線並補傳'}</button>
        <button type="button" class="btn btn-sm" id="btn-open-pending-queue">📋 查看這 ${qLen} 筆明細</button>
        ${cloudStatus === 'pending_upgrade' ? `<button type="button" class="btn btn-sm btn-primary" id="btn-open-sync-guide">🛠️ 30 秒開通同步</button>` : ''}
      </div>
    ` : ''}
  `;
  document.getElementById('btn-open-pending-queue')?.addEventListener('click', openPendingQueueModal);
  document.getElementById('btn-open-sync-guide')?.addEventListener('click', openSyncGuideModal);
  document.getElementById('btn-flush-queue')?.addEventListener('click', async () => {
    const res = await flushOfflineQueue();
    if (res.pendingUpgrade) {
      toast(`Apps Script 尚未更新新版 Code.gs，${res.remaining} 筆已安全保留於本機`, 'warn', 4200);
      openSyncGuideModal();
    } else if (res.offline) {
      toast('目前無網路連線，待連線後自動補傳', 'warn');
    } else if (res.remaining > 0) {
      toast(`已補傳 ${res.flushed} 筆，尚餘 ${res.remaining} 筆失敗（開啟明細查看原因）`, 'warn', 4200);
      openPendingQueueModal();
    } else {
      toast(`✅ 已補傳 ${res.flushed} 筆，全部同步完成！`, 'success');
    }
  });
}

async function handleManualSync() {
  if (isPublicBoardOnly()) {
    toast('正在同步最新看板資料...', 'info', 1800);
    const cur = getState();
    if (cur.offlineQueue?.length) {
      const fRes = await flushOfflineQueue();
      if (fRes.flushed > 0) toast(`已同步補傳 ${fRes.flushed} 筆看板更新`, 'success', 2600);
    }
    const res = await syncFromCloud({ nocache: true });
    renderTopbar(currentRoutePath, getState());
    renderSyncBanner(getState());
    if (res.ok) {
      toast(`同步完成 (${res.syncedAt})`, 'success');
    } else if (res.reason === 'pending_upgrade') {
      toast('目前已顯示最新看板快照資料', 'info', 2600);
    } else {
      toast(`同步失敗：${res.error || res.reason}`, 'error');
    }
    return;
  }
  const state = getState();
  toast('正在與官方 Google 試算表同步...', 'info', 1800);
  if (state.offlineQueue?.length) {
    const fRes = await flushOfflineQueue();
    if (fRes.flushed > 0) {
      toast(`已同步補傳 ${fRes.flushed} 筆變更至試算表`, 'success', 2600);
    }
  }
  const res = await syncFromCloud({ nocache: true });
  renderSidebar(currentRoutePath, getState());
  renderTopbar(currentRoutePath, getState());
  renderSyncBanner(getState());
  if (res.ok) {
    toast(`同步完成 (${res.syncedAt})`, 'success');
  } else if (res.reason === 'pending_upgrade') {
    if (getState().offlineQueue?.length) {
      toast(`已啟用內建 12/15 最新實料快照；因試算表 Apps Script 尚未更新，${getState().offlineQueue.length} 筆待辦暫存本機。`, 'warn', 4800);
      openSyncGuideModal();
    } else {
      toast('已啟用內建 12/15 最新實料快照；管理者於 Apps Script 原地更新新版 Code.gs 後即可雙向即時同步。', 'info', 4200);
    }
  } else {
    toast(`同步失敗：${res.error || res.reason}`, 'error');
  }
}

export function openUnlockModal() {
  const state = getState();
  openModal({
    title: '🔑 管理者分級權限解鎖',
    maxWidth: '450px',
    bodyHtml: `
      <p style="margin-top:0;font-size:0.86rem;color:var(--text-secondary);">
        一般現場人員無須管理者解鎖，即可傳照片、填出工人數、日報表、自主檢查與更新待辦。輸入試算表 <strong>「設定!B2」管理者密碼</strong> 可額外解鎖：<strong>主系統設置、EPC 模板切換、備份還原、圖面／設備規格、核定時程與管理者校正警示</strong>。
      </p>
      <div class="field" style="margin-bottom:12px;">
        <label for="unlock-username">人員姓名（記錄於後台歷史快照）</label>
        <input id="unlock-username" class="input" value="${escapeHtml(state.settings.userName || '')}" placeholder="例：張瑋哲" />
      </div>
      <div class="field">
        <label for="unlock-password">管理者密碼</label>
        <input id="unlock-password" type="password" class="input" placeholder="請輸入管理者密碼" />
      </div>
    `,
    footerHtml: `
      ${state.settings.isAdminUnlocked ? `<button type="button" class="btn btn-ghost" id="btn-relock">🔒 恢復現場人員模式</button>` : ''}
      <button type="button" class="btn" id="btn-unlock-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-unlock-submit">驗證並解鎖管理者</button>
    `,
    onMount: () => {
      document.getElementById('btn-unlock-cancel')?.addEventListener('click', closeModal);
      document.getElementById('btn-relock')?.addEventListener('click', () => {
        saveState((s) => ({
          ...s,
          settings: { ...s.settings, unlockedPassword: '', isAdminUnlocked: false }
        }), 'auth');
        closeModal();
        toast('已切換回一般現場人員唯讀保護模式', 'info');
      });
      const doUnlock = async () => {
        const userName = document.getElementById('unlock-username').value.trim() || '管理者';
        const pwd = document.getElementById('unlock-password').value.trim();
        const res = await verifyEditorPassword(pwd);
        if (res.ok && res.valid) {
          saveState((s) => ({ ...s, settings: { ...s.settings, userName } }), 'auth');
          closeModal();
          toast(res.localOnly ? '已解鎖管理者權限（本機模式）' : '管理者密碼驗證通過，已開放主系統設置與後台編輯！', 'success');
        } else {
          toast(res.error || '密碼不正確，請確認試算表「設定!B2」', 'error');
        }
      };
      document.getElementById('btn-unlock-submit')?.addEventListener('click', doUnlock);
      document.getElementById('unlock-password')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          doUnlock();
        }
      });
    }
  });
}

export function openQuickBackupModal() {
  if (!getState().settings.isAdminUnlocked) {
    toast('系統備份與還原僅限管理者操作，請先驗證密碼', 'warn');
    openUnlockModal();
    return;
  }
  openModal({
    title: '💾 完整資料備份與換機還原',
    maxWidth: '500px',
    bodyHtml: `
      <p style="margin-top:0;font-size:0.86rem;color:var(--text-secondary);">
        本機資料皆可匯出為單一 JSON 備份檔，換手機或清除瀏覽器後一鍵還原；若已連動 Google 試算表，也會自動保留防篡改歷史快照。
      </p>
      <div class="field" style="margin-bottom:14px;">
        <label for="quick-backup-policy">匯出照片策略</label>
        <select id="quick-backup-policy" class="select">
          <option value="all">全部照片一起匯出（完整備份）</option>
          <option value="recent_30d">僅匯出最近 30 天照片</option>
          <option value="none">不匯出本機照片（僅文字紀錄，檔案最小）</option>
        </select>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="btn-q-export">⬇ 下載備份檔 (.json)</button>
        <label class="btn" style="cursor:pointer;">
          ⬆ 選擇備份檔還原
          <input type="file" id="input-q-import" accept=".json,application/json" class="hidden" />
        </label>
      </div>
    `,
    footerHtml: `<button type="button" class="btn" id="btn-q-close">關閉</button>`,
    onMount: () => {
      document.getElementById('btn-q-close')?.addEventListener('click', closeModal);
      document.getElementById('btn-q-export')?.addEventListener('click', () => {
        const policy = document.getElementById('quick-backup-policy').value;
        const json = exportBackupJson(policy);
        const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        downloadBlob(blob, `YKE_EPC_Backup_${new Date().toISOString().slice(0, 10)}.json`);
        toast('已下載完整備份檔', 'success');
      });
      document.getElementById('input-q-import')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          importBackupJson(await file.text());
          closeModal();
          toast('備份資料還原成功！', 'success');
        } catch (err) {
          toast('還原失敗：' + err.message, 'error');
        }
      });
    }
  });
}

function renderActiveRoute(forceResetScroll = false) {
  closeModal();
  document.body.classList.remove('drawer-open');
  currentRoutePath = parseHashRoute();
  const state = getState();
  renderSidebar(currentRoutePath, state);
  renderTopbar(currentRoutePath, state);
  renderBottomNav(currentRoutePath);
  renderSyncBanner(state);

  const main = document.getElementById('app-main');
  if (!main) return;
  const handler = ROUTE_HANDLERS[currentRoutePath] || renderHome;
  try {
    handler(main, state);
    applyRoutePermissionGuard(main, currentRoutePath, state);
  } catch (err) {
    console.error('Route render error:', err);
    main.innerHTML = `<div class="card"><div class="card-body"><h3>畫面載入發生錯誤</h3><p>${escapeHtml(err.message)}</p></div></div>`;
  }
  if (forceResetScroll) window.scrollTo({ top: 0, behavior: 'instant' });
}

function bootstrap() {
  renderActiveRoute(true);

  document.getElementById('sidebar-backdrop')?.addEventListener('click', () => {
    document.body.classList.remove('drawer-open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.body.classList.remove('drawer-open');
    }
  });

  const getViewportBucket = () => {
    const w = window.innerWidth;
    if (w <= 640) return 'phone';
    if (w <= 1023) return 'tablet-portrait';
    if (w <= 1120) return 'tablet-compact';
    return 'wide';
  };
  let lastBucket = getViewportBucket();
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 1024) {
      document.body.classList.remove('drawer-open');
    }
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const nextBucket = getViewportBucket();
      if (nextBucket !== lastBucket) {
        lastBucket = nextBucket;
        if (currentRoutePath === '/board') {
          const main = document.getElementById('app-main');
          if (main) renderBoard(main, getState());
        }
      }
    }, 180);
  });

  subscribeState((state, reason) => {
    renderSidebar(currentRoutePath, state);
    renderTopbar(currentRoutePath, state);
    renderSyncBanner(state);
    if (reason === 'cloud-sync' || reason === 'queue-flush' || reason === 'reset' || reason === 'import' || reason === 'auth' || reason === 'template-switch' || reason === 'permissions-update') {
      const main = document.getElementById('app-main');
      if (main) {
        ROUTE_HANDLERS[currentRoutePath]?.(main, state);
        applyRoutePermissionGuard(main, currentRoutePath, state);
      }
    }
  });

  window.addEventListener('hashchange', () => renderActiveRoute(true));

  window.addEventListener('online', async () => {
    renderSyncBanner(getState());
    if (isPublicBoardOnly()) {
      syncFromCloud({ nocache: true });
      return;
    }
    const res = await flushOfflineQueue();
    if (res.flushed > 0) {
      toast(`網路已恢復，自動補傳 ${res.flushed} 筆離線資料！`, 'success');
      syncFromCloud({ nocache: true });
    }
  });
  window.addEventListener('offline', () => renderSyncBanner(getState()));

  syncFromCloud().then(async (res) => {
    const curState = getState();
    renderSidebar(currentRoutePath, curState);
    renderTopbar(currentRoutePath, curState);
    renderSyncBanner(curState);
    if (isPublicBoardOnly()) return;
    if (res?.reason === 'pending_upgrade') {
      const main = document.getElementById('app-main');
      if (main && currentRoutePath === '/tracker') ROUTE_HANDLERS[currentRoutePath]?.(main, curState);
    }
    if (res?.ok && curState.offlineQueue?.length) {
      const f = await flushOfflineQueue();
      if (f.flushed > 0) {
        toast(`已自動補傳先前暫存的 ${f.flushed} 筆變更至 Google 試算表！`, 'success', 4200);
      }
    }
  });

  let lastAutoSyncMs = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - lastAutoSyncMs > 5 * 60 * 1000) {
      lastAutoSyncMs = Date.now();
      syncFromCloud();
    }
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController && !window.__ykeSwReloaded) {
        window.__ykeSwReloaded = true;
        window.location.reload();
      }
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update?.().catch(() => {})).catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
