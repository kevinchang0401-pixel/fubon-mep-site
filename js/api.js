import { DEFAULT_GAS_API_URL } from './config.js';
import { getState, saveState } from './storage.js';
import { nowTimestamp } from './utils.js';

let syncing = false;
let cloudApiStatus = 'idle'; // 'idle' | 'connected' | 'pending_upgrade' | 'offline'

const ADMIN_FALLBACK_SALT = 'yke-fubon-y2225701-admin-lock-v4';
const ADMIN_FALLBACK_PBKDF2_HEX = '6662d00156626c529b34ff22f6f07175dc5c2b9277998606b6bce33d52e3c64f';

async function verifyOfflineAdminHash(cleanPwd) {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return false;
    const enc = new TextEncoder();
    const keyMat = await subtle.importKey('raw', enc.encode(cleanPwd), 'PBKDF2', false, ['deriveBits']);
    const bits = await subtle.deriveBits(
      { name: 'PBKDF2', salt: enc.encode(ADMIN_FALLBACK_SALT), iterations: 120000, hash: 'SHA-256' },
      keyMat,
      256
    );
    const bytes = new Uint8Array(bits);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    if (hex.length !== ADMIN_FALLBACK_PBKDF2_HEX.length) return false;
    let diff = 0;
    for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ ADMIN_FALLBACK_PBKDF2_HEX.charCodeAt(i);
    return diff === 0;
  } catch (e) {
    return false;
  }
}

export function isSyncing() {
  return syncing;
}

export function getCloudApiStatus() {
  return cloudApiStatus;
}

export function getGasApiUrl() {
  return DEFAULT_GAS_API_URL;
}

function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try { return JSON.parse(str); } catch (e) { return fallback; }
}

function tryParseJsonResponse(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || trimmed.startsWith('<')) return null;
  try { return JSON.parse(trimmed); } catch (e) { return null; }
}

function mergeSheetRecords(localArr, cloudArr, parseFields = []) {
  const map = new Map();
  cloudArr.forEach((row) => {
    const item = { ...row };
    parseFields.forEach(([src, dest, fb]) => {
      item[dest] = safeJsonParse(item[src], fb);
    });
    if (item.id) map.set(item.id, item);
  });
  localArr.forEach((loc) => {
    if (loc.id && loc._localOnly && !map.has(loc.id)) {
      map.set(loc.id, loc);
    }
  });
  return Array.from(map.values());
}

export async function syncFromCloud({ nocache = false } = {}) {
  const apiUrl = getGasApiUrl();
  if (!navigator.onLine) {
    cloudApiStatus = 'offline';
    return { ok: false, reason: 'offline' };
  }

  syncing = true;
  try {
    const sep = apiUrl.includes('?') ? '&' : '?';
    const url = `${apiUrl}${sep}action=getAll${nocache ? '&nocache=1' : ''}&_t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const data = tryParseJsonResponse(text);
    if (!data) {
      cloudApiStatus = 'pending_upgrade';
      return {
        ok: false,
        reason: 'pending_upgrade',
        error: '目前綁定之 Apps Script 尚未原地更新新版 Code.gs，前台已自動使用最新實料快照運作。'
      };
    }
    if (!data.ok) throw new Error(data.error || '雲端回傳格式錯誤');

    cloudApiStatus = 'connected';
    saveState((prev) => {
      const next = { ...prev };
      next.settings = {
        ...prev.settings,
        gasApiUrl: apiUrl,
        requirePassword: Boolean(data.requirePassword),
        activeTemplate: data.activeTemplate || prev.settings.activeTemplate || 'office_mep',
        lastSyncAt: data.syncedAt || nowTimestamp(),
        gmailSyncMeta: data.gmailSyncMeta || prev.settings.gmailSyncMeta || null
      };

      if (Array.isArray(data.boardRows) && data.boardRows.length) {
        next.boardRows = data.boardRows.filter((r) => r['樓層'] && r['區域']);
      }
      if (Array.isArray(data.basementRows) && data.basementRows.length) {
        next.basementRows = data.basementRows.filter((r) => r['樓層'] && r['區域']);
      }
      if (Array.isArray(data.floorPlans)) next.floorPlansMeta = data.floorPlans;
      if (Array.isArray(data.historyRows)) next.historyRows = data.historyRows;

      if (Array.isArray(data.meetings) && data.meetings.length) {
        next.meetings = mergeSheetRecords(prev.meetings, data.meetings, [
          ['topicsJson', 'topics', []],
          ['blockersJson', 'blockers', []],
          ['itemsJson', 'items', []]
        ]);
      }
      if (Array.isArray(data.todos) && data.todos.length) {
        next.todos = data.todos.map((t) => ({ ...t, overdueDays: Number(t.overdueDays || 0) }));
      }
      if (Array.isArray(data.groupUpdates) && data.groupUpdates.length) {
        next.groupUpdates = data.groupUpdates;
      }
      if (Array.isArray(data.todayHighlights) && data.todayHighlights.length) {
        next.todayHighlights = data.todayHighlights;
      }
      if (Array.isArray(data.calendarEvents) && data.calendarEvents.length) {
        next.calendarEvents = mergeSheetRecords(prev.calendarEvents || [], data.calendarEvents, []);
      }
      if (Array.isArray(data.vendorLaborLogs) && data.vendorLaborLogs.length) {
        next.vendorLaborLogs = data.vendorLaborLogs.map((l) => ({
          ...l,
          planned: Number(l.planned || 0),
          actual: Number(l.actual || 0),
          diff: Number(l.diff || 0)
        }));
      }
      if (Array.isArray(data.submittals) && data.submittals.length) {
        next.submittals = data.submittals.map((s) => ({ ...s, overdueDays: Number(s.overdueDays || 0) }));
      }
      if (Array.isArray(data.qaItems) && data.qaItems.length) {
        next.qaItems = data.qaItems.map((q) => ({
          ...q,
          overdueDays: Number(q.overdueDays || 0),
          items: safeJsonParse(q.itemsJson || q.items, [])
        }));
      }
      if (Array.isArray(data.blockers) && data.blockers.length) {
        next.blockers = data.blockers;
      }
      if (Array.isArray(data.docsCatalog) && data.docsCatalog.length) {
        next.docsCatalog = data.docsCatalog
          .filter((d) => !['合約主檔'].includes(d.system) && !['對業主合約', '總目錄'].includes(d.folder))
          .map((d) => ({
            ...d,
            category: d.category === '合約圖與合約' ? '合約圖' : d.category,
            isFolder: d.isFolder === '是' || d.isFolder === true
          }));
      }
      if (Array.isArray(data.equipSpecs) && data.equipSpecs.length) {
        next.equipSpecs = data.equipSpecs.map((s) => ({
          ...s,
          qty100R2: Number(s.qty100R2 || 0),
          qtyAdd: Number(s.qtyAdd || 0),
          minVal: s.minVal !== '' ? Number(s.minVal) : 0,
          maxVal: s.maxVal !== '' ? Number(s.maxVal) : 99999
        }));
      }
      if (Array.isArray(data.floorEquipment) && data.floorEquipment.length) {
        next.floorEquipment = data.floorEquipment.map((eq) => ({
          ...eq,
          qty100R2: Number(eq.qty100R2 || 0),
          qtyAdd: Number(eq.qtyAdd || 0),
          minVal: eq.minVal !== '' ? Number(eq.minVal) : 0,
          maxVal: eq.maxVal !== '' ? Number(eq.maxVal) : 99999,
          floors: safeJsonParse(eq.floorsJson || eq.floors, {})
        }));
      }
      if (Array.isArray(data.auditLogs)) next.auditLogs = data.auditLogs;

      if (Array.isArray(data.diaries) && data.diaries.length) {
        const cloudDiaries = mergeSheetRecords(prev.diaries, data.diaries, [
          ['workforceJson', 'workforce', {}],
          ['machineryJson', 'machinery', []],
          ['photosJson', 'photos', []]
        ]);
        const seedById = new Map((prev.diaries || []).map((d) => [d.id, d]));
        next.diaries = cloudDiaries.map((d) => {
          const prevD = seedById.get(d.id);
          return (!d.vendorEntries && prevD?.vendorEntries) ? { ...d, vendorEntries: prevD.vendorEntries } : d;
        });
      }
      if (Array.isArray(data.selfChecks) && data.selfChecks.length) {
        next.selfChecks = mergeSheetRecords(prev.selfChecks, data.selfChecks, [
          ['itemsJson', 'items', []]
        ]);
      }
      if (Array.isArray(data.inspections) && data.inspections.length) {
        next.inspections = mergeSheetRecords(prev.inspections, data.inspections, [
          ['itemsJson', 'items', []]
        ]);
      }
      if (Array.isArray(data.defects) && data.defects.length) {
        next.defects = mergeSheetRecords(prev.defects, data.defects, []);
      }
      if (Array.isArray(data.pressureMatrix) && data.pressureMatrix.length) {
        next.pressureMatrix = data.pressureMatrix;
      }
      if (Array.isArray(data.recipients) && data.recipients.length) {
        next.recipients = data.recipients;
      }
      if (Array.isArray(data.mailLogs)) next.mailLogs = data.mailLogs;
      return next;
    }, 'cloud-sync');

    return { ok: true, syncedAt: data.syncedAt };
  } catch (err) {
    cloudApiStatus = 'pending_upgrade';
    return { ok: false, reason: 'network_or_pending', error: err.message || String(err) };
  } finally {
    syncing = false;
  }
}

export async function postToGas(payload, { queueOnFailure = true } = {}) {
  const state = getState();
  const apiUrl = getGasApiUrl();

  const bodyWithAuth = {
    ...payload,
    password: payload.password !== undefined ? payload.password : (state.settings.unlockedPassword || ''),
    actorName: payload.actorName || state.settings.userName || '現場人員',
    isAdmin: Boolean(state.settings.isAdminUnlocked)
  };

  if (!navigator.onLine) {
    cloudApiStatus = 'offline';
    if (queueOnFailure) {
      enqueueOfflineWrite(payload);
      return { ok: true, queued: true };
    }
    return { ok: false, error: '目前處於離線狀態，無法即時送出至雲端' };
  }

  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(bodyWithAuth),
      redirect: 'follow'
    });
    const text = await res.text();
    const json = tryParseJsonResponse(text);
    if (!json) {
      cloudApiStatus = 'pending_upgrade';
      if (queueOnFailure) {
        enqueueOfflineWrite(payload);
        return { ok: true, queued: true, pendingUpgrade: true };
      }
      return { ok: false, pendingUpgrade: true, error: 'GAS 部署尚未原地更新新版 Code.gs，請管理者依後台步驟更新版本即可寫入。' };
    }
    cloudApiStatus = 'connected';
    if (!json.ok) {
      return { ok: false, error: json.error || '寫入失敗' };
    }
    return json;
  } catch (err) {
    cloudApiStatus = navigator.onLine ? 'pending_upgrade' : 'offline';
    if (queueOnFailure) {
      enqueueOfflineWrite(payload);
      return { ok: true, queued: true, pendingUpgrade: true, networkError: true, error: err.message || String(err) };
    }
    return { ok: false, pendingUpgrade: true, networkError: true, error: err.message || String(err) };
  }
}

export function enqueueOfflineWrite(payload) {
  saveState((prev) => ({
    ...prev,
    offlineQueue: [
      ...prev.offlineQueue,
      {
        qid: 'Q-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        queuedAt: nowTimestamp(),
        payload
      }
    ]
  }), 'queue');
}

export async function flushOfflineQueue() {
  const state = getState();
  if (!navigator.onLine || !state.offlineQueue.length) {
    return { flushed: 0, remaining: state.offlineQueue.length };
  }

  const queue = [...state.offlineQueue];
  const remaining = [];
  let flushed = 0;

  for (const item of queue) {
    const res = await postToGas(item.payload, { queueOnFailure: false });
    if (res && res.ok) flushed += 1;
    else remaining.push(item);
  }

  saveState((prev) => ({ ...prev, offlineQueue: remaining }), 'queue-flush');
  return { flushed, remaining: remaining.length };
}

export async function verifyEditorPassword(password) {
  const cleanPwd = String(password || '').trim();
  if (!cleanPwd) {
    return { ok: false, valid: false, error: '請輸入管理者密碼（不可空白）' };
  }

  const res = await postToGas({ action: 'verifyPassword', password: cleanPwd }, { queueOnFailure: false });

  // Strict verification whenever live JSON GAS API responds
  if (res.ok) {
    if (res.valid) {
      saveState((prev) => ({
        ...prev,
        settings: { ...prev.settings, unlockedPassword: cleanPwd, isAdminUnlocked: true }
      }), 'auth');
      if (Array.isArray(res.adminAuditItems) && res.adminAuditItems.length) {
        saveState((prev) => ({ ...prev, adminAuditItems: res.adminAuditItems }), 'audit-sync');
      }
      return res;
    }
    return { ok: true, valid: false, error: '密碼不正確，請確認試算表「設定!B2」' };
  }

  // Fallback for pre-upgrade legacy HTML deployment / offline preview — strict PBKDF2 verification
  if (res.pendingUpgrade || res.networkError || !navigator.onLine) {
    const matched = await verifyOfflineAdminHash(cleanPwd);
    if (!matched) {
      return { ok: true, valid: false, error: '管理者密碼不正確，請確認試算表「設定!B2」密碼' };
    }
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, unlockedPassword: cleanPwd, isAdminUnlocked: true }
    }), 'auth');
    return { ok: true, valid: true, localOnly: true };
  }

  return res;
}
