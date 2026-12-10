import { NAV_ROUTES, PROJECT, getStatusLight } from './config.js';
import { getTemplateMeta } from './templates.js';
import { getState, saveState, subscribeState, exportBackupJson, importBackupJson } from './storage.js';
import { syncFromCloud, flushOfflineQueue, verifyEditorPassword, isSyncing, getCloudApiStatus } from './api.js';
import { escapeHtml, toast, openModal, closeModal, downloadBlob } from './utils.js';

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
import { renderBlockers } from './pages/blockers.js';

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
  '/self-check': renderSelfCheck,
  '/qa': renderQa,
  '/inspect': renderInspect,
  '/defects': renderDefects,
  '/plans': renderPlans,
  '/calc': renderCalc,
  '/reports': renderReports,
  '/settings': renderSettings
};

let currentRoutePath = '/';

export function parseHashRoute() {
  let raw = window.location.hash || '#/';
  if (raw.startsWith('#')) raw = raw.slice(1);
  const pathPart = raw.split('?')[0] || '/';
  const normalized = pathPart.startsWith('/') ? pathPart : '/' + pathPart;
  return ROUTE_HANDLERS[normalized] ? normalized : '/';
}

export function navigate(path) {
  window.location.hash = '#' + path;
}

function getLiveBadges(state) {
  const redCount = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'red').length;
  const activeTodos = state.todos.filter((t) => t.status !== '已結案').length;
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  const urgentBlk = (state.blockers || []).filter((b) => b.severity === '高').length;
  const pendingSub = (state.submittals || []).filter((s) => s.statusCategory !== '已完成').length;
  return {
    '/blockers': urgentBlk > 0 ? `🔥 ${urgentBlk}` : '',
    '/board': redCount > 0 ? `🔴 ${redCount}` : '',
    '/tracker': activeTodos > 0 ? `${activeTodos}` : '',
    '/calendar': (state.calendarEvents || []).length ? `${state.calendarEvents.length}` : '',
    '/docs': state.docsCatalog.length ? `${state.docsCatalog.length}` : '',
    '/submittals': pendingSub > 0 ? `${pendingSub}` : '',
    '/qa': (state.qaItems || []).length ? `${state.qaItems.length}` : '',
    '/defects': openNcr > 0 ? `${openNcr}` : '',
    '/settings': state.settings.isAdminUnlocked ? '🔓' : '🔒'
  };
}

function renderSidebar(activePath, state) {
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
    : (cloudStatus === 'offline' ? '📡 本機離線快取中' : '🟢 固定綁定原試算表 API');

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
  const meta = NAV_ROUTES.find((r) => r.path === activePath) || NAV_ROUTES[0];
  const tplMeta = getTemplateMeta(state.settings.activeTemplate);
  const online = navigator.onLine;
  const cloudStatus = getCloudApiStatus();
  const unlocked = state.settings.isAdminUnlocked;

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

function renderSyncBanner(state) {
  const banner = document.getElementById('sync-banner');
  if (!banner) return;
  const qLen = state.offlineQueue?.length || 0;
  if (qLen === 0 && navigator.onLine) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  banner.innerHTML = `
    <div>
      ${!navigator.onLine ? '📡 <strong>目前無網路連線</strong>：您的紀錄與照片已安全暫存於本機。' : ''}
      ${qLen > 0 ? `⏳ 尚有 <strong>${qLen} 筆</strong>離線變更待同步至 Google 試算表。` : ''}
    </div>
    ${qLen > 0 && navigator.onLine ? `<button type="button" class="btn btn-sm btn-navy" id="btn-flush-queue">☁️ 立即補傳</button>` : ''}
  `;
  document.getElementById('btn-flush-queue')?.addEventListener('click', async () => {
    const res = await flushOfflineQueue();
    toast(`已補傳 ${res.flushed} 筆，剩餘 ${res.remaining} 筆`, res.remaining === 0 ? 'success' : 'warn');
  });
}

async function handleManualSync() {
  const state = getState();
  toast('正在與官方 Google 試算表同步...', 'info', 1800);
  if (state.offlineQueue?.length) {
    await flushOfflineQueue();
  }
  const res = await syncFromCloud({ nocache: true });
  if (res.ok) {
    toast(`同步完成 (${res.syncedAt})`, 'success');
  } else if (res.reason === 'pending_upgrade') {
    toast('已啟用內建 12/09 最新實料快照；管理者於 Apps Script 原地更新新版 Code.gs 後即可雙向即時同步。', 'info', 4200);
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
    if (reason === 'cloud-sync' || reason === 'reset' || reason === 'import' || reason === 'auth' || reason === 'template-switch') {
      const main = document.getElementById('app-main');
      if (main) ROUTE_HANDLERS[currentRoutePath]?.(main, state);
    }
  });

  window.addEventListener('hashchange', () => renderActiveRoute(true));

  window.addEventListener('online', async () => {
    renderSyncBanner(getState());
    const res = await flushOfflineQueue();
    if (res.flushed > 0) {
      toast(`網路已恢復，自動補傳 ${res.flushed} 筆離線資料！`, 'success');
      syncFromCloud({ nocache: true });
    }
  });
  window.addEventListener('offline', () => renderSyncBanner(getState()));

  syncFromCloud();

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
