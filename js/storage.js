import { DEFAULT_GAS_API_URL } from './config.js';
import { buildSeedState } from './seed-data.js';

const STORAGE_KEY = 'yke_epc_state_v2';
const LEGACY_STORAGE_KEY = 'fubon_mep_state_v1';
const IDB_NAME = 'yke_epc_idb_v2';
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

  let legacyUserName = '';
  if (!raw) {
    try {
      const v1Raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (v1Raw) {
        const v1 = JSON.parse(v1Raw);
        if (v1?.settings?.userName) legacyUserName = v1.settings.userName;
      }
    } catch (e) {}
  }

  return {
    version: 3,
    settings: {
      userName: '現場工程師',
      requirePassword: true,
      unlockedPassword: '',
      isAdminUnlocked: false,
      activeTemplate: 'office_mep',
      lastSyncAt: '',
      ...(legacyUserName ? { userName: legacyUserName } : {}),
      ...(s.settings || {}),
      // Always enforce the project's single fixed official GAS endpoint
      gasApiUrl: DEFAULT_GAS_API_URL
    },
    boardRows: Array.isArray(s.boardRows) && s.boardRows.length ? s.boardRows : seed.boardRows,
    basementRows: Array.isArray(s.basementRows) && s.basementRows.length ? s.basementRows : seed.basementRows,
    floorPlansMeta: Array.isArray(s.floorPlansMeta) ? s.floorPlansMeta : seed.floorPlansMeta,
    historyRows: Array.isArray(s.historyRows) && s.historyRows.length ? s.historyRows : seed.historyRows,
    meetings: Array.isArray(s.meetings) && s.meetings.length ? s.meetings : seed.meetings,
    todos: Array.isArray(s.todos) && s.todos.length ? s.todos : seed.todos,
    groupUpdates: Array.isArray(s.groupUpdates) && s.groupUpdates.length ? s.groupUpdates : seed.groupUpdates,
    todayHighlights: Array.isArray(s.todayHighlights) && s.todayHighlights.length ? s.todayHighlights : seed.todayHighlights,
    docsCatalog: Array.isArray(s.docsCatalog) && s.docsCatalog.length ? s.docsCatalog : seed.docsCatalog,
    equipSpecs: Array.isArray(s.equipSpecs) && s.equipSpecs.length ? s.equipSpecs : seed.equipSpecs,
    floorEquipment: Array.isArray(s.floorEquipment) && s.floorEquipment.length ? s.floorEquipment : seed.floorEquipment,
    adminAuditItems: Array.isArray(s.adminAuditItems) && s.adminAuditItems.length ? s.adminAuditItems : seed.adminAuditItems,
    auditLogs: Array.isArray(s.auditLogs) ? s.auditLogs : seed.auditLogs,
    diaries: Array.isArray(s.diaries) && s.diaries.length ? s.diaries : seed.diaries,
    selfChecks: Array.isArray(s.selfChecks) && s.selfChecks.length ? s.selfChecks : seed.selfChecks,
    customCheckTemplates: Array.isArray(s.customCheckTemplates) ? s.customCheckTemplates : [],
    inspections: Array.isArray(s.inspections) && s.inspections.length ? s.inspections : seed.inspections,
    defects: Array.isArray(s.defects) && s.defects.length ? s.defects : seed.defects,
    pressureMatrix: Array.isArray(s.pressureMatrix) && s.pressureMatrix.length ? s.pressureMatrix : seed.pressureMatrix,
    planNotes: Array.isArray(s.planNotes) ? s.planNotes : seed.planNotes,
    overlayProjects: Array.isArray(s.overlayProjects) ? s.overlayProjects : seed.overlayProjects,
    recipients: Array.isArray(s.recipients) && s.recipients.length ? s.recipients : seed.recipients,
    mailLogs: Array.isArray(s.mailLogs) ? s.mailLogs : [],
    offlineQueue: Array.isArray(s.offlineQueue) ? s.offlineQueue : []
  };
}

function persistCompactState(state) {
  // Always keep memoryState complete, while stripping large static catalogs from localStorage so mobile quota never overflows
  const compact = { ...state, docsCatalog: [], floorEquipment: [] };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch (e) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...compact, equipSpecs: [], boardRows: [], basementRows: [] }));
    } catch (e2) {
      console.warn('localStorage quota warning:', e2);
    }
  }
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
  persistCompactState(memoryState);
  notifyStateChange(reason);
  return memoryState;
}

export function resetToDemoState() {
  const currentSettings = getState().settings;
  const fresh = normalizeState(null);
  fresh.settings = {
    ...fresh.settings,
    gasApiUrl: DEFAULT_GAS_API_URL,
    userName: currentSettings.userName || '現場工程師'
  };
  memoryState = fresh;
  persistCompactState(memoryState);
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
  if (state.settings) {
    state.settings.unlockedPassword = '';
    state.settings.isAdminUnlocked = false;
  }
  delete state.adminAuditItems;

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
    app: 'YKE-EPC-Y2225701',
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
      gasApiUrl: DEFAULT_GAS_API_URL,
      isAdminUnlocked: prev.settings.isAdminUnlocked,
      unlockedPassword: prev.settings.unlockedPassword
    }
  }), 'import');
}
