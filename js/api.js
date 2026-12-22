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

export function getQueueEntityKey(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const act = String(payload.action || '').trim();
  if (act === 'updateTodoStatus') {
    const td = payload.todo || {};
    if (td.owner && td.title) {
      return `todo:${String(td.owner).trim()}|${String(td.title).trim()}`.replace(/\s+/g, '');
    }
    return td.id ? `todoId:${String(td.id).trim()}` : null;
  }
  if (act === 'updateBoardCell') return `board:${payload['樓層'] || ''}|${payload['區域'] || ''}`;
  if (act === 'updateBasementCell') return `basement:${payload['樓層'] || ''}|${payload['區域'] || ''}`;
  if (act === 'saveRecord') return `rec:${payload.sheetName || payload.sheet || ''}:${payload.record?.id || ''}`;
  if (act === 'deleteSelfCheck') return `delsc:${payload.id || ''}`;
  return null;
}

export function dedupeOfflineQueue(queue) {
  if (!Array.isArray(queue) || !queue.length) return [];
  const keyedLatest = new Map();
  const ordered = [];
  for (let i = queue.length - 1; i >= 0; i--) {
    const item = queue[i];
    if (!item || !item.payload) continue;
    const key = getQueueEntityKey(item.payload);
    if (key) {
      if (keyedLatest.has(key)) continue;
      keyedLatest.set(key, true);
    }
    ordered.push(item);
  }
  return ordered.reverse();
}

export function getPendingEntityKeys(state = getState()) {
  const keys = new Set();
  (state.offlineQueue || []).forEach((item) => {
    const p = item?.payload;
    if (!p) return;
    const k = getQueueEntityKey(p);
    if (k) keys.add(k);
    if (p.action === 'updateTodoStatus' && p.todo?.id) {
      keys.add(`todoId:${String(p.todo.id).trim()}`);
    }
  });
  return keys;
}

export function removeOfflineQueueItem(qid) {
  saveState((prev) => ({
    ...prev,
    offlineQueue: (prev.offlineQueue || []).filter((it) => it.qid !== qid)
  }), 'queue');
}

export function clearOfflineQueue() {
  saveState((prev) => ({
    ...prev,
    offlineQueue: []
  }), 'queue');
}

function classifyTaipeiWeatherBucket(recs) {
  if (!recs || !recs.length) return '多雲';
  const maxW = Math.max(...recs.map((r) => r.wind || 0));
  const maxP = Math.max(...recs.map((r) => r.prec || 0));
  const sumP = recs.reduce((a, r) => a + (r.prec || 0), 0);
  const codes = recs.map((r) => r.code);
  if (maxW >= 62) return '颱風';
  if (codes.some((c) => c === 65 || c === 82 || c >= 95) || maxP >= 7.5 || sumP >= 15) return '大雨';
  if (codes.some((c) => (c >= 51 && c <= 67) || c === 80 || c === 81) || sumP >= 0.5) return '雨';
  if (codes.some((c) => c === 3 || c === 45 || c === 48)) return '陰';
  if (codes.some((c) => c === 2)) return '多雲';
  return '晴';
}

export async function fetchTaipeiWeather(isoDate) {
  const cleanIso = String(isoDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanIso)) {
    return { ok: false, error: '日期格式不正確' };
  }
  const targetMs = new Date(`${cleanIso}T00:00:00+08:00`).getTime();
  const diffDays = Math.floor((Date.now() - targetMs) / 86400000);
  const url = diffDays > 12
    ? `https://archive-api.open-meteo.com/v1/archive?latitude=25.0418&longitude=121.5435&start_date=${cleanIso}&end_date=${cleanIso}&hourly=weather_code,precipitation,temperature_2m,wind_speed_10m&timezone=Asia%2FTaipei`
    : `https://api.open-meteo.com/v1/forecast?latitude=25.0418&longitude=121.5435&past_days=14&forecast_days=3&hourly=weather_code,precipitation,temperature_2m,wind_speed_10m&timezone=Asia%2FTaipei`;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const h = data?.hourly || {};
    const times = h.time || [];
    const codes = h.weather_code || [];
    const precs = h.precipitation || [];
    const temps = h.temperature_2m || [];
    const winds = h.wind_speed_10m || [];
    const am = [], pm = [], dayTemps = [];
    for (let i = 0; i < times.length; i++) {
      const ts = String(times[i] || '');
      if (!ts.startsWith(cleanIso) || codes[i] === null || codes[i] === undefined) continue;
      const hr = parseInt(ts.slice(11, 13), 10);
      const rec = { code: Number(codes[i]), prec: Number(precs[i] || 0), wind: Number(winds[i] || 0) };
      if (hr >= 8 && hr <= 12) am.push(rec);
      else if (hr >= 13 && hr <= 17) pm.push(rec);
      if (hr >= 7 && hr <= 18 && temps[i] !== null && temps[i] !== undefined) dayTemps.push(Number(temps[i]));
    }
    if (!am.length && !pm.length) {
      return { ok: false, error: `${cleanIso} 尚無台北逐時氣象資料` };
    }
    const weatherAM = classifyTaipeiWeatherBucket(am.length ? am : pm);
    const weatherPM = classifyTaipeiWeatherBucket(pm.length ? pm : am);
    const weatherTemp = dayTemps.length ? `${Math.round(Math.min(...dayTemps))}°C～${Math.round(Math.max(...dayTemps))}°C` : '';
    return { ok: true, date: cleanIso, weatherAM, weatherPM, weatherTemp, source: 'Open-Meteo 台北即時氣象' };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
}

export async function probeCloudApi() {
  const apiUrl = getGasApiUrl();
  if (!navigator.onLine) {
    cloudApiStatus = 'offline';
    return { ok: false, status: 'offline', service: '' };
  }
  try {
    const sep = apiUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${apiUrl}${sep}action=ping&_t=${Date.now()}`, { method: 'GET', redirect: 'follow' });
    const text = await res.text();
    const json = tryParseJsonResponse(text);
    if (json && json.ok) {
      cloudApiStatus = 'connected';
      return { ok: true, status: 'connected', service: json.service || '' };
    }
    cloudApiStatus = 'pending_upgrade';
    return { ok: false, status: 'pending_upgrade', service: '' };
  } catch (err) {
    cloudApiStatus = navigator.onLine ? 'pending_upgrade' : 'offline';
    return { ok: false, status: cloudApiStatus, error: err.message || String(err), service: '' };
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
      const dedupedQ = dedupeOfflineQueue(prev.offlineQueue || []);
      next.offlineQueue = dedupedQ;

      if (Array.isArray(data.todos) && data.todos.length) {
        const pendingByKey = new Map();
        const pendingById = new Map();
        dedupedQ.forEach((item) => {
          if (item?.payload?.action === 'updateTodoStatus' && item.payload.todo) {
            const td = item.payload.todo;
            if (td.id) pendingById.set(String(td.id).trim(), td);
            if (td.owner && td.title) {
              pendingByKey.set(`${td.owner}|${td.title}`.replace(/\s+/g, ''), td);
            }
          }
        });
        const cloudIds = new Set();
        const cloudKeys = new Set();
        const mappedCloud = data.todos.map((t) => {
          const idStr = String(t.id || '').trim();
          const nk = `${t.owner || ''}|${t.title || ''}`.replace(/\s+/g, '');
          if (idStr) cloudIds.add(idStr);
          if (nk) cloudKeys.add(nk);
          const pendingOv = pendingById.get(idStr) || pendingByKey.get(nk);
          if (pendingOv) {
            return {
              ...t,
              status: pendingOv.status || t.status,
              latestUpdate: pendingOv.latestUpdate !== undefined ? pendingOv.latestUpdate : t.latestUpdate,
              closedAt: pendingOv.closedAt !== undefined ? pendingOv.closedAt : t.closedAt,
              updatedBy: pendingOv.updatedBy || t.updatedBy,
              overdueDays: Number(t.overdueDays || 0),
              syncState: 'pending'
            };
          }
          return { ...t, overdueDays: Number(t.overdueDays || 0), syncState: 'synced' };
        });
        const localOnly = (prev.todos || []).filter((t) => {
          const idStr = String(t.id || '').trim();
          const nk = `${t.owner || ''}|${t.title || ''}`.replace(/\s+/g, '');
          if (cloudIds.has(idStr) || cloudKeys.has(nk)) return false;
          return idStr.startsWith('TD-') || t.syncState === 'pending' || (t.updatedBy && !String(t.updatedBy).includes('Gmail') && t.updatedBy !== '系統彙整');
        });
        next.todos = [...localOnly, ...mappedCloud];
      }
      if (Array.isArray(data.groupUpdates) && data.groupUpdates.length) {
        next.groupUpdates = data.groupUpdates;
      }
      if (Array.isArray(data.todayHighlights) && data.todayHighlights.length) {
        next.todayHighlights = data.todayHighlights;
      }
      if (Array.isArray(data.calendarEvents) && data.calendarEvents.length) {
        const deletedCalSet = new Set(Array.isArray(prev.settings?.deletedCalendarIds) ? prev.settings.deletedCalendarIds : []);
        next.calendarEvents = mergeSheetRecords(prev.calendarEvents || [], data.calendarEvents, []).filter((c) => !deletedCalSet.has(c.id));
      }
      if (data.cableProgress && typeof data.cableProgress === 'object') {
        next.cableProgress = { ...(prev.cableProgress || {}), ...data.cableProgress };
      }
      const cloudDeliv = (data.deliveryLogs && typeof data.deliveryLogs === 'object') ? { ...data.deliveryLogs } : {};
      const pendingDeliv = {};
      dedupedQ.forEach((item) => {
        if (item?.payload?.action === 'updateDeliveryLog' && item.payload.record?.id) {
          pendingDeliv[item.payload.record.id] = item.payload.record;
        } else if (item?.payload?.action === 'saveRecord' && item?.payload?.sheetName === '設備進貨CheckList' && item.payload.record?.id) {
          pendingDeliv[item.payload.record.id] = item.payload.record;
        }
      });
      if (Object.keys(cloudDeliv).length || Object.keys(pendingDeliv).length) {
        next.deliveryLogs = { ...(prev.deliveryLogs || {}), ...cloudDeliv, ...pendingDeliv };
      }
      const cloudPipeGrid = (data.pipePressureGrid && typeof data.pipePressureGrid === 'object')
        ? { ...data.pipePressureGrid }
        : {};
      const fallbackPipeRows = data.sheets?.['管路試壓進度表'] || data.records?.['管路試壓進度表'];
      if (Array.isArray(fallbackPipeRows)) {
        fallbackPipeRows.forEach((r) => {
          const k = r.key || r.id || (r.floor && r.system ? `${r.floor}|${r.system}` : '');
          if (k && !cloudPipeGrid[k]) cloudPipeGrid[k] = { ...r, key: k };
        });
      }
      const pendingPipe = {};
      dedupedQ.forEach((item) => {
        if (item?.payload?.action === 'updatePipePressure' && item.payload.record?.key) {
          pendingPipe[item.payload.record.key] = item.payload.record;
        } else if (item?.payload?.action === 'saveRecord' && item?.payload?.sheetName === '管路試壓進度表' && item.payload.record?.key) {
          pendingPipe[item.payload.record.key] = item.payload.record;
        }
      });
      if (Object.keys(cloudPipeGrid).length || Object.keys(pendingPipe).length) {
        next.pipePressureGrid = { ...(prev.pipePressureGrid || {}), ...cloudPipeGrid, ...pendingPipe };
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
        const pendingBlk = new Map();
        dedupedQ.forEach((item) => {
          if (item?.payload?.action === 'saveRecord' && item?.payload?.sheetName === '阻礙與時程提醒' && item.payload.record?.id) {
            pendingBlk.set(item.payload.record.id, item.payload.record);
          }
        });
        next.blockers = data.blockers.map((b) => {
          const pov = pendingBlk.get(b.id);
          return pov ? { ...b, ...pov, syncState: 'pending' } : b;
        });
      }
      if (Array.isArray(data.billingRows) && data.billingRows.length) {
        const prevBilling = prev.billing || {};
        const prevById = new Map((prevBilling.items || []).map((x) => [x.id, x]));
        let metaRow = null;
        const parsedItems = [];
        data.billingRows.forEach((r) => {
          if (String(r.id || '').trim() === 'BILLING_META') {
            metaRow = r;
          } else if (r.id) {
            const cObj = safeJsonParse(r.cellsJson, {});
            parsedItems.push({
              id: r.id,
              rowNo: Number(r.rowNo || 0),
              part: r.part || '壹',
              majorNo: r.majorNo || '',
              majorName: r.majorName || '',
              majorWeightPct: Number(r.majorWeightPct || prevById.get(r.id)?.majorWeightPct || 0),
              subNo: r.subNo || '',
              subName: r.subName || '',
              subWeightPct: Number(r.subWeightPct || 0),
              itemNo: r.itemNo || '',
              itemName: r.itemName || '',
              totalPeriods: Number(r.totalPeriods || 1),
              stagePct: Number(r.stagePct ?? 100),
              prevPeriods: Number(r.prevPeriods || 0),
              currentPeriods: Number(r.currentPeriods || 0),
              baseGrayCount: Number(cObj.baseGrayCount ?? 0),
              note: r.note || '',
              cells: Array.isArray(cObj.cells) ? cObj.cells : []
            });
          }
        });
        if (parsedItems.length) {
          const metaObj = metaRow ? safeJsonParse(metaRow.cellsJson, {}) : {};
          const keepSet = new Set(['current', 'plan_m1', 'plan_m2', 'plan_m3', 'inspected', 'built_uninspected', 'disputed']);
          const keepLocalDraft = Boolean(prevBilling.hasLocalDraft);
          const mergedItems = parsedItems.map((it) => {
            if (!keepLocalDraft) return it;
            const pIt = prevById.get(it.id);
            if (!pIt || !Array.isArray(pIt.cells)) return it;
            return {
              ...it,
              cells: it.cells.map((c, idx) => {
                if (c.status === 'none' && pIt.cells[idx] && keepSet.has(pIt.cells[idx].status)) {
                  return { ...c, status: pIt.cells[idx].status };
                }
                return c;
              })
            };
          });
          if (metaObj.fieldPermissions && typeof metaObj.fieldPermissions === 'object') {
            next.settings = {
              ...next.settings,
              fieldPermissions: {
                ...(next.settings?.fieldPermissions || {}),
                ...metaObj.fieldPermissions
              }
            };
          }
          next.billing = {
            periodLabel: metaObj.periodLabel || prevBilling.periodLabel || '第 31 期 (2026/12)',
            snapshotDate: metaObj.snapshotDate || prevBilling.snapshotDate || '2026/12/15',
            planMonths: Array.isArray(metaObj.planMonths) && metaObj.planMonths.length === 3 ? metaObj.planMonths : (prevBilling.planMonths || ['2027/01', '2027/02', '2027/03']),
            hasLocalDraft: false,
            updatedAt: metaRow?.updatedAt || data.syncedAt || nowTimestamp(),
            updatedBy: metaObj.updatedBy || 'Google 試算表同步',
            items: mergedItems
          };
        }
      }
      if (Array.isArray(data.planNotes) && data.planNotes.length) {
        const cloudPlans = mergeSheetRecords(prev.planNotes, data.planNotes, [
          ['pinsJson', 'pins', []],
          ['strokesJson', 'strokes', []]
        ]);
        const prevMap = new Map((prev.planNotes || []).map((p) => [p.id, p]));
        next.planNotes = cloudPlans.map((cp) => {
          const lp = prevMap.get(cp.id);
          return (lp && lp.dirty) ? lp : cp;
        });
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
        const laborByDate = new Map();
        (next.vendorLaborLogs || []).forEach((l) => {
          if (!l.date) return;
          if (!laborByDate.has(l.date)) laborByDate.set(l.date, []);
          laborByDate.get(l.date).push({
            owner: l.owner || '',
            vendor: l.vendor || '',
            system: l.system || '',
            workItem: l.workItem || '',
            planned: Number(l.planned || 0),
            actual: Number(l.actual || 0)
          });
        });
        const optNum = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
        next.diaries = cloudDiaries.map((d) => {
          const prevD = seedById.get(d.id);
          const entriesFromLabor = d.date ? laborByDate.get(d.date) : null;
          const base = (entriesFromLabor && entriesFromLabor.length)
            ? { ...d, vendorEntries: entriesFromLabor }
            : ((!d.vendorEntries && prevD?.vendorEntries) ? { ...d, vendorEntries: prevD.vendorEntries } : d);
          return {
            ...base,
            weatherTemp: base.weatherTemp || prevD?.weatherTemp || '',
            mgmtEng: optNum(base.mgmtEng) ?? optNum(prevD?.mgmtEng),
            mgmtQa: optNum(base.mgmtQa) ?? optNum(prevD?.mgmtQa),
            mgmtHse: optNum(base.mgmtHse) ?? optNum(prevD?.mgmtHse),
            mgmtTotal: optNum(base.mgmtTotal) ?? optNum(prevD?.mgmtTotal),
            workerTotal: optNum(base.workerTotal) ?? optNum(prevD?.workerTotal),
            workerMgmtRatio: optNum(base.workerMgmtRatio) ?? optNum(prevD?.workerMgmtRatio)
          };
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
  const key = getQueueEntityKey(payload);
  const newItem = {
    qid: 'Q-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    queuedAt: nowTimestamp(),
    payload
  };
  saveState((prev) => {
    const filtered = key
      ? (prev.offlineQueue || []).filter((it) => getQueueEntityKey(it?.payload) !== key)
      : (prev.offlineQueue || []);
    return {
      ...prev,
      offlineQueue: dedupeOfflineQueue([...filtered, newItem])
    };
  }, 'queue');
}

export async function flushOfflineQueue() {
  const state = getState();
  const deduped = dedupeOfflineQueue(state.offlineQueue || []);
  if (deduped.length !== (state.offlineQueue || []).length) {
    saveState((prev) => ({ ...prev, offlineQueue: deduped }), 'queue-dedupe');
  }
  if (!navigator.onLine) {
    cloudApiStatus = 'offline';
    return { flushed: 0, remaining: deduped.length, offline: true };
  }
  if (!deduped.length) {
    return { flushed: 0, remaining: 0 };
  }

  // Fast-fail health probe (<1s) before attempting bulk POSTs
  const probe = await probeCloudApi();
  if (!probe.ok) {
    return {
      flushed: 0,
      remaining: deduped.length,
      pendingUpgrade: probe.status === 'pending_upgrade',
      offline: probe.status === 'offline'
    };
  }

  let remaining = [];
  const flushedTodoKeys = new Set();
  const flushedTodoIds = new Set();

  const batchRes = await postToGas(
    { action: 'batchSync', items: deduped.map((q) => q.payload) },
    { queueOnFailure: false }
  );

  if (batchRes && batchRes.ok && Array.isArray(batchRes.results)) {
    deduped.forEach((item, idx) => {
      const r = batchRes.results[idx];
      if (r && r.ok) {
        if (item.payload?.action === 'updateTodoStatus' && item.payload.todo) {
          const td = item.payload.todo;
          if (td.id) flushedTodoIds.add(String(td.id).trim());
          if (td.owner && td.title) flushedTodoKeys.add(`${td.owner}|${td.title}`.replace(/\s+/g, ''));
        }
      } else {
        remaining.push({ ...item, lastError: (r && r.error) || '試算表寫入驗證未通過' });
      }
    });
  } else {
    // Fallback sequentially for legacy v4.0 JSON API without batchSync
    for (const item of deduped) {
      const res = await postToGas(item.payload, { queueOnFailure: false });
      if (res && res.ok) {
        if (item.payload?.action === 'updateTodoStatus' && item.payload.todo) {
          const td = item.payload.todo;
          if (td.id) flushedTodoIds.add(String(td.id).trim());
          if (td.owner && td.title) flushedTodoKeys.add(`${td.owner}|${td.title}`.replace(/\s+/g, ''));
        }
      } else {
        remaining.push({ ...item, lastError: (res && res.error) || '寫入失敗' });
      }
    }
  }

  const flushed = deduped.length - remaining.length;
  saveState((prev) => ({
    ...prev,
    offlineQueue: remaining,
    todos: flushedTodoKeys.size || flushedTodoIds.size
      ? (prev.todos || []).map((t) => {
          const nk = `${t.owner || ''}|${t.title || ''}`.replace(/\s+/g, '');
          if (flushedTodoIds.has(String(t.id || '').trim()) || flushedTodoKeys.has(nk)) {
            return { ...t, syncState: 'synced' };
          }
          return t;
        })
      : prev.todos
  }), 'queue-flush');

  if (flushed > 0) {
    await syncFromCloud({ nocache: true });
  }
  return {
    flushed,
    remaining: remaining.length,
    errors: remaining.map((x) => ({ qid: x.qid, error: x.lastError || '未知錯誤' })),
    pendingUpgrade: false
  };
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

export async function saveBillingToCloud(billingData) {
  const perms = billingData?.fieldPermissions || getState().settings?.fieldPermissions || null;
  return postToGas(
    {
      action: 'adminSaveBillingData',
      billing: { ...billingData, fieldPermissions: perms }
    },
    { queueOnFailure: false }
  );
}

