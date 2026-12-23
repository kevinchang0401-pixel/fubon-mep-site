/**
 * ==========================================================================
 * YKE 工程助理 — 洋基工程 EPC 統包平台 Google Apps Script 後端 API (v4.4)
 * --------------------------------------------------------------------------
 * 100% 向下相容原「台北富邦_工地現況看板」試算表並維持完全相同 /exec 部署網址：
 *   Spreadsheet ID: 15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI
 *   GitHub Pages 前端網址: https://kevinchang0401-pixel.github.io/fubon-mep-site/
 *
 * 原地升級維持原 /exec 網址方式：
 *   Apps Script -> 部署 -> 管理部署作業 -> 點擊原部署「編輯（鉛筆）」-> 版本選「建立新版本」-> 部署
 *
 * v4.4 重大升級：
 *   1. 「廠商 × 日期」出工矩陣自動同步（每日紀錄或 Gmail 出工同步後自動更新「廠商出工矩陣表」）
 *   2. 新增無金額版「工程計價比例表」（支援三個月請款預測／已查驗／業主不同意，且僅限管理者上傳覆寫）
 *   3. 支援「阻礙與時程提醒」一鍵／批次銷案寫回與「平面巡查紀錄」手繪筆跡存檔同步
 * ==========================================================================
 */

const SPREADSHEET_ID = '15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI';
const SITE_URL = 'https://kevinchang0401-pixel.github.io/fubon-mep-site/';
const PHOTO_FOLDER_NAME = '台北富邦_工地現況照片';
const CACHE_TTL_SEC = 60;
const CACHE_CHUNK_SIZE = 85000;
const REPORT_EXCLUDE_QUERY = '-subject:"【YKE 自主檢查" -subject:"【Y2225701" -subject:"施工日誌" -subject:"自主檢查" -subject:"WIR" -subject:"NCR" -subject:"紅黃燈追蹤摘要"';

const FIELD_WRITABLE_SHEETS = [
  '每日紀錄', '自主檢查', '查驗紀錄', '缺失改善', '試水試壓',
  '進料與設備月曆', '每日廠商出工統計', '送審追蹤紀錄',
  '阻礙與時程提醒', '平面巡查紀錄'
];

const EXT_SCHEMAS = {
  '會議記錄彙整': ['id', 'title', 'date', 'host', 'topicsJson', 'blockersJson', 'summary', 'itemsJson'],
  '主辦待辦事項': ['id', 'dept', 'owner', 'systemGroup', 'vendor', 'raiseDate', 'title', 'overdueDays', 'status', 'latestUpdate', 'process', 'closedAt', 'updatedBy'],
  '群組動態與重點': ['id', 'type', 'groupName', 'topic', 'content', 'reportDate'],
  '進料與設備月曆': ['id', 'startDate', 'endDate', 'timeSlot', 'category', 'floor', 'resource', 'system', 'vendor', 'owner', 'title', 'status', 'note', 'createdBy'],
  '每日廠商出工統計': ['id', 'date', 'owner', 'vendor', 'system', 'workItem', 'planned', 'actual', 'diff', 'source'],
  '送審追蹤紀錄': ['id', 'srNo', 'title', 'owner', 'system', 'submitDate', 'statusCategory', 'statusDetail', 'overdueDays', 'process', 'latestUpdate', 'docUrl', 'updatedBy'],
  '品管管制總表': ['id', 'category', 'date', 'owner', 'vendor', 'system', 'floor', 'title', 'status', 'overdueDays', 'itemsJson', 'detail', 'latestUpdate'],
  '阻礙與時程提醒': ['id', 'groupType', 'severity', 'floor', 'system', 'owner', 'vendor', 'title', 'status', 'dateWindow', 'detail', 'latestUpdate', 'closedAt', 'updatedBy'],
  '工程計價比例表': ['id', 'rowNo', 'part', 'majorNo', 'majorName', 'subNo', 'subName', 'itemNo', 'itemName', 'totalPeriods', 'subWeightPct', 'stagePct', 'prevPeriods', 'currentPeriods', 'cumPeriods', 'prevBilledPct', 'cellsJson', 'note', 'updatedAt'],
  '平面巡查紀錄': ['id', 'floor', 'title', 'imageUrl', 'driveUrl', 'pinsJson', 'strokesJson', 'updatedBy', 'updatedAt'],
  '圖面規範連結': ['id', 'category', 'system', 'floor', 'title', 'isFolder', 'folder', 'url'],
  '設備管材規格標準': ['id', 'template', 'system', 'category', 'name', 'specValue', 'unit', 'qty100R2', 'qtyAdd', 'acceptanceRule', 'minVal', 'maxVal', 'measureUnit', 'checkTemplateId'],
  '樓層設備知識庫': ['id', 'system', 'subSystem', 'category', 'name', 'spec', 'unit', 'qty100R2', 'qtyAdd', 'floorsJson', 'floorSummary', 'acceptanceRule', 'minVal', 'maxVal', 'measureUnit', 'checkTemplateId'],
  '管理者校正警示': ['id', 'severity', 'source', 'issue', 'suggestion', 'status'],
  '後台歷史備份': ['備份時間', '工作表', '鍵值', '動作', '操作角色', '操作者', '變更前舊值', '變更後新值'],
  '每日紀錄': ['id', 'date', 'weatherAM', 'weatherPM', 'workStatus', 'workforceJson', 'machineryJson', 'workDone', 'issues', 'tomorrowPlan', 'reporter', 'photosJson', 'updatedAt', 'weatherTemp', 'mgmtEng', 'mgmtQa', 'mgmtHse', 'mgmtTotal', 'workerTotal', 'workerMgmtRatio'],
  '自主檢查': ['id', 'code', 'templateId', 'title', 'system', 'floor', 'location', 'vendor', 'subVendor', 'date', 'stage', 'itemsJson', 'failCount', 'status', 'inspector', 'reviewer', 'updatedAt', 'createdBy'],
  '查驗紀錄': ['id', 'wirNo', 'title', 'system', 'floor', 'date', 'inspector', 'instrumentNo', 'result', 'itemsJson', 'notes', 'updatedAt'],
  '缺失改善': ['id', 'ncrNo', 'source', 'system', 'floor', 'location', 'vendor', 'description', 'dueDate', 'status', 'fixNote', 'closedDate', 'beforePhoto', 'afterPhoto', 'updatedAt'],
  '試水試壓': ['id', 'floor', 'scope', 'system', 'plannedDate', 'actualDate', 'status', 'wirNo', 'note', 'updatedAt'],
  '寄件名單': ['群組', '單位/系統', '姓名', 'Email', '預設副本'],
  '報表寄送紀錄': ['寄送時間', '報表類型', '主旨', '收件人', '副本', '寄件人', '狀態']
};

function onOpen() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('🏗️ YKE 工程助理')
      .addItem('📥 立即偵測近2日寄信更新（待辦＋會議＋出工＋月曆＋品管＋阻礙）', 'runManualGmailReportSyncMenu')
      .addItem('⚡ 啟用寄信自動更新（每 10 分鐘偵測）', 'runSetupAutoEmailSyncMenu')
      .addItem('🔒 鎖定雲端圖面／規範／送審／計畫書「禁止下載」', 'runLockDriveFilesReadOnlyMenu')
      .addItem('🔍 查看目前自動同步狀態', 'showGmailSyncStatusMenu')
      .addToUi();
  } catch (err) {}
}

function runManualGmailReportSyncMenu() {
  const res = syncDailyGeminiReportsFromGmail('試算表手動觸發', { onlyIfNew: false });
  SpreadsheetApp.getUi().alert(
    '✅ 已完成近 2 日寄信報告全量同步\n\n' +
    '• 會議與週報更新：' + (res.meetingsUpdated || 0) + ' 場\n' +
    '• 待辦事項合併：' + (res.todosMerged || 0) + ' 筆（自動保留手機結案狀態）\n' +
    '• 出工明細更新：' + (res.laborUpdated || 0) + ' 筆\n' +
    '• 月曆／送審／品管／阻礙：' + (res.calendarUpdated || 0) + ' / ' + (res.submittalsUpdated || 0) + ' / ' + (res.qaUpdated || 0) + ' / ' + (res.blockersUpdated || 0) + ' 筆'
  );
}

function runSetupAutoEmailSyncMenu() {
  const res = setupAutoReportEmailSync();
  const init = res.initialSync || {};
  SpreadsheetApp.getUi().alert(
    '⚡ 已啟用擁有者寄信自動更新！\n\n' +
    '• 自動偵測頻率：每 ' + res.intervalMinutes + ' 分鐘檢查近 2 日最新報告信件\n' +
    '• 每日定時備援：每日 ' + res.dailyBackupHour + '\n' +
    '• 本次初次同步：會議 ' + (init.meetingsUpdated || 0) + ' 場 / 待辦 ' + (init.todosMerged || 0) + ' 筆 / 出工 ' + (init.laborUpdated || 0) + ' 筆'
  );
}

function showGmailSyncStatusMenu() {
  const meta = getGmailSyncMeta_();
  SpreadsheetApp.getUi().alert(
    '🔍 YKE 寄信自動同步狀態 (v4.4)\n\n' +
    '• 背景排程啟用：' + (meta.triggerEnabledAt || '尚未啟用（請點擊「⚡ 啟用寄信自動更新」）') + '\n' +
    '• 最近信件同步：' + (meta.lastSyncAt || '尚無紀錄') + '\n' +
    '• 最近同步統計：' + (meta.lastSyncCounts || '—') + '\n' +
    '• 會議報告主旨：' + (meta.lastMtgSubject || '—') + '\n' +
    '• 待辦報告主旨：' + (meta.lastTodoSubject || '—') + '\n' +
    '• 每日彙報主旨：' + (meta.lastDailySubject || '—')
  );
}

function getSpreadsheet_() {
  try {
    if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (err) {}
  return SpreadsheetApp.getActiveSpreadsheet();
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function normalizePassword_(val) {
  return String(val === undefined || val === null ? '' : val).trim().replace(/^(\d+)\.0+$/, '$1');
}

function formatDateTime_(val) {
  if (!val) return '';
  if (val instanceof Date) return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  return String(val).trim();
}

function formatDateCell_(val) {
  if (!val) return '';
  if (val instanceof Date) return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy/MM/dd');
  return String(val).trim();
}

function getSettingsMeta_(ss) {
  const sheet = ss.getSheetByName('設定');
  if (!sheet) return { requirePassword: false, password: '', activeTemplate: 'office_mep', reportSender: '' };
  const vals = sheet.getDataRange().getValues();
  let password = '';
  let requirePassword = true;
  let activeTemplate = 'office_mep';
  let reportSender = '';
  for (let i = 1; i < vals.length; i++) {
    const k = String(vals[i][0] || '').trim();
    const v = String(vals[i][1] || '').trim();
    if (k.indexOf('密碼') >= 0 && k.indexOf('需要') < 0) {
      password = normalizePassword_(v);
    } else if (k.indexOf('需要密碼') >= 0) {
      requirePassword = (v === '是' || v.toUpperCase() === 'TRUE' || v === '1');
    } else if (k.indexOf('系統模板模式') >= 0 && v) {
      activeTemplate = v;
    } else if (k.indexOf('報告寄件者') >= 0 && v) {
      reportSender = v;
    }
  }
  return { requirePassword: requirePassword, password: password, activeTemplate: activeTemplate, reportSender: reportSender };
}

function isAdminPasswordValid_(ss, providedPassword) {
  const meta = getSettingsMeta_(ss);
  if (!meta.password) return false;
  return normalizePassword_(providedPassword) === normalizePassword_(meta.password);
}

function ensureExtSheet_(ss, name) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    const headers = EXT_SCHEMAS[name];
    if (headers && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#e2e8f0');
      sheet.setFrozenRows(1);
    }
  } else {
    const headers = EXT_SCHEMAS[name];
    if (headers && headers.length && sheet.getLastRow() >= 1) {
      const curLastCol = Math.max(sheet.getLastColumn(), 1);
      const curHdrs = sheet.getRange(1, 1, 1, curLastCol).getValues()[0].map(function (h) { return String(h || '').trim(); });
      if (curHdrs.length < headers.length) {
        for (let c = curHdrs.length; c < headers.length; c++) {
          sheet.getRange(1, c + 1).setValue(headers[c]).setFontWeight('bold').setBackground('#e2e8f0');
        }
      }
    }
  }
  return sheet;
}

function appendAuditBackup_(ss, sheetName, keyVal, actionName, roleName, actorName, oldVal, newVal) {
  try {
    const sheet = ensureExtSheet_(ss, '後台歷史備份');
    const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss');
    sheet.appendRow([
      nowStr,
      String(sheetName || ''),
      String(keyVal || ''),
      String(actionName || ''),
      String(roleName || '現場人員'),
      String(actorName || '未具名'),
      String(oldVal || '').substring(0, 500),
      String(newVal || '').substring(0, 500)
    ]);
  } catch (err) {}
}

function readSheetObjects_(sheet, dateFields) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return [];
  const values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const headers = values[0].map(function (h) { return String(h || '').trim(); });
  const out = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    let hasValue = false;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c];
      if (!key) continue;
      let cell = row[c];
      if (cell !== '' && cell !== null && cell !== undefined) hasValue = true;
      if (cell instanceof Date) {
        cell = (dateFields && dateFields.indexOf(key) >= 0) ? formatDateCell_(cell) : formatDateTime_(cell);
      } else if (cell === null || cell === undefined) {
        cell = '';
      } else {
        cell = String(cell);
      }
      obj[key] = cell;
    }
    if (hasValue) out.push(obj);
  }
  return out;
}

function getCachedPayload_() {
  try {
    const cache = CacheService.getScriptCache();
    const countStr = cache.get('yke_all_chunks');
    if (!countStr) return null;
    const count = parseInt(countStr, 10);
    if (!count || count < 1) return null;
    const keys = [];
    for (let i = 0; i < count; i++) keys.push('yke_all_' + i);
    const map = cache.getAll(keys);
    let full = '';
    for (let i = 0; i < count; i++) {
      if (!map['yke_all_' + i]) return null;
      full += map['yke_all_' + i];
    }
    return full;
  } catch (err) { return null; }
}

function setCachedPayload_(jsonStr) {
  try {
    if (!jsonStr || jsonStr.length > 1500000) return;
    const cache = CacheService.getScriptCache();
    const chunks = [];
    for (let i = 0; i < jsonStr.length; i += CACHE_CHUNK_SIZE) {
      chunks.push(jsonStr.substring(i, i + CACHE_CHUNK_SIZE));
    }
    const payload = { 'yke_all_chunks': String(chunks.length) };
    for (let i = 0; i < chunks.length; i++) payload['yke_all_' + i] = chunks[i];
    cache.putAll(payload, CACHE_TTL_SEC);
  } catch (err) {}
}

function invalidateCache_() {
  try {
    const cache = CacheService.getScriptCache();
    const countStr = cache.get('yke_all_chunks');
    const keys = ['yke_all_chunks'];
    const count = parseInt(countStr || '0', 10);
    for (let i = 0; i < count; i++) keys.push('yke_all_' + i);
    cache.removeAll(keys);
  } catch (err) {}
}

function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const action = String(params.action || '').trim();

  if (!action) {
    const html = '<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">' +
      '<meta http-equiv="refresh" content="0;url=' + SITE_URL + '">' +
      '<title>YKE 工程助理｜台北富邦 Y2225701</title>' +
      '<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0b151e;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center;}' +
      '.card{background:#132333;border:1px solid #00b894;border-radius:14px;padding:28px;max-width:420px;width:100%;}' +
      'a.btn{display:inline-block;margin-top:16px;padding:12px 24px;background:#00b894;color:#0b151e;font-weight:800;border-radius:8px;text-decoration:none;}</style>' +
      '</head><body><div class="card"><h2>🏗️ YKE 工程助理 v4.4 已啟動</h2>' +
      '<p>本網址已升級為高速 PWA 平台並繼續連動本試算表資料庫，正在前往最新系統畫面...</p>' +
      '<a class="btn" href="' + SITE_URL + '">立即進入 YKE 工程助理 ↗</a></div>' +
      '<script>try{window.top.location.replace("' + SITE_URL + '");}catch(err){window.location.href="' + SITE_URL + '";}</script>' +
      '</body></html>';
    return HtmlService.createHtmlOutput(html)
      .setTitle('YKE 工程助理｜台北富邦 Y2225701')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }

  if (action === 'ping') {
    return jsonOut_({
      ok: true,
      service: 'YKE-EPC-Y2225701-API-v4.4',
      timestamp: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss')
    });
  }

  if (action === 'getAll') {
    if (!params.nocache) {
      const cached = getCachedPayload_();
      if (cached) return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
    }

    const ss = getSpreadsheet_();
    const meta = getSettingsMeta_(ss);

    const boardRows = readSheetObjects_(ss.getSheetByName('現況看板'), []).filter(function (r) {
      return r['樓層'] && r['區域'];
    });
    const basementRows = readSheetObjects_(ss.getSheetByName('地下室看板'), ['土建移交時間']).filter(function (r) {
      return r['樓層'] && r['區域'];
    });
    const floorPlans = readSheetObjects_(ss.getSheetByName('地下室平面圖'), []);
    const historyRows = readSheetObjects_(ss.getSheetByName('歷史紀錄'), []).slice(-100).reverse();

    const meetings = readSheetObjects_(ss.getSheetByName('會議記錄彙整'), []);
    const todos = readSheetObjects_(ss.getSheetByName('主辦待辦事項'), []);
    const groupAll = readSheetObjects_(ss.getSheetByName('群組動態與重點'), []);
    const todayHighlights = [];
    const groupUpdates = [];
    for (let i = 0; i < groupAll.length; i++) {
      const gRow = groupAll[i];
      if (gRow.type === 'highlight' && gRow.content) {
        todayHighlights.push(gRow.content);
      } else if (gRow.groupName || gRow.content) {
        groupUpdates.push({ group: gRow.groupName || '', topic: gRow.topic || '', conclusion: gRow.content || '', reportDate: gRow.reportDate || '' });
      }
    }

    const calendarEvents = readSheetObjects_(ss.getSheetByName('進料與設備月曆'), ['startDate', 'endDate']);
    const vendorLaborLogs = readSheetObjects_(ss.getSheetByName('每日廠商出工統計'), ['date']);
    const submittals = readSheetObjects_(ss.getSheetByName('送審追蹤紀錄'), []);
    const qaItems = readSheetObjects_(ss.getSheetByName('品管管制總表'), []);
    const blockers = readSheetObjects_(ss.getSheetByName('阻礙與時程提醒'), ['closedAt']);
    const billingRows = readSheetObjects_(ss.getSheetByName('工程計價比例表'), []);
    const planNotes = readSheetObjects_(ss.getSheetByName('平面巡查紀錄'), []);

    const docsCatalog = readSheetObjects_(ss.getSheetByName('圖面規範連結'), []);
    const equipSpecs = readSheetObjects_(ss.getSheetByName('設備管材規格標準'), []);
    const floorEquipment = readSheetObjects_(ss.getSheetByName('樓層設備知識庫'), []);
    const auditLogs = readSheetObjects_(ss.getSheetByName('後台歷史備份'), []).slice(-60).reverse();

    const diaries = readSheetObjects_(ss.getSheetByName('每日紀錄'), ['date']);
    const selfChecks = readSheetObjects_(ss.getSheetByName('自主檢查'), ['date']);
    const inspections = readSheetObjects_(ss.getSheetByName('查驗紀錄'), ['date']);
    const defects = readSheetObjects_(ss.getSheetByName('缺失改善'), ['dueDate', 'closedDate']);
    const pressureMatrix = readSheetObjects_(ss.getSheetByName('試水試壓'), ['plannedDate', 'actualDate']);
    const recipients = readSheetObjects_(ss.getSheetByName('寄件名單'), []);
    const mailLogs = readSheetObjects_(ss.getSheetByName('報表寄送紀錄'), []).slice(-30).reverse();

    const result = {
      ok: true,
      syncedAt: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss'),
      requirePassword: meta.requirePassword,
      activeTemplate: meta.activeTemplate,
      gmailSyncMeta: getGmailSyncMeta_(),
      boardRows: boardRows,
      basementRows: basementRows,
      floorPlans: floorPlans,
      historyRows: historyRows,
      meetings: meetings,
      todos: todos,
      todayHighlights: todayHighlights,
      groupUpdates: groupUpdates,
      calendarEvents: calendarEvents,
      vendorLaborLogs: vendorLaborLogs,
      submittals: submittals,
      qaItems: qaItems,
      blockers: blockers,
      billingRows: billingRows,
      planNotes: planNotes,
      docsCatalog: docsCatalog,
      equipSpecs: equipSpecs,
      floorEquipment: floorEquipment,
      auditLogs: auditLogs,
      diaries: diaries,
      selfChecks: selfChecks,
      inspections: inspections,
      defects: defects,
      pressureMatrix: pressureMatrix,
      recipients: recipients,
      mailLogs: mailLogs,
      cableProgress: readCableProgress_(ss),
      pipePressureGrid: readPipePressureGrid_(ss),
      deliveryLogs: readDeliveryLogs_(ss)
    };

    const jsonStr = JSON.stringify(result);
    setCachedPayload_(jsonStr);
    return ContentService.createTextOutput(jsonStr).setMimeType(ContentService.MimeType.JSON);
  }

  return jsonOut_({ ok: false, error: 'Unsupported GET action: ' + action });
}

function uploadPhotoToDrive_(base64DataUrl, prefixName) {
  if (!base64DataUrl || typeof base64DataUrl !== 'string') return '';
  if (base64DataUrl.indexOf('http') === 0) return base64DataUrl;
  const match = base64DataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return '';

  const mimeType = match[1];
  const rawBytes = Utilities.base64Decode(match[2]);
  const ext = mimeType.indexOf('png') >= 0 ? 'png' : 'jpg';
  const fileName = (prefixName || 'MEP_Photo') + '_' +
    Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyyMMdd_HHmmss') + '.' + ext;
  const blob = Utilities.newBlob(rawBytes, mimeType, fileName);

  const folders = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(PHOTO_FOLDER_NAME);
  const file = folder.createFile(blob);
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {}
  return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1200';
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '').trim();
    const ss = getSpreadsheet_();
    const actor = String(body.actorName || body['更新者'] || '現場人員').trim();
    const adminValid = isAdminPasswordValid_(ss, body.password);

    if (action === 'verifyPassword') {
      const out = { ok: true, valid: adminValid };
      if (adminValid) {
        out.adminAuditItems = readSheetObjects_(ss.getSheetByName('管理者校正警示'), []);
      }
      return jsonOut_(out);
    }

    if (action === 'ocrPhotoWatermark') {
      return jsonOut_(handleOcrPhotoWatermark_(body, adminValid));
    }

    if (
      action === 'adminSaveTemplate' ||
      action === 'adminSaveBillingData' ||
      action === 'adminSaveDoc' ||
      action === 'adminSaveSpec' ||
      action === 'adminSaveFloorEquip' ||
      action === 'adminSaveAudit' ||
      action === 'adminSyncGmailReports' ||
      action === 'adminSetupDailyTrigger' ||
      action === 'adminLockDriveReadOnly'
    ) {
      if (!adminValid) {
        return jsonOut_({ ok: false, error: '此項目僅限管理者修改，請先於右上角驗證管理者密碼' });
      }
      if (action === 'adminSaveBillingData') {
        const res = handleAdminSaveBillingData_(ss, body.billing, actor);
        invalidateCache_();
        return jsonOut_(res);
      }
      if (action === 'adminSaveTemplate') {
        const res = handleAdminSaveTemplate_(ss, body.template, actor);
        invalidateCache_();
        return jsonOut_(res);
      }
      if (action === 'adminSaveDoc') {
        const res = handleUpsertExt_(ss, '圖面規範連結', body.doc, '管理者', actor);
        invalidateCache_();
        return jsonOut_(res);
      }
      if (action === 'adminSaveSpec') {
        const res = handleUpsertExt_(ss, '設備管材規格標準', body.spec, '管理者', actor);
        invalidateCache_();
        return jsonOut_(res);
      }
      if (action === 'adminSaveFloorEquip') {
        const res = handleUpsertExt_(ss, '樓層設備知識庫', body.item, '管理者', actor);
        invalidateCache_();
        return jsonOut_(res);
      }
      if (action === 'adminSaveAudit') {
        const res = handleUpsertExt_(ss, '管理者校正警示', body.item, '管理者', actor);
        invalidateCache_();
        return jsonOut_(res);
      }
      if (action === 'adminSyncGmailReports') {
        const res = syncDailyGeminiReportsFromGmail(actor, { onlyIfNew: false, days: Number(body.days || 14) });
        return jsonOut_(res);
      }
      if (action === 'adminSetupDailyTrigger') {
        const res = setupDailyGeminiSyncTrigger();
        return jsonOut_(res);
      }
      if (action === 'adminLockDriveReadOnly') {
        const res = lockProtectedDriveFilesReadOnly(actor);
        return jsonOut_(res);
      }
    }

    if (
      action === 'updateBoardCell' ||
      action === 'updateBasementCell' ||
      action === 'updateTodoStatus' ||
      action === 'saveRecord' ||
      action === 'deleteSelfCheck'
    ) {
      const res = dispatchFieldPostAction_(ss, action, body, actor, adminValid);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'updateCableStatus') {
      const res = upsertCableRow_(ss, body.cable || {}, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'syncCableAll') {
      const res = syncCableSheets_(ss, body.cableProgress || {}, body.summaryMatrix || {}, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'updateDeliveryLog') {
      const res = upsertDeliveryRow_(ss, body.record || {}, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'syncDeliveryAll') {
      const res = syncDeliverySheet_(ss, body.deliveryLogs || {}, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'updatePipePressure') {
      const res = upsertPipePressureRow_(ss, body.record || {}, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'syncPipePressureAll') {
      const res = syncPipePressureSheet_(ss, body.grid || {}, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'syncLaborFromGmail') {
      const res = syncLaborAndWeatherOnly_(ss, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'batchSync') {
      const items = Array.isArray(body.items) ? body.items : [];
      const results = [];
      let flushedCount = 0;
      let failedCount = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i] || {};
        const subAct = String(it.action || '').trim();
        const subActor = String(it.actorName || it['更新者'] || actor || '現場人員').trim();
        const subAdmin = it.password ? isAdminPasswordValid_(ss, it.password) : adminValid;
        try {
          const r = dispatchFieldPostAction_(ss, subAct, it, subActor, subAdmin);
          results.push(r);
          if (r && r.ok) flushedCount += 1;
          else failedCount += 1;
        } catch (itemErr) {
          failedCount += 1;
          results.push({ ok: false, action: subAct, error: itemErr && itemErr.message ? itemErr.message : String(itemErr) });
        }
      }
      if (flushedCount > 0) invalidateCache_();
      return jsonOut_({
        ok: true,
        total: items.length,
        flushedCount: flushedCount,
        failedCount: failedCount,
        results: results
      });
    }

    if (action === 'deleteRecord') {
      if (!adminValid) {
        return jsonOut_({ ok: false, error: '刪除紀錄僅管理者可執行' });
      }
      const res = handleDeleteRecord_(ss, body, actor);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'sendReport') {
      const res = handleSendReport_(ss, body);
      invalidateCache_();
      return jsonOut_(res);
    }

    return jsonOut_({ ok: false, error: 'Unsupported POST action: ' + action });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function dispatchFieldPostAction_(ss, action, body, actor, adminValid) {
  if (action === 'updateBoardCell') {
    if (body.updateSchedule && !adminValid) {
      return { ok: false, error: '核定時程僅管理者可修改' };
    }
    return handleUpdateBoardCell_(ss, body, actor, adminValid);
  }
  if (action === 'updateBasementCell') {
    if (body.updateSchedule && !adminValid) {
      return { ok: false, error: '機房移交排程僅管理者可修改' };
    }
    return handleUpdateBasementCell_(ss, body, actor, adminValid);
  }
  if (action === 'updateTodoStatus') {
    return handleUpdateTodoStatus_(ss, body.todo, actor, adminValid);
  }
  if (action === 'saveRecord') {
    return handleSaveRecord_(ss, body, actor, adminValid);
  }
  if (action === 'deleteSelfCheck') {
    return handleDeleteSelfCheck_(ss, body, actor, adminValid);
  }
  if (action === 'sendReport') {
    return handleSendReport_(ss, body);
  }
  if (action === 'adminSaveTemplate') {
    if (!adminValid) return { ok: false, error: '此項目需管理者密碼解鎖後才能補傳' };
    return handleAdminSaveTemplate_(ss, body.template, actor);
  }
  if (action === 'adminSaveBillingData') {
    if (!adminValid) return { ok: false, error: '此項目需管理者密碼解鎖後才能補傳' };
    return handleAdminSaveBillingData_(ss, body.billing, actor);
  }
  if (action === 'adminSaveDoc') {
    if (!adminValid) return { ok: false, error: '此項目需管理者密碼解鎖後才能補傳' };
    return handleUpsertExt_(ss, '圖面規範連結', body.doc, '管理者', actor);
  }
  if (action === 'adminSaveSpec') {
    if (!adminValid) return { ok: false, error: '此項目需管理者密碼解鎖後才能補傳' };
    return handleUpsertExt_(ss, '設備管材規格標準', body.spec, '管理者', actor);
  }
  if (action === 'adminSaveFloorEquip') {
    if (!adminValid) return { ok: false, error: '此項目需管理者密碼解鎖後才能補傳' };
    return handleUpsertExt_(ss, '樓層設備知識庫', body.item, '管理者', actor);
  }
  if (action === 'adminSaveAudit') {
    if (!adminValid) return { ok: false, error: '此項目需管理者密碼解鎖後才能補傳' };
    return handleUpsertExt_(ss, '管理者校正警示', body.item, '管理者', actor);
  }
  return { ok: false, error: 'Unsupported field POST action: ' + action };
}

function handleAdminSaveBillingData_(ss, billingObj, actor) {
  if (!billingObj || !Array.isArray(billingObj.items) || !billingObj.items.length) {
    throw new Error('缺少計價比例明細資料');
  }
  const sheet = ensureExtSheet_(ss, '工程計價比例表');
  const headers = EXT_SCHEMAS['工程計價比例表'];
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  const rows = [headers];
  let totalPrevPct = 0;

  for (let i = 0; i < billingObj.items.length; i++) {
    const it = billingObj.items[i] || {};
    const totalP = Math.max(Number(it.totalPeriods || 1), 0.0001);
    const prevP = Number(it.prevPeriods || 0);
    const curP = Number(it.currentPeriods || 0);
    const prevPct = Number((((Number(it.subWeightPct || 0) * (Number(it.stagePct !== undefined ? it.stagePct : 100) / 100)) * (prevP / totalP))).toFixed(6));
    totalPrevPct += prevPct;
    rows.push([
      String(it.id || ('BL-R' + (i + 1))),
      String(it.rowNo || (i + 1)),
      String(it.part || '壹'),
      String(it.majorNo || ''),
      String(it.majorName || ''),
      String(it.subNo || ''),
      String(it.subName || ''),
      String(it.itemNo || ''),
      String(it.itemName || ''),
      String(it.totalPeriods || 1),
      String(it.subWeightPct || 0),
      String(it.stagePct !== undefined ? it.stagePct : 100),
      String(prevP),
      String(curP),
      String(Number((prevP + curP).toFixed(6))),
      String(prevPct),
      JSON.stringify({ baseGrayCount: Number(it.baseGrayCount || 0), cells: Array.isArray(it.cells) ? it.cells : [] }),
      String(it.note || ''),
      nowStr
    ]);
  }

  const metaRow = [
    'BILLING_META', '0', '', '', String(billingObj.periodLabel || '最新估驗期'), '', '', '', '期別與三個月規劃設定',
    '0', '100', '100', '0', '0', '0', String(Number(totalPrevPct.toFixed(4))),
    JSON.stringify({
      periodLabel: billingObj.periodLabel || '最新估驗期',
      snapshotDate: billingObj.snapshotDate || nowStr.slice(0, 10),
      planMonths: Array.isArray(billingObj.planMonths) ? billingObj.planMonths : ['2027/01', '2027/02', '2027/03'],
      fieldPermissions: billingObj.fieldPermissions || null,
      updatedBy: actor || '管理者'
    }),
    '僅保留百分比與期數（嚴格無金額）',
    nowStr
  ];
  const out = [headers, metaRow].concat(rows.slice(1));
  sheet.clearContents();
  sheet.getRange(1, 1, out.length, headers.length).setValues(out);
  appendAuditBackup_(ss, '工程計價比例表', String(billingObj.periodLabel || 'BILLING'), '更新計價比例基準', '管理者', actor, '-', billingObj.items.length + '項 / 累計' + totalPrevPct.toFixed(2) + '%');
  return { ok: true, count: billingObj.items.length, totalPrevPct: Number(totalPrevPct.toFixed(4)) };
}

function handleAdminSaveTemplate_(ss, tplId, actor) {
  const sheet = ss.getSheetByName('設定');
  if (!sheet) throw new Error('找不到「設定」工作表');
  const vals = sheet.getDataRange().getValues();
  let targetRow = -1;
  let oldVal = 'office_mep';
  for (let r = 1; r < vals.length; r++) {
    if (String(vals[r][0] || '').indexOf('系統模板模式') >= 0) {
      targetRow = r + 1;
      oldVal = String(vals[r][1] || '');
      break;
    }
  }
  if (targetRow === -1) {
    sheet.appendRow(['系統模板模式', tplId, '管理者切換模板']);
  } else {
    sheet.getRange(targetRow, 2).setValue(tplId);
  }
  appendAuditBackup_(ss, '設定', '系統模板模式', '切換模板', '管理者', actor, oldVal, tplId);
  return { ok: true, activeTemplate: tplId };
}

function handleUpsertExt_(ss, sheetName, obj, roleLabel, actor) {
  const sheet = ensureExtSheet_(ss, sheetName);
  const headers = EXT_SCHEMAS[sheetName];
  if (!headers || !obj) throw new Error('缺少工作表欄位定義或資料');
  const id = String(obj.id || '').trim() || ('ID-' + new Date().getTime());
  obj.id = id;
  const rowValues = headers.map(function (h) {
    const val = obj[h];
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  });

  const data = sheet.getDataRange().getValues();
  let targetRow = -1;
  let oldSnapshot = '(新增)';
  for (let r = 1; r < data.length; r++) {
    if (String(data[r][0] || '').trim() === id) {
      targetRow = r + 1;
      oldSnapshot = data[r].join(' | ');
      break;
    }
  }
  if (targetRow === -1) sheet.appendRow(rowValues);
  else sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);

  appendAuditBackup_(ss, sheetName, id, targetRow === -1 ? '新增' : '修改', roleLabel, actor, oldSnapshot, rowValues.join(' | '));
  return { ok: true, id: id };
}

function handleUpdateTodoStatus_(ss, todo, actor, adminValid) {
  if (!todo || (!todo.id && (!todo.owner || !todo.title))) throw new Error('缺少待辦事項識別資訊');
  const sheet = ensureExtSheet_(ss, '主辦待辦事項');
  const data = sheet.getDataRange().getValues();
  const id = String(todo.id || '').trim();
  const normKey = function (own, ttl) {
    return (String(own || '') + '|' + String(ttl || '')).replace(/\s+/g, '');
  };
  const targetNorm = (todo.owner && todo.title) ? normKey(todo.owner, todo.title) : '';

  const cleanFuzzy = function (s) {
    return String(s || '')
      .replace(/（共同[:：][^）]*）/g, '')
      .replace(/（相關日期[:：][^）]*）/g, '')
      .replace(/[\s｜|（）()、，,。:：\-]/g, '');
  };
  const targetOwner = String(todo.owner || '').trim();
  const targetFuzzy = (targetOwner && todo.title) ? cleanFuzzy(todo.title) : '';

  let targetRow = -1;
  for (let r = 1; r < data.length; r++) {
    if (id && String(data[r][0] || '').trim() === id) {
      targetRow = r + 1;
      break;
    }
  }
  if (targetRow === -1 && targetNorm) {
    for (let r = 1; r < data.length; r++) {
      if (normKey(data[r][2], data[r][6]) === targetNorm) {
        targetRow = r + 1;
        break;
      }
    }
  }
  if (targetRow === -1 && targetOwner && targetFuzzy.length >= 6) {
    for (let r = 1; r < data.length; r++) {
      if (String(data[r][2] || '').trim() !== targetOwner) continue;
      const dbFuzzy = cleanFuzzy(data[r][6]);
      if (!dbFuzzy) continue;
      if (
        dbFuzzy.indexOf(targetFuzzy) >= 0 ||
        targetFuzzy.indexOf(dbFuzzy) >= 0 ||
        (dbFuzzy.length >= 10 && targetFuzzy.length >= 10 && dbFuzzy.substring(0, 12) === targetFuzzy.substring(0, 12))
      ) {
        targetRow = r + 1;
        break;
      }
    }
  }
  if (targetRow === -1) {
    if (String(todo.status || '').trim() === '已結案') {
      appendAuditBackup_(
        ss, '主辦待辦事項', id || (targetOwner + '|' + String(todo.title || '').substring(0, 30)),
        '離線結案封存', adminValid ? '管理者' : '現場更新', String(todo.updatedBy || actor || '現場更新').trim(),
        '原待辦已由最新信件結案移除', '狀態:已結案 | 進度:' + String(todo.latestUpdate || '').trim()
      );
      return { ok: true, id: id || 'ARCHIVED', status: '已結案', archived: true };
    }
    if (!adminValid) throw new Error('現場人員僅能更新既有待辦狀態與結案進度，不可擅自新增項目');
    return handleUpsertExt_(ss, '主辦待辦事項', todo, '管理者', actor);
  }

  const existing = data[targetRow - 1];
  const rowId = String(existing[0] || id).trim();
  const oldSummary = '狀態:' + existing[8] + ' | 進度:' + existing[9];
  const newStatus = String(todo.status || existing[8] || '進行中').trim();
  const newUpdate = String(todo.latestUpdate !== undefined ? todo.latestUpdate : existing[9]).trim();
  const newClosedAt = newStatus === '已結案'
    ? (String(todo.closedAt || '').trim() || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm'))
    : '';
  const newUpdatedBy = String(todo.updatedBy || actor || '現場更新').trim();

  sheet.getRange(targetRow, 9).setValue(newStatus);
  sheet.getRange(targetRow, 10).setValue(newUpdate);
  sheet.getRange(targetRow, 12).setValue(newClosedAt);
  sheet.getRange(targetRow, 13).setValue(newUpdatedBy);

  appendAuditBackup_(
    ss, '主辦待辦事項', rowId, '更新待辦狀態', adminValid ? '管理者' : '現場更新', newUpdatedBy,
    oldSummary, '狀態:' + newStatus + ' | 進度:' + newUpdate
  );
  return { ok: true, id: rowId, status: newStatus, closedAt: newClosedAt };
}

function handleDeleteSelfCheck_(ss, body, actor, adminValid) {
  const id = String(body.id || '').trim();
  if (!id) throw new Error('缺少自主檢查表 ID');
  const sheet = ss.getSheetByName('自主檢查');
  if (!sheet) return { ok: true, deleted: false };
  const data = sheet.getDataRange().getValues();
  if (data.length < 2) return { ok: true, deleted: false };
  const headers = data[0].map(function (h) { return String(h || '').trim(); });
  const inspIdx = headers.indexOf('inspector');
  const crtIdx = headers.indexOf('createdBy');

  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][0] || '').trim() === id) {
      const rowInspector = inspIdx >= 0 ? String(data[r][inspIdx] || '').trim() : '';
      const rowCreator = crtIdx >= 0 ? String(data[r][crtIdx] || '').trim() : '';
      const isCreator = adminValid || !actor || (rowCreator && rowCreator === actor) || (rowInspector && rowInspector === actor);
      if (!isCreator) {
        throw new Error('僅限原開啟／檢查人員（' + (rowCreator || rowInspector || '原建檔者') + '）或管理者可刪除此檢查表');
      }
      appendAuditBackup_(ss, '自主檢查', id, '刪除誤開檢查表', adminValid ? '管理者' : '原開啟人', actor, data[r].slice(0, 6).join(' | '), '(已刪除)');
      sheet.deleteRow(r + 1);
      return { ok: true, deleted: true };
    }
  }
  return { ok: true, deleted: false };
}

function handleUpdateBoardCell_(ss, body, actor, adminValid) {
  const sheet = ss.getSheetByName('現況看板');
  if (!sheet) throw new Error('找不到「現況看板」工作表');
  const floor = String(body['樓層'] || body.floor || '').trim();
  const zone = String(body['分區'] || body.zone || '').trim();
  const area = String(body['區域'] || body.area || '').trim();
  if (!floor || !area) throw new Error('缺少樓層或區域名稱');

  const values = sheet.getDataRange().getValues();
  let targetRow = -1;
  let oldSummary = '(新增)';
  let existingPhotoUrl = '';
  for (let r = 1; r < values.length; r++) {
    const rFloor = String(values[r][0] || '').trim();
    const rZone = String(values[r][1] || '').trim();
    const rArea = String(values[r][2] || '').trim();
    if (rFloor === floor && rArea === area && (!zone || rZone === zone)) {
      targetRow = r + 1;
      existingPhotoUrl = String(values[r][9] || '').trim();
      oldSummary = '現況:' + values[r][3] + ' | 備註:' + values[r][8];
      break;
    }
  }

  let photoUrl = String(body['照片連結'] || body.photoUrl || '').trim();
  if (body.photoBase64) {
    photoUrl = uploadPhotoToDrive_(body.photoBase64, floor + '_' + area);
  } else if (!adminValid && !photoUrl && existingPhotoUrl) {
    photoUrl = existingPhotoUrl;
  }

  const now = new Date();
  const status = String(body['目前現況'] || body.status || '').trim();
  const sched1 = String(body['達欣單面板'] || body.sched1 || '').trim();
  const sched2 = String(body['洋基機電配管'] || body.sched2 || '').trim();
  const sched3 = String(body['達欣雙面板'] || body.sched3 || '').trim();
  const sched4 = String(body['達欣油漆'] || body.sched4 || '').trim();
  const note = String(body['備註'] || body.note || '').trim();
  const updater = String(body['更新者'] || actor || '現場人員').trim();
  const allowSchedWrite = Boolean(body.updateSchedule && adminValid);

  if (targetRow === -1) {
    if (!adminValid) throw new Error('現場人員不可自行新增樓層區域列，請選取現有樓層區域更新');
    targetRow = sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, 12).setValues([[floor, zone, area, status, sched1, sched2, sched3, sched4, note, photoUrl, now, updater]]);
  } else {
    sheet.getRange(targetRow, 4).setValue(status);
    if (allowSchedWrite) sheet.getRange(targetRow, 5, 1, 4).setValues([[sched1, sched2, sched3, sched4]]);
    sheet.getRange(targetRow, 9).setValue(note);
    if (photoUrl || adminValid) sheet.getRange(targetRow, 10).setValue(photoUrl);
    sheet.getRange(targetRow, 11).setValue(now);
    sheet.getRange(targetRow, 12).setValue(updater);
  }

  const hist = ss.getSheetByName('歷史紀錄');
  if (hist) hist.appendRow([now, floor, (zone ? zone + '-' : '') + area, status, sched1, sched2, sched3, note, photoUrl, updater]);
  appendAuditBackup_(ss, '現況看板', floor + '-' + area, '更新現況', allowSchedWrite ? '管理者' : '現場人員', updater, oldSummary, '現況:' + status + ' | 備註:' + note);

  return { ok: true, photoUrl: photoUrl, updatedAt: Utilities.formatDate(now, 'Asia/Taipei', 'yyyy/MM/dd HH:mm') };
}

function handleUpdateBasementCell_(ss, body, actor, adminValid) {
  const sheet = ss.getSheetByName('地下室看板');
  if (!sheet) throw new Error('找不到「地下室看板」工作表');
  const floor = String(body['樓層'] || body.floor || '').trim();
  const area = String(body['區域'] || body.area || '').trim();
  if (!floor || !area) throw new Error('缺少樓層或區域');

  const values = sheet.getDataRange().getValues();
  let targetRow = -1;
  let oldSummary = '(新增)';
  let existingPhotoUrl = '';
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][0] || '').trim() === floor && String(values[r][1] || '').trim() === area) {
      targetRow = r + 1;
      existingPhotoUrl = String(values[r][5] || '').trim();
      oldSummary = '現況:' + values[r][3] + ' | 備註:' + values[r][4];
      break;
    }
  }

  let photoUrl = String(body['照片連結'] || body.photoUrl || '').trim();
  if (body.photoBase64) {
    photoUrl = uploadPhotoToDrive_(body.photoBase64, floor + '_' + area);
  } else if (!adminValid && !photoUrl && existingPhotoUrl) {
    photoUrl = existingPhotoUrl;
  }

  const now = new Date();
  const handover = String(body['土建移交時間'] || body.handover || '').trim();
  const status = String(body['目前現況'] || body.status || '').trim();
  const note = String(body['備註'] || body.note || '').trim();
  const updater = String(body['更新者'] || actor || '現場人員').trim();
  const allowSchedWrite = Boolean(body.updateSchedule && adminValid);

  if (targetRow === -1) {
    if (!adminValid) throw new Error('現場人員不可自行新增地下室區域列，請選取現有區域更新');
    targetRow = sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, 8).setValues([[floor, area, handover, status, note, photoUrl, now, updater]]);
  } else {
    if (allowSchedWrite && handover !== undefined) sheet.getRange(targetRow, 3).setValue(handover);
    sheet.getRange(targetRow, 4).setValue(status);
    sheet.getRange(targetRow, 5).setValue(note);
    if (photoUrl || adminValid) sheet.getRange(targetRow, 6).setValue(photoUrl);
    sheet.getRange(targetRow, 7).setValue(now);
    sheet.getRange(targetRow, 8).setValue(updater);
  }

  const hist = ss.getSheetByName('歷史紀錄');
  if (hist) hist.appendRow([now, floor, area, status, handover, '', '', note, photoUrl, updater]);
  appendAuditBackup_(ss, '地下室看板', floor + '-' + area, '更新機房現況', allowSchedWrite ? '管理者' : '現場人員', updater, oldSummary, '現況:' + status + ' | 備註:' + note);

  return { ok: true, photoUrl: photoUrl, updatedAt: Utilities.formatDate(now, 'Asia/Taipei', 'yyyy/MM/dd HH:mm') };
}

function handleSaveRecord_(ss, body, actor, adminValid) {
  const sheetName = String(body.sheetName || '').trim();
  if (!EXT_SCHEMAS[sheetName]) throw new Error('不支援的工作表：' + sheetName);
  if (!adminValid && FIELD_WRITABLE_SHEETS.indexOf(sheetName) < 0) {
    throw new Error('此工作表（施工圖／規範／設備規格／樓層知識庫／系統設定）僅限管理者修改');
  }
  const record = body.record || {};
  record.updatedAt = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  if (record.beforePhoto && String(record.beforePhoto).indexOf('data:image') === 0) {
    record.beforePhoto = uploadPhotoToDrive_(record.beforePhoto, (record.id || 'NCR') + '_before');
  }
  if (record.afterPhoto && String(record.afterPhoto).indexOf('data:image') === 0) {
    record.afterPhoto = uploadPhotoToDrive_(record.afterPhoto, (record.id || 'NCR') + '_after');
  }
  const upsertRes = handleUpsertExt_(ss, sheetName, record, adminValid ? '管理者' : '現場人員', actor);
  if (sheetName === '每日紀錄' || sheetName === '每日廠商出工統計') {
    try { rebuildVendorDateMatrixSheet_(ss); } catch (mtxErr) {}
  }
  return upsertRes;
}

function handleDeleteRecord_(ss, body, actor) {
  const sheetName = String(body.sheetName || '').trim();
  const id = String(body.id || '').trim();
  if (!EXT_SCHEMAS[sheetName] || !id) throw new Error('缺少工作表名稱或紀錄 ID');
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return { ok: true, deleted: false };
  const data = sheet.getDataRange().getValues();
  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][0] || '').trim() === id) {
      appendAuditBackup_(ss, sheetName, id, '刪除', '管理者', actor, data[r].join(' | '), '(已刪除)');
      sheet.deleteRow(r + 1);
      return { ok: true, deleted: true };
    }
  }
  return { ok: true, deleted: false };
}

function handleSendReport_(ss, body) {
  const to = String(body.to || '').trim();
  const cc = String(body.cc || '').trim();
  const subject = String(body.subject || '【YKE 工程助理｜Y2225701】工地報表').trim();
  const htmlBody = String(body.htmlBody || '').trim();
  const reportType = String(body.reportType || '工地綜合報表').trim();
  const senderName = String(body.senderName || '現場專案團隊').trim();
  const attachPdf = Boolean(body.attachPdf);

  if (!to) throw new Error('請至少填寫一位收件人 Email');
  if (!htmlBody) throw new Error('報表內容不可為空');

  const mailOpts = { to: to, subject: subject, htmlBody: htmlBody, name: 'YKE 工程助理｜富邦 Y2225701' };
  if (cc) mailOpts.cc = cc;

  if (attachPdf) {
    const safeFileName = (subject.replace(/[\\/:*?"<>|]/g, '_') || 'YKE_Report') + '.pdf';
    const fullHtml = '<!DOCTYPE html><html><head><meta charset="UTF-8"><style>' +
      'body{font-family:"Noto Sans TC",Arial,sans-serif;font-size:12px;color:#0b151e;padding:18px;}' +
      'table{width:100%;border-collapse:collapse;margin-top:10px;}' +
      'th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}' +
      'th{background:#f1f5f9;}' +
      '</style></head><body>' + htmlBody + '</body></html>';
    const pdfBlob = Utilities.newBlob(fullHtml, 'text/html', 'report.html').getAs('application/pdf').setName(safeFileName);
    mailOpts.attachments = [pdfBlob];
  }

  MailApp.sendEmail(mailOpts);
  const logSheet = ensureExtSheet_(ss, '報表寄送紀錄');
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss');
  logSheet.appendRow([nowStr, reportType, subject, to, cc, senderName, '已寄出']);
  return { ok: true, sentAt: nowStr, remainingQuota: MailApp.getRemainingDailyQuota() };
}

/**
 * ==========================================================================
 * 近 2 日 Gmail 彙整報告自動偵測與全模組解析引擎 (v4.0)
 * 支援：HTML 2A/2B 314+ 主辦待辦總表、全會議全議題展開 + 週報匯入、
 *       Procore 送審、每日廠商出工自動統計、月曆排程、品管 4 大類、14 天障礙提醒
 * ==========================================================================
 */
function getGmailSyncMeta_() {
  try {
    const props = PropertiesService.getScriptProperties();
    return {
      lastSyncAt: props.getProperty('YKE_LAST_GMAIL_SYNC_AT') || '',
      lastMtgSubject: props.getProperty('YKE_LAST_MTG_SUBJECT') || '',
      lastTodoSubject: props.getProperty('YKE_LAST_TODO_SUBJECT') || '',
      lastDailySubject: props.getProperty('YKE_LAST_DAILY_SUBJECT') || '',
      triggerEnabledAt: props.getProperty('YKE_TRIGGER_ENABLED_AT') || '',
      lastSyncCounts: props.getProperty('YKE_LAST_SYNC_COUNTS') || ''
    };
  } catch (err) {
    return { lastSyncAt: '', lastMtgSubject: '', lastTodoSubject: '', lastDailySubject: '', triggerEnabledAt: '', lastSyncCounts: '' };
  }
}

function getReportSenderQuery_(ss) {
  try {
    const meta = getSettingsMeta_(ss);
    if (meta && meta.reportSender) return 'from:' + meta.reportSender;
  } catch (err) {}
  return '(from:me OR to:me)';
}

function scrubContactInfo_(s) {
  return String(s || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[已隱藏Email]')
    .replace(/0\d{1,2}-\d{3,4}-\d{3,4}/g, '[已隱藏電話]')
    .replace(/09\d{2}-?\d{3}-?\d{3}/g, '[已隱藏手機]')
    .replace(/yankey\.com\.tw/gi, 'YKE團隊')
    .trim();
}

function htmlToPlainText_(html) {
  if (!html) return '';
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<(?:br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<t[dh][^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getMessagePlainText_(msg) {
  if (!msg) return '';
  let plain = '';
  try { plain = String(msg.getPlainBody() || '').replace(/\r\n/g, '\n').trim(); } catch (err) {}
  if (plain.length >= 120 && plain.indexOf('HTML 版檢視') < 0) return plain;
  let html = '';
  try { html = String(msg.getBody() || ''); } catch (err) {}
  const converted = htmlToPlainText_(html);
  return converted.length > plain.length ? converted : plain;
}

function getMessageRawHtml_(msg) {
  if (!msg) return '';
  try { return String(msg.getBody() || ''); } catch (err) { return ''; }
}

function getLatestGmailBySubject_(query) {
  const threads = GmailApp.search(query, 0, 8);
  if (!threads || !threads.length) return null;
  let bestMsg = null;
  let bestTime = 0;
  for (let i = 0; i < threads.length; i++) {
    const msgs = threads[i].getMessages();
    for (let j = 0; j < msgs.length; j++) {
      const m = msgs[j];
      const t = m.getDate().getTime();
      if (t > bestTime) { bestTime = t; bestMsg = m; }
    }
  }
  return bestMsg;
}

function getRecentMessagesBySubject_(query, maxCount) {
  const threads = GmailApp.search(query, 0, maxCount || 20);
  const out = [];
  if (!threads) return out;
  for (let i = 0; i < threads.length; i++) {
    const msgs = threads[i].getMessages();
    for (let j = 0; j < msgs.length; j++) {
      const subj = msgs[j].getSubject() || '';
      if (subj.indexOf('Undeliverable:') === 0) continue;
      out.push(msgs[j]);
    }
  }
  out.sort(function (a, b) { return b.getDate().getTime() - a.getDate().getTime(); });
  return out;
}

function inferSystemFromText_(s) {
  const u = String(s || '').toUpperCase();
  if (/電力|電盤|高壓|BUSWAY|發電機|接地|宏旺|海達|北鑫|EMP|EMT|變壓器|分電盤/.test(u)) return '電力系統';
  if (/空調|冰水|主機|冷卻水塔|風管|排煙|保溫|熱交換|樺憶|台信|騰駿|勝新|歐陸/.test(u)) return '空調排煙';
  if (/消防|撒水|灑水|防火填塞|感知器|廣播|森築|上豐|NCR-012|至盛/.test(u)) return '消防系統';
  if (/給排水|給水|排水|虹吸|減壓閥|落水頭|旭恩|愛得力|滿水|試水|水壓/.test(u)) return '給排水';
  if (/弱電|監控|BA|SCADA|門禁|CCTV|西門子|派車|二線式/.test(u)) return '弱電監控';
  if (/隔間|單封|雙封|批土|油漆|移交|輕隔間|茶水櫃|墊層|防水/.test(u)) return '土建/輕隔間';
  return '綜合';
}

function extractFloorFromText_(s) {
  const u = String(s || '').toUpperCase();
  if (u.indexOf('BF') >= 0 || u.indexOf('筏基') >= 0) return 'BF';
  const m = u.match(/\b(B[1-5]F?|R[1-3]F?|RF|\d{1,2}F)\b/);
  if (m) {
    const f = m[1];
    if (/^B[1-5]$/.test(f)) return f + 'F';
    return f;
  }
  return '全區';
}

function inferMeetingHost_(title) {
  const t = String(title || '');
  if (t.indexOf('週報') >= 0) return '洋基工程／工程週報';
  if (t.indexOf('例行') >= 0 || t.indexOf('週會') >= 0) return '達欣';
  if (t.indexOf('精裝修') >= 0 || t.indexOf('裝修例會') >= 0) return '匯僑';
  if (t.indexOf('物管') >= 0) return '富邦物管';
  if (t.indexOf('設計') >= 0 || t.indexOf('TAB') >= 0) return '設計/PCM';
  return '專案團隊';
}

function parseMeetingsFromText_(text, mtgDateStr) {
  const body = String(text || '').replace(/\r\n/g, '\n');
  const out = [];

  const secM = body.match(/壹、【各會議核心總結一覽】([\s\S]*?)貳、【/);
  const targetSlice = secM ? secM[1] : body;
  const blocks = ('\n' + targetSlice.trim()).split(/\n(?=■\s*)/);

  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i].trim();
    if (blk.indexOf('■') !== 0) continue;
    const lines = blk.split('\n');
    const title = scrubContactInfo_(lines[0].replace(/^■\s*/, '').replace(/\*\*/g, ''));
    const restText = lines.slice(1).join('\n');
    const topics = [];
    const blockers = [];
    const items = [];

    const sumM = restText.match(/會議總結[：:]([^\n]*(?:\n(?!洋基最急迫卡點|\d{2}\/\d{2}｜\[)[^\n]*)*)/);
    if (sumM) topics.push('會議總結：' + scrubContactInfo_(sumM[1].replace(/\s+/g, ' ')));
    const blkM = restText.match(/洋基最急迫卡點[：:]([^\n]*(?:\n(?!\d{2}\/\d{2}｜\[)[^\n]*)*)/);
    if (blkM) blockers.push('最急迫卡點：' + scrubContactInfo_(blkM[1].replace(/\s+/g, ' ')));

    // Expand ALL individual items under this meeting!
    const chunks = ('\n' + restText).split(/\n(?=\d{2}\/\d{2}｜\[)/);
    for (let c = 0; c < chunks.length; c++) {
      const ck = chunks[c].trim();
      const hm = ck.match(/^(\d{2}\/\d{2})｜\[([^\]]+)\]\s*([^\n]+)\n?([\s\S]*)$/);
      if (!hm) continue;
      const partsH = hm[3].split('｜');
      const iTitle = scrubContactInfo_(partsH[0]);
      const iStatus = partsH.length > 1 ? scrubContactInfo_(partsH.slice(1).join('｜')) : '追蹤中';
      const bodyClean = hm[4].replace(/\n➔/g, ' ➔ ').replace(/\s+/g, ' ').trim();
      const ltM = bodyClean.match(/➔\s*最新狀態\s*:\s*(.+)$/);
      const iLatest = ltM ? scrubContactInfo_(ltM[1]) : '';
      const iProc = scrubContactInfo_(bodyClean.replace(/➔\s*最新狀態\s*:[\s\S]*$/, '').trim());
      items.push({
        date: hm[1], owner: scrubContactInfo_(hm[2]), title: iTitle,
        status: iStatus, process: iProc, latestUpdate: iLatest
      });
      topics.push(hm[1] + '｜[' + scrubContactInfo_(hm[2]) + '] ' + iTitle + '（' + iStatus + '）');
    }

    if (!title || (!topics.length && !blockers.length && !items.length)) continue;
    const id = 'MTG-' + (out.length + 1 < 10 ? '0' + (out.length + 1) : String(out.length + 1));
    out.push([
      id, title, mtgDateStr, inferMeetingHost_(title),
      JSON.stringify(topics), JSON.stringify(blockers),
      topics.slice(0, 3).join(' ').substring(0, 320),
      JSON.stringify(items)
    ]);
  }
  return out;
}

function parseWeeklyTrackingMeeting_(text, msgDateStr) {
  const body = String(text || '').replace(/\r\n/g, '\n');
  const lines = body.split('\n');
  const items = [];
  const topics = [];
  const blockers = [];
  let curTag = '專案團隊';
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (s.indexOf('@') === 0) {
      curTag = scrubContactInfo_(s.substring(1).trim());
    } else if (/^[•・]\s*/.test(s)) {
      const rawB = scrubContactInfo_(s.replace(/^[•・]\s*/, ''));
      const parts = rawB.split('｜');
      const head = parts[0];
      const act = parts.length > 1 ? parts.slice(1).join('｜') : '';
      const ovM = head.match(/已過\s*(\d+)\s*天/);
      const st = ovM ? ('已過 ' + ovM[1] + ' 天') : '追蹤中';
      const titleOnly = head.split('→')[0].replace(/\s*預計完成[：:].*$/, '').trim();
      const procOnly = head.indexOf('→') >= 0 ? head.split('→')[1].trim() : head;
      items.push({ date: msgDateStr.slice(5), owner: curTag, title: titleOnly, status: st, process: procOnly, latestUpdate: act || procOnly });
      topics.push('@' + curTag + '：' + titleOnly + '（' + st + '）→ ' + (act || procOnly));
      if (ovM && parseInt(ovM[1], 10) >= 15) blockers.push('@' + curTag + ' ' + titleOnly + '（' + st + '）');
    }
  }
  if (!items.length) return null;
  return [
    'MTG-WEEKLY-' + msgDateStr.replace(/\D/g, '').slice(4, 8),
    msgDateStr.replace(/-/g, '/') + ' 工程週報與各單位待協助事項追蹤（已匯入週報）',
    msgDateStr,
    '洋基工程／工程週報',
    JSON.stringify(topics),
    JSON.stringify(blockers.slice(0, 6)),
    '彙整工程週報對各單位共 ' + items.length + ' 項待協助追蹤事項。',
    JSON.stringify(items)
  ];
}

function parseDailyTodosHtml_(htmlArr, msgDate, existingMap) {
  const dt = (msgDate instanceof Date) ? msgDate : new Date();
  const shortDate = Utilities.formatDate(dt, 'Asia/Taipei', 'MM/dd');
  const msgMd = Utilities.formatDate(dt, 'Asia/Taipei', 'MMdd');
  const existing = existingMap || {};
  const mergedRows = [];
  const seenKeys = {};
  let parsedCount = 0;

  const pushMergedTodo = function (dept, owner, sysGrp, vendor, raiseDate, title, ovDays, latestUpdate, processText) {
    const cleanTitle = scrubContactInfo_(title);
    const cleanOwner = scrubContactInfo_(owner) || '待指派';
    if (!cleanTitle || cleanTitle.length < 2) return;
    const normKey = (cleanOwner + '|' + cleanTitle).replace(/\s+/g, '');
    if (seenKeys[normKey]) return;
    seenKeys[normKey] = true;
    parsedCount += 1;
    const prev = existing[normKey];
    const prevUpdatedBy = prev ? String(prev.updatedBy || '') : '';
    const preserveMobile = Boolean(
      prev && (prev.status === '已結案' || (prevUpdatedBy && prevUpdatedBy.indexOf('Gmail') < 0 && prevUpdatedBy !== '系統彙整'))
    );
    mergedRows.push([
      prev ? prev.id : ('TODO-' + msgMd + '-' + (parsedCount < 10 ? '00' : (parsedCount < 100 ? '0' : '')) + parsedCount),
      dept,
      cleanOwner,
      scrubContactInfo_(sysGrp) || '綜合',
      scrubContactInfo_(vendor) || '—',
      raiseDate || shortDate,
      cleanTitle.substring(0, 260),
      String(ovDays || 0),
      preserveMobile ? prev.status : (ovDays > 0 ? '逾期追蹤' : '進行中'),
      preserveMobile ? prev.latestUpdate : scrubContactInfo_(latestUpdate).substring(0, 360),
      scrubContactInfo_(processText).substring(0, 420),
      preserveMobile ? (prev.closedAt || '') : '',
      preserveMobile ? prevUpdatedBy : ('Gmail ' + shortDate + ' 完整同步')
    ]);
  };

  for (let hIdx = 0; hIdx < htmlArr.length; hIdx++) {
    let h = String(htmlArr[hIdx] || '');
    const idx5 = h.indexOf('五、主辦待辦總表');
    if (idx5 >= 0) h = h.substring(idx5);
    const idx6 = h.indexOf('六、外部單位欠件');
    let extH = '';
    if (idx6 >= 0) {
      extH = h.substring(idx6);
      h = h.substring(0, idx6);
    }

    const ownerBlocks = h.split(/(?=<div[^>]*>\s*■\s*)/);
    for (let o = 1; o < ownerBlocks.length; o++) {
      const ob = ownerBlocks[o];
      const om = ob.match(/■\s*([^<]+)/);
      if (!om) continue;
      const curOwner = htmlToPlainText_(om[1]).trim();
      const parts = ob.split(/(?=<div[^>]*>\s*○\s*)/);
      for (let p = 0; p < parts.length; p++) {
        const pt = parts[p];
        const gm = pt.match(/○\s*([^<（]+)/);
        const grpLabel = gm ? htmlToPlainText_(gm[1]).trim() : '綜合';
        const vm = grpLabel.match(/\(([^)]+)\)/);
        const vendor = vm ? vm[1] : grpLabel;
        const sysGrp = grpLabel.replace(/\([^)]+\)/g, '').trim() || '綜合';
        const lis = pt.match(/<li[^>]*>[\s\S]*?<\/li>/gi) || [];
        for (let l = 0; l < lis.length; l++) {
          const li = lis[l].replace(/^<li[^>]*>|<\/li>$/gi, '');
          const dm = li.match(/^\s*<b>([^<]+)<\/b>\s*([\s\S]*)/i);
          const raiseDate = dm ? htmlToPlainText_(dm[1]).trim() : shortDate;
          const restH = dm ? dm[2] : li;
          const divs = restH.match(/<div[^>]*>[\s\S]*?<\/div>/gi) || [];
          const updates = [];
          for (let d = 0; d < divs.length; d++) updates.push(htmlToPlainText_(divs[d]).replace(/^→\s*/, '').trim());
          const tOnly = htmlToPlainText_(restH.replace(/<div[\s\S]*?<\/div>/gi, '')).replace(/\s+/g, ' ').trim();
          if (!tOnly) continue;
          const ovM = (tOnly + ' ' + updates.join(' ')).match(/(?:逾期|逾時)\s*(\d+)\s*天/);
          const ovDays = ovM ? parseInt(ovM[1], 10) : 0;
          const dept = /^(邱子容|洪珮瑄|彭鈺欣|蕭政毅|鄭亦盛)$/.test(curOwner)
            ? '設計部'
            : (/^(張瑋哲|張之謙|劉宏凱|陳威翰|孫開明|YK丁旭坤|吳育穎)$/.test(curOwner)
              ? '工程部（施工與品管）'
              : (curOwner.indexOf('外部') === 0 || /^(顧問|All|待指派)$/.test(curOwner) ? '外部單位與業主' : '協力廠商與專案團隊'));
          pushMergedTodo(
            dept, curOwner, sysGrp, vendor, raiseDate, tOnly, ovDays,
            updates.length ? updates[updates.length - 1] : tOnly,
            updates.length > 1 ? updates.slice(0, -1).join(' | ') : ('群組：' + grpLabel)
          );
        }
      }
    }

    if (extH) {
      const extLis = extH.match(/<li[^>]*>[\s\S]*?<\/li>/gi) || [];
      for (let e = 0; e < extLis.length; e++) {
        const li = extLis[e].replace(/^<li[^>]*>|<\/li>$/gi, '');
        const dm = li.match(/^\s*<b>([^<]+)<\/b>\s*([\s\S]*)/i);
        const raiseDate = dm ? htmlToPlainText_(dm[1]).trim() : shortDate;
        const restH = dm ? dm[2] : li;
        const om = restH.match(/<span[^>]*9a3412[^>]*>([^<]+)<\/span>/i);
        const extOwner = om ? htmlToPlainText_(om[1]).split('、')[0].replace(' Kevin', '').trim() : '外部欠件';
        const divs = restH.match(/<div[^>]*>[\s\S]*?<\/div>/gi) || [];
        const updates = [];
        for (let d = 0; d < divs.length; d++) updates.push(htmlToPlainText_(divs[d]).replace(/^→\s*/, '').trim());
        const tHtml = restH.replace(/<div[\s\S]*?<\/div>/gi, '').replace(om ? om[0] : '', '');
        const tOnly = htmlToPlainText_(tHtml).replace(/\s+/g, ' ').trim();
        if (tOnly) {
          pushMergedTodo('外部單位與欠件追蹤', extOwner, inferSystemFromText_(tOnly), '外部欠件', raiseDate, tOnly, 0, updates.length ? updates[updates.length - 1] : tOnly, updates.join(' | '));
        }
      }
    }
  }

  for (let k in existing) {
    if (!seenKeys[k] && existing[k].status === '已結案') {
      const er = existing[k];
      mergedRows.push([
        er.id, er.dept, er.owner, er.systemGroup, er.vendor, er.raiseDate, er.title,
        er.overdueDays || '0', er.status, er.latestUpdate, er.process, er.closedAt || '', er.updatedBy || ''
      ]);
    }
  }
  return mergedRows;
}

function parseTodosFromText_(text, msgDate, existingMap) {
  const body = String(text || '').replace(/\r\n/g, '\n');
  const dt = (msgDate instanceof Date) ? msgDate : new Date();
  const shortDate = Utilities.formatDate(dt, 'Asia/Taipei', 'MM/dd');
  const msgMd = Utilities.formatDate(dt, 'Asia/Taipei', 'MMdd');
  const existing = existingMap || {};
  const mergedRows = [];
  const seenKeys = {};
  let parsedCount = 0;

  const lines = body.split('\n');
  let curDept = '工程部（施工與品管）';
  let curOwner = '';
  let curSys = '綜合';
  let curVendors = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.indexOf('壹、') === 0) curDept = '工程部（施工與品管）';
    else if (line.indexOf('貳、') === 0) curDept = '設計部';
    else if (line.indexOf('■') === 0) {
      const mOwn = line.match(/^■\s*([^\s（(]+)[（(]([^）)]+)[）)]/);
      if (mOwn) {
        curOwner = scrubContactInfo_(mOwn[1]);
        const parts = scrubContactInfo_(mOwn[2]).split('｜廠商：');
        curSys = (parts[0] || '綜合').split('、')[0];
        curVendors = parts[1] || '';
      }
    } else if (line.indexOf('*') === 0 && line.indexOf('｜') >= 0) {
      const itemLines = [line];
      let j = i + 1;
      while (j < lines.length) {
        const nxt = lines[j].trim();
        if (nxt.indexOf('*') === 0 || nxt.indexOf('■') === 0 || nxt.indexOf('貳、') === 0 || nxt.indexOf('參、') === 0 || nxt.indexOf('---') === 0) break;
        if (nxt) itemLines.push(nxt);
        j++;
      }
      i = j - 1;
      const headerLine = itemLines[0].replace(/^\*+|\*+$/g, '').trim();
      const mHdr = headerLine.match(/^(\d{2}\/\d{2})｜(?:\[[^\]]+\]\s*)?(.+)$/);
      const raiseDate = mHdr ? mHdr[1] : shortDate;
      const restHdr = mHdr ? mHdr[2] : headerLine;
      const ovM = restHdr.match(/\[逾期\s*(\d+)\s*天\]/);
      const overdueDays = ovM ? parseInt(ovM[1], 10) : 0;
      const title = scrubContactInfo_(restHdr.replace(/｜\[逾期[\s\S]*$/, '').replace(/（廠商：[^）]+）/, '').trim());
      if (!title) continue;
      parsedCount += 1;
      const normKey = (curOwner + '|' + title).replace(/\s+/g, '');
      seenKeys[normKey] = true;
      const prev = existing[normKey];
      const prevUpdatedBy = prev ? String(prev.updatedBy || '') : '';
      const preserveMobile = Boolean(prev && (prev.status === '已結案' || (prevUpdatedBy && prevUpdatedBy.indexOf('Gmail') < 0 && prevUpdatedBy !== '系統彙整')));
      const fullBlk = itemLines.slice(1).join('\n');
      const ltM = fullBlk.match(/➔最新狀態\s*:\s*([^\n]+)/);
      const latestUpdate = ltM ? scrubContactInfo_(ltM[1]) : scrubContactInfo_(itemLines.slice(1).join(' '));
      mergedRows.push([
        prev ? prev.id : ('TODO-CORE-' + msgMd + '-' + parsedCount),
        curDept, curOwner || '專案團隊', curSys, curVendors || '—', raiseDate, title,
        String(overdueDays), preserveMobile ? prev.status : (overdueDays > 0 ? '逾期追蹤' : '進行中'),
        preserveMobile ? prev.latestUpdate : latestUpdate.substring(0, 360),
        scrubContactInfo_(itemLines.slice(1, 4).join(' ')).substring(0, 420),
        preserveMobile ? (prev.closedAt || '') : '',
        preserveMobile ? prevUpdatedBy : ('Gmail ' + shortDate + ' 自動同步')
      ]);
    }
  }
  if (!parsedCount) return [];
  for (let k in existing) {
    if (!seenKeys[k] && existing[k].status === '已結案') {
      const er = existing[k];
      mergedRows.push([er.id, er.dept, er.owner, er.systemGroup, er.vendor, er.raiseDate, er.title, er.overdueDays || '0', er.status, er.latestUpdate, er.process, er.closedAt || '', er.updatedBy || '']);
    }
  }
  return mergedRows;
}

function parseSubmittalsFromText_(text) {
  const body = String(text || '').replace(/\r\n/g, '\n');
  const idx2 = body.indexOf('貳、【Procore');
  if (idx2 < 0) return [];
  const lines = body.substring(idx2).split('\n');
  const out = [];
  let curOwner = '';
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i].trim();
    if (ln.indexOf('■') === 0) {
      const om = ln.match(/^■\s*([^\s（(]+)/);
      if (om) curOwner = scrubContactInfo_(om[1]);
      continue;
    }
    const hm = ln.match(/^(\d{2}\/\d{2})｜\[([^\]]+)\]\s*(.+)$/);
    if (hm) {
      const blk = [ln];
      let j = i + 1;
      while (j < lines.length) {
        const nxt = lines[j].trim();
        if (nxt.indexOf('■') === 0 || /^\d{2}\/\d{2}｜\[/.test(nxt) || nxt.indexOf('--') === 0) break;
        if (nxt) blk.push(nxt);
        j++;
      }
      i = j - 1;
      const parts = hm[3].split('｜');
      let srNo = '專案送審';
      let title = parts[0];
      let stDetail = parts.length > 1 ? parts.slice(1).join('｜') : '審查中';
      if (parts.length >= 3 && (parts[0].indexOf('待編') >= 0 || parts[0].indexOf('SR') === 0 || parts[0].indexOf('QA') === 0)) {
        srNo = parts[0];
        title = parts[1];
        stDetail = parts.slice(2).join('｜');
      } else {
        const cm = parts[0].match(/^((?:SR|SD|QA|NCR)[A-Za-z0-9\-\.]+(?:\s+Rev\.\d+)?)\s*(.*)$/);
        if (cm) { srNo = cm[1]; title = cm[2] || parts[0]; }
      }
      const ovM = stDetail.match(/逾期\s*(\d+)\s*天/);
      const ovDays = ovM ? parseInt(ovM[1], 10) : 0;
      const bStr = blk.slice(1).join(' ');
      const ltM = bStr.match(/➔最新狀態\s*:\s*([\s\S]+)$/);
      const latest = ltM ? scrubContactInfo_(ltM[1]) : '';
      const proc = scrubContactInfo_(bStr.replace(/➔最新狀態\s*:[\s\S]*$/, '').replace('過程 :', ''));
      const cat = /已完成|結案/.test(stDetail) ? '已完成' : (/退|重送|修訂/.test(stDetail) ? '退件重送' : (/待提送|待編|待補/.test(stDetail) ? '待提送' : '審查中'));
      const seqStr = (out.length + 1 < 10 ? '0' : '') + (out.length + 1);
      out.push([
        'SUB-' + seqStr, scrubContactInfo_(srNo), scrubContactInfo_(title),
        scrubContactInfo_(hm[2] || curOwner), inferSystemFromText_(title + ' ' + srNo),
        hm[1], cat, scrubContactInfo_(stDetail), String(ovDays),
        proc.substring(0, 360), latest.substring(0, 340), '', 'Gmail Procore 自動同步'
      ]);
    }
  }
  return out;
}

function parseLaborMgmtFromText_(txt) {
  const clean = String(txt || '').replace(/\r/g, '');
  if (clean.indexOf('洋基工務') < 0 && clean.indexOf('洋基工程') < 0 && clean.indexOf('管理職總出工') < 0) {
    return null;
  }
  const em = clean.match(/洋基(?:工務|工程)[：:]\s*(\d*)/);
  const hm = clean.match(/洋基工安[：:]\s*(\d*)/);
  const qm = clean.match(/洋基品管[：:]\s*(\d*)/);
  const mtm = clean.match(/管理職(?:總出工)?[：:]\s*(\d+)/);
  if (!em && !hm && !qm && !mtm) return null;
  const eng = em ? (em[1] ? parseInt(em[1], 10) : 0) : 0;
  const qa = qm ? (qm[1] ? parseInt(qm[1], 10) : 0) : 0;
  const hse = hm ? (hm[1] ? parseInt(hm[1], 10) : 0) : 0;
  const total = mtm ? parseInt(mtm[1], 10) : (eng + qa + hse);
  return { mgmtEng: eng, mgmtQa: qa, mgmtHse: hse, mgmtTotal: total };
}

function inferVendorOwner_(vName) {
  if (/^(樺憶|旭恩|台信|騰駿|愛得力|維效)$/.test(vName)) return '張之謙';
  if (/^(森築|上豐)$/.test(vName)) return '陳威翰';
  return '劉宏凱';
}

function classifyWeatherBucket_(recs) {
  if (!recs || !recs.length) return '多雲';
  let maxW = 0, maxP = 0, sumP = 0;
  const codes = [];
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.wind > maxW) maxW = r.wind;
    if (r.prec > maxP) maxP = r.prec;
    sumP += r.prec;
    codes.push(r.code);
  }
  if (maxW >= 62) return '颱風';
  for (let i = 0; i < codes.length; i++) {
    if (codes[i] === 65 || codes[i] === 82 || codes[i] >= 95) return '大雨';
  }
  if (maxP >= 7.5 || sumP >= 15) return '大雨';
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i];
    if ((c >= 51 && c <= 67) || c === 80 || c === 81) return '雨';
  }
  if (sumP >= 0.5) return '雨';
  for (let i = 0; i < codes.length; i++) {
    if (codes[i] === 3 || codes[i] === 45 || codes[i] === 48) return '陰';
  }
  for (let i = 0; i < codes.length; i++) {
    if (codes[i] === 2) return '多雲';
  }
  return '晴';
}

function fetchTaipeiWeatherMap_(needArchiveBeforeIso) {
  const out = {};
  try {
    const cache = CacheService.getScriptCache();
    const cached = cache.get('yke_taipei_weather_v1');
    if (cached) {
      const parsed = JSON.parse(cached);
      if (parsed && (!needArchiveBeforeIso || parsed[needArchiveBeforeIso])) return parsed;
    }
    const sources = [];
    const fcUrl = 'https://api.open-meteo.com/v1/forecast?latitude=25.0418&longitude=121.5435&past_days=14&forecast_days=2&hourly=weather_code,precipitation,temperature_2m,wind_speed_10m&timezone=Asia%2FTaipei';
    const fcRes = UrlFetchApp.fetch(fcUrl, { muteHttpExceptions: true });
    if (fcRes.getResponseCode() === 200) sources.push(JSON.parse(fcRes.getContentText()));
    if (needArchiveBeforeIso) {
      const archEnd = Utilities.formatDate(new Date(Date.now() - 3 * 86400000), 'Asia/Taipei', 'yyyy-MM-dd');
      const archUrl = 'https://archive-api.open-meteo.com/v1/archive?latitude=25.0418&longitude=121.5435&start_date=' + needArchiveBeforeIso + '&end_date=' + archEnd + '&hourly=weather_code,precipitation,temperature_2m,wind_speed_10m&timezone=Asia%2FTaipei';
      const archRes = UrlFetchApp.fetch(archUrl, { muteHttpExceptions: true });
      if (archRes.getResponseCode() === 200) sources.unshift(JSON.parse(archRes.getContentText()));
    }
    const byDay = {};
    for (let sIdx = 0; sIdx < sources.length; sIdx++) {
      const h = (sources[sIdx] && sources[sIdx].hourly) ? sources[sIdx].hourly : {};
      const times = h.time || [], codes = h.weather_code || [], precs = h.precipitation || [], temps = h.temperature_2m || [], winds = h.wind_speed_10m || [];
      for (let i = 0; i < times.length; i++) {
        if (codes[i] === null || codes[i] === undefined) continue;
        const ts = String(times[i]);
        const dt = ts.substring(0, 10);
        const hr = parseInt(ts.substring(11, 13), 10);
        if (!byDay[dt]) byDay[dt] = { am: [], pm: [], temps: [] };
        const rec = { code: Number(codes[i]), prec: Number(precs[i] || 0), wind: Number(winds[i] || 0) };
        if (hr >= 8 && hr <= 12) byDay[dt].am.push(rec);
        else if (hr >= 13 && hr <= 17) byDay[dt].pm.push(rec);
        if (hr >= 7 && hr <= 18 && temps[i] !== null && temps[i] !== undefined) byDay[dt].temps.push(Number(temps[i]));
      }
    }
    for (let dt in byDay) {
      const info = byDay[dt];
      let tStr = '';
      if (info.temps.length) {
        let minT = info.temps[0], maxT = info.temps[0];
        for (let k = 1; k < info.temps.length; k++) {
          if (info.temps[k] < minT) minT = info.temps[k];
          if (info.temps[k] > maxT) maxT = info.temps[k];
        }
        tStr = Math.round(minT) + '°C～' + Math.round(maxT) + '°C';
      }
      out[dt] = {
        weatherAM: classifyWeatherBucket_(info.am),
        weatherPM: classifyWeatherBucket_(info.pm),
        weatherTemp: tStr
      };
    }
    try { cache.put('yke_taipei_weather_v1', JSON.stringify(out), 21600); } catch (ce) {}
  } catch (err) {}
  return out;
}

function parseOfficialLaborMessages_(msgs, botPlannedMap, botOwnerMap) {
  const byDate = {};
  const knownVendors = ['樺憶', '旭恩', '森築', '宏旺', '西門子', '北鑫', '台信', '騰駿', '愛得力', '上豐', '海達', '登沁', '維效', '連承', '丞成', '匯喬'];
  for (let mIdx = 0; mIdx < msgs.length; mIdx++) {
    const msg = msgs[mIdx];
    const subj = msg.getSubject() || '';
    const ym = subj.match(/(202\d)(\d{2})(\d{2})/);
    let isoDate = '';
    if (ym) {
      isoDate = ym[1] + '-' + ym[2] + '-' + ym[3];
    } else {
      const md = subj.match(/(\d{1,2})\/(\d{1,2})/);
      if (!md) continue;
      isoDate = Utilities.formatDate(msg.getDate(), 'Asia/Taipei', 'yyyy') + '-' + ('0' + md[1]).slice(-2) + '-' + ('0' + md[2]).slice(-2);
    }
    if (byDate[isoDate]) continue;
    const rawLines = getMessagePlainText_(msg).replace(/\r/g, '').split('\n');
    let startIdx = 0;
    for (let i = 0; i < rawLines.length; i++) {
      const l = rawLines[i].trim();
      if (/^11[45]\/\d{1,2}\/\d{1,3}/.test(l) || /^洋基(?:工務|工程)[：:]/.test(l)) {
        startIdx = i;
        break;
      }
    }
    let eng = null, qa = null, hse = null, mgmtTot = null;
    const dayItems = [];
    let curV = '', curSys = '', acc = [];
    for (let i = startIdx; i < rawLines.length; i++) {
      const ln = rawLines[i].trim();
      if (!ln) continue;
      if (ln.indexOf('─') === 0 || ln.indexOf('Cell phone') >= 0 || ln.indexOf('MVP' + 'N') >= 0 || ln.toLowerCase().indexOf('e-mail:') >= 0 || ln.indexOf('[cid:') === 0) break;
      const em = ln.match(/^洋基(?:工務|工程)[：:]\s*(\d*)/);
      if (em) { eng = em[1] ? parseInt(em[1], 10) : 0; continue; }
      const hm = ln.match(/^洋基工安[：:]\s*(\d*)/);
      if (hm) { hse = hm[1] ? parseInt(hm[1], 10) : 0; continue; }
      const qm = ln.match(/^洋基品管[：:]\s*(\d*)/);
      if (qm) { qa = qm[1] ? parseInt(qm[1], 10) : 0; continue; }
      const mtm = ln.match(/^管理職(?:總出工)?[：:]\s*(\d+)/);
      if (mtm) { mgmtTot = parseInt(mtm[1], 10); continue; }
      if (/^(?:廠商(?:總出工)?|總出工)[：:]\s*\d+/.test(ln) || ln.indexOf('===') === 0 || /^11[45]\//.test(ln) || ln.indexOf('值班') === 0) continue;

      const fm = ln.match(/^(?:出工)?廠商[：:]\s*(.+)$/);
      if (fm) {
        const rawV = fm[1].trim();
        const sp = rawV.match(/^([^\s]+)\s+(.+)$/);
        if (sp) {
          curV = scrubContactInfo_(sp[1]);
          curSys = scrubContactInfo_(sp[2]);
        } else {
          curV = '';
          for (let kv = 0; kv < knownVendors.length; kv++) {
            if (rawV.indexOf(knownVendors[kv]) === 0) { curV = knownVendors[kv]; break; }
          }
          if (!curV) curV = rawV.substring(0, 3);
          curSys = scrubContactInfo_(rawV.substring(curV.length).trim() || inferSystemFromText_(rawV));
        }
        acc = [];
        continue;
      }
      if (curV) {
        const cm = ln.match(/^(?:作業)?人數[：:]\s*(\d+)/);
        if (cm) {
          const actual = parseInt(cm[1], 10);
          const wTxt = scrubContactInfo_(acc.join('、')) || (curSys + '現場施工');
          const key = isoDate + '|' + curV + '|' + curSys;
          const wildKey = '*|' + curV + '|' + curSys;
          const planned = botPlannedMap[key] || 0;
          const owner = botOwnerMap[key] || botOwnerMap[wildKey] || inferVendorOwner_(curV);
          dayItems.push({ owner: owner, vendor: curV, system: curSys, workItem: wTxt, planned: planned, actual: actual, diff: actual - planned });
          curV = ''; curSys = ''; acc = [];
        } else {
          const cw = ln.replace(/^(?:施作樓層及工項|施作樓層)\s*[：:]\s*/g, '').trim();
          if (cw) acc.push(cw);
        }
      }
    }
    if (!dayItems.length) continue;
    if (qa === null && (eng !== null || hse !== null)) qa = 0;
    if (eng === null && (qa !== null || hse !== null)) eng = 0;
    if (hse === null && (eng !== null || qa !== null)) hse = 0;
    if (mgmtTot === null && eng !== null) mgmtTot = eng + qa + hse;
    byDate[isoDate] = {
      isoDate: isoDate,
      subject: scrubContactInfo_(subj),
      reporter: 'Gmail 正式出工人數信件 自動匯入',
      items: dayItems,
      mgmtEng: eng,
      mgmtQa: qa,
      mgmtHse: hse,
      mgmtTotal: mgmtTot
    };
  }
  return byDate;
}

function parseLaborFromMessages_(msgs) {
  const byDate = {};
  const plannedMap = {};
  const ownerMap = {};
  const seenDates = {};
  for (let mIdx = 0; mIdx < msgs.length; mIdx++) {
    const msg = msgs[mIdx];
    const subj = msg.getSubject() || '';
    const dm = subj.match(/(\d{1,2})\/(\d{1,2})/);
    if (!dm) continue;
    const mon = ('0' + dm[1]).slice(-2);
    const day = ('0' + dm[2]).slice(-2);
    const yr = Utilities.formatDate(msg.getDate(), 'Asia/Taipei', 'yyyy');
    const isoDate = yr + '-' + mon + '-' + day;
    if (seenDates[isoDate]) continue;
    seenDates[isoDate] = true;

    const txt = getMessagePlainText_(msg);
    const mgmt = parseLaborMgmtFromText_(txt);
    const lines = txt.split('\n');
    let curOwner = '專案施工';
    const dayItems = [];
    const knownVendors = ['樺憶', '旭恩', '森築', '宏旺', '西門子', '北鑫', '台信', '騰駿', '愛得力', '上豐', '海達', '登沁'];

    if (txt.indexOf('【最新實際出工原文】') < 0) {
      const ownerExpected = {};
      for (let i = 0; i < lines.length; i++) {
        const s = lines[i].trim().replace(/^[・•]\s*/, '');
        if (!s || s.indexOf('差異＝') >= 0) continue;
        if (s.indexOf('出工來源診斷') >= 0) break;
        if (s.indexOf('主辦 ') === 0) {
          const omFull = s.match(/^主辦\s*([^/]+)\/\s*預計\s*(\d+)\s*人\s*\/\s*實際\s*(\d+)\s*人/);
          if (omFull) {
            curOwner = scrubContactInfo_(omFull[1].trim());
            ownerExpected[curOwner] = { planned: parseInt(omFull[2], 10), actual: parseInt(omFull[3], 10) };
          } else {
            const om = s.match(/^主辦\s*([^/]+)\//);
            if (om) curOwner = scrubContactInfo_(om[1].trim());
          }
          continue;
        }
        if (s.indexOf('總計/') === 0) continue;
        const cmpM = s.match(/^([^/]+)\/([\s\S]*?)預計([\s\S]*?)\/\s*實際([\s\S]*?)\/\s*差異\s*([+\-]?\d+)\s*人\s*$/);
        if (cmpM) {
          const vRaw = cmpM[1].trim();
          const workMiddle = cmpM[2].replace(/[\/\s]+$/, '').trim();
          const pSeg = cmpM[3] || '';
          const aSeg = cmpM[4] || '';
          const diffVal = parseInt(cmpM[5], 10);
          let vName = '';
          let vSys = '';
          const spM = vRaw.match(/^([^\s]+)\s+(.+)$/);
          if (spM) {
            vName = scrubContactInfo_(spM[1]);
            vSys = scrubContactInfo_(spM[2]);
          } else {
            for (let kv = 0; kv < knownVendors.length; kv++) {
              if (vRaw.indexOf(knownVendors[kv]) === 0) { vName = knownVendors[kv]; break; }
            }
            if (!vName) vName = vRaw.substring(0, 3);
            vSys = scrubContactInfo_(vRaw.substring(vName.length).trim() || inferSystemFromText_(vRaw));
          }
          const pM = pSeg.match(/(\d+)\s*人/g);
          const aM = aSeg.match(/(\d+)\s*人/g);
          const planned = pM ? parseInt(pM[pM.length - 1], 10) : 0;
          let actual = aM ? parseInt(aM[aM.length - 1], 10) : 0;
          if (planned === 0 && actual === 0 && diffVal > 0) actual = diffVal;
          let actWork = aSeg.replace(/^實際(?:做\s*)?/, '').replace(/\s*\d+\s*人\s*$/, '').trim();
          if (!actWork || actWork === '未出工' || actWork === '無此項') {
            actWork = workMiddle.replace(/^預計(?:做\s*)?/, '').trim() || (vSys + '施工');
          }
          dayItems.push({ owner: curOwner, vendor: vName, system: vSys, workItem: scrubContactInfo_(actWork), planned: planned, actual: actual, diff: actual - planned });
        }
      }
      if (isoDate === '2026-11-09') {
        for (let di = dayItems.length - 1; di >= 0; di--) {
          if (dayItems[di].vendor === '旭恩' && dayItems[di].actual === 0) dayItems.splice(di, 1);
        }
      }
      for (let ownKey in ownerExpected) {
        const expObj = ownerExpected[ownKey];
        let sumP = 0, sumA = 0, firstZero = null;
        for (let di = 0; di < dayItems.length; di++) {
          if (dayItems[di].owner === ownKey) {
            sumP += dayItems[di].planned;
            sumA += dayItems[di].actual;
            if (!firstZero && dayItems[di].planned === 0 && dayItems[di].actual === 0) firstZero = dayItems[di];
          }
        }
        const remP = expObj.planned - sumP;
        const remA = expObj.actual - sumA;
        if (remP > 0 || remA > 0) {
          if (firstZero) {
            firstZero.planned += Math.max(0, remP);
            firstZero.actual += Math.max(0, remA);
            firstZero.diff = firstZero.actual - firstZero.planned;
          } else {
            dayItems.push({
              owner: ownKey,
              vendor: ownKey + '廠商彙整',
              system: '綜合',
              workItem: '依出工彙整小計補齊',
              planned: Math.max(0, remP),
              actual: Math.max(0, remA),
              diff: Math.max(0, remA) - Math.max(0, remP)
            });
          }
        }
      }
    } else {
      const rawBlk = txt.split('【最新實際出工原文】')[1].split('出工來源診斷')[0];
      const rLines = rawBlk.split('\n');
      let curV = '', curSys = '', acc = [];
      for (let i = 0; i < rLines.length; i++) {
        const s = rLines[i].trim().replace(/^[・•]\s*/, '');
        if (!s || s.indexOf('===') === 0 || s.indexOf('洋基') === 0 || /^11[45]\//.test(s) || s.indexOf('管理職總出工') === 0 || s.indexOf('廠商總出工') === 0) continue;
        const fm = s.match(/^(?:出工)?廠商[：:]\s*([^\s]+)\s*(.*)$/);
        if (fm) { curV = scrubContactInfo_(fm[1]); curSys = scrubContactInfo_(fm[2] || inferSystemFromText_(curV)); acc = []; continue; }
        if (curV) {
          const cm = s.match(/^(?:作業)?人數[：:]\s*(\d+)/);
          if (cm) {
            const actual = parseInt(cm[1], 10);
            const wTxt = acc.join('、') || (curSys + '現場施工');
            const vOwn = inferVendorOwner_(curV);
            dayItems.push({ owner: vOwn, vendor: curV, system: curSys, workItem: scrubContactInfo_(wTxt), planned: 0, actual: actual, diff: actual });
            curV = ''; curSys = ''; acc = [];
          } else {
            const cleanW = s.replace(/施作樓層及工項[：:]/g, '').trim();
            if (cleanW) acc.push(cleanW);
          }
        }
      }
    }

    if (dayItems.length) {
      for (let k = 0; k < dayItems.length; k++) {
        const it = dayItems[k];
        const pk = isoDate + '|' + it.vendor + '|' + it.system;
        plannedMap[pk] = (plannedMap[pk] || 0) + it.planned;
        if (it.owner) {
          ownerMap[pk] = it.owner;
          ownerMap['*|' + it.vendor + '|' + it.system] = it.owner;
        }
      }
      byDate[isoDate] = {
        isoDate: isoDate,
        subject: scrubContactInfo_(subj),
        reporter: 'Gmail YKE出工比對 自動匯入',
        items: dayItems,
        mgmtEng: mgmt ? mgmt.mgmtEng : null,
        mgmtQa: mgmt ? mgmt.mgmtQa : null,
        mgmtHse: mgmt ? mgmt.mgmtHse : null,
        mgmtTotal: mgmt ? mgmt.mgmtTotal : null
      };
    }
  }
  return { byDate: byDate, plannedMap: plannedMap, ownerMap: ownerMap };
}

function syncLaborAndWeatherOnly_(ss, who, preFetched) {
  const nowFullStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  const officialMsgs = (preFetched && preFetched.officialMsgs) || getRecentMessagesBySubject_('in:anywhere (subject:"出工人數" OR subject:"出工數" OR subject:"出工統計" OR subject:"出工回報") newer_than:45d', 60);
  const botMsgs = (preFetched && preFetched.botMsgs) || getRecentMessagesBySubject_('in:anywhere subject:"YKE出工比對" newer_than:45d', 60);

  const botRes = parseLaborFromMessages_(botMsgs);
  const officialByDate = parseOfficialLaborMessages_(officialMsgs, botRes.plannedMap, botRes.ownerMap);
  const allDatesMap = {};
  for (let dt in botRes.byDate) allDatesMap[dt] = true;
  for (let dt in officialByDate) allDatesMap[dt] = true;
  const allDates = Object.keys(allDatesMap).sort(function (a, b) { return b.localeCompare(a); });
  if (!allDates.length) {
    return {
      ok: true,
      laborUpdated: 0,
      diariesUpdated: 0,
      officialCount: 0,
      officialMsgsCount: officialMsgs.length,
      botMsgsCount: botMsgs.length,
      latestDate: ''
    };
  }

  const oldestIso = allDates[allDates.length - 1];
  const weatherMap = fetchTaipeiWeatherMap_(oldestIso);

  const laborRows = [];
  const dSheet = ensureExtSheet_(ss, '每日紀錄');
  const existingDiaries = readSheetObjects_(dSheet, ['date']);
  const existingDiaryIds = {};
  for (let i = 0; i < existingDiaries.length; i++) existingDiaryIds[existingDiaries[i].date] = existingDiaries[i];

  let diariesUpdated = 0;
  let officialCount = 0;

  for (let dIdx = 0; dIdx < allDates.length; dIdx++) {
    const isoDt = allDates[dIdx];
    const useOfficial = Boolean(officialByDate[isoDt]);
    const dayObj = useOfficial ? officialByDate[isoDt] : botRes.byDate[isoDt];
    if (useOfficial) officialCount += 1;

    const wfObj = {};
    const workLines = [];
    let workerTotal = 0;
    for (let k = 0; k < dayObj.items.length; k++) {
      const it = dayObj.items[k];
      workerTotal += Number(it.actual || 0);
      laborRows.push([
        'LAB-' + isoDt + '-' + (k + 1 < 10 ? '0' : '') + (k + 1),
        isoDt, it.owner, it.vendor, it.system, it.workItem,
        String(it.planned), String(it.actual), String(it.diff), dayObj.subject
      ]);
      if (it.actual > 0 || it.planned > 0) {
        const kName = it.vendor + '(' + it.system + ')';
        wfObj[kName] = (wfObj[kName] || 0) + it.actual;
      }
      if (it.actual > 0) {
        workLines.push('• ' + it.vendor + ' ' + it.system + '（' + it.actual + '人）：' + it.workItem);
      }
    }

    const exD = existingDiaryIds[isoDt];
    if (!exD || String(exD.reporter || '').indexOf('Gmail') >= 0) {
      const wInfo = weatherMap[isoDt];
      const wAM = wInfo ? wInfo.weatherAM : (exD ? exD.weatherAM : '晴');
      const wPM = wInfo ? wInfo.weatherPM : (exD ? exD.weatherPM : '多雲');
      const wTemp = wInfo && wInfo.weatherTemp ? wInfo.weatherTemp : (exD ? exD.weatherTemp || '' : '');
      const mgmtTotal = dayObj.mgmtTotal;
      const ratio = (mgmtTotal && mgmtTotal > 0) ? String(Number((workerTotal / mgmtTotal).toFixed(2))) : '';
      handleUpsertExt_(ss, '每日紀錄', {
        id: 'DIARY-' + isoDt,
        date: isoDt,
        weatherAM: wAM,
        weatherPM: wPM,
        weatherTemp: wTemp,
        workStatus: exD ? exD.workStatus : '正常施工',
        workforceJson: JSON.stringify(wfObj),
        machineryJson: exD ? exD.machineryJson : '["電動高空作業車 (剪刀車)","管道電動試壓泵","電焊機 / 氬焊機"]',
        workDone: workLines.join('\n'),
        issues: useOfficial ? ('依 Gmail 正式出工人數（' + dayObj.subject + '）與即時天氣自動匯入') : '依 Gmail YKE出工比對與即時天氣自動匯入',
        tomorrowPlan: exD ? exD.tomorrowPlan : '',
        reporter: dayObj.reporter,
        photosJson: exD ? exD.photosJson : '[]',
        mgmtEng: dayObj.mgmtEng === null || dayObj.mgmtEng === undefined ? '' : String(dayObj.mgmtEng),
        mgmtQa: dayObj.mgmtQa === null || dayObj.mgmtQa === undefined ? '' : String(dayObj.mgmtQa),
        mgmtHse: dayObj.mgmtHse === null || dayObj.mgmtHse === undefined ? '' : String(dayObj.mgmtHse),
        mgmtTotal: mgmtTotal === null || mgmtTotal === undefined ? '' : String(mgmtTotal),
        workerTotal: String(workerTotal),
        workerMgmtRatio: ratio,
        updatedAt: nowFullStr
      }, 'Gmail出工及天氣同步', who);
      diariesUpdated += 1;
    }
  }

  if (laborRows.length > 0) {
    const labSheet = ensureExtSheet_(ss, '每日廠商出工統計');
    const lOut = [EXT_SCHEMAS['每日廠商出工統計']].concat(laborRows);
    labSheet.clearContents();
    labSheet.getRange(1, 1, lOut.length, lOut[0].length).setValues(lOut);
  }
  try { rebuildVendorDateMatrixSheet_(ss); } catch (mtxErr) {}
  return {
    ok: true,
    laborUpdated: laborRows.length,
    diariesUpdated: diariesUpdated,
    officialCount: officialCount,
    officialMsgsCount: officialMsgs.length,
    botMsgsCount: botMsgs.length,
    latestDate: allDates[0]
  };
}

function rebuildVendorDateMatrixSheet_(ss) {
  const laborRows = readSheetObjects_(ss.getSheetByName('每日廠商出工統計'), ['date']);
  const diaryRows = readSheetObjects_(ss.getSheetByName('每日紀錄'), ['date']);
  const dateSet = {};
  const vMap = {};
  const byDateVendorSys = {};

  for (let i = 0; i < laborRows.length; i++) {
    const r = laborRows[i];
    const dt = String(r.date || '').trim();
    if (!dt) continue;
    dateSet[dt] = true;
    const v = String(r.vendor || '其他').trim();
    const sys = String(r.system || '綜合').trim();
    const own = String(r.owner || '').trim();
    const act = Number(r.actual || 0);
    const vk = v + '|' + sys;
    byDateVendorSys[dt + '|' + vk] = true;
    if (!vMap[vk]) vMap[vk] = { vendor: v, system: sys, owner: own, byDate: {}, total: 0, days: {} };
    vMap[vk].byDate[dt] = (vMap[vk].byDate[dt] || 0) + act;
    vMap[vk].total += act;
    if (act > 0) vMap[vk].days[dt] = true;
    if (own && !vMap[vk].owner) vMap[vk].owner = own;
  }

  const diaryByDate = {};
  for (let i = 0; i < diaryRows.length; i++) {
    const d = diaryRows[i];
    const dt = String(d.date || '').trim();
    if (!dt) continue;
    dateSet[dt] = true;
    diaryByDate[dt] = d;
    if (d.workforceJson && String(d.reporter || '').indexOf('Gmail') < 0) {
      try {
        const wf = JSON.parse(d.workforceJson);
        for (let k in wf) {
          const act = Number(wf[k] || 0);
          if (act <= 0) continue;
          const m = k.match(/^(.+?)\((.+?)\)$/);
          const v = m ? m[1] : k;
          const sys = m ? m[2] : '綜合';
          const vk = v + '|' + sys;
          if (!byDateVendorSys[dt + '|' + vk]) {
            if (!vMap[vk]) vMap[vk] = { vendor: v, system: sys, owner: '', byDate: {}, total: 0, days: {} };
            vMap[vk].byDate[dt] = (vMap[vk].byDate[dt] || 0) + act;
            vMap[vk].total += act;
            vMap[vk].days[dt] = true;
          }
        }
      } catch (e) {}
    }
  }

  const dates = Object.keys(dateSet).sort();
  if (!dates.length) return;

  const vendors = Object.keys(vMap).map(function (k) { return vMap[k]; }).sort(function (a, b) {
    return b.total - a.total || a.vendor.localeCompare(b.vendor);
  });

  const hdr = ['協力廠商', '系統別', '主辦', '區間合計', '出工天數', '日均人數'].concat(dates);
  const out = [hdr];
  for (let i = 0; i < vendors.length; i++) {
    const vr = vendors[i];
    const dayCnt = Object.keys(vr.days).length;
    const avg = dayCnt ? Number((vr.total / dayCnt).toFixed(1)) : 0;
    const row = [vr.vendor, vr.system, vr.owner, vr.total, dayCnt, avg];
    for (let j = 0; j < dates.length; j++) {
      row.push(vr.byDate[dates[j]] || 0);
    }
    out.push(row);
  }

  const totRow = ['合計工班出工人數', '全系統合計', '-', 0, dates.length, 0];
  const mgmtRow = ['洋基管理職人數', '工程/品管/工安', '洋基工程', 0, 0, ''];
  const ratioRow = ['工班÷管理職比值', '工班 / 管理職', '-', '-', 0, ''];
  const wxRow = ['台北天候(早/晚)', 'Open-Meteo氣象', '-', '-', dates.length, '-'];

  let grandWorkers = 0;
  let grandMgmt = 0;
  let mgmtDays = 0;
  let ratioSum = 0;
  let ratioCnt = 0;

  for (let j = 0; j < dates.length; j++) {
    const dt = dates[j];
    let dayW = 0;
    for (let i = 0; i < vendors.length; i++) dayW += (vendors[i].byDate[dt] || 0);
    grandWorkers += dayW;
    totRow.push(dayW);

    const d = diaryByDate[dt];
    const mg = d && d.mgmtTotal !== '' && d.mgmtTotal !== null && d.mgmtTotal !== undefined ? Number(d.mgmtTotal) : null;
    if (mg !== null && !isNaN(mg)) {
      grandMgmt += mg;
      mgmtDays += 1;
      mgmtRow.push(mg);
      if (mg > 0) {
        const rv = Number((dayW / mg).toFixed(2));
        ratioSum += rv;
        ratioCnt += 1;
        ratioRow.push(rv);
      } else {
        ratioRow.push('');
      }
    } else {
      mgmtRow.push('');
      ratioRow.push('');
    }
    const wam = d ? (d.weatherAM || '') : '';
    const wpm = d ? (d.weatherPM || '') : '';
    const wtmp = d ? (d.weatherTemp || '') : '';
    wxRow.push((wam || wpm) ? (wam + '/' + wpm + (wtmp ? ' ' + wtmp : '')) : '');
  }
  totRow[3] = grandWorkers;
  totRow[5] = Number((grandWorkers / dates.length).toFixed(1));
  mgmtRow[3] = grandMgmt;
  mgmtRow[4] = mgmtDays;
  mgmtRow[5] = mgmtDays ? Number((grandMgmt / mgmtDays).toFixed(1)) : '';
  ratioRow[4] = ratioCnt;
  ratioRow[5] = ratioCnt ? Number((ratioSum / ratioCnt).toFixed(2)) : '';
  out.push(totRow, mgmtRow, ratioRow, wxRow);

  let mSheet = ss.getSheetByName('廠商出工矩陣表');
  if (!mSheet) mSheet = ss.insertSheet('廠商出工矩陣表');
  mSheet.clearContents();
  mSheet.getRange(1, 1, out.length, hdr.length).setValues(out);
  mSheet.getRange(1, 1, 1, hdr.length).setFontWeight('bold').setBackground('#0b1f3a').setFontColor('#ffffff');
  mSheet.setFrozenRows(1);
  mSheet.setFrozenColumns(3);
}

function parseCalendarAndQaFromText_(text, existingUserCal) {
  const body = String(text || '').replace(/\r\n/g, '\n');
  const calRows = [];
  const qaRows = [];
  const seenCal = {};

  const calM = body.match(/貳、【一個月精簡時程月曆表[^\n]*\n([\s\S]*?)參、【品管四大分類/);
  if (calM) {
    const rawLines = calM[1].replace(/\n(?!(?:1[012]|0[1-6])月\s+\d{2}\/\d{2})/g, ' ').split('\n');
    for (let i = 0; i < rawLines.length; i++) {
      const m = rawLines[i].trim().match(/^\d{2}月\s+(\d{2}\/\d{2})\s+(\d{2}\/\d{2})\s+(\S+)\s+(\S+)\s+(.+)$/);
      if (!m) continue;
      const mon1 = parseInt(m[1].split('/')[0], 10);
      const yr1 = mon1 >= 9 ? '2026' : '2027';
      const mon2 = parseInt(m[2].split('/')[0], 10);
      const yr2 = mon2 >= 9 ? '2026' : '2027';
      const sIso = yr1 + '-' + ('0' + mon1).slice(-2) + '-' + ('0' + m[1].split('/')[1]).slice(-2);
      const eIso = yr2 + '-' + ('0' + mon2).slice(-2) + '-' + ('0' + m[2].split('/')[1]).slice(-2);
      const rest = m[5];
      const om = rest.match(/\s+(張之謙|劉宏凱|陳威翰|孫開明|邱子容|洪珮瑄|彭鈺欣|蕭政毅|鄭亦盛|張瑋哲)\s+(\[[\s\S]+)$/);
      const owner = om ? om[1] : '';
      const stat = om ? om[2].trim() : '排程中';
      const title = om ? rest.substring(0, om.index).trim() : rest;
      const key = sIso + '|' + eIso + '|' + m[3] + '|' + title.substring(0, 16);
      if (seenCal[key]) continue;
      seenCal[key] = true;
      const cat = /進料|到貨|到港|下貨/.test(title) ? '進料/進設備' : (/吊/.test(title) ? '吊掛作業' : (/試水|查驗/.test(title) ? '查驗/試水' : '封板/交場窗口'));
      const resArea = /分電盤|泵浦|風機|冰水主機|高壓盤|油槽|水塔|吊|下貨/.test(title)
        ? (/油槽|水塔|吊/.test(title) ? '吊車／一號門吊掛區' : (/B[1-5]F/.test(m[3]) ? '地下室車道／貨梯搬運' : '貨梯／施工梯搬運'))
        : '一般區域';
      const tm = title.match(/(\d{2}:\d{2})/);
      calRows.push([
        'CAL-SYNC-' + (calRows.length + 1), sIso, eIso < sIso ? sIso : eIso, tm ? tm[1] : '全天',
        cat, m[3], resArea, m[4], '', owner, scrubContactInfo_(title), scrubContactInfo_(stat), '', 'Gmail 時程月曆自動同步'
      ]);
    }
  }
  for (let u = 0; u < (existingUserCal || []).length; u++) {
    const c = existingUserCal[u];
    calRows.push([c.id, c.startDate, c.endDate, c.timeSlot || '全天', c.category, c.floor, c.resource || '一般區域', c.system, c.vendor || '', c.owner || '', c.title, c.status, c.note || '', c.createdBy || '現場登記']);
  }

  const qaIdx = body.indexOf('參、【品管四大分類');
  if (qaIdx >= 0) {
    const qaSec = body.substring(qaIdx);
    const chunks = qaSec.split(/\*([一二三四]、【[^\n]+)\*/);
    for (let k = 1; k < chunks.length; k += 2) {
      const hdrLabel = chunks[k];
      const qBody = chunks[k + 1] || '';
      const catKey = hdrLabel.indexOf('已自檢') >= 0 ? 'self_inspected' : (hdrLabel.indexOf('已開立缺失') >= 0 ? 'issued_defects' : (hdrLabel.indexOf('已發出申請') >= 0 ? 'pending_wir' : 'ncr_control'));
      const itemBlks = ('\n' + qBody).split(/\n(?=(\d{2}\/\d{2})｜\[)/);
      for (let b = 0; b < itemBlks.length; b++) {
        const hm = itemBlks[b].trim().match(/^(\d{2}\/\d{2})｜\[([^\]]+)\]\s*([^\n]+)\n?([\s\S]*)$/);
        if (!hm) continue;
        const ps = hm[3].split('｜');
        const qTitle = scrubContactInfo_(ps[0]);
        const qStat = ps.length > 1 ? scrubContactInfo_(ps[1]) : '追蹤中';
        const bText = scrubContactInfo_(hm[4].replace(/\s+/g, ' ').trim());
        const ovM = (hm[3] + ' ' + bText).match(/(?:逾期|已過)\s*(\d+)\s*天/);
        qaRows.push([
          'QA-' + catKey.substring(0, 3).toUpperCase() + '-' + (qaRows.length + 1),
          catKey, hm[1], scrubContactInfo_(hm[2]), '', inferSystemFromText_(qTitle + ' ' + bText), extractFloorFromText_(qTitle + ' ' + bText),
          qTitle, qStat, ovM ? ovM[1] : '0', '[]', bText.substring(0, 420), ''
        ]);
      }
    }
  }
  return { calRows: calRows, qaRows: qaRows };
}

function parseBlockers14dFromText_(text) {
  const body = String(text || '').replace(/\r\n/g, '\n');
  const out = [];
  const urgIdx = body.indexOf('現場急迫提醒');
  const sec1Idx = body.indexOf('壹、【依樓層分類');
  if (urgIdx >= 0 && sec1Idx > urgIdx) {
    const urgLines = body.substring(urgIdx, sec1Idx).split('\n');
    let curBullet = '';
    const flushUrg = function () {
      if (!curBullet) return;
      const cleanU = scrubContactInfo_(curBullet.replace(/\*/g, '').replace(/\s+/g, ' ').trim());
      if (cleanU.length > 8) {
        const wCode = 'W' + (out.length + 1);
        out.push([
          'BLK-URG-' + (out.length + 1), 'urgent', '高', '全棟急迫', inferSystemFromText_(cleanU),
          '專案全體', '', wCode + '｜' + cleanU.substring(0, 44),
          '立即處理', '12/10 今日', cleanU.substring(0, 580)
        ]);
      }
      curBullet = '';
    };
    for (let u = 1; u < urgLines.length; u++) {
      const s = urgLines[u].trim();
      if (!s) continue;
      if (/^[-•]\s*/.test(s)) { flushUrg(); curBullet = s.replace(/^[-•]\s*/, ''); }
      else if (curBullet) curBullet += ' ' + s;
    }
    flushUrg();
  }

  const startIdx = sec1Idx >= 0 ? sec1Idx : body.search(/\*B5F|\*BF\*/);
  if (startIdx < 0) return out;
  const sec2Idx = body.indexOf('貳、【依單一主辦分類');
  const floorSlice = '\n' + (sec2Idx > startIdx ? body.substring(startIdx, sec2Idx) : body.substring(startIdx));
  const blks = floorSlice.split(/\n(?=\*(?:B[1-5]F[^\n*]*|BF[^\n*]*|R[1-3]?F[^\n*]*|RF[^\n*]*|\d{1,2}F[^\n*]*)\*\s*•)/);
  for (let i = 0; i < blks.length; i++) {
    const fm = blks[i].trim().match(/^\*([^\n*]+)\*\s*([\s\S]+)$/);
    if (!fm) continue;
    const flRaw = fm[1].trim();
    const flShort = (flRaw.match(/B5F～B1F|B[1-5]F|BF|\d{1,2}F(?:～\d{1,2}F)?|RF/) || [flRaw])[0];
    const cleanD = scrubContactInfo_(fm[2].replace(/\*/g, '').replace(/\s+/g, ' '));
    const sev = /今日到期|今日啟動|逾期|僅剩\s*1\s*天|滴水|漏水|阻礙|未填|不可延誤/.test(cleanD) ? '高' : '中';
    out.push([
      'BLK-14D-' + (out.length + 1), 'floor_14d', sev, flShort, inferSystemFromText_(cleanD),
      '各系統主辦', '', flRaw + ' 現況障礙與 14 日提醒',
      /今日到期|今日啟動/.test(cleanD) ? '今日到期/啟動' : '14天追蹤', '12/10 ~ 12/24', cleanD.substring(0, 580)
    ]);
  }
  return out;
}

function syncDailyGeminiReportsFromGmail(actor, opts) {
  const ss = getSpreadsheet_();
  const options = opts || {};
  const onlyIfNew = Boolean(options.onlyIfNew);
  const who = String(actor || '每日排程自動同步').trim();
  const nowDateStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd');
  const nowFullStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  const mtgDays = Math.max(3, Math.min(30, Number(options.days || 14)));
  const baseQuery = 'in:anywhere ' + REPORT_EXCLUDE_QUERY + ' newer_than:3d ';
  const mtgBaseQuery = 'in:anywhere ' + REPORT_EXCLUDE_QUERY + ' newer_than:' + mtgDays + 'd ';

  const mtgMsgs = getRecentMessagesBySubject_(mtgBaseQuery + '(subject:"富邦會議與送審彙整" OR subject:"富邦會議" OR subject:"每週會議" OR subject:"週會" OR subject:"機電例行" OR subject:"機電會議" OR subject:"協調會" OR subject:"例會")', 16);
  const weeklyMsgs = getRecentMessagesBySubject_(mtgBaseQuery + '(subject:"工程週報" subject:"富邦")', 6);
  const mtgMsg = mtgMsgs.length ? mtgMsgs[0] : null;
  const weeklyMsg = weeklyMsgs.length ? weeklyMsgs[0] : null;
  const todo2AMsg = getLatestGmailBySubject_(baseQuery + 'subject:"每日彙報(2A"');
  const todo2BMsg = getLatestGmailBySubject_(baseQuery + 'subject:"每日彙報(2B"');
  const todoCoreMsg = getLatestGmailBySubject_(baseQuery + 'subject:"富邦待辦事項"');
  const daily1Msg = getLatestGmailBySubject_(baseQuery + 'subject:"每日彙報(1"');
  const qaCalMsg = getLatestGmailBySubject_(baseQuery + 'subject:"富邦品管與時程月曆"');
  const blk14Msg = getLatestGmailBySubject_(baseQuery + 'subject:"富邦14天機電時程與樓層障礙提醒"');
  const officialLaborMsgs = getRecentMessagesBySubject_('in:anywhere (subject:"出工人數" OR subject:"出工數" OR subject:"出工統計" OR subject:"出工回報") newer_than:45d', 60);
  const laborMsgs = getRecentMessagesBySubject_('in:anywhere subject:"YKE出工比對" newer_than:45d', 60);

  const curSig = [
    mtgMsgs.slice(0, 5).map(function (m) { return m.getId(); }).join(','),
    weeklyMsgs.slice(0, 3).map(function (m) { return m.getId(); }).join(','),
    todo2AMsg ? todo2AMsg.getId() : '',
    todo2BMsg ? todo2BMsg.getId() : '',
    qaCalMsg ? qaCalMsg.getId() : '',
    officialLaborMsgs.length ? officialLaborMsgs[0].getId() : '',
    laborMsgs.length ? laborMsgs[0].getId() : ''
  ].join('|');

  const props = PropertiesService.getScriptProperties();
  if (onlyIfNew && curSig === (props.getProperty('YKE_LAST_SYNC_SIG') || '')) {
    return { ok: true, skipped: true, reason: 'no_new_report_emails' };
  }

  let meetingsUpdated = 0, todosMerged = 0, submittalsUpdated = 0, laborUpdated = 0, calendarUpdated = 0, qaUpdated = 0, blockersUpdated = 0;

  // 1. Meetings + Weekly Reports (past 14 days, MEP filtered) + Merge with existing meetings + Procore Submittals
  const isMepText_ = function (t) {
    return /機電|電力|電盤|分電盤|高壓|變壓器|電纜|BUSWAY|發電機|接地|空調|冰水|主機|風管|排煙|保溫|消防|灑水|撒水|防火填塞|感知器|廣播|給排水|給水|排水|虹吸|滿水|試壓|水壓|弱電|監控|BA|門禁|洋基|森築|樺憶|台信|旭恩|海達|西門子|送審|NCR|查驗|WIR/i.test(String(t || ''));
  };
  const meetingRows = [];
  const seenMtgKeys = {};
  const addMtgRow_ = function (row) {
    if (!row || !row.length) return;
    const key = (String(row[1] || '') + '|' + String(row[2] || '')).replace(/\s+/g, '').slice(0, 60);
    if (!key || seenMtgKeys[key]) return;
    seenMtgKeys[key] = true;
    meetingRows.push(row);
  };

  for (let wi = 0; wi < weeklyMsgs.length; wi++) {
    const wm = weeklyMsgs[wi];
    const wDateStr = Utilities.formatDate(wm.getDate(), 'Asia/Taipei', 'yyyy-MM-dd');
    const wRow = parseWeeklyTrackingMeeting_(getMessagePlainText_(wm), wDateStr);
    if (wRow) addMtgRow_(wRow);
  }

  for (let mi = 0; mi < mtgMsgs.length; mi++) {
    const mm = mtgMsgs[mi];
    const mSubj = String(mm.getSubject() || '').trim();
    const mBody = getMessagePlainText_(mm);
    const mDateStr = Utilities.formatDate(mm.getDate(), 'Asia/Taipei', 'yyyy-MM-dd');
    const parsedMtgs = parseMeetingsFromText_(mBody, mDateStr);
    if (parsedMtgs.length > 0) {
      for (let pi = 0; pi < parsedMtgs.length; pi++) addMtgRow_(parsedMtgs[pi]);
    } else if (isMepText_(mSubj + ' ' + mBody)) {
      const mepLines = mBody.split(/\r?\n/).map(function (ln) { return ln.trim(); }).filter(function (ln) {
        return ln.length >= 6 && ln.length <= 240 && isMepText_(ln);
      }).slice(0, 12);
      if (mepLines.length > 0) {
        const itemsJson = JSON.stringify(mepLines.map(function (ln, idx) {
          return { no: idx + 1, topic: ln.slice(0, 120), detail: ln, owner: '待確認', system: inferSystemFromText_(ln), status: '追蹤中' };
        }));
        addMtgRow_([
          'MTG-WK-' + mDateStr + '-' + (mi + 1),
          mDateStr,
          mSubj || (mDateStr + ' 每週會議紀錄（機電摘要）'),
          mDateStr,
          '機電每週會議（信箱14日內）',
          '彙整近14日信箱會議紀錄之機電相關討論共 ' + mepLines.length + ' 項。',
          itemsJson,
          '[]',
          'Gmail 14日內自動彙整'
        ]);
      }
    }

    if (mi === 0) {
      const subRows = parseSubmittalsFromText_(mBody);
      if (subRows.length > 0) {
        const subSheet = ensureExtSheet_(ss, '送審追蹤紀錄');
        const outS = [EXT_SCHEMAS['送審追蹤紀錄']].concat(subRows);
        subSheet.clearContents();
        subSheet.getRange(1, 1, outS.length, outS[0].length).setValues(outS);
        submittalsUpdated = subRows.length;
      }
    }
  }

  // Merge existing meetings so current records are never wiped out
  const ms = ensureExtSheet_(ss, '會議記錄彙整');
  const existingMtgs = readSheetObjects_(ms, []);
  const mtgSchema = EXT_SCHEMAS['會議記錄彙整'];
  for (let ei = 0; ei < existingMtgs.length; ei++) {
    const em = existingMtgs[ei];
    const rowArr = mtgSchema.map(function (col) { return em[col] === undefined || em[col] === null ? '' : String(em[col]); });
    addMtgRow_(rowArr);
  }
  meetingRows.sort(function (a, b) { return String(b[1] || '').localeCompare(String(a[1] || '')); });
  if (meetingRows.length > 0) {
    const mOut = [mtgSchema].concat(meetingRows);
    ms.clearContents();
    ms.getRange(1, 1, mOut.length, mOut[0].length).setValues(mOut);
    meetingsUpdated = meetingRows.length;
  }

  // 2. Todos (HTML 2A/2B 314+ full import + core fallback, preserving manual/closed mobile status!)
  const todoSheet = ensureExtSheet_(ss, '主辦待辦事項');
  const existingTodoObjs = readSheetObjects_(todoSheet, []);
  const existingMap = {};
  for (let i = 0; i < existingTodoObjs.length; i++) {
    const er = existingTodoObjs[i];
    existingMap[(String(er.owner || '') + '|' + String(er.title || '')).replace(/\s+/g, '')] = er;
  }
  const htmlParts = [];
  if (todo2AMsg) htmlParts.push(getMessageRawHtml_(todo2AMsg));
  if (todo2BMsg) htmlParts.push(getMessageRawHtml_(todo2BMsg));
  let mergedTodos = htmlParts.length ? parseDailyTodosHtml_(htmlParts, (todo2AMsg || todo2BMsg).getDate(), existingMap) : [];
  if (!mergedTodos.length && todoCoreMsg) {
    mergedTodos = parseTodosFromText_(getMessagePlainText_(todoCoreMsg), todoCoreMsg.getDate(), existingMap);
  }
  if (mergedTodos.length > 0) {
    const tOut = [EXT_SCHEMAS['主辦待辦事項']].concat(mergedTodos);
    todoSheet.clearContents();
    todoSheet.getRange(1, 1, tOut.length, tOut[0].length).setValues(tOut);
    todosMerged = mergedTodos.length;
  }

  // 3. Daily Labor Logs (Priority 1: Official 出工人數 + Management + Open-Meteo Weather)
  const labSyncRes = syncLaborAndWeatherOnly_(ss, who, { officialMsgs: officialLaborMsgs, botMsgs: laborMsgs });
  laborUpdated = labSyncRes.laborUpdated || 0;

  // 4. Calendar & QA 4-sections (strictly preserve user-created CAL-USR-* items!)
  if (qaCalMsg) {
    const calSheet = ensureExtSheet_(ss, '進料與設備月曆');
    const existingCal = readSheetObjects_(calSheet, ['startDate', 'endDate']);
    const userCalRows = [];
    for (let i = 0; i < existingCal.length; i++) {
      if (String(existingCal[i].id || '').indexOf('CAL-USR-') === 0) userCalRows.push(existingCal[i]);
    }
    const calQaRes = parseCalendarAndQaFromText_(getMessagePlainText_(qaCalMsg), userCalRows);
    if (calQaRes.calRows.length > 0) {
      const cOut = [EXT_SCHEMAS['進料與設備月曆']].concat(calQaRes.calRows);
      calSheet.clearContents();
      calSheet.getRange(1, 1, cOut.length, cOut[0].length).setValues(cOut);
      calendarUpdated = calQaRes.calRows.length;
    }
    if (calQaRes.qaRows.length > 0) {
      const qSheet = ensureExtSheet_(ss, '品管管制總表');
      const qOut = [EXT_SCHEMAS['品管管制總表']].concat(calQaRes.qaRows);
      qSheet.clearContents();
      qSheet.getRange(1, 1, qOut.length, qOut[0].length).setValues(qOut);
      qaUpdated = calQaRes.qaRows.length;
    }
  }

  // 5. Blockers (update floor_14d items while keeping urgent_3w/vendor_issue/material_overdue)
  if (blk14Msg) {
    const blkSheet = ensureExtSheet_(ss, '阻礙與時程提醒');
    const existingBlk = readSheetObjects_(blkSheet, []);
    const new14 = parseBlockers14dFromText_(getMessagePlainText_(blk14Msg));
    if (new14.length > 0) {
      const keepOthers = [];
      for (let i = 0; i < existingBlk.length; i++) {
        if (existingBlk[i].groupType !== 'floor_14d') {
          const eb = existingBlk[i];
          keepOthers.push([eb.id, eb.groupType, eb.severity, eb.floor, eb.system, eb.owner, eb.vendor, eb.title, eb.status, eb.dateWindow, eb.detail]);
        }
      }
      const bOut = [EXT_SCHEMAS['阻礙與時程提醒']].concat(keepOthers).concat(new14);
      blkSheet.clearContents();
      blkSheet.getRange(1, 1, bOut.length, bOut[0].length).setValues(bOut);
      blockersUpdated = bOut.length - 1;
    }
  }

  const summaryStr = '會議:' + meetingsUpdated + '場 / 待辦:' + todosMerged + '筆 / 出工:' + laborUpdated + '筆 / 送審:' + submittalsUpdated + '筆';
  props.setProperties({
    'YKE_LAST_SYNC_SIG': curSig,
    'YKE_LAST_GMAIL_SYNC_AT': nowFullStr,
    'YKE_LAST_MTG_SUBJECT': mtgMsg ? mtgMsg.getSubject() : '',
    'YKE_LAST_TODO_SUBJECT': todo2AMsg ? todo2AMsg.getSubject() : (todoCoreMsg ? todoCoreMsg.getSubject() : ''),
    'YKE_LAST_DAILY_SUBJECT': daily1Msg ? daily1Msg.getSubject() : '',
    'YKE_LAST_SYNC_COUNTS': summaryStr
  }, false);

  appendAuditBackup_(ss, 'Gmail寄信同步', nowDateStr, '偵測近2日報告更新', '系統排程/管理者', who, '-', summaryStr);
  invalidateCache_();
  return {
    ok: true,
    skipped: false,
    meetingsUpdated: meetingsUpdated,
    todosMerged: todosMerged,
    submittalsUpdated: submittalsUpdated,
    laborUpdated: laborUpdated,
    calendarUpdated: calendarUpdated,
    qaUpdated: qaUpdated,
    blockersUpdated: blockersUpdated,
    syncedAt: nowFullStr
  };
}

function watchIncomingReportEmails() {
  return syncDailyGeminiReportsFromGmail('寄信自動偵測排程', { onlyIfNew: true });
}

function setupAutoReportEmailSync() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    const fn = triggers[i].getHandlerFunction();
    if (fn === 'watchIncomingReportEmails' || fn === 'syncDailyGeminiReportsFromGmail') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('watchIncomingReportEmails').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('syncDailyGeminiReportsFromGmail').timeBased().everyDays(1).atHour(9).inTimezone('Asia/Taipei').create();

  const nowFullStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  PropertiesService.getScriptProperties().setProperty('YKE_TRIGGER_ENABLED_AT', nowFullStr);
  const initialSync = syncDailyGeminiReportsFromGmail('啟用寄信自動同步', { onlyIfNew: false });
  return { ok: true, intervalMinutes: 10, dailyBackupHour: '09:00 Asia/Taipei', triggerEnabledAt: nowFullStr, initialSync: initialSync };
}

function setupDailyGeminiSyncTrigger() {
  return setupAutoReportEmailSync();
}

const PROTECTED_DRIVE_FOLDER_IDS = [
  '1LVTLlBg7cPKm5K25X9X_uEvMAUSfI4Ql', // 11. 最終版合約圖 & 規範（略過對業主合約）
  '1pbw_cjhjUAi6Vf_0zTJEXRrQB76RSMhb', // 9-施工圖
  '1VEi9sHVJPgLIJAbHubXLLXD93THtKM0F', // 24-已送審文件
  '1YuovDsBYK0AGgUVuFA9gy6tOzIHXafPB', // 12. 廠驗計畫
  '1GPeyppcRtYbDnY-wc-wab-Txt2YOnrRo', // LEED
  '15DyiNOtZ5vnKyLPDOrFQCYzFBWgvNF9s', // 消防檢查check list
  '1Ntv1UCbkqXYpjC44XKd9WDHQLv_FnDJw', // 工程週報
  '1xpEEzrCcTz2mJArM4kN5c3ecLNW2ejUd', // 教育訓練／計畫資料夾 1
  '1wOaOe9MtzM8SssoCgXiAvuQMTeu6c7o_', // 教育訓練／計畫資料夾 2
  '1qVVso5AQmBUdhJ30W8EWKTZuZ9BcLt58', // 教育訓練／計畫資料夾 3
  '1-Y8IINXv1M1_dOFj5te7ySL2S10yQCXV', // 教育訓練／計畫資料夾 4
  '1UnQOVD_r_DFmTkZU2Wzv3F-4RSZmqpNO'  // 教育訓練／計畫資料夾 5
];

const EXCLUDED_CONTRACT_FOLDER_IDS = [
  '1tZANg_RJd9mTkkffBkCVtvNQz5cZ7EQK'  // 6. 廠商合約單價
];

function extractDriveFileIdFromUrl_(url) {
  const s = String(url || '').trim();
  if (!s || /\/folders\//.test(s)) return '';
  let m = s.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  m = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m) return m[1];
  m = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : '';
}

function runLockDriveFilesReadOnlyMenu() {
  const ui = SpreadsheetApp.getUi();
  const res = lockProtectedDriveFilesReadOnly('試算表管理者選單');
  ui.alert(res.completed ? '🔒 已完成雲端圖面／規範／送審「禁止下載」權限鎖定' : '⏳ 已完成部分檔案鎖定（請再執行一次續傳）', res.message || JSON.stringify(res), ui.ButtonSet.OK);
}

function lockProtectedDriveFilesReadOnly(actor) {
  const startMs = Date.now();
  const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  const who = String(actor || '管理者').trim() || '管理者';
  const props = PropertiesService.getScriptProperties();

  // Touch DriveApp so the project requests https://www.googleapis.com/auth/drive scope
  try { DriveApp.getRootFolder().getName(); } catch (e) {}
  const token = ScriptApp.getOAuthToken();
  const headers = { Authorization: 'Bearer ' + token };
  const excludedRe = /對業主合約|廠商合約單價|合約主檔|合約報價|OS-28614/;

  let cursor = { sheetOffset: 0, lockedAcc: 0, skippedAcc: 0 };
  try {
    const rawCur = props.getProperty('YKE_DRIVE_LOCK_CURSOR');
    if (rawCur) {
      const parsed = JSON.parse(rawCur);
      if (parsed && typeof parsed === 'object') cursor = parsed;
    }
  } catch (e) {}

  const visitedFolders = {};
  const queue = PROTECTED_DRIVE_FOLDER_IDS.slice();
  const folderFiles = [];
  const seenFileIds = {};
  let alreadyLocked = 0;

  while (queue.length > 0) {
    if (Date.now() - startMs > 120000) break;
    const folderId = queue.shift();
    if (!folderId || visitedFolders[folderId] || EXCLUDED_CONTRACT_FOLDER_IDS.indexOf(folderId) >= 0) continue;
    visitedFolders[folderId] = true;

    let pageToken = '';
    do {
      const q = "'" + folderId + "' in parents and trashed = false";
      const listUrl = 'https://www.googleapis.com/drive/v3/files?q=' + encodeURIComponent(q)
        + '&fields=' + encodeURIComponent('nextPageToken,files(id,name,mimeType,copyRequiresWriterPermission,writersCanShare)')
        + '&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true'
        + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
      const resp = UrlFetchApp.fetch(listUrl, { method: 'get', headers: headers, muteHttpExceptions: true });
      if (resp.getResponseCode() !== 200) break;
      const body = JSON.parse(resp.getContentText() || '{}');
      const files = body.files || [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const fName = String(f.name || '');
        if (excludedRe.test(fName) || EXCLUDED_CONTRACT_FOLDER_IDS.indexOf(f.id) >= 0) continue;
        if (f.mimeType === 'application/vnd.google-apps.folder') {
          if (!visitedFolders[f.id]) queue.push(f.id);
        } else if (!seenFileIds[f.id]) {
          seenFileIds[f.id] = true;
          if (f.copyRequiresWriterPermission === true && f.writersCanShare === false) {
            alreadyLocked++;
          } else {
            folderFiles.push({ id: f.id, source: 'folder' });
          }
        }
      }
      pageToken = body.nextPageToken || '';
    } while (pageToken && (Date.now() - startMs < 120000));
  }

  // Merge non-folder document links from 圖面規範連結 that were not covered by folder scan
  const sheetOnlyIds = [];
  const docSheet = ss.getSheetByName('圖面規範連結');
  if (docSheet && docSheet.getLastRow() > 1) {
    const rows = docSheet.getRange(2, 1, docSheet.getLastRow() - 1, Math.min(8, docSheet.getLastColumn())).getValues();
    for (let r = 0; r < rows.length; r++) {
      const cat = String(rows[r][1] || '');
      const sys = String(rows[r][2] || '');
      const title = String(rows[r][4] || '');
      const isFolderVal = rows[r][5] === true || String(rows[r][5] || '').toUpperCase() === 'TRUE' || String(rows[r][5] || '').trim() === '是';
      const folderName = String(rows[r][6] || '');
      const url = String(rows[r][7] || '');
      if (isFolderVal || excludedRe.test(cat) || excludedRe.test(sys) || excludedRe.test(title) || excludedRe.test(folderName)) continue;
      const fid = extractDriveFileIdFromUrl_(url);
      if (fid && !seenFileIds[fid]) {
        seenFileIds[fid] = true;
        sheetOnlyIds.push(fid);
      }
    }
  }
  sheetOnlyIds.sort();

  const startSheetOff = Math.min(Number(cursor.sheetOffset || 0), sheetOnlyIds.length);
  const workList = folderFiles.concat(sheetOnlyIds.slice(startSheetOff).map(function (id, idx) {
    return { id: id, source: 'sheet', sheetIndex: startSheetOff + idx };
  }));

  let lockedNow = 0;
  let skippedNow = 0;
  let lastSheetOffset = startSheetOff;
  let interrupted = false;

  for (let i = 0; i < workList.length; i++) {
    if (Date.now() - startMs > 235000) {
      interrupted = true;
      break;
    }
    const item = workList[i];
    const patchUrl = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(item.id) + '?supportsAllDrives=true&fields=id';
    const resp = UrlFetchApp.fetch(patchUrl, {
      method: 'patch',
      contentType: 'application/json',
      headers: headers,
      payload: JSON.stringify({ copyRequiresWriterPermission: true, writersCanShare: false }),
      muteHttpExceptions: true
    });
    const code = resp.getResponseCode();
    if (code >= 200 && code < 300) lockedNow++;
    else skippedNow++;
    if (item.source === 'sheet') lastSheetOffset = item.sheetIndex + 1;
    if ((i + 1) % 25 === 0) Utilities.sleep(100);
  }

  const totalLocked = Number(cursor.lockedAcc || 0) + lockedNow;
  const totalSkipped = Number(cursor.skippedAcc || 0) + skippedNow;
  const remaining = interrupted ? Math.max(1, workList.length - (lockedNow + skippedNow)) : 0;

  if (interrupted) {
    props.setProperty('YKE_DRIVE_LOCK_CURSOR', JSON.stringify({
      sheetOffset: lastSheetOffset,
      lockedAcc: totalLocked,
      skippedAcc: totalSkipped,
      updatedAt: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss')
    }));
    const partialMsg = '本次已鎖定 ' + lockedNow + ' 份檔案禁止下載／複製（累計 ' + totalLocked + ' 份，尚餘約 ' + remaining + ' 份），請再次點擊按鈕／選單繼續完成剩餘檔案。';
    appendAuditBackup_(ss, '圖面規範連結', 'DRIVE_READONLY_LOCK', '分段鎖定禁止下載', '管理者', who, '續傳游標', partialMsg);
    return { ok: true, completed: false, locked: totalLocked, alreadyLocked: alreadyLocked, skipped: totalSkipped, remaining: remaining, message: partialMsg };
  }

  props.deleteProperty('YKE_DRIVE_LOCK_CURSOR');
  const doneMsg = '已完成全部受保護圖面／規範／送審／計畫書權限檢查（新鎖定 ' + totalLocked + ' 份、原本已鎖定 ' + alreadyLocked + ' 份、無權限略過 ' + totalSkipped + ' 份；已略過對業主合約與廠商合約單價）。';
  appendAuditBackup_(ss, '圖面規範連結', 'DRIVE_READONLY_LOCK', '鎖定禁止下載與複製', '管理者', who, '待檢查', doneMsg);
  return { ok: true, completed: true, locked: totalLocked, alreadyLocked: alreadyLocked, skipped: totalSkipped, remaining: 0, message: doneMsg };
}

function readCableProgress_(ss) {
  const sh = ss.getSheetByName('電力-Cable list');
  if (!sh || sh.getLastRow() < 2) return {};
  const vals = sh.getDataRange().getValues();
  const out = {};
  for (let i = 1; i < vals.length; i++) {
    const r = vals[i];
    const id = String(r[0] || '').trim();
    if (!id) continue;
    const isV = (v) => String(v || '').trim().toUpperCase() === 'V' || v === true;
    const p = [isV(r[9]) ? 1 : 0, isV(r[10]) ? 1 : 0, isV(r[11]) ? 1 : 0, isV(r[12]) ? 1 : 0, isV(r[13]) ? 1 : 0];
    const st = String(r[14] || '').trim();
    if (p[0] || p[1] || p[2] || p[3] || p[4] || (st && st !== '未施工')) {
      out[id] = { p: p, st: st || '未施工', updatedAt: String(r[15] || ''), updatedBy: String(r[16] || '') };
    }
  }
  return out;
}

function ensureCableSheet_(ss) {
  let sh = ss.getSheetByName('電力-Cable list');
  if (!sh) {
    sh = ss.insertSheet('電力-Cable list');
    sh.appendRow(['ID', '系統', '圖號', '一次', '二次', '一次側樓層', '二次側樓層', '動力線徑', '電管管徑φ', '配管', '拉線', '高阻測試', '結線', '送電', '目前狀態', '更新時間', '更新者']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function upsertCableRow_(ss, cable, actor) {
  if (!cable || !cable.id) return { ok: false, error: 'Missing cable id' };
  const sh = ensureCableSheet_(ss);
  const p = Array.isArray(cable.p) ? cable.p : [0, 0, 0, 0, 0];
  const ts = cable.updatedAt || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  const who = cable.updatedBy || actor || '工程部';
  const rowArr = [
    cable.id, cable.sys || '', cable.dwg || '', cable.src || '', cable.dst || '',
    cable.srcFl || '', cable.dstFl || '', cable.wire || '', cable.conduit || '',
    p[0] ? 'V' : '', p[1] ? 'V' : '', p[2] ? 'V' : '', p[3] ? 'V' : '', p[4] ? 'V' : '',
    cable.st || '未施工', ts, who
  ];
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === String(cable.id).trim()) {
        sh.getRange(i + 2, 1, 1, rowArr.length).setValues([rowArr]);
        return { ok: true, id: cable.id, updated: true };
      }
    }
  }
  sh.appendRow(rowArr);
  return { ok: true, id: cable.id, inserted: true };
}

function syncCableSheets_(ss, cableProgress, summaryMatrix, actor) {
  ensureCableSheet_(ss);
  let count = 0;
  if (cableProgress && typeof cableProgress === 'object') {
    Object.keys(cableProgress).forEach((id) => {
      const rec = cableProgress[id];
      if (rec) {
        upsertCableRow_(ss, { id: id, p: rec.p, st: rec.st, updatedAt: rec.updatedAt, updatedBy: rec.updatedBy }, actor);
        count += 1;
      }
    });
  }
  if (summaryMatrix && Array.isArray(summaryMatrix.rows) && Array.isArray(summaryMatrix.systems)) {
    let shM = ss.getSheetByName('電力-各樓層進度表');
    if (!shM) shM = ss.insertSheet('電力-各樓層進度表');
    shM.clearContents();
    const header = ['樓層'].concat(summaryMatrix.systems.map((s) => s + ' (%)')).concat(['全樓層合計 (%)']);
    const grid = [header];
    summaryMatrix.rows.forEach((r) => {
      const line = [r.floor];
      summaryMatrix.systems.forEach((s) => {
        const c = r.cells && r.cells[s];
        line.push(c ? Number(c.pct).toFixed(1) + '%' : '—');
      });
      line.push(Number(r.totalPct || 0).toFixed(1) + '%');
      grid.push(line);
    });
    const totRow = ['樓層合計'];
    summaryMatrix.systems.forEach((s) => {
      const st = summaryMatrix.sysTotals && summaryMatrix.sysTotals[s];
      totRow.push(st ? Number(st.pct || 0).toFixed(1) + '%' : '0.0%');
    });
    totRow.push(Number(summaryMatrix.overallPct || 0).toFixed(1) + '%');
    grid.push(totRow);
    shM.getRange(1, 1, grid.length, header.length).setValues(grid);
    shM.setFrozenRows(1);
    shM.setFrozenColumns(1);
  }
  return { ok: true, syncedCount: count };
}

function readDeliveryLogs_(ss) {
  const sh = ss.getSheetByName('設備進貨CheckList');
  if (!sh || sh.getLastRow() < 2) return {};
  const vals = sh.getDataRange().getValues();
  const out = {};
  for (let i = 1; i < vals.length; i++) {
    const r = vals[i];
    const id = String(r[0] || '').trim();
    if (!id) continue;
    let floorDone = {};
    try { if (r[9]) floorDone = JSON.parse(String(r[9])); } catch (_) {}
    out[id] = {
      status: String(r[4] || '未進貨'),
      checked: String(r[5] || '').toUpperCase() === 'TRUE' || r[5] === true,
      deliveredQty: r[6] === '' ? 0 : Number(r[6] || 0),
      plannedDate: String(r[7] || ''),
      deliveryDate: String(r[8] || ''),
      floorDone: floorDone,
      updatedAt: String(r[10] || ''),
      updatedBy: String(r[11] || '')
    };
  }
  return out;
}

function ensureDeliverySheet_(ss) {
  let sh = ss.getSheetByName('設備進貨CheckList');
  if (!sh) {
    sh = ss.insertSheet('設備進貨CheckList');
    sh.appendRow(['ID', '系統', '分項工程', '設備規格', '分項狀態', '全數到貨', '已到貨數量', '預計進場日期', '實際到貨日期', '各層到貨JSON', '更新時間', '更新者']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function upsertDeliveryRow_(ss, rec, actor) {
  if (!rec || !rec.id) return { ok: false, error: 'Missing equipment id' };
  const sh = ensureDeliverySheet_(ss);
  const ts = rec.updatedAt || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  const who = rec.updatedBy || actor || '現場工程師';
  const rowArr = [
    rec.id, rec.system || '', rec.subSystem || '', rec.name || '',
    rec.status || '未進貨', Boolean(rec.checked), Number(rec.deliveredQty || 0),
    rec.plannedDate || '', rec.deliveryDate || '',
    JSON.stringify(rec.floorDone || {}), ts, who
  ];
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const ids = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0] || '').trim() === String(rec.id).trim()) {
        sh.getRange(i + 2, 1, 1, rowArr.length).setValues([rowArr]);
        return { ok: true, id: rec.id, updated: true };
      }
    }
  }
  sh.appendRow(rowArr);
  return { ok: true, id: rec.id, inserted: true };
}

function readDeliveryLogs_(ss) {
  const sh = ss.getSheetByName('設備進貨CheckList');
  const out = {};
  if (!sh || sh.getLastRow() < 2) return out;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, Math.min(12, sh.getLastColumn())).getValues();
  rows.forEach((r) => {
    const id = String(r[0] || '').trim();
    if (!id) return;
    let floorDone = {};
    try { floorDone = r[9] ? JSON.parse(String(r[9])) : {}; } catch (e) {}
    out[id] = {
      id: id,
      system: String(r[1] || ''),
      subSystem: String(r[2] || ''),
      name: String(r[3] || ''),
      status: String(r[4] || '未進貨'),
      checked: Boolean(r[5]),
      deliveredQty: Number(r[6] || 0),
      plannedDate: String(r[7] || ''),
      deliveryDate: String(r[8] || ''),
      floorDone: floorDone,
      updatedAt: String(r[10] || ''),
      updatedBy: String(r[11] || '')
    };
  });
  return out;
}

function syncDeliverySheet_(ss, deliveryLogs, actor) {
  ensureDeliverySheet_(ss);
  let count = 0;
  if (deliveryLogs && typeof deliveryLogs === 'object') {
    Object.keys(deliveryLogs).forEach((id) => {
      const rec = deliveryLogs[id];
      if (rec) {
        upsertDeliveryRow_(ss, Object.assign({ id: id }, rec), actor);
        count += 1;
      }
    });
  }
  return { ok: true, syncedCount: count };
}

function readPipePressure_(ss) {
  const sh = ss.getSheetByName('管路試壓進度表');
  if (!sh || sh.getLastRow() < 2) return {};
  const vals = sh.getDataRange().getValues();
  const out = {};
  for (let i = 1; i < vals.length; i++) {
    const r = vals[i];
    const key = String(r[0] || '').trim();
    if (!key) continue;
    out[key] = {
      key: key,
      floor: String(r[1] || ''),
      system: String(r[2] || ''),
      status: String(r[3] || '未試壓'),
      pct: Number(r[4] || 0),
      pressure: String(r[5] || ''),
      date: String(r[6] || ''),
      note: String(r[7] || ''),
      updatedAt: String(r[8] || ''),
      updatedBy: String(r[9] || '')
    };
  }
  return out;
}

function ensurePipePressureSheet_(ss) {
  let sh = ss.getSheetByName('管路試壓進度表');
  if (!sh) {
    sh = ss.insertSheet('管路試壓進度表');
    sh.appendRow(['Key', '樓層', '系統', '試壓狀態', '進度%', '試壓壓力', '試壓日期', '備註', '更新時間', '更新者', '異常說明', '影響與待解決']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function readPipePressureGrid_(ss) {
  const sh = ss.getSheetByName('管路試壓進度表');
  const grid = {};
  if (!sh) return grid;
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return grid;
  const numCols = Math.min(12, Math.max(10, sh.getLastColumn()));
  const rows = sh.getRange(2, 1, lastRow - 1, numCols).getValues();
  rows.forEach((r) => {
    const key = String(r[0] || '').trim();
    if (!key) return;
    grid[key] = {
      key: key,
      floor: String(r[1] || ''),
      system: String(r[2] || ''),
      status: String(r[3] || '未完成'),
      pct: Number(r[4] || 0),
      pressure: String(r[5] || ''),
      date: String(r[6] || ''),
      note: String(r[7] || ''),
      updatedAt: String(r[8] || ''),
      updatedBy: String(r[9] || ''),
      issueNote: String(r[10] || ''),
      issueImpact: String(r[11] || '')
    };
  });
  return grid;
}

function upsertPipePressureRow_(ss, rec, actor) {
  if (!rec || !rec.key) return { ok: false, error: 'Missing key' };
  const sh = ensurePipePressureSheet_(ss);
  const ts = rec.updatedAt || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  const who = rec.updatedBy || actor || '現場工程師';
  const rowArr = [
    rec.key, rec.floor || '', rec.system || '', rec.status || '未完成',
    Number(rec.pct || 0), rec.pressure || '', rec.date || '', rec.note || '', ts, who,
    rec.issueNote || '', rec.issueImpact || ''
  ];
  const lastRow = sh.getLastRow();
  if (lastRow >= 2) {
    const keys = sh.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) {
      if (String(keys[i][0] || '').trim() === String(rec.key).trim()) {
        sh.getRange(i + 2, 1, 1, rowArr.length).setValues([rowArr]);
        return { ok: true, key: rec.key, updated: true };
      }
    }
  }
  sh.appendRow(rowArr);
  return { ok: true, key: rec.key, inserted: true };
}

function syncPipePressureSheet_(ss, grid, actor) {
  ensurePipePressureSheet_(ss);
  let count = 0;
  if (grid && typeof grid === 'object') {
    Object.keys(grid).forEach((k) => {
      const rec = grid[k];
      if (rec) {
        upsertPipePressureRow_(ss, Object.assign({ key: k }, rec), actor);
        count += 1;
      }
    });
  }
  return { ok: true, syncedCount: count };
}

function handleOcrPhotoWatermark_(body, adminValid) {
  const defaultStaff = [
    'Kevin', '周春琛', '丁旭坤', '吳育穎',
    '陳威翰', '張之謙', '劉宏凱', '孫開明', '邱子容',
    '彭鈺欣', '洪珮瑄', '蕭政毅', '鄭亦盛', '劉士源', '黃士恭', '劉天民'
  ];
  const operator = String(body.operator || '').trim();
  const isAllowed = adminValid || defaultStaff.some((n) => n.toLowerCase() === operator.toLowerCase());
  if (!isAllowed) {
    return { ok: false, error: '姓名不在洋基授權名單內，無法使用 AI 批次辨識' };
  }
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    return { ok: false, error: '後端尚未設定指令碼屬性 GEMINI_API_KEY，請管理者至 Apps Script 專案設定新增' };
  }
  const base64 = String(body.cropBase64 || '').trim();
  if (!base64) {
    return { ok: false, error: '缺少浮水印裁切圖片資料' };
  }
  const allowedModels = {
    'gemini-3.1-flash-lite': { inPerM: 0.25, outPerM: 1.50 },
    'gemini-3.5-flash-lite': { inPerM: 0.30, outPerM: 2.50 }
  };
  const modelId = allowedModels[body.modelId] ? body.modelId : 'gemini-3.1-flash-lite';
  const floors = Array.isArray(body.floors) ? body.floors.join(', ') : '';
  const areas = Array.isArray(body.areas) ? body.areas.join(', ') : '';
  const prompt = '你是工地照片浮水印 OCR 辨識器。請讀取這張照片底部（左下角或右下角皆可能）浮水印中的文字，擷取「施作樓層」與「項目／區域」與「拍攝日期」。'
    + '常見格式包含「施作樓層：20F／項目：辦公區」或「#B1F排氣機房」等標籤格式。\n'
    + '已知合法樓層：' + floors + '\n'
    + '已知合法區域：' + areas + '\n'
    + '請只輸出純 JSON 物件：\n'
    + '{"floor":"標準化樓層如 20F、B1F、RF，無則空字串","area":"項目/區域名稱如 辦公區、茶水間、廁所、排氣機房、電氣室，無則空字串","date":"YYYY/MM/DD 或空字串","rawText":"浮水印原始文字（簡短）","confidence":"high|medium|low"}';

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelId) + ':generateContent';
  const payload = {
    contents: [{
      role: 'user',
      parts: [
        { text: prompt },
        { inline_data: { mime_type: String(body.mimeType || 'image/jpeg'), data: base64 } }
      ]
    }],
    generationConfig: {
      temperature: 0.0,
      responseMimeType: 'application/json'
    }
  };
  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': apiKey },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const code = resp.getResponseCode();
  const txt = resp.getContentText();
  if (code < 200 || code >= 300) {
    return { ok: false, error: 'Gemini 後端呼叫失敗 (' + code + ')：' + txt.replace(/(?:AIza|AQ\.)[0-9A-Za-z\-_.]+/g, '[KEY_HIDDEN]').slice(0, 140) };
  }
  const data = JSON.parse(txt);
  const outText = (((data.candidates || [])[0] || {}).content || {}).parts
    ? data.candidates[0].content.parts.map((p) => p.text || '').join('')
    : '';
  const usage = data.usageMetadata || {};
  const inputTokens = Number(usage.promptTokenCount || 458);
  const outputTokens = Number(usage.candidatesTokenCount || 60);
  const rate = allowedModels[modelId];
  const usd = ((inputTokens * rate.inPerM) + (outputTokens * rate.outPerM)) / 1000000;
  const twd = usd * 33.06;
  let parsed = { floor: '', area: '', date: '', rawText: '', confidence: 'low' };
  try {
    const cleaned = outText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = Object.assign(parsed, JSON.parse(cleaned));
  } catch (err) {
    parsed.rawText = outText.slice(0, 120);
  }
  return {
    ok: true,
    parsed: parsed,
    modelId: modelId,
    inputTokens: inputTokens,
    outputTokens: outputTokens,
    usd: usd,
    twd: twd
  };
}




