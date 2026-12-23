import { getAdminGeminiConfig, saveAdminGeminiConfig } from './gemini-client.js';
import { postToGas } from './api.js';
import { compressImageFile, nowTimestamp } from './utils.js';

export const USD_TO_TWD = 33.06;
export const MAX_BATCH_PHOTOS = 20;
const BATCH_OPERATOR_KEY = 'yke_batch_photo_operator_v1';

export const DEFAULT_BATCH_UPLOAD_STAFF = [
  'Kevin',
  '周春琛',
  '丁旭坤',
  '吳育穎',
  '陳威翰',
  '張之謙',
  '劉宏凱',
  '孫開明',
  '邱子容',
  '彭鈺欣',
  '洪珮瑄',
  '蕭政毅',
  '鄭亦盛',
  '劉士源',
  '黃士恭',
  '劉天民'
];

export const OCR_MODEL_PRICING = {
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite（最省錢 $0.25/$1.50）',
    inPerM: 0.25,
    outPerM: 1.50
  },
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite（標準推薦 $0.30/$2.50）',
    inPerM: 0.30,
    outPerM: 2.50
  }
};

export function getBatchStaffList(state) {
  const custom = state?.settings?.batchPhotoStaff;
  if (Array.isArray(custom) && custom.length) {
    return Array.from(new Set(['周春琛', '丁旭坤', '吳育穎', ...custom.map((n) => String(n || '').trim()).filter(Boolean)]));
  }
  return [...DEFAULT_BATCH_UPLOAD_STAFF];
}

export function isAuthorizedBatchUser(name, state) {
  const n = String(name || '').trim();
  if (!n) return false;
  if (state?.settings?.isAdminUnlocked) return true;
  const list = getBatchStaffList(state).map((s) => s.toLowerCase());
  return list.includes(n.toLowerCase());
}

export function getSavedBatchOperator() {
  try {
    return String(window.localStorage.getItem(BATCH_OPERATOR_KEY) || '').trim();
  } catch (_) {
    return '';
  }
}

export function saveBatchOperator(name) {
  try {
    window.localStorage.setItem(BATCH_OPERATOR_KEY, String(name || '').trim());
  } catch (_) {
    // ignore
  }
}

export function maskApiKeyStatus() {
  const cfg = getAdminGeminiConfig();
  if (!cfg.apiKey) return { hasKey: false, masked: '未設定' };
  const k = cfg.apiKey;
  const masked = k.length > 8 ? `${k.slice(0, 4)}••••${k.slice(-3)}` : '已設定';
  return { hasKey: true, masked, model: cfg.model };
}

export function saveLocalGeminiKey(apiKey, model = 'gemini-3.1-flash-lite') {
  return saveAdminGeminiConfig({ apiKey: String(apiKey || '').trim(), model });
}

export function computeOcrCostTwd(modelId, inputTokens = 0, outputTokens = 0) {
  const p = OCR_MODEL_PRICING[modelId] || OCR_MODEL_PRICING['gemini-3.1-flash-lite'];
  const usd = ((Number(inputTokens || 0) * p.inPerM) + (Number(outputTokens || 0) * p.outPerM)) / 1_000_000;
  return { usd, twd: usd * USD_TO_TWD };
}

function readFileAsImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('圖片讀取失敗'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('檔案讀取失敗'));
    reader.readAsDataURL(file);
  });
}

/**
 * 裁切照片底部完整 32% 區域（同時涵蓋左下角與右下角浮水印，例如 #B1F排氣機房），
 * 等比例縮放至寬度 <= 768px，維持清晰辨識度並大幅節省 token。
 */
export async function cropWatermarkForOcr(file) {
  const img = await readFileAsImage(file);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const sx = 0;
  const sy = Math.floor(h * 0.68);
  const sw = w;
  const sh = Math.max(1, h - sy);
  const targetW = Math.min(768, sw);
  const targetH = Math.max(1, Math.round(sh * (targetW / sw)));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return {
    dataUrl,
    base64: dataUrl.split(',')[1] || '',
    mimeType: 'image/jpeg',
    origWidth: w,
    origHeight: h,
    cropWidth: targetW,
    cropHeight: targetH
  };
}

export async function prepareBatchPhoto(file) {
  const [fullBase64, crop] = await Promise.all([
    compressImageFile(file, 1200, 0.78),
    cropWatermarkForOcr(file)
  ]);
  return { fullBase64, crop };
}

export async function recognizeWatermarkViaGasProxy(crop, { operator = '', modelId = 'gemini-3.1-flash-lite', floors = [], areas = [] } = {}) {
  const res = await postToGas({
    action: 'ocrPhotoWatermark',
    operator: String(operator || '').trim(),
    modelId,
    mimeType: crop.mimeType || 'image/jpeg',
    cropBase64: crop.base64,
    floors,
    areas
  }, { queueOnFailure: false });
  if (res && res.ok && res.parsed) {
    return {
      parsed: res.parsed,
      modelId: res.modelId || modelId,
      inputTokens: Number(res.inputTokens || 458),
      outputTokens: Number(res.outputTokens || 60),
      usd: Number(res.usd || 0),
      twd: Number(res.twd || 0)
    };
  }
  const backendErr = String(res?.error || '').trim();
  // If local key exists on this device (admin fallback before GAS redeploy), use it silently.
  const cfg = getAdminGeminiConfig();
  if (cfg.apiKey) {
    return recognizePhotoWatermark(crop, { modelId, floors, areas });
  }
  throw new Error(backendErr || '後端辨識服務尚未啟用（請管理者更新新版 Code.gs 並於指令碼屬性設定 GEMINI_API_KEY）');
}

export async function recognizePhotoWatermark(crop, { modelId = 'gemini-3.1-flash-lite', floors = [], areas = [] } = {}) {
  const cfg = getAdminGeminiConfig();
  if (!cfg.apiKey) {
    throw new Error('本機尚未設定 Gemini API Key，請先於上方密碼欄輸入（僅存本機瀏覽器，絕不外傳）。');
  }
  const useModel = OCR_MODEL_PRICING[modelId] ? modelId : (cfg.model || 'gemini-3.1-flash-lite');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(useModel)}:generateContent`;

  const prompt = `你是工地照片浮水印 OCR 辨識器。請只讀取這張左下角浮水印截圖中的文字，擷取「施作樓層」與「項目／區域」與「拍攝日期」。
已知合法樓層：${floors.join(', ')}
已知合法區域：${areas.join(', ')}
請只輸出純 JSON 物件：
{
  "floor": "標準化樓層，如 20F、B1F、RF；若無明確樓層則空字串",
  "area": "浮水印上的項目／區域名稱，如 辦公區、茶水間、廁所、機房、電氣室；若無則空字串",
  "date": "YYYY/MM/DD 或空字串",
  "rawText": "浮水印原始文字（簡短）",
  "confidence": "high|medium|low"
}`;

  const body = {
    contents: [{
      role: 'user',
      parts: [
        { text: prompt },
        { inline_data: { mime_type: crop.mimeType || 'image/jpeg', data: crop.base64 } }
      ]
    }],
    generationConfig: {
      temperature: 0.0,
      responseMimeType: 'application/json'
    }
  };

  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': cfg.apiKey
    },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    const safeMsg = errTxt.replace(/(?:AIza|AQ\.)[0-9A-Za-z\-_.]+/g, '[KEY_HIDDEN]').slice(0, 140);
    throw new Error(`API 錯誤 (${resp.status})：${safeMsg}`);
  }

  const data = await resp.json();
  const txt = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  const usage = data?.usageMetadata || {};
  const inputTokens = Number(usage.promptTokenCount || 458);
  const outputTokens = Number(usage.candidatesTokenCount || 60);
  const cost = computeOcrCostTwd(useModel, inputTokens, outputTokens);

  let parsed = { floor: '', area: '', date: '', rawText: '', confidence: 'low' };
  try {
    const cleaned = txt.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    parsed = { ...parsed, ...JSON.parse(cleaned) };
  } catch (_) {
    parsed.rawText = txt.slice(0, 120);
  }

  return {
    parsed,
    modelId: useModel,
    inputTokens,
    outputTokens,
    usd: cost.usd,
    twd: cost.twd
  };
}

export function normalizeFloorToken(rawFloor = '') {
  let s = String(rawFloor || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return '';
  s = s.replace('樓', 'F');
  if (/^B\d+$/.test(s)) s += 'F';
  if (/^\d+$/.test(s)) s += 'F';
  if (s === 'R1F' || s === 'R1') s = 'RF';
  return s;
}

export function matchBoardRow(parsed, allRows = []) {
  const floor = normalizeFloorToken(parsed?.floor || '');
  const rawArea = String(parsed?.area || '').trim();

  if (!floor && !rawArea) {
    return { status: 'failed', reason: '未偵測到樓層與區域名稱（可能無浮水印或字跡模糊）', floor: '', area: '', rowKey: '', candidates: [] };
  }
  if (!floor) {
    return { status: 'failed', reason: `有偵測到區域「${rawArea}」，但缺少施作樓層`, floor: '', area: rawArea, rowKey: '', candidates: [] };
  }
  if (!rawArea) {
    const floorRows = allRows.filter((r) => normalizeFloorToken(r['樓層']) === floor);
    return {
      status: 'failed',
      reason: `有偵測到樓層「${floor}」，但缺少項目／區域標示`,
      floor,
      area: '',
      rowKey: '',
      candidates: floorRows.map((r) => `${r['樓層']}|${r['區域']}`)
    };
  }

  const floorRows = allRows.filter((r) => normalizeFloorToken(r['樓層']) === floor);
  if (!floorRows.length) {
    return { status: 'failed', reason: `看板查無樓層「${floor}」`, floor, area: rawArea, rowKey: '', candidates: [] };
  }

  const normArea = rawArea.replace(/\s+/g, '');
  // 1) Exact match
  const exact = floorRows.filter((r) => String(r['區域'] || '').trim().replace(/\s+/g, '') === normArea);
  if (exact.length === 1) {
    const hit = exact[0];
    return {
      status: 'matched',
      reason: `精準命中 ${hit['樓層']} ${hit['區域']}`,
      floor: hit['樓層'],
      area: hit['區域'],
      rowKey: `${hit['樓層']}|${hit['區域']}`,
      isBasement: Boolean(hit._isBasement),
      candidates: []
    };
  }

  // 2) Generic/partial match (e.g. 「機房」 matches 電氣室/弱電機房/空調機房/MEP機房)
  const partial = floorRows.filter((r) => {
    const ra = String(r['區域'] || '').trim().replace(/\s+/g, '');
    const rz = String(r['分區'] || '').trim().replace(/\s+/g, '');
    return ra.includes(normArea) || normArea.includes(ra) || (rz && rz.includes(normArea));
  });

  if (partial.length === 1) {
    const hit = partial[0];
    return {
      status: 'matched',
      reason: `依「${rawArea}」唯一對應 ${hit['樓層']} ${hit['區域']}`,
      floor: hit['樓層'],
      area: hit['區域'],
      rowKey: `${hit['樓層']}|${hit['區域']}`,
      isBasement: Boolean(hit._isBasement),
      candidates: []
    };
  }

  if (partial.length > 1) {
    return {
      status: 'ambiguous',
      reason: `浮水印僅標示「${rawArea}」，${floor} 同樓層有多處符合，請下拉指定`,
      floor,
      area: rawArea,
      rowKey: '',
      candidates: partial.map((r) => `${r['樓層']}|${r['區域']}`)
    };
  }

  return {
    status: 'failed',
    reason: `${floor} 查無對應區域「${rawArea}」，請手動下拉指定`,
    floor,
    area: rawArea,
    rowKey: '',
    candidates: floorRows.map((r) => `${r['樓層']}|${r['區域']}`)
  };
}

export function buildUsageLogRecord({ operator, modelId, totalPhotos, matchedCount, failedCount, inputTokens, outputTokens, twd }) {
  return {
    id: `AIOCR-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: nowTimestamp(),
    operator: String(operator || '未知'),
    feature: '照片牆批次浮水印辨識',
    modelId: String(modelId || 'gemini-3.1-flash-lite'),
    totalPhotos: Number(totalPhotos || 0),
    matchedCount: Number(matchedCount || 0),
    failedCount: Number(failedCount || 0),
    inputTokens: Number(inputTokens || 0),
    outputTokens: Number(outputTokens || 0),
    costTwd: Number(Number(twd || 0).toFixed(4))
  };
}

let tesseractLoadPromise = null;
let tesseractWorkerPromise = null;

function loadTesseractScript() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.async = true;
    s.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('Tesseract 載入失敗')));
    s.onerror = () => {
      tesseractLoadPromise = null;
      reject(new Error('無法載入免費本機 OCR 元件（請確認網路連線）'));
    };
    document.head.appendChild(s);
  });
  return tesseractLoadPromise;
}

async function getFreeOcrWorker() {
  if (tesseractWorkerPromise) return tesseractWorkerPromise;
  tesseractWorkerPromise = (async () => {
    const T = await loadTesseractScript();
    return T.createWorker(['chi_tra', 'eng']);
  })();
  try {
    return await tesseractWorkerPromise;
  } catch (err) {
    tesseractWorkerPromise = null;
    throw err;
  }
}

export function parseWatermarkTextLocal(rawText = '', { floors = [], areas = [] } = {}) {
  const txt = String(rawText || '').replace(/\r/g, '\n');
  const compact = txt.replace(/\s+/g, '');
  const normUp = compact.toUpperCase();

  let floor = '';
  // 1) Explicit "施作樓層：20F" or "#B1F排氣機房"
  const mFloor = txt.match(/樓\s*層\s*[：:]?\s*(B\s*\d+\s*F?|\d+\s*[F樓]|R\s*1?\s*F?)/i)
    || txt.match(/#\s*(B\s*\d+\s*F?|\d+\s*F|R\s*1?\s*F?)/i)
    || txt.match(/\b(B[1-5]F|[1-2]?\dF|RF|R1F)\b/i);
  if (mFloor) {
    floor = normalizeFloorToken(mFloor[1]);
  } else {
    const sortedFloors = [...floors].sort((a, b) => b.length - a.length);
    for (const fl of sortedFloors) {
      if (normUp.includes(String(fl).toUpperCase())) { floor = fl; break; }
    }
  }

  let area = '';
  // 1) Known area dictionary match (longest first so 排氣機房 beats 機房)
  const sortedAreas = [...areas].sort((a, b) => b.length - a.length);
  for (const ar of sortedAreas) {
    if (ar && compact.includes(ar.replace(/\s+/g, ''))) {
      area = ar;
      break;
    }
  }
  // 2) Fallback regex "項目：xxx"
  if (!area) {
    const mArea = txt.match(/項\s*目\s*[：:]?\s*([^\s\n：:]{2,12})/);
    if (mArea) area = mArea[1].trim();
  }
  // 3) Fallback generic "機房"
  if (!area && compact.includes('機房')) {
    area = '機房';
  }

  const mDate = txt.match(/(202\d)\s*[年\/\-.]\s*(\d{1,2})\s*[月\/\-.]\s*(\d{1,2})/);
  const date = mDate ? `${mDate[1]}/${mDate[2].padStart(2, '0')}/${mDate[3].padStart(2, '0')}` : '';

  return {
    floor,
    area,
    date,
    rawText: txt.replace(/\n+/g, ' ').trim().slice(0, 140),
    confidence: (floor && area) ? 'medium' : 'low'
  };
}

export async function recognizeWatermarkLocallyFree(crop, { floors = [], areas = [] } = {}) {
  const worker = await getFreeOcrWorker();
  const ret = await worker.recognize(crop.dataUrl);
  const rawText = ret?.data?.text || '';
  const parsed = parseWatermarkTextLocal(rawText, { floors, areas });
  return {
    parsed,
    modelId: 'tesseract-local-free',
    inputTokens: 0,
    outputTokens: 0,
    usd: 0,
    twd: 0
  };
}

export function buildGeminiWebTaskPrompt(remainingItems = [], floors = [], areas = []) {
  const names = remainingItems.map((r, i) => `${i + 1}. ${r.fileName}（初判失敗原因：${r.match?.reason || '未辨識'}）`).join('\n');
  return [
    '你是洋基工程 Y2225701（台北富邦產險總部大樓）照片歸檔助理。',
    '以下是免費本機 OCR 未能自動配對的現場照片，我已將這些原圖放到我的 Google Drive「待歸檔照片」資料夾。',
    '請讀取每張照片底部（左下角或右下角）的浮水印文字，並依以下合法清單回傳整理好的表格：',
    '',
    '【合法樓層】' + floors.join('、'),
    '【合法區域】' + areas.join('、'),
    '',
    '【本次待辨識照片清單】',
    names || '（無）',
    '',
    '請輸出 Markdown 表格，欄位：檔名 | 辨識樓層 | 辨識區域 | 拍攝日期 | 備註（若模糊請寫「需人工確認」，切勿亂猜）'
  ].join('\n');
}

