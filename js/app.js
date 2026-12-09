import { NAV_ROUTES, PROJECT, getStatusLight } from './config.js';
import { getState, saveState, subscribeState, exportBackupJson, importBackupJson } from './storage.js';
import { extractApiUrlFromLocation, syncFromCloud, flushOfflineQueue, verifyEditorPassword, isSyncing } from './api.js';
import { escapeHtml, toast, openModal, closeModal, downloadBlob } from './utils.js';

import { renderHome } from './pages/home.js';
import { renderBoard } from './pages/board.js';
import { renderDiary } from './pages/diary.js';
import { renderSelfCheck } from './pages/self-check.js';
import { renderInspect } from './pages/inspect.js';
import { renderDefects } from './pages/defects.js';
import { renderPlans } from './pages/plans.js';
import { renderCalc } from './pages/calc.js';
import { renderReports } from './pages/reports.js';
import { renderSettings } from './pages/settings.js';

const ROUTE_HANDLERS = {
  '/': renderHome,
  '/board': renderBoard,
  '/diary': renderDiary,
  '/self-check': renderSelfCheck,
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
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  return {
    '/board': redCount > 0 ? `🔴 ${redCount}` : '',
    '/diary': state.diaries.length ? `${state.diaries.length}` : '',
    '/self-check': state.selfChecks.length ? `${state.selfChecks.length}` : '',
    '/defects': openNcr > 0 ? `${openNcr}` : ''
  };
}

function renderSidebar(activePath, state) {
  const sidebar = document.getElementById('app-sidebar');
  if (!sidebar) return;
  const badges = getLiveBadges(state);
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

  const apiConnected = Boolean(state.settings.gasApiUrl);
  sidebar.innerHTML = `
    <a href="#/" class="sidebar-brand">
      <img src="./assets/icon-192.svg" alt="Y2225701" />
      <div>
        <div class="sidebar-brand-title">富邦機電工具箱</div>
        <div class="sidebar-brand-sub">${PROJECT.code}・RF–B5F</div>
      </div>
    </a>
    <nav class="sidebar-nav">${sections.join('')}</nav>
    <div class="sidebar-footer">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;">
        <span>${apiConnected ? '🟢 雲端試算表已連動' : '🟡 本機離線模式'}</span>
        <span class="mono">${PROJECT.version}</span>
      </div>
      <div style="opacity:0.85;">${state.settings.lastSyncAt ? `同步：${escapeHtml(state.settings.lastSyncAt)}` : '點擊「同步設定」串接試算表'}</div>
    </div>
  `;
}

function renderTopbar(activePath, state) {
  const header = document.getElementById('app-header');
  if (!header) return;
  const meta = NAV_ROUTES.find((r) => r.path === activePath) || NAV_ROUTES[0];
  const online = navigator.onLine;
  const hasApi = Boolean(state.settings.gasApiUrl);
  const unlocked = state.settings.isAdminUnlocked;

  header.innerHTML = `
    <div class="topbar-left">
      <a href="#/" class="mobile-brand-link" aria-label="回首頁">
        <img src="./assets/icon-192.svg" alt="首頁" />
      </a>
      <div class="page-title-block">
        <h1 class="page-title">${meta.icon} ${escapeHtml(meta.label)}</h1>
        <div class="page-subtitle hide-mobile">${escapeHtml(PROJECT.name)} (${PROJECT.code})</div>
      </div>
    </div>
    <div class="topbar-actions">
      <span class="pill ${online ? (hasApi ? 'pill-green' : 'pill-blue') : 'pill-amber'} hide-mobile">
        ${!online ? '📡 離線可作業' : (hasApi ? '☁️ 雲端連動' : '💾 本機高速模式')}
      </span>
      <button type="button" class="btn btn-sm" id="btn-top-sync" title="與 Google 試算表同步">
        ${isSyncing() ? '⏳ 同步中' : '↻ 同步'}
      </button>
      <button type="button" class="btn btn-sm ${unlocked ? 'btn-success' : ''}" id="btn-top-auth" title="解鎖編輯密碼">
        ${unlocked ? '🔓 已解鎖' : '🔑 解鎖'}
      </button>
      <button type="button" class="btn btn-sm hide-mobile" id="btn-top-backup" title="匯出或還原備份">
        💾 備份
      </button>
    </div>
  `;

  document.getElementById('btn-top-sync')?.addEventListener('click', handleManualSync);
  document.getElementById('btn-top-auth')?.addEventListener('click', openUnlockModal);
  document.getElementById('btn-top-backup')?.addEventListener('click', openQuickBackupModal);
}

function renderBottomNav(activePath) {
  const nav = document.getElementById('app-bottom-nav');
  if (!nav) return;
  const items = [
    { path: '/', icon: '🏠', label: '工具箱' },
    { path: '/board', icon: '📊', label: '現況看板' },
    { path: '/self-check', icon: '✅', label: '檢查查驗' },
    { path: '/defects', icon: '⚠️', label: '缺失NCR' },
    { path: '/reports', icon: '📧', label: '報表寄送' }
  ];
  nav.innerHTML = items.map((it) => {
    const isActive = activePath === it.path || (it.path === '/self-check' && activePath === '/inspect');
    return `
      <a href="#${it.path}" class="bottom-nav-item ${isActive ? 'active' : ''}">
        <span class="bottom-nav-icon">${it.icon}</span>
        <span>${it.label}</span>
      </a>
    `;
  }).join('');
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
      ${!navigator.onLine ? '📡 <strong>目前無網路連線（地下室／無訊號區）</strong>：您的紀錄已安全暫存於本機。' : ''}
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
  if (!state.settings.gasApiUrl) {
    toast('尚未設定 Google Apps Script 網址，前往設定頁即可 1 分鐘串接！', 'info');
    navigate('/settings');
    return;
  }
  toast('正在與 Google 試算表雙向同步...', 'info', 1800);
  if (state.offlineQueue?.length) {
    await flushOfflineQueue();
  }
  const res = await syncFromCloud({ nocache: true });
  if (res.ok) {
    toast(`同步完成 (${res.syncedAt})`, 'success');
  } else {
    toast(`同步失敗：${res.error || res.reason}`, 'error');
  }
}

export function openUnlockModal() {
  const state = getState();
  openModal({
    title: '🔑 編輯與管理者密碼解鎖',
    maxWidth: '440px',
    bodyHtml: `
      <p style="margin-top:0;font-size:0.88rem;color:var(--text-secondary);">
        輸入 Google 試算表「設定」工作表中的編輯密碼，即可解鎖工地看板寫入與排程編輯權限；若僅瀏覽報表與本機工具可略過。
      </p>
      <div class="field" style="margin-bottom:12px;">
        <label for="unlock-username">填寫人員姓名（將記錄於異動者欄位）</label>
        <input id="unlock-username" class="input" value="${escapeHtml(state.settings.userName || '')}" placeholder="例：張瑋哲 / 現場工程師" />
      </div>
      <div class="field">
        <label for="unlock-password">編輯上傳密碼</label>
        <input id="unlock-password" type="password" class="input" placeholder="請輸入試算表設定密碼" />
      </div>
    `,
    footerHtml: `
      ${state.settings.isAdminUnlocked ? `<button type="button" class="btn btn-ghost" id="btn-relock">🔒 重新鎖定</button>` : ''}
      <button type="button" class="btn" id="btn-unlock-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-unlock-submit">驗證並解鎖</button>
    `,
    onMount: () => {
      document.getElementById('btn-unlock-cancel')?.addEventListener('click', closeModal);
      document.getElementById('btn-relock')?.addEventListener('click', () => {
        saveState((s) => ({
          ...s,
          settings: { ...s.settings, unlockedPassword: '', isAdminUnlocked: false }
        }), 'auth');
        closeModal();
        toast('已恢復唯讀鎖定狀態', 'info');
      });
      document.getElementById('btn-unlock-submit')?.addEventListener('click', async () => {
        const userName = document.getElementById('unlock-username').value.trim() || '現場人員';
        const pwd = document.getElementById('unlock-password').value.trim();
        saveState((s) => ({ ...s, settings: { ...s.settings, userName } }), 'user');
        const res = await verifyEditorPassword(pwd);
        if (res.ok && res.valid) {
          closeModal();
          toast(res.localOnly ? '已於本機解鎖編輯權限' : '密碼驗證通過，已解鎖雲端編輯！', 'success');
        } else {
          toast(res.error || '密碼不正確，請確認試算表「設定」分頁', 'error');
        }
      });
    }
  });
}

export function openQuickBackupModal() {
  openModal({
    title: '💾 完整資料備份與換機還原',
    maxWidth: '500px',
    bodyHtml: `
      <p style="margin-top:0;font-size:0.88rem;color:var(--text-secondary);">
        本機資料皆可匯出為單一 JSON 備份檔，換手機或清空瀏覽器後一鍵還原；若已連動 Google 試算表，也會自動保存於雲端。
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
        downloadBlob(blob, `Fubon_MEP_Backup_${new Date().toISOString().slice(0, 10)}.json`);
        toast('已下載完整備份檔', 'success');
      });
      document.getElementById('input-q-import')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const text = await file.text();
          importBackupJson(text);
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
  // 1. Auto-detect ?api=... shared link parameter
  const capturedApi = extractApiUrlFromLocation();
  if (capturedApi) {
    toast('已自動套用團隊共用 Google 試算表連線！', 'success');
  }

  // 2. Render immediately from local cache/seed (<50ms)
  renderActiveRoute(true);

  // 3. Re-render active chrome/view on state changes
  subscribeState((state, reason) => {
    renderSidebar(currentRoutePath, state);
    renderTopbar(currentRoutePath, state);
    renderSyncBanner(state);
    if (reason === 'cloud-sync' || reason === 'reset' || reason === 'import' || reason === 'auth') {
      const main = document.getElementById('app-main');
      if (main) ROUTE_HANDLERS[currentRoutePath]?.(main, state);
    }
  });

  // 4. Hash routing
  window.addEventListener('hashchange', () => renderActiveRoute(true));

  // 5. Network transitions
  window.addEventListener('online', async () => {
    renderSyncBanner(getState());
    const res = await flushOfflineQueue();
    if (res.flushed > 0) {
      toast(`網路已恢復，自動補傳 ${res.flushed} 筆離線資料！`, 'success');
      syncFromCloud({ nocache: true });
    }
  });
  window.addEventListener('offline', () => renderSyncBanner(getState()));

  // 6. Background cloud sync if configured
  if (getState().settings.gasApiUrl) {
    syncFromCloud();
  }

  // 7. Register PWA Service Worker
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

document.addEventListener('DOMContentLoaded', bootstrap);
