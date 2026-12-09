import { buildSeedState } from './seed-data.js';

const STORAGE_KEY = 'fubon_mep_state_v1';
const IDB_NAME = 'fubon_mep_idb_v1';
const IDB_STORE = 'blobs';

let memoryState = null;
const listeners = new Set();

function openIdb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbSet(key, value) {
  try {
    const db = await openIdb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {
    return false;
  }
}

export async function idbGet(key) {
  try {
    const db = await openIdb();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

export async function idbDelete(key) {
  try {
    const db = await openIdb();
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch (e) {
    return false;
  }
}

export function subscribeState(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyStateChange(reason = 'update') {
  listeners.forEach((fn) => {
    try { fn(memoryState, reason); } catch (e) { console.error(e); }
  });
}

function normalizeState(raw) {
  const seed = buildSeedState();
  const s = (raw && typeof raw === 'object') ? raw : {};
  return {
    version: 1,
    settings: {
      gasApiUrl: '',
      userName: '現場工程師',
      requirePassword: false,
      unlockedPassword: '',
      isAdminUnlocked: false,
      lastSyncAt: '',
      ...(s.settings || {})
    },
    boardRows: Array.isArray(s.boardRows) && s.boardRows.length ? s.boardRows : seed.boardRows,
    basementRows: Array.isArray(s.basementRows) && s.basementRows.length ? s.basementRows : seed.basementRows,
    floorPlansMeta: Array.isArray(s.floorPlansMeta) ? s.floorPlansMeta : seed.floorPlansMeta,
    historyRows: Array.isArray(s.historyRows) ? s.historyRows : seed.historyRows,
    diaries: Array.isArray(s.diaries) ? s.diaries : seed.diaries,
    selfChecks: Array.isArray(s.selfChecks) ? s.selfChecks : seed.selfChecks,
    customCheckTemplates: Array.isArray(s.customCheckTemplates) ? s.customCheckTemplates : [],
    inspections: Array.isArray(s.inspections) ? s.inspections : seed.inspections,
    defects: Array.isArray(s.defects) ? s.defects : seed.defects,
    pressureMatrix: Array.isArray(s.pressureMatrix) && s.pressureMatrix.length ? s.pressureMatrix : seed.pressureMatrix,
    planNotes: Array.isArray(s.planNotes) ? s.planNotes : seed.planNotes,
    overlayProjects: Array.isArray(s.overlayProjects) ? s.overlayProjects : seed.overlayProjects,
    recipients: Array.isArray(s.recipients) && s.recipients.length ? s.recipients : seed.recipients,
    mailLogs: Array.isArray(s.mailLogs) ? s.mailLogs : [],
    offlineQueue: Array.isArray(s.offlineQueue) ? s.offlineQueue : []
  };
}

export function getState() {
  if (memoryState) return memoryState;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    memoryState = normalizeState(raw ? JSON.parse(raw) : null);
  } catch (e) {
    memoryState = normalizeState(null);
  }
  return memoryState;
}

export function saveState(updater, reason = 'update') {
  const current = getState();
  const next = typeof updater === 'function' ? updater(current) : { ...current, ...updater };
  memoryState = normalizeState(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryState));
  } catch (e) {
    console.warn('localStorage quota warning:', e);
  }
  notifyStateChange(reason);
  return memoryState;
}

export function resetToDemoState() {
  const currentSettings = getState().settings;
  const fresh = normalizeState(null);
  fresh.settings = {
    ...fresh.settings,
    gasApiUrl: currentSettings.gasApiUrl || '',
    userName: currentSettings.userName || '現場工程師'
  };
  memoryState = fresh;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryState));
  } catch (e) {}
  notifyStateChange('reset');
  return memoryState;
}

export function getStorageStats() {
  let bytes = 0;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || '';
    bytes = new Blob([raw]).size;
  } catch (e) {}
  return {
    bytes,
    kb: Math.round(bytes / 1024),
    mb: (bytes / (1024 * 1024)).toFixed(2)
  };
}

export function exportBackupJson(photoPolicy = 'all') {
  const state = JSON.parse(JSON.stringify(getState()));
  // Never export unlocked password
  if (state.settings) state.settings.unlockedPassword = '';

  const cutoff = Date.now() - 30 * 86400000;
  const stripPhotos = (item, dateKey) => {
    if (photoPolicy === 'all') return item;
    if (photoPolicy === 'recent_30d') {
      const ts = item[dateKey] ? Date.parse(String(item[dateKey]).replace(/\//g, '-')) : 0;
      if (ts && ts >= cutoff) return item;
    }
    const copy = { ...item };
    if (copy.photos) copy.photos = [];
    if (copy.photoDataUrl) copy.photoDataUrl = '';
    if (copy.beforePhoto && String(copy.beforePhoto).startsWith('data:')) copy.beforePhoto = '';
    if (copy.afterPhoto && String(copy.afterPhoto).startsWith('data:')) copy.afterPhoto = '';
    if (Array.isArray(copy.items)) {
      copy.items = copy.items.map((it) => ({ ...it, photo: '' }));
    }
    return copy;
  };

  if (photoPolicy !== 'all') {
    state.diaries = state.diaries.map((d) => stripPhotos(d, 'date'));
    state.selfChecks = state.selfChecks.map((c) => stripPhotos(c, 'date'));
    state.defects = state.defects.map((d) => stripPhotos(d, 'updatedAt'));
    state.boardRows = state.boardRows.map((r) =>
      String(r['照片連結'] || '').startsWith('data:') ? { ...r, '照片連結': '' } : r
    );
  }

  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    app: 'Y2225701-Fubon-MEP',
    photoPolicy,
    data: state
  }, null, 2);
}

export function importBackupJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  const payload = parsed && parsed.data ? parsed.data : parsed;
  if (!payload || typeof payload !== 'object') {
    throw new Error('備份檔格式不正確');
  }
  return saveState((prev) => ({
    ...normalizeState(payload),
    settings: {
      ...prev.settings,
      ...(payload.settings || {}),
      gasApiUrl: (payload.settings && payload.settings.gasApiUrl) || prev.settings.gasApiUrl
    }
  }), 'import');
}
