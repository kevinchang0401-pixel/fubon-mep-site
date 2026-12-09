/**
 * ==========================================================================
 * YKE 工程助理 — 洋基工程 EPC 統包平台 Google Apps Script 後端 API (v3.1)
 * --------------------------------------------------------------------------
 * 100% 向下相容原「台北富邦_工地現況看板」試算表並維持完全相同 /exec 部署網址：
 *   Spreadsheet ID: 15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI
 *   GitHub Pages 前端網址: https://kevinchang0401-pixel.github.io/fubon-mep-site/
 *
 * 原地升級維持原 /exec 網址方式：
 *   Apps Script -> 部署 -> 管理部署作業 -> 點擊原部署「編輯（鉛筆）」-> 版本選「建立新版本」-> 部署
 *
 * 權限分級規則（嚴格後端把關）：
 *   1. 一般現場人員（免管理者密碼）：
 *      僅允許：上傳現場照片、更新現況狀態/備註、填寫每日紀錄/出工數、自主檢查、WIR查驗/試壓、NCR改善進度、更新待辦現況/結案、寄送報表
 *      嚴禁：刪除紀錄、清除既有現況照片連結、修改核定時程、修改施工圖/規範/設備規格/樓層設備知識庫、切換EPC模板
 *   2. 管理者專屬（強制驗證 設定!B2 密碼）：
 *      新增/修改圖面連結、規範標準、設備規格、樓層設備知識庫、核定時程、切換EPC模板、讀取「管理者校正警示」、手動/排程同步 Gmail 日報
 *   3. 每日自動同步 Gmail Gemini 報告：
 *      執行函式 syncDailyGeminiReportsFromGmail() 或設定每日時間觸發器（自動保留手機端「已結案」與手動更新紀錄）
 *   4. 防篡改歷史快照：
 *      所有寫入動作一律自動寫入唯增工作表「後台歷史備份」
 * ==========================================================================
 */

const SPREADSHEET_ID = '15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI';
const SITE_URL = 'https://kevinchang0401-pixel.github.io/fubon-mep-site/';
const PHOTO_FOLDER_NAME = '台北富邦_工地現況照片';
const CACHE_TTL_SEC = 60;
const CACHE_CHUNK_SIZE = 85000;

const FIELD_WRITABLE_SHEETS = ['每日紀錄', '自主檢查', '查驗紀錄', '缺失改善', '試水試壓'];

const EXT_SCHEMAS = {
  '會議記錄彙整': ['id', 'title', 'date', 'host', 'topicsJson', 'blockersJson', 'summary'],
  '主辦待辦事項': ['id', 'dept', 'owner', 'systemGroup', 'vendor', 'raiseDate', 'title', 'overdueDays', 'status', 'latestUpdate', 'process', 'closedAt', 'updatedBy'],
  '群組動態與重點': ['id', 'type', 'groupName', 'topic', 'content', 'reportDate'],
  '圖面規範連結': ['id', 'category', 'system', 'floor', 'title', 'isFolder', 'folder', 'url'],
  '設備管材規格標準': ['id', 'template', 'system', 'category', 'name', 'specValue', 'unit', 'qty100R2', 'qtyAdd', 'acceptanceRule', 'minVal', 'maxVal', 'measureUnit', 'checkTemplateId'],
  '樓層設備知識庫': ['id', 'system', 'subSystem', 'category', 'name', 'spec', 'unit', 'qty100R2', 'qtyAdd', 'floorsJson', 'floorSummary', 'acceptanceRule', 'minVal', 'maxVal', 'measureUnit', 'checkTemplateId'],
  '管理者校正警示': ['id', 'severity', 'source', 'issue', 'suggestion', 'status'],
  '後台歷史備份': ['備份時間', '工作表', '鍵值', '動作', '操作角色', '操作者', '變更前舊值', '變更後新值'],
  '每日紀錄': ['id', 'date', 'weatherAM', 'weatherPM', 'workStatus', 'workforceJson', 'machineryJson', 'workDone', 'issues', 'tomorrowPlan', 'reporter', 'photosJson', 'updatedAt'],
  '自主檢查': ['id', 'code', 'templateId', 'title', 'system', 'floor', 'location', 'vendor', 'subVendor', 'date', 'stage', 'itemsJson', 'failCount', 'status', 'inspector', 'reviewer', 'updatedAt'],
  '查驗紀錄': ['id', 'wirNo', 'title', 'system', 'floor', 'date', 'inspector', 'instrumentNo', 'result', 'itemsJson', 'notes', 'updatedAt'],
  '缺失改善': ['id', 'ncrNo', 'source', 'system', 'floor', 'location', 'vendor', 'description', 'dueDate', 'status', 'fixNote', 'closedDate', 'beforePhoto', 'afterPhoto', 'updatedAt'],
  '試水試壓': ['id', 'floor', 'scope', 'system', 'plannedDate', 'actualDate', 'status', 'wirNo', 'note', 'updatedAt'],
  '寄件名單': ['群組', '單位/系統', '姓名', 'Email', '預設副本'],
  '報表寄送紀錄': ['寄送時間', '報表類型', '主旨', '收件人', '副本', '寄件人', '狀態']
};

function getSpreadsheet_() {
  try {
    if (SPREADSHEET_ID) return SpreadsheetApp.openById(SPREADSHEET_ID);
  } catch (err) {}
  return SpreadsheetApp.getActiveSpreadsheet();
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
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
  if (!sheet) return { requirePassword: false, password: '', activeTemplate: 'office_mep' };
  const vals = sheet.getDataRange().getValues();
  let password = '';
  let requirePassword = true;
  let activeTemplate = 'office_mep';
  for (let i = 1; i < vals.length; i++) {
    const k = String(vals[i][0] || '').trim();
    const v = String(vals[i][1] || '').trim();
    if (k.indexOf('密碼') >= 0 && k.indexOf('需要') < 0) {
      password = v;
    } else if (k.indexOf('需要密碼') >= 0) {
      requirePassword = (v === '是' || v.toUpperCase() === 'TRUE' || v === '1');
    } else if (k.indexOf('系統模板模式') >= 0 && v) {
      activeTemplate = v;
    }
  }
  return { requirePassword: requirePassword, password: password, activeTemplate: activeTemplate };
}

function isAdminPasswordValid_(ss, providedPassword) {
  const meta = getSettingsMeta_(ss);
  if (!meta.password) return false;
  return String(providedPassword || '').trim() === meta.password;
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

/**
 * GET 入口：
 * - 不帶 ?action= 時（例如直接開啟原 /exec 書籤網址）：自動導向至極速 GitHub Pages「YKE 工程助理」
 * - action=getAll：回傳公開實料與唯讀清冊（永不回傳 設定!B2 密碼與 管理者校正警示）
 */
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
      '</head><body><div class="card"><h2>🏗️ YKE 工程助理已啟動</h2>' +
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
      service: 'YKE-EPC-Y2225701-API-v3.1',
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
        groupUpdates.push({ group: gRow.groupName || '', topic: gRow.topic || '', conclusion: gRow.content || '' });
      }
    }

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
      boardRows: boardRows,
      basementRows: basementRows,
      floorPlans: floorPlans,
      historyRows: historyRows,
      meetings: meetings,
      todos: todos,
      todayHighlights: todayHighlights,
      groupUpdates: groupUpdates,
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
      mailLogs: mailLogs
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

/**
 * POST 入口：嚴格分級權限 ＋ 現場僅限白名單更新 ＋ 防篡改歷史快照 ＋ Gmail 同步 ＋ 寄信
 */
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

    // 管理者專屬動作（強制驗證 設定!B2 密碼）
    if (
      action === 'adminSaveTemplate' ||
      action === 'adminSaveDoc' ||
      action === 'adminSaveSpec' ||
      action === 'adminSaveFloorEquip' ||
      action === 'adminSaveAudit' ||
      action === 'adminSyncGmailReports' ||
      action === 'adminSetupDailyTrigger'
    ) {
      if (!adminValid) {
        return jsonOut_({ ok: false, error: '此項目僅限管理者修改，請先於右上角驗證管理者密碼' });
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
        const res = syncDailyGeminiReportsFromGmail(actor);
        return jsonOut_(res);
      }
      if (action === 'adminSetupDailyTrigger') {
        const res = setupDailyGeminiSyncTrigger();
        return jsonOut_(res);
      }
    }

    // 一般現場人員允許更新（僅限現況狀態/備註/照片、待辦進度/結案、日報表、自主檢查、查驗、NCR、試壓）
    if (action === 'updateBoardCell') {
      if (body.updateSchedule && !adminValid) {
        return jsonOut_({ ok: false, error: '核定時程僅管理者可修改' });
      }
      const res = handleUpdateBoardCell_(ss, body, actor, adminValid);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'updateBasementCell') {
      if (body.updateSchedule && !adminValid) {
        return jsonOut_({ ok: false, error: '機房移交排程僅管理者可修改' });
      }
      const res = handleUpdateBasementCell_(ss, body, actor, adminValid);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'updateTodoStatus') {
      const res = handleUpdateTodoStatus_(ss, body.todo, actor, adminValid);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'saveRecord') {
      const res = handleSaveRecord_(ss, body, actor, adminValid);
      invalidateCache_();
      return jsonOut_(res);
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

/**
 * 待辦事項嚴格欄位限制：一般現場人員只能更新既有待辦之「status / latestUpdate / closedAt / updatedBy」
 */
function handleUpdateTodoStatus_(ss, todo, actor, adminValid) {
  if (!todo || !todo.id) throw new Error('缺少待辦事項 ID');
  const sheet = ensureExtSheet_(ss, '主辦待辦事項');
  const headers = EXT_SCHEMAS['主辦待辦事項'];
  const data = sheet.getDataRange().getValues();
  const id = String(todo.id).trim();

  let targetRow = -1;
  for (let r = 1; r < data.length; r++) {
    if (String(data[r][0] || '').trim() === id) {
      targetRow = r + 1;
      break;
    }
  }
  if (targetRow === -1) {
    if (!adminValid) throw new Error('現場人員僅能更新既有待辦狀態與結案進度，不可擅自新增項目');
    return handleUpsertExt_(ss, '主辦待辦事項', todo, '管理者', actor);
  }

  const existing = data[targetRow - 1];
  const oldSummary = '狀態:' + existing[8] + ' | 進度:' + existing[9];
  const newStatus = String(todo.status || existing[8] || '進行中').trim();
  const newUpdate = String(todo.latestUpdate !== undefined ? todo.latestUpdate : existing[9]).trim();
  const newClosedAt = newStatus === '已結案'
    ? (String(todo.closedAt || '').trim() || Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm'))
    : '';
  const newUpdatedBy = String(todo.updatedBy || actor || '現場更新').trim();

  // Columns (1-indexed): status=9, latestUpdate=10, closedAt=12, updatedBy=13
  sheet.getRange(targetRow, 9).setValue(newStatus);
  sheet.getRange(targetRow, 10).setValue(newUpdate);
  sheet.getRange(targetRow, 12).setValue(newClosedAt);
  sheet.getRange(targetRow, 13).setValue(newUpdatedBy);

  appendAuditBackup_(
    ss, '主辦待辦事項', id, '更新待辦狀態', adminValid ? '管理者' : '現場更新', newUpdatedBy,
    oldSummary, '狀態:' + newStatus + ' | 進度:' + newUpdate
  );
  return { ok: true, id: id, status: newStatus, closedAt: newClosedAt };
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
    // 嚴禁非管理者刪除既有照片連結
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
  return handleUpsertExt_(ss, sheetName, record, adminValid ? '管理者' : '現場人員', actor);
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
 * 每日 Gmail Gemini 報告自動同步引擎
 * 支援直接手動執行、時間觸發器排程執行，或由前端管理者一鍵呼叫
 * - 解析【富邦會議與送審彙整】 -> 會議記錄彙整
 * - 解析【富邦待辦事項】 -> 主辦待辦事項（自動保留手機端已結案/手動更新進度）
 * - 解析【台北富邦-每日彙報】 -> 群組動態與重點
 * ==========================================================================
 */
function scrubContactInfo_(s) {
  return String(s || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[已隱藏Email]')
    .replace(/0\d{1,2}-\d{3,4}-\d{3,4}/g, '[已隱藏電話]')
    .replace(/09\d{2}-?\d{3}-?\d{3}/g, '[已隱藏手機]')
    .trim();
}

function getLatestGmailBySubject_(query) {
  const threads = GmailApp.search(query, 0, 5);
  if (!threads || !threads.length) return null;
  let bestMsg = null;
  let bestTime = 0;
  for (let i = 0; i < threads.length; i++) {
    const msgs = threads[i].getMessages();
    for (let j = 0; j < msgs.length; j++) {
      const m = msgs[j];
      const t = m.getDate().getTime();
      if (t > bestTime) {
        bestTime = t;
        bestMsg = m;
      }
    }
  }
  return bestMsg;
}

function syncDailyGeminiReportsFromGmail(actor) {
  const ss = getSpreadsheet_();
  const who = String(actor || '每日排程自動同步').trim();
  const nowDateStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd');
  const shortDate = Utilities.formatDate(new Date(), 'Asia/Taipei', 'MM/dd');
  let meetingsUpdated = 0;
  let todosMerged = 0;
  let groupRowsUpdated = 0;

  // 1. Sync Meetings from【富邦會議與送審彙整】
  const mtgMsg = getLatestGmailBySubject_('subject:"富邦會議與送審彙整" newer_than:14d');
  if (mtgMsg) {
    const mBody = String(mtgMsg.getPlainBody() || '').replace(/\r\n/g, '\n');
    const secM = mBody.match(/壹、【各會議核心總結一覽】([\s\S]*?)貳、【依主辦分類彙整/);
    if (secM) {
      const blocks = ('\n' + secM[1].trim()).split(/\n■\s*/);
      const mtgDateStr = Utilities.formatDate(mtgMsg.getDate(), 'Asia/Taipei', 'yyyy-MM-dd');
      const mtgRows = [EXT_SCHEMAS['會議記錄彙整']];
      for (let i = 1; i < blocks.length; i++) {
        const lines = blocks[i].split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        if (!lines.length) continue;
        const title = scrubContactInfo_(lines[0]);
        const topics = [];
        const blockers = [];
        for (let k = 1; k < lines.length; k++) {
          const b = scrubContactInfo_(lines[k].replace(/^[・•\-]\s*/, ''));
          if (b.indexOf('急迫卡點') === 0) blockers.push(b);
          else topics.push(b);
        }
        let host = '專案團隊';
        if (title.indexOf('例行') >= 0 || title.indexOf('週會') >= 0) host = '達欣';
        else if (title.indexOf('精裝修') >= 0) host = '匯僑';
        else if (title.indexOf('物管') >= 0) host = '富邦物管';
        else if (title.indexOf('設計') >= 0 || title.indexOf('TAB') >= 0) host = '設計/PCM';
        const id = 'MTG-' + (i < 10 ? '0' + i : String(i));
        mtgRows.push([
          id, title, mtgDateStr, host,
          JSON.stringify(topics), JSON.stringify(blockers),
          topics.concat(blockers).join(' ').substring(0, 320)
        ]);
        meetingsUpdated += 1;
      }
      if (mtgRows.length > 1) {
        const ms = ensureExtSheet_(ss, '會議記錄彙整');
        ms.clearContents();
        ms.getRange(1, 1, mtgRows.length, mtgRows[0].length).setValues(mtgRows);
      }
    }
  }

  // 2. Non-destructive Merge of Todos from【富邦待辦事項】
  const todoMsg = getLatestGmailBySubject_('subject:"富邦待辦事項" newer_than:14d');
  if (todoMsg) {
    const tBody = String(todoMsg.getPlainBody() || '').replace(/\r\n/g, '\n');
    const todoSheet = ensureExtSheet_(ss, '主辦待辦事項');
    const existingRows = readSheetObjects_(todoSheet, []);
    const existingMap = {};
    for (let i = 0; i < existingRows.length; i++) {
      const er = existingRows[i];
      const normKey = (String(er.owner || '') + '|' + String(er.title || '')).replace(/\s+/g, '');
      existingMap[normKey] = er;
    }

    const lines = tBody.split('\n');
    let curDept = '工程部（施工與品管）';
    let curOwner = '';
    let curSys = '綜合';
    let curVendors = '';
    const mergedRows = [];
    const seenKeys = {};
    let idx = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.indexOf('壹、') === 0) curDept = '工程部（施工與品管）';
      else if (line.indexOf('貳、') === 0) curDept = '設計部';
      else if (line.indexOf('■') === 0) {
        const mOwn = line.match(/^■\s*([^\s（(]+)[（(]([^）)]+)[）)]/);
        if (mOwn) {
          curOwner = scrubContactInfo_(mOwn[1]);
          const inner = scrubContactInfo_(mOwn[2]);
          const parts = inner.split('｜廠商：');
          curSys = (parts[0] || '綜合').split('、')[0];
          curVendors = parts[1] || '';
        }
      } else if (line.indexOf('*') === 0 && line.indexOf('｜') >= 0) {
        const itemLines = [line];
        let j = i + 1;
        while (j < lines.length) {
          const nxt = lines[j].trim();
          if (nxt.indexOf('*') === 0 || nxt.indexOf('■') === 0 || nxt.indexOf('貳、') === 0 || nxt.indexOf('參、') === 0 || nxt.indexOf('肆、') === 0 || nxt.indexOf('---') === 0) break;
          if (nxt) itemLines.push(nxt);
          j++;
        }
        i = j - 1;
        const headerLine = itemLines[0].replace(/^\*+|\*+$/g, '').trim();
        const mHdr = headerLine.match(/^(\d{2}\/\d{2})｜(?:\[[^\]]+\]\s*)?(.+)$/);
        const raiseDate = mHdr ? mHdr[1] : shortDate;
        let restHdr = mHdr ? mHdr[2] : headerLine;
        const ovM = restHdr.match(/\[逾期\s*(\d+)\s*天\]/);
        const overdueDays = ovM ? parseInt(ovM[1], 10) : 0;
        const vnM = restHdr.match(/（廠商：([^）]+)）/);
        const vendor = vnM ? scrubContactInfo_(vnM[1]) : (curVendors || '—');
        const title = scrubContactInfo_(restHdr.replace(/｜\[逾期[\s\S]*$/, '').replace(/（廠商：[^）]+）/, '').trim());

        const fullBlk = itemLines.slice(1).join('\n');
        const ltM = fullBlk.match(/➔最新狀態\s*:\s*([^\n]+)/);
        const procLines = [];
        for (let p = 1; p < itemLines.length; p++) {
          if (itemLines[p].indexOf('➔最新狀態') !== 0) procLines.push(scrubContactInfo_(itemLines[p]));
        }
        const latestUpdate = ltM ? scrubContactInfo_(ltM[1]) : (procLines.length ? procLines[procLines.length - 1] : '');
        const processText = procLines.join(' ').substring(0, 450);

        idx += 1;
        const msgMd = Utilities.formatDate(todoMsg.getDate(), 'Asia/Taipei', 'MMdd');
        const normKey = (curOwner + '|' + title).replace(/\s+/g, '');
        seenKeys[normKey] = true;
        const prev = existingMap[normKey];
        const prevUpdatedBy = prev ? String(prev.updatedBy || '') : '';
        const preserveMobile = Boolean(
          prev && (
            prev.status === '已結案' ||
            (prevUpdatedBy && prevUpdatedBy.indexOf('Gmail') < 0 && prevUpdatedBy !== '系統彙整')
          )
        );

        mergedRows.push([
          prev ? prev.id : ('TODO-' + msgMd + '-' + (idx < 10 ? '00' : (idx < 100 ? '0' : '')) + idx),
          curDept,
          curOwner || (prev ? prev.owner : ''),
          curSys,
          vendor,
          raiseDate,
          title,
          String(overdueDays),
          preserveMobile ? prev.status : (overdueDays > 0 ? '逾期追蹤' : '進行中'),
          preserveMobile ? prev.latestUpdate : latestUpdate.substring(0, 360),
          processText,
          preserveMobile ? (prev.closedAt || '') : '',
          preserveMobile ? prevUpdatedBy : ('Gmail ' + shortDate + ' 自動同步')
        ]);
        todosMerged += 1;
      }
    }

    // Also preserve any existing closed items not present in today's report
    for (let k in existingMap) {
      if (!seenKeys[k] && existingMap[k].status === '已結案') {
        const er = existingMap[k];
        mergedRows.push([
          er.id, er.dept, er.owner, er.systemGroup, er.vendor, er.raiseDate, er.title,
          er.overdueDays || '0', er.status, er.latestUpdate, er.process, er.closedAt || '', er.updatedBy || ''
        ]);
      }
    }

    if (mergedRows.length > 0) {
      const outData = [EXT_SCHEMAS['主辦待辦事項']].concat(mergedRows);
      todoSheet.clearContents();
      todoSheet.getRange(1, 1, outData.length, outData[0].length).setValues(outData);
    }
  }

  // 3. Sync Group Updates from【台北富邦-每日彙報】
  const dailyMsg = getLatestGmailBySubject_('subject:"台北富邦-每日彙報" newer_than:14d');
  if (dailyMsg) {
    const dBody = String(dailyMsg.getPlainBody() || '').replace(/\r\n/g, '\n');
    const secG = dBody.match(/〇、昨天全部群組發生了什麼事情([\s\S]*?)一、/);
    const grpRows = [EXT_SCHEMAS['群組動態與重點']];
    const msgDate = Utilities.formatDate(dailyMsg.getDate(), 'Asia/Taipei', 'yyyy/MM/dd');
    const existingGrp = readSheetObjects_(ensureExtSheet_(ss, '群組動態與重點'), []);
    for (let i = 0; i < existingGrp.length; i++) {
      if (existingGrp[i].type === 'highlight') {
        grpRows.push([existingGrp[i].id, 'highlight', existingGrp[i].groupName, existingGrp[i].topic, existingGrp[i].content, existingGrp[i].reportDate]);
      }
    }
    if (secG) {
      const blocks = ('\n' + secG[1]).split(/\n■\s*/);
      let gSeq = 0;
      for (let i = 1; i < blocks.length; i++) {
        const glines = blocks[i].split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        if (!glines.length) continue;
        const gname = scrubContactInfo_(glines[0]);
        let curTopic = gname;
        for (let k = 1; k < glines.length; k++) {
          const gl = glines[k];
          if (gl.indexOf('主題 :') === 0 || gl.indexOf('主題:') === 0) {
            curTopic = scrubContactInfo_(gl.split(':')[1] || '');
          } else if (gl.indexOf('→ 結論') === 0 || gl.indexOf('→結論') === 0) {
            gSeq += 1;
            const concl = scrubContactInfo_(gl.indexOf(':') >= 0 ? gl.split(':').slice(1).join(':') : gl);
            grpRows.push(['GRP-SYNC-' + gSeq, 'group', gname, curTopic, concl, msgDate]);
            groupRowsUpdated += 1;
          }
        }
      }
    }
    if (groupRowsUpdated > 0) {
      const gs = ensureExtSheet_(ss, '群組動態與重點');
      gs.clearContents();
      gs.getRange(1, 1, grpRows.length, grpRows[0].length).setValues(grpRows);
    }
  }

  appendAuditBackup_(
    ss, 'Gmail每日同步', nowDateStr, '同步Gemini報告', '系統排程/管理者', who,
    '-', '會議:' + meetingsUpdated + '場 / 待辦合併:' + todosMerged + '筆 / 群組動態:' + groupRowsUpdated + '筆'
  );
  invalidateCache_();
  return { ok: true, meetingsUpdated: meetingsUpdated, todosMerged: todosMerged, groupRowsUpdated: groupRowsUpdated };
}

/**
 * 安裝每日早上 09:00 自動同步 Gmail Gemini 報告時間觸發器（不重複建立）
 */
function setupDailyGeminiSyncTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'syncDailyGeminiReportsFromGmail') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('syncDailyGeminiReportsFromGmail')
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .inTimezone('Asia/Taipei')
    .create();
  return { ok: true, scheduledHour: '09:00 Asia/Taipei' };
}
