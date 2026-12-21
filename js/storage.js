import { DEFAULT_GAS_API_URL } from './config.js';
import { buildSeedState } from './seed-data.js';
import { buildVendorBillingSeed } from './vendor-billing-data.js';
import { UPDATED_SCHEDULE_20261221 } from './board-baseline.js';

const STORAGE_KEY = 'yke_epc_state_v2';
const LEGACY_STORAGE_KEY = 'fubon_mep_state_v1';
const SNAPSHOT_VERSION = '2026-12-15-v4.4';
const IDB_NAME = 'yke_epc_idb_v2';
const IDB_STORE = 'blobs';

export const DEFAULT_FIELD_PERMISSIONS = {
  boardEdit: true,
  todosEdit: true,
  calendarEdit: true,
  diaryEdit: true,
  billingCells: false,
  billingPlanControls: false,
  blockersEdit: true,
  docsEdit: true,
  specsEdit: false,
  submittalsEdit: true,
  qaFieldEdit: true,
  qaCenterEdit: true,
  inspectEdit: true,
  defectsEdit: true,
  plansEdit: true,
  reportsEdit: true
};

export function canEditFeature(state, featureKey) {
  if (state?.settings?.isAdminUnlocked) return true;
  const perms = state?.settings?.fieldPermissions || DEFAULT_FIELD_PERMISSIONS;
  if (Object.prototype.hasOwnProperty.call(perms, featureKey)) {
    return Boolean(perms[featureKey]);
  }
  return Boolean(DEFAULT_FIELD_PERMISSIONS[featureKey]);
}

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

function queueEntityKeyForStorage(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const act = String(payload.action || '').trim();
  if (act === 'updateTodoStatus') {
    const td = payload.todo || {};
    if (td.owner && td.title) return `todo:${String(td.owner).trim()}|${String(td.title).trim()}`.replace(/\s+/g, '');
    return td.id ? `todoId:${String(td.id).trim()}` : null;
  }
  if (act === 'updateBoardCell') return `board:${payload['樓層'] || ''}|${payload['區域'] || ''}`;
  if (act === 'updateBasementCell') return `basement:${payload['樓層'] || ''}|${payload['區域'] || ''}`;
  if (act === 'saveRecord') return `rec:${payload.sheetName || payload.sheet || ''}:${payload.record?.id || ''}`;
  if (act === 'deleteSelfCheck') return `delsc:${payload.id || ''}`;
  return null;
}

function normalizeOfflineQueue(queue, seedTodos = []) {
  if (!Array.isArray(queue) || !queue.length) return [];
  const seedIdByKey = new Map();
  seedTodos.forEach((st) => {
    if (st && st.owner && st.title && st.id) {
      seedIdByKey.set(`${st.owner}|${st.title}`.replace(/\s+/g, ''), st.id);
    }
  });
  const seen = new Map();
  const ordered = [];
  for (let i = queue.length - 1; i >= 0; i--) {
    const item = queue[i];
    if (!item || !item.payload) continue;
    let payload = item.payload;
    if (payload.action === 'updateTodoStatus' && payload.todo?.owner && payload.todo?.title) {
      const nk = `${payload.todo.owner}|${payload.todo.title}`.replace(/\s+/g, '');
      const matchedSeedId = seedIdByKey.get(nk);
      if (matchedSeedId && matchedSeedId !== payload.todo.id) {
        payload = { ...payload, todo: { ...payload.todo, id: matchedSeedId } };
      }
    }
    const key = queueEntityKeyForStorage(payload);
    if (key) {
      if (seen.has(key)) continue;
      seen.set(key, true);
    }
    ordered.push({ ...item, payload });
  }
  return ordered.reverse();
}

export function isExpiredClosedTodo(t, nowMs = Date.now()) {
  if (!t || t.status !== '已結案') return false;
  if (t.syncState === 'pending') return false;
  const raw = String(t.closedAt || t.updatedAt || t.raiseDate || '').trim();
  if (!raw) return true;
  const norm = raw.replace(/\//g, '-').replace(' ', 'T');
  const ms = Date.parse(norm);
  if (Number.isNaN(ms)) return false;
  return (nowMs - ms) >= 24 * 60 * 60 * 1000;
}

export function todoDedupeKey(t) {
  return `${t?.owner || ''}|${t?.title || ''}`.replace(/\s+/g, '');
}

function mergeUpgradedTodos(seedTodos, oldTodos, offlineQueue = [], purgedKeySet = new Set()) {
  const closedOrEdited = new Map();
  const seenSeed = new Set();
  if (Array.isArray(oldTodos)) {
    oldTodos.forEach((t) => {
      if (t && (t.status === '已結案' || t.syncState === 'pending' || (t.updatedBy && !String(t.updatedBy).includes('Gmail') && t.updatedBy !== '系統彙整'))) {
        closedOrEdited.set(todoDedupeKey(t), t);
      }
    });
  }
  if (Array.isArray(offlineQueue)) {
    offlineQueue.forEach((q) => {
      const td = q?.payload?.action === 'updateTodoStatus' ? q.payload.todo : null;
      if (td && (td.owner || td.title)) {
        const nk = todoDedupeKey(td);
        const prev = closedOrEdited.get(nk) || {};
        closedOrEdited.set(nk, {
          ...prev,
          ...td,
          syncState: 'pending'
        });
      }
    });
  }
  const merged = seedTodos
    .filter((st) => !purgedKeySet.has(todoDedupeKey(st)))
    .map((st) => {
      const k = todoDedupeKey(st);
      seenSeed.add(k);
      const ov = closedOrEdited.get(k);
      return ov
        ? {
            ...st,
            status: ov.status || st.status,
            latestUpdate: ov.latestUpdate !== undefined && ov.latestUpdate !== '' ? ov.latestUpdate : st.latestUpdate,
            closedAt: ov.closedAt !== undefined ? ov.closedAt : st.closedAt,
            updatedBy: ov.updatedBy || st.updatedBy,
            syncState: ov.syncState || st.syncState
          }
        : st;
    });
  closedOrEdited.forEach((ov, k) => {
    if (!seenSeed.has(k) && !purgedKeySet.has(k) && ov.id && ov.title) merged.unshift(ov);
  });
  return merged;
}

function mergeUpgradedBlockers(seedBlockers, oldBlockers, offlineQueue = []) {
  const editedById = new Map();
  if (Array.isArray(oldBlockers)) {
    oldBlockers.forEach((b) => {
      if (b && b.id && (b.status === '已銷案' || b.status === '已解決' || b.latestUpdate || b.closedAt || b.updatedBy || b.syncState === 'pending')) {
        editedById.set(b.id, b);
      }
    });
  }
  if (Array.isArray(offlineQueue)) {
    offlineQueue.forEach((q) => {
      const rec = q?.payload?.action === 'saveRecord' && q?.payload?.sheetName === '阻礙與時程提醒' ? q.payload.record : null;
      if (rec && rec.id) {
        editedById.set(rec.id, { ...(editedById.get(rec.id) || {}), ...rec, syncState: 'pending' });
      }
    });
  }
  if (!editedById.size) return seedBlockers;
  return seedBlockers.map((sb) => {
    const ov = editedById.get(sb.id);
    return ov
      ? {
          ...sb,
          status: ov.status || sb.status,
          latestUpdate: ov.latestUpdate !== undefined ? ov.latestUpdate : sb.latestUpdate,
          closedAt: ov.closedAt !== undefined ? ov.closedAt : sb.closedAt,
          updatedBy: ov.updatedBy || sb.updatedBy,
          syncState: ov.syncState || sb.syncState
        }
      : sb;
  });
}

function hydrateBillingState(seedBilling, savedRaw) {
  if (!savedRaw || typeof savedRaw !== 'object') return seedBilling;
  if (savedRaw.billingCustom && Array.isArray(savedRaw.billingCustom.items) && savedRaw.billingCustom.items.length) {
    return savedRaw.billingCustom;
  }
  if (savedRaw.billing && Array.isArray(savedRaw.billing.items) && savedRaw.billing.items.length) {
    return savedRaw.billing;
  }
  const delta = savedRaw._billingDelta;
  if (!delta || typeof delta !== 'object') return seedBilling;
  const overrides = delta.cellOverrides || {};
  const notesMap = delta.notes || {};
  return {
    ...seedBilling,
    periodLabel: delta.periodLabel || seedBilling.periodLabel,
    planMonths: Array.isArray(delta.planMonths) && delta.planMonths.length === 3 ? delta.planMonths : seedBilling.planMonths,
    autoFeeByProgress: delta.autoFeeByProgress !== undefined ? delta.autoFeeByProgress : seedBilling.autoFeeByProgress,
    updatedAt: delta.updatedAt || seedBilling.updatedAt,
    updatedBy: delta.updatedBy || seedBilling.updatedBy,
    items: (seedBilling.items || []).map((it) => {
      const ov = overrides[it.id];
      const nt = notesMap[it.id];
      if (!ov && nt === undefined) return it;
      return {
        ...it,
        note: nt !== undefined ? nt : it.note,
        cells: (it.cells || []).map((c, idx) => (ov && ov[idx] ? { ...c, status: ov[idx] } : c))
      };
    })
  };
}

function normalizeState(raw) {
  const seed = buildSeedState();
  const s = (raw && typeof raw === 'object') ? raw : {};
  const needsV4Upgrade = raw && s.snapshotVersion !== SNAPSHOT_VERSION;
  const fromCompact = Boolean(s._compactDelta);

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

  const pickArr = (key, allowUpgrade = false) => {
    if (allowUpgrade && needsV4Upgrade) return seed[key];
    return Array.isArray(s[key]) && s[key].length ? s[key] : seed[key];
  };

  let mergedDiaries = seed.diaries;
  if (!needsV4Upgrade && !fromCompact && Array.isArray(s.diaries) && s.diaries.length) {
    mergedDiaries = s.diaries;
  } else if (Array.isArray(s.diaries) && s.diaries.length) {
    const map = new Map();
    seed.diaries.forEach((d) => map.set(d.id, d));
    s.diaries.forEach((d) => {
      if (!d?.id) return;
      const rep = String(d.reporter || '');
      const isManual = !rep.includes('Gmail') && !rep.includes('範例');
      if (isManual && (!map.has(d.id) || (Array.isArray(d.photos) && d.photos.length > 0))) {
        map.set(d.id, d);
      }
    });
    mergedDiaries = Array.from(map.values()).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  }

  const deletedCalSet = new Set(Array.isArray(s.settings?.deletedCalendarIds) ? s.settings.deletedCalendarIds : []);
  let mergedCalendar = seed.calendarEvents;
  if (Array.isArray(s.calendarEvents) && s.calendarEvents.length) {
    if (needsV4Upgrade || fromCompact) {
      const userCal = s.calendarEvents.filter((c) => String(c.id || '').startsWith('CAL-USR-'));
      mergedCalendar = [...userCal, ...seed.calendarEvents];
    } else {
      mergedCalendar = s.calendarEvents;
    }
  }
  if (deletedCalSet.size) {
    mergedCalendar = mergedCalendar.filter((c) => !deletedCalSet.has(c.id));
  }

  let mergedSelfChecks = Array.isArray(s.selfChecks) && s.selfChecks.length ? s.selfChecks : seed.selfChecks;
  if (needsV4Upgrade) {
    const validStages = new Set(['進料檢查', '施工完成', '運轉測試']);
    mergedSelfChecks = mergedSelfChecks.map((sc) => ({
      ...sc,
      stage: (sc.stage || []).some((x) => validStages.has(x)) ? sc.stage : ['施工完成']
    }));
  }

  const normalizedQueue = normalizeOfflineQueue(s.offlineQueue, seed.todos);
  const purgedKeySet = new Set(Array.isArray(s.purgedTodoKeys) ? s.purgedTodoKeys : []);
  const rawNextTodos = (needsV4Upgrade || fromCompact)
    ? mergeUpgradedTodos(seed.todos, s.todos, normalizedQueue, purgedKeySet)
    : (Array.isArray(s.todos) && s.todos.length ? s.todos : seed.todos);
  const nowMs = Date.now();
  const nextTodos = rawNextTodos.filter((t) => {
    const k = todoDedupeKey(t);
    if (purgedKeySet.has(k)) return false;
    if (isExpiredClosedTodo(t, nowMs)) {
      purgedKeySet.add(k);
      return false;
    }
    return true;
  });
  const nextPurgedTodoKeys = Array.from(purgedKeySet);
  const nextBlockers = (needsV4Upgrade || fromCompact)
    ? mergeUpgradedBlockers(seed.blockers, s.blockers, normalizedQueue)
    : (Array.isArray(s.blockers) && s.blockers.length ? s.blockers : seed.blockers);
  const nextBilling = hydrateBillingState(seed.billing, s);

  return {
    version: 4,
    snapshotVersion: SNAPSHOT_VERSION,
    settings: {
      userName: '現場工程師',
      requirePassword: true,
      unlockedPassword: '',
      isAdminUnlocked: false,
      activeTemplate: 'office_mep',
      lastSyncAt: '',
      defaultMailTo: '',
      defaultMailCc: '',
      ...(legacyUserName ? { userName: legacyUserName } : {}),
      ...(s.settings || {}),
      fieldPermissions: {
        ...DEFAULT_FIELD_PERMISSIONS,
        ...(s.settings?.fieldPermissions || {})
      },
      // Always enforce the project's single fixed official GAS endpoint
      gasApiUrl: DEFAULT_GAS_API_URL
    },
    scheduleVersion: '2026-12-21-v4.6.8',
    boardRows: (() => {
      const baseRows = Array.isArray(s.boardRows) && s.boardRows.length ? s.boardRows : seed.boardRows;
      if (s.scheduleVersion === '2026-12-21-v4.6.8') return baseRows;
      return baseRows.map((r) => {
        const key = `${r['樓層']}|${r['分區']}|${r['區域']}`;
        const upd = UPDATED_SCHEDULE_20261221[key];
        if (!upd) return r;
        return { ...r, ...upd };
      });
    })(),
    basementRows: Array.isArray(s.basementRows) && s.basementRows.length ? s.basementRows : seed.basementRows,
    floorPlansMeta: Array.isArray(s.floorPlansMeta) ? s.floorPlansMeta : seed.floorPlansMeta,
    historyRows: Array.isArray(s.historyRows) && s.historyRows.length ? s.historyRows : seed.historyRows,
    meetings: pickArr('meetings', true),
    todos: nextTodos,
    groupUpdates: pickArr('groupUpdates', true),
    todayHighlights: pickArr('todayHighlights', true),
    calendarEvents: mergedCalendar,
    vendorLaborLogs: pickArr('vendorLaborLogs', true),
    submittals: pickArr('submittals', true),
    qaItems: pickArr('qaItems', true),
    blockers: nextBlockers,
    docsCatalog: seed.docsCatalog,
    equipSpecs: Array.isArray(s.equipSpecs) && s.equipSpecs.length ? s.equipSpecs : seed.equipSpecs,
    floorEquipment: seed.floorEquipment,
    adminAuditItems: Array.isArray(s.adminAuditItems) && s.adminAuditItems.length ? s.adminAuditItems : seed.adminAuditItems,
    auditLogs: Array.isArray(s.auditLogs) ? s.auditLogs : seed.auditLogs,
    diaries: mergedDiaries,
    billing: nextBilling,
    selfChecks: mergedSelfChecks,
    customCheckTemplates: Array.isArray(s.customCheckTemplates) ? s.customCheckTemplates : [],
    inspections: Array.isArray(s.inspections) && s.inspections.length ? s.inspections : seed.inspections,
    defects: needsV4Upgrade ? seed.defects : (Array.isArray(s.defects) && s.defects.length ? s.defects : seed.defects),
    pressureMatrix: Array.isArray(s.pressureMatrix) && s.pressureMatrix.length ? s.pressureMatrix : seed.pressureMatrix,
    planNotes: Array.isArray(s.planNotes) ? s.planNotes : seed.planNotes,
    overlayProjects: Array.isArray(s.overlayProjects) ? s.overlayProjects : seed.overlayProjects,
    recipients: Array.isArray(s.recipients) && s.recipients.length ? s.recipients : seed.recipients,
    mailLogs: Array.isArray(s.mailLogs) ? s.mailLogs : [],
    deliveryLogs: (s.deliveryLogs && typeof s.deliveryLogs === 'object' && !Array.isArray(s.deliveryLogs)) ? s.deliveryLogs : {},
    vendorBilling: (s.vendorBilling && Array.isArray(s.vendorBilling.vendors) && s.vendorBilling.vendors.length) ? s.vendorBilling : buildVendorBillingSeed(),
    cableProgress: (s.cableProgress && typeof s.cableProgress === 'object' && !Array.isArray(s.cableProgress)) ? s.cableProgress : {},
    pipePressureGrid: (s.pipePressureGrid && typeof s.pipePressureGrid === 'object' && !Array.isArray(s.pipePressureGrid)) ? s.pipePressureGrid : {},
    purgedTodoKeys: nextPurgedTodoKeys,
    offlineQueue: normalizedQueue
  };
}

function buildCompactBillingFields(billing) {
  if (!billing || !Array.isArray(billing.items)) return {};
  if (billing.updatedBy && (billing.updatedBy.includes('上傳') || billing.updatedBy.includes('雲端'))) {
    return { billingCustom: billing };
  }
  const seed = buildSeedState().billing;
  const seedById = new Map((seed?.items || []).map((it) => [it.id, it]));
  const cellOverrides = {};
  const notes = {};
  (billing.items || []).forEach((it) => {
    const sit = seedById.get(it.id);
    if (it.note && (!sit || it.note !== sit.note)) notes[it.id] = it.note;
    const itemOv = {};
    let hasOv = false;
    (it.cells || []).forEach((c, idx) => {
      const sc = sit?.cells?.[idx];
      if (!sc || c.status !== sc.status) {
        itemOv[idx] = c.status;
        hasOv = true;
      }
    });
    if (hasOv) cellOverrides[it.id] = itemOv;
  });
  return {
    _billingDelta: {
      periodLabel: billing.periodLabel,
      planMonths: billing.planMonths,
      autoFeeByProgress: billing.autoFeeByProgress !== false,
      updatedAt: billing.updatedAt,
      updatedBy: billing.updatedBy,
      cellOverrides,
      notes
    }
  };
}

function stripHeavyPhotosFromPlans(plans = []) {
  return (plans || []).map((p) => ({
    ...p,
    imageDataUrl: undefined,
    pins: (p.pins || []).map((pin) => ({
      ...pin,
      photo: (pin.photo && pin.photo.startsWith('data:')) ? '' : (pin.photo || '')
    })),
    strokes: (p.strokes || []).map((st) => ({
      ...st,
      photo: (st.photo && st.photo.startsWith('data:')) ? '' : (st.photo || '')
    }))
  }));
}

function persistCompactState(state) {
  // Always keep memoryState complete, while stripping large static snapshots and inline base64 blobs from localStorage
  const billingFields = buildCompactBillingFields(state.billing);
  const compact = {
    ...state,
    _compactDelta: true,
    docsCatalog: [],
    floorEquipment: [],
    vendorLaborLogs: [],
    qaItems: [],
    submittals: [],
    billing: undefined,
    ...billingFields,
    planNotes: stripHeavyPhotosFromPlans(state.planNotes),
    blockers: (state.blockers || []).filter((b) =>
      b.status === '已銷案' || b.status === '已解決' || b.latestUpdate || b.closedAt || b.updatedBy || b.syncState === 'pending'
    ),
    todos: (state.todos || []).filter((t) =>
      t.status === '已結案' ||
      t.syncState === 'pending' ||
      (t.updatedBy && !String(t.updatedBy).includes('Gmail') && t.updatedBy !== '系統彙整')
    )
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(compact));
  } catch (e) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...compact, billingCustom: undefined, equipSpecs: [], boardRows: [], basementRows: [], diaries: (state.diaries || []).slice(0, 10) }));
    } catch (e2) {
      console.warn('localStorage quota warning:', e2);
    }
  }
}

export function getState() {
  if (memoryState) return memoryState;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    memoryState = normalizeState(parsed);
    if (
      parsed &&
      (parsed.snapshotVersion !== memoryState.snapshotVersion ||
        (Array.isArray(parsed.offlineQueue) && parsed.offlineQueue.length !== (memoryState.offlineQueue || []).length))
    ) {
      persistCompactState(memoryState);
    }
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
