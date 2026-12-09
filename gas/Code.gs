/**
 * ==========================================================================
 * 台北富邦產險總部新建機電工程 (Y2225701) — Google Apps Script 後端 API
 * --------------------------------------------------------------------------
 * 100% 向下相容原「台北富邦_工地現況看板」試算表結構：
 *   Spreadsheet ID: 15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI
 *
 * 使用方式：
 *   1. 開啟試算表 → 擴充功能 → Apps Script → 將本檔案完整貼入 Code.gs 並儲存
 *   2. 部署 → 新增部署作業 → 類型選「網頁應用程式」
 *      - 執行身分：我 (Me)
 *      - 誰可以存取：所有人 (Anyone)
 *   3. 複製產生的 Web App URL (https://script.google.com/macros/s/.../exec)
 *      貼入 GitHub Pages 網站「設定與同步」頁面即可完成雙向連動與雲端寄信！
 * ==========================================================================
 */

const SPREADSHEET_ID = '15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI';
const PHOTO_FOLDER_NAME = '台北富邦_工地現況照片';
const CACHE_TTL_SEC = 60;
const CACHE_CHUNK_SIZE = 85000;

const EXT_SCHEMAS = {
  '每日紀錄': ['id', 'date', 'weatherAM', 'weatherPM', 'workStatus', 'workforceJson', 'machineryJson', 'workDone', 'issues', 'tomorrowPlan', 'reporter', 'photosJson', 'updatedAt'],
  '自主檢查': ['id', 'code', 'templateId', 'title', 'system', 'floor', 'location', 'vendor', 'subVendor', 'date', 'stage', 'itemsJson', 'failCount', 'status', 'inspector', 'reviewer', 'updatedAt'],
  '查驗紀錄': ['id', 'wirNo', 'title', 'system', 'floor', 'date', 'inspector', 'instrumentNo', 'result', 'itemsJson', 'notes', 'updatedAt'],
  '缺失改善': ['id', 'ncrNo', 'source', 'system', 'floor', 'location', 'vendor', 'description', 'dueDate', 'status', 'fixNote', 'closedDate', 'beforePhoto', 'afterPhoto', 'updatedAt'],
  '試水試壓': ['id', 'floor', 'scope', 'system', 'plannedDate', 'actualDate', 'status', 'wirNo', 'note', 'updatedAt'],
  '寄件名單': ['群組', '單位/系統', '姓名', 'Email', '預設副本'],
  '報表寄送紀錄': ['寄送時間', '報表類型', '主旨', '收件人', '副本', '寄件人', '狀態']
};

/**
 * 取得試算表實例（優先以 ID 開啟，備援作用中試算表）
 */
function getSpreadsheet_() {
  try {
    if (SPREADSHEET_ID) {
      return SpreadsheetApp.openById(SPREADSHEET_ID);
    }
  } catch (err) {
    // fallback below
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatDateTime_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
  }
  return String(val).trim();
}

function formatDateCell_(val) {
  if (!val) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, 'Asia/Taipei', 'yyyy/MM/dd');
  }
  return String(val).trim();
}

/**
 * 讀取「設定」工作表（永不回傳真實密碼至前端）
 */
function getSettingsMeta_(ss) {
  const sheet = ss.getSheetByName('設定');
  if (!sheet) {
    return { requirePassword: false, password: '' };
  }
  const vals = sheet.getDataRange().getValues();
  let password = '';
  let requirePassword = true;
  for (let i = 1; i < vals.length; i++) {
    const k = String(vals[i][0] || '').trim();
    const v = String(vals[i][1] || '').trim();
    if (k.indexOf('密碼') >= 0 && k.indexOf('需要') < 0) {
      password = v;
    } else if (k.indexOf('需要密碼') >= 0) {
      requirePassword = (v === '是' || v.toUpperCase() === 'TRUE' || v === '1');
    }
  }
  return { requirePassword: requirePassword, password: password };
}

function checkPassword_(ss, providedPassword) {
  const meta = getSettingsMeta_(ss);
  if (!meta.requirePassword) return true;
  if (!meta.password) return true;
  return String(providedPassword || '').trim() === meta.password;
}

/**
 * 確保擴充工作表存在（僅於缺少時新增，絕不修改既有工作表結構）
 */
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
    if (name === '寄件名單') {
      sheet.getRange(2, 1, 2, 5).setValues([
        ['專案團隊', '專案管理/機電主辦', '專案負責人（請改為實際姓名）', 'example-owner@example.com', '否'],
        ['協力廠商', '機電/消防/空調', '廠商窗口（請改為實際姓名）', 'example-vendor@example.com', '是']
      ]);
    }
  }
  return sheet;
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
      if (cell !== '' && cell !== null && cell !== undefined) {
        hasValue = true;
      }
      if (cell instanceof Date) {
        cell = (dateFields && dateFields.indexOf(key) >= 0)
          ? formatDateCell_(cell)
          : formatDateTime_(cell);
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

/**
 * 分塊快取讀寫（避免單筆超過 100KB 上限）
 */
function getCachedPayload_() {
  try {
    const cache = CacheService.getScriptCache();
    const countStr = cache.get('fubon_all_chunks');
    if (!countStr) return null;
    const count = parseInt(countStr, 10);
    if (!count || count < 1) return null;
    const keys = [];
    for (let i = 0; i < count; i++) keys.push('fubon_all_' + i);
    const map = cache.getAll(keys);
    let full = '';
    for (let i = 0; i < count; i++) {
      if (!map['fubon_all_' + i]) return null;
      full += map['fubon_all_' + i];
    }
    return full;
  } catch (err) {
    return null;
  }
}

function setCachedPayload_(jsonStr) {
  try {
    if (!jsonStr || jsonStr.length > 700000) return;
    const cache = CacheService.getScriptCache();
    const chunks = [];
    for (let i = 0; i < jsonStr.length; i += CACHE_CHUNK_SIZE) {
      chunks.push(jsonStr.substring(i, i + CACHE_CHUNK_SIZE));
    }
    const payload = { 'fubon_all_chunks': String(chunks.length) };
    for (let i = 0; i < chunks.length; i++) {
      payload['fubon_all_' + i] = chunks[i];
    }
    cache.putAll(payload, CACHE_TTL_SEC);
  } catch (err) {
    // Ignore cache limit errors gracefully
  }
}

function invalidateCache_() {
  try {
    const cache = CacheService.getScriptCache();
    const countStr = cache.get('fubon_all_chunks');
    const keys = ['fubon_all_chunks'];
    const count = parseInt(countStr || '0', 10);
    for (let i = 0; i < count; i++) keys.push('fubon_all_' + i);
    cache.removeAll(keys);
  } catch (err) {}
}

/**
 * GET 入口：ping / getAll
 */
function doGet(e) {
  const params = (e && e.parameter) ? e.parameter : {};
  const action = String(params.action || 'getAll').trim();

  if (action === 'ping') {
    return jsonOut_({
      ok: true,
      service: 'Y2225701-Fubon-MEP-API',
      timestamp: Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss')
    });
  }

  if (action === 'getAll') {
    if (!params.nocache) {
      const cached = getCachedPayload_();
      if (cached) {
        return ContentService.createTextOutput(cached).setMimeType(ContentService.MimeType.JSON);
      }
    }
    const ss = getSpreadsheet_();
    const meta = getSettingsMeta_(ss);

    const boardRows = readSheetObjects_(ss.getSheetByName('現況看板'), []);
    const basementRows = readSheetObjects_(ss.getSheetByName('地下室看板'), ['土建移交時間']);
    const floorPlans = readSheetObjects_(ss.getSheetByName('地下室平面圖'), []);
    const historyRows = readSheetObjects_(ss.getSheetByName('歷史紀錄'), []).slice(-120).reverse();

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
      boardRows: boardRows,
      basementRows: basementRows,
      floorPlans: floorPlans,
      historyRows: historyRows,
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

/**
 * Base64 JPEG 上傳至 Google Drive 並回傳縮圖連結
 */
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
 * POST 入口：寫入現況看板、擴充表單、刪除、寄出報表
 * 前端請用 Content-Type: text/plain;charset=utf-8 以避免 CORS preflight
 */
function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const action = String(body.action || '').trim();
    const ss = getSpreadsheet_();

    if (action === 'verifyPassword') {
      const valid = checkPassword_(ss, body.password);
      return jsonOut_({ ok: true, valid: valid });
    }

    // 寫入類操作需驗證密碼（若「設定!B3」為「是」）
    if (!checkPassword_(ss, body.password)) {
      return jsonOut_({ ok: false, error: '密碼錯誤或未解鎖編輯權限' });
    }

    if (action === 'updateBoardCell') {
      const res = handleUpdateBoardCell_(ss, body);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'updateBasementCell') {
      const res = handleUpdateBasementCell_(ss, body);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'saveRecord') {
      const res = handleSaveRecord_(ss, body);
      invalidateCache_();
      return jsonOut_(res);
    }

    if (action === 'deleteRecord') {
      const res = handleDeleteRecord_(ss, body);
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

function handleUpdateBoardCell_(ss, body) {
  const sheet = ss.getSheetByName('現況看板');
  if (!sheet) throw new Error('找不到「現況看板」工作表');
  const floor = String(body['樓層'] || body.floor || '').trim();
  const zone = String(body['分區'] || body.zone || '').trim();
  const area = String(body['區域'] || body.area || '').trim();
  if (!floor || !area) throw new Error('缺少樓層或區域名稱');

  const values = sheet.getDataRange().getValues();
  let targetRow = -1;
  for (let r = 1; r < values.length; r++) {
    const rFloor = String(values[r][0] || '').trim();
    const rZone = String(values[r][1] || '').trim();
    const rArea = String(values[r][2] || '').trim();
    if (rFloor === floor && rArea === area && (!zone || rZone === zone)) {
      targetRow = r + 1;
      break;
    }
  }

  let photoUrl = String(body['照片連結'] || body.photoUrl || '').trim();
  if (body.photoBase64) {
    photoUrl = uploadPhotoToDrive_(body.photoBase64, floor + '_' + area);
  }

  const now = new Date();
  const status = String(body['目前現況'] || body.status || '').trim();
  const sched1 = String(body['達欣單面板'] || body.sched1 || '').trim();
  const sched2 = String(body['洋基機電配管'] || body.sched2 || '').trim();
  const sched3 = String(body['達欣雙面板'] || body.sched3 || '').trim();
  const sched4 = String(body['達欣油漆'] || body.sched4 || '').trim();
  const note = String(body['備註'] || body.note || '').trim();
  const updater = String(body['更新者'] || body.updater || '現場人員').trim();

  if (targetRow === -1) {
    targetRow = sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, 12).setValues([[
      floor, zone, area, status, sched1, sched2, sched3, sched4, note, photoUrl, now, updater
    ]]);
  } else {
    sheet.getRange(targetRow, 4).setValue(status);
    if (body.updateSchedule) {
      sheet.getRange(targetRow, 5, 1, 4).setValues([[sched1, sched2, sched3, sched4]]);
    }
    sheet.getRange(targetRow, 9).setValue(note);
    if (photoUrl) sheet.getRange(targetRow, 10).setValue(photoUrl);
    sheet.getRange(targetRow, 11).setValue(now);
    sheet.getRange(targetRow, 12).setValue(updater);
  }

  const hist = ss.getSheetByName('歷史紀錄');
  if (hist) {
    hist.appendRow([now, floor, (zone ? zone + '-' : '') + area, status, sched1, sched2, sched3, note, photoUrl, updater]);
  }

  return {
    ok: true,
    photoUrl: photoUrl,
    updatedAt: Utilities.formatDate(now, 'Asia/Taipei', 'yyyy/MM/dd HH:mm')
  };
}

function handleUpdateBasementCell_(ss, body) {
  const sheet = ss.getSheetByName('地下室看板');
  if (!sheet) throw new Error('找不到「地下室看板」工作表');
  const floor = String(body['樓層'] || body.floor || '').trim();
  const area = String(body['區域'] || body.area || '').trim();
  if (!floor || !area) throw new Error('缺少樓層或區域');

  const values = sheet.getDataRange().getValues();
  let targetRow = -1;
  for (let r = 1; r < values.length; r++) {
    if (String(values[r][0] || '').trim() === floor && String(values[r][1] || '').trim() === area) {
      targetRow = r + 1;
      break;
    }
  }

  let photoUrl = String(body['照片連結'] || body.photoUrl || '').trim();
  if (body.photoBase64) {
    photoUrl = uploadPhotoToDrive_(body.photoBase64, floor + '_' + area);
  }

  const now = new Date();
  const handover = String(body['土建移交時間'] || body.handover || '').trim();
  const status = String(body['目前現況'] || body.status || '').trim();
  const note = String(body['備註'] || body.note || '').trim();
  const updater = String(body['更新者'] || body.updater || '現場人員').trim();

  if (targetRow === -1) {
    targetRow = sheet.getLastRow() + 1;
    sheet.getRange(targetRow, 1, 1, 8).setValues([[
      floor, area, handover, status, note, photoUrl, now, updater
    ]]);
  } else {
    if (body.updateSchedule && handover !== undefined) sheet.getRange(targetRow, 3).setValue(handover);
    sheet.getRange(targetRow, 4).setValue(status);
    sheet.getRange(targetRow, 5).setValue(note);
    if (photoUrl) sheet.getRange(targetRow, 6).setValue(photoUrl);
    sheet.getRange(targetRow, 7).setValue(now);
    sheet.getRange(targetRow, 8).setValue(updater);
  }

  const hist = ss.getSheetByName('歷史紀錄');
  if (hist) {
    hist.appendRow([now, floor, area, status, handover, '', '', note, photoUrl, updater]);
  }

  return {
    ok: true,
    photoUrl: photoUrl,
    updatedAt: Utilities.formatDate(now, 'Asia/Taipei', 'yyyy/MM/dd HH:mm')
  };
}

function handleSaveRecord_(ss, body) {
  const sheetName = String(body.sheetName || '').trim();
  if (!EXT_SCHEMAS[sheetName]) throw new Error('不支援的工作表：' + sheetName);
  const sheet = ensureExtSheet_(ss, sheetName);
  const headers = EXT_SCHEMAS[sheetName];
  const record = body.record || {};
  const id = String(record.id || '').trim() || ('REC-' + new Date().getTime());
  record.id = id;
  record.updatedAt = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');

  // 若包含單筆照片 base64 欄位，上傳至 Drive
  if (record.beforePhoto && String(record.beforePhoto).indexOf('data:image') === 0) {
    record.beforePhoto = uploadPhotoToDrive_(record.beforePhoto, id + '_before');
  }
  if (record.afterPhoto && String(record.afterPhoto).indexOf('data:image') === 0) {
    record.afterPhoto = uploadPhotoToDrive_(record.afterPhoto, id + '_after');
  }

  const rowValues = headers.map(function (h) {
    const val = record[h];
    if (val === undefined || val === null) return '';
    if (typeof val === 'object') return JSON.stringify(val);
    return String(val);
  });

  const data = sheet.getDataRange().getValues();
  let targetRow = -1;
  for (let r = 1; r < data.length; r++) {
    if (String(data[r][0] || '').trim() === id) {
      targetRow = r + 1;
      break;
    }
  }
  if (targetRow === -1) {
    sheet.appendRow(rowValues);
  } else {
    sheet.getRange(targetRow, 1, 1, headers.length).setValues([rowValues]);
  }
  return { ok: true, id: id, updatedAt: record.updatedAt };
}

function handleDeleteRecord_(ss, body) {
  const sheetName = String(body.sheetName || '').trim();
  const id = String(body.id || '').trim();
  if (!EXT_SCHEMAS[sheetName] || !id) throw new Error('缺少工作表名稱或紀錄 ID');
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return { ok: true, deleted: false };
  const data = sheet.getDataRange().getValues();
  for (let r = data.length - 1; r >= 1; r--) {
    if (String(data[r][0] || '').trim() === id) {
      sheet.deleteRow(r + 1);
      return { ok: true, deleted: true };
    }
  }
  return { ok: true, deleted: false };
}

function handleSendReport_(ss, body) {
  const to = String(body.to || '').trim();
  const cc = String(body.cc || '').trim();
  const subject = String(body.subject || '【Y2225701 台北富邦機電】工地報表').trim();
  const htmlBody = String(body.htmlBody || '').trim();
  const reportType = String(body.reportType || '工地綜合報表').trim();
  const senderName = String(body.senderName || '現場專案團隊').trim();
  const attachPdf = Boolean(body.attachPdf);

  if (!to) throw new Error('請至少填寫一位收件人 Email');
  if (!htmlBody) throw new Error('報表內容不可為空');

  const mailOpts = {
    to: to,
    subject: subject,
    htmlBody: htmlBody,
    name: 'Y2225701 台北富邦機電看板'
  };
  if (cc) mailOpts.cc = cc;

  if (attachPdf) {
    const safeFileName = (subject.replace(/[\\/:*?"<>|]/g, '_') || 'Fubon_MEP_Report') + '.pdf';
    const fullHtml = '<!DOCTYPE html><html><head><meta charset="UTF-8"><style>' +
      'body{font-family:"Noto Sans TC",Arial,sans-serif;font-size:12px;color:#0f172a;padding:18px;}' +
      'table{width:100%;border-collapse:collapse;margin-top:10px;}' +
      'th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;}' +
      'th{background:#f1f5f9;}' +
      '</style></head><body>' + htmlBody + '</body></html>';
    const pdfBlob = Utilities.newBlob(fullHtml, 'text/html', 'report.html')
      .getAs('application/pdf')
      .setName(safeFileName);
    mailOpts.attachments = [pdfBlob];
  }

  MailApp.sendEmail(mailOpts);

  const logSheet = ensureExtSheet_(ss, '報表寄送紀錄');
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm:ss');
  logSheet.appendRow([nowStr, reportType, subject, to, cc, senderName, '已寄出']);

  return {
    ok: true,
    sentAt: nowStr,
    remainingQuota: MailApp.getRemainingDailyQuota()
  };
}
