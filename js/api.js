import { getState, saveState } from './storage.js';
import { nowTimestamp } from './utils.js';

let syncing = false;

export function isSyncing() {
  return syncing;
}

export function extractApiUrlFromLocation() {
  try {
    const searchParams = new URLSearchParams(window.location.search);
    let api = searchParams.get('api');
    if (!api && window.location.hash.includes('?')) {
      const hashQuery = window.location.hash.split('?')[1];
      api = new URLSearchParams(hashQuery).get('api');
    }
    if (api && /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(api.trim())) {
      const clean = api.trim();
      saveState((s) => ({
        ...s,
        settings: { ...s.settings, gasApiUrl: clean }
      }), 'api-url');
      return clean;
    }
  } catch (e) {}
  return '';
}

function safeJsonParse(str, fallback) {
  if (!str) return fallback;
  if (typeof str === 'object') return str;
  try { return JSON.parse(str); } catch (e) { return fallback; }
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
  // Keep unsynced local-only drafts if not yet in cloud
  localArr.forEach((loc) => {
    if (loc.id && loc._localOnly && !map.has(loc.id)) {
      map.set(loc.id, loc);
    }
  });
  return Array.from(map.values());
}

export async function syncFromCloud({ nocache = false } = {}) {
  const state = getState();
  const apiUrl = (state.settings.gasApiUrl || '').trim();
  if (!apiUrl) {
    return { ok: false, reason: 'no_api_url' };
  }
  if (!navigator.onLine) {
    return { ok: false, reason: 'offline' };
  }

  syncing = true;
  try {
    const sep = apiUrl.includes('?') ? '&' : '?';
    const url = `${apiUrl}${sep}action=getAll${nocache ? '&nocache=1' : ''}&_t=${Date.now()}`;
    const res = await fetch(url, { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || !data.ok) throw new Error(data?.error || '雲端回傳格式錯誤');

    saveState((prev) => {
      const next = { ...prev };
      next.settings = {
        ...prev.settings,
        requirePassword: Boolean(data.requirePassword),
        lastSyncAt: data.syncedAt || nowTimestamp()
      };

      if (Array.isArray(data.boardRows) && data.boardRows.length) {
        next.boardRows = data.boardRows.filter((r) => r['樓層'] && r['區域']);
      }
      if (Array.isArray(data.basementRows) && data.basementRows.length) {
        next.basementRows = data.basementRows.filter((r) => r['樓層'] && r['區域']);
      }
      if (Array.isArray(data.floorPlans)) {
        next.floorPlansMeta = data.floorPlans;
      }
      if (Array.isArray(data.historyRows)) {
        next.historyRows = data.historyRows;
      }
      if (Array.isArray(data.diaries) && data.diaries.length) {
        next.diaries = mergeSheetRecords(prev.diaries, data.diaries, [
          ['workforceJson', 'workforce', {}],
          ['machineryJson', 'machinery', []],
          ['photosJson', 'photos', []]
        ]);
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
      if (Array.isArray(data.mailLogs)) {
        next.mailLogs = data.mailLogs;
      }
      return next;
    }, 'cloud-sync');

    return { ok: true, syncedAt: data.syncedAt };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    syncing = false;
  }
}

export async function postToGas(payload, { queueOnFailure = true } = {}) {
  const state = getState();
  const apiUrl = (state.settings.gasApiUrl || '').trim();
  if (!apiUrl) {
    return { ok: true, localOnly: true };
  }

  const bodyWithAuth = {
    ...payload,
    password: payload.password !== undefined ? payload.password : (state.settings.unlockedPassword || '')
  };

  if (!navigator.onLine) {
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
    let json;
    try { json = JSON.parse(text); } catch (e) { throw new Error('伺服器回傳非 JSON 格式'); }
    if (!json.ok) {
      return { ok: false, error: json.error || '寫入失敗' };
    }
    return json;
  } catch (err) {
    if (queueOnFailure) {
      enqueueOfflineWrite(payload);
      return { ok: true, queued: true, error: err.message };
    }
    return { ok: false, error: err.message || String(err) };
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
  if (!state.settings.gasApiUrl || !navigator.onLine || !state.offlineQueue.length) {
    return { flushed: 0, remaining: state.offlineQueue.length };
  }

  const queue = [...state.offlineQueue];
  const remaining = [];
  let flushed = 0;

  for (const item of queue) {
    const res = await postToGas(item.payload, { queueOnFailure: false });
    if (res && res.ok) {
      flushed += 1;
    } else {
      remaining.push(item);
    }
  }

  saveState((prev) => ({ ...prev, offlineQueue: remaining }), 'queue-flush');
  return { flushed, remaining: remaining.length };
}

export async function verifyEditorPassword(password) {
  const state = getState();
  const apiUrl = (state.settings.gasApiUrl || '').trim();
  if (!apiUrl) {
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, unlockedPassword: password, isAdminUnlocked: true }
    }), 'auth');
    return { ok: true, valid: true, localOnly: true };
  }

  const res = await postToGas({ action: 'verifyPassword', password }, { queueOnFailure: false });
  if (res.ok && res.valid) {
    saveState((prev) => ({
      ...prev,
      settings: { ...prev.settings, unlockedPassword: password, isAdminUnlocked: true }
    }), 'auth');
  }
  return res;
}
