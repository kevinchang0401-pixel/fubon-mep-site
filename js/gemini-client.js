const GEMINI_LS_KEY = 'yke_admin_gemini_cfg_v1';

export const GEMINI_FAST_MODELS = [
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash（Hydrogen 級高速推薦）' },
  { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash（極速備援）' }
];

export function getAdminGeminiConfig() {
  try {
    const raw = window.localStorage.getItem(GEMINI_LS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      apiKey: String(parsed.apiKey || '').trim(),
      model: String(parsed.model || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash'
    };
  } catch (_) {
    return { apiKey: '', model: 'gemini-2.5-flash' };
  }
}

export function saveAdminGeminiConfig({ apiKey, model }) {
  const next = {
    apiKey: String(apiKey || '').trim(),
    model: String(model || 'gemini-2.5-flash').trim() || 'gemini-2.5-flash'
  };
  window.localStorage.setItem(GEMINI_LS_KEY, JSON.stringify(next));
  return next;
}

export async function callAdminGemini(promptText, { jsonMode = false } = {}) {
  const cfg = getAdminGeminiConfig();
  if (!cfg.apiKey) {
    throw new Error('尚未設定 Google Gemini API Key，請先於上方輸入並儲存（僅存於您本機瀏覽器）。');
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: promptText }] }],
    generationConfig: {
      temperature: 0.2,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {})
    }
  };
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => '');
    throw new Error(`Gemini API 呼叫失敗 (${resp.status})：${errTxt.slice(0, 180)}`);
  }
  const data = await resp.json();
  const txt = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!txt) throw new Error('Gemini 未回傳有效內容');
  return txt;
}

export async function parseTodosWithGemini(rawInput, { owners = [], systems = [] } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const prompt = `你是台灣大型商辦機電工程（洋基工程 Y2225701 台北富邦產險總部大樓）專案經理的 AI 幕僚。
今天日期為 ${today}。請將以下主管口述／會議紀錄／LINE 對話需求，拆解成結構化的待辦事項 JSON 陣列。

已知常見主辦人：${owners.slice(0, 30).join('、')}
已知系統群組：${systems.join('、') || '電力系統、空調排煙、消防系統、給排水、弱電監控、綜合'}

輸出格式必須是純 JSON 陣列，每筆物件包含：
- "owner": 主辦人姓名（若未指明則寫 "待指派"）
- "dept": 單位類別（從 "YKE工務"、"業主/顧問"、"協力廠商"、"設計/BIM" 擇一）
- "systemGroup": 系統群組（從已知系統群組擇一）
- "vendor": 關聯廠商或樓層區域（無則空字串 ""）
- "title": 具體待辦事項內容（精簡明確）
- "dueDate": 要求完成日期，格式 "YYYY/MM/DD"（依內容推算如「明天」「本週五」，無明確期限則留空字串 ""）
- "latestUpdate": 補充備註（無則 ""）

輸入內容：
"""
${rawInput}
"""`;

  const raw = await callAdminGemini(prompt, { jsonMode: true });
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) throw new Error('AI 回傳格式非陣列，請重試');
  return parsed.filter((x) => x && x.title);
}

export async function searchPlatformWithGemini(query, state) {
  const q = String(query || '').trim();
  if (!q) throw new Error('請輸入搜尋問題或關鍵字');
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const scoreHit = (text) => {
    const low = String(text || '').toLowerCase();
    return tokens.reduce((acc, t) => acc + (low.includes(t) ? 1 : 0), 0);
  };

  const todosHits = (state.todos || [])
    .map((t) => ({ t, s: scoreHit(`${t.owner} ${t.systemGroup} ${t.vendor} ${t.title} ${t.latestUpdate}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 15)
    .map(({ t }) => `[待辦] ${t.owner}｜${t.systemGroup}｜${t.title}（狀態:${t.status}｜期限:${t.dueDate || t.raiseDate}｜進度:${t.latestUpdate || '-'}）`);

  const blockerHits = (state.blockers || [])
    .map((b) => ({ b, s: scoreHit(`${b.floor} ${b.system} ${b.title} ${b.impact} ${b.latestUpdate}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map(({ b }) => `[阻礙] ${b.floor || ''} ${b.system || ''}｜${b.title}（狀態:${b.status}｜最新:${b.latestUpdate || '-'}）`);

  const equipHits = (state.floorEquipment || [])
    .map((e) => ({ e, s: scoreHit(`${e.system} ${e.subSystem} ${e.spec} ${e.name} ${e.floorSummary}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map(({ e }) => `[設備] ${e.system}/${e.subSystem}｜${e.spec || e.name}｜總量:${e.qty100R2}${e.unit}｜分布:${e.floorSummary}`);

  const docHits = (state.docsCatalog || [])
    .map((d) => ({ d, s: scoreHit(`${d.category} ${d.floor} ${d.system} ${d.title}`) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map(({ d }) => `[圖面/規範] ${d.category} ${d.floor || ''}｜${d.title}`);

  const contextLines = [...todosHits, ...blockerHits, ...equipHits, ...docHits];
  const prompt = `你是 YKE 工程助理（台北富邦產險總部大樓 Y2225701）專屬 AI 幕僚。
請根據以下平台即時資料，以繁體中文「結論先行、條列重點」精簡回答使用者查詢：「${q}」。若資料中無明確紀錄，請直說查無該筆紀錄，切勿編造數據。

檢索到之平台資料：
${contextLines.length ? contextLines.join('\n') : '（關鍵字初步檢索無直接命中項目）'}`;

  return callAdminGemini(prompt, { jsonMode: false });
}

export async function executeTodoCommandWithGemini(rawInput, state) {
  const today = new Date().toISOString().slice(0, 10);
  const activeTodos = (state.todos || []).filter((t) => t.status !== '已結案');
  const tokens = String(rawInput || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
  const candidateTodos = activeTodos
    .map((t) => {
      const hay = `${t.id} ${t.owner} ${t.systemGroup} ${t.vendor} ${t.title} ${t.latestUpdate}`.toLowerCase();
      const score = tokens.reduce((acc, tk) => acc + (hay.includes(tk) ? 1 : 0), 0);
      return { t, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 35)
    .map(({ t }) => `${t.id} | ${t.owner} | ${t.systemGroup} | ${t.title} | 期限:${t.dueDate || t.raiseDate}`);

  const owners = Array.from(new Set(activeTodos.map((t) => t.owner).filter(Boolean))).slice(0, 30);

  const prompt = `你是台灣機電工程（Y2225701 台北富邦產險總部大樓）專案經理的 AI 待辦指揮官。今天日期：${today}。
請判讀管理者的自然語言指令，並輸出純 JSON 物件：
{
  "summary": "一句話結論說明你判讀出的操作",
  "operations": [
    // 每筆為以下四種之一：
    // 1. 新增待辦: { "op": "add", "owner": "主辦人", "dept": "YKE工務|業主/顧問|協力廠商|設計/BIM", "systemGroup": "電力系統|空調排煙|消防系統|給排水|弱電監控|綜合", "vendor": "", "title": "內容", "dueDate": "YYYY/MM/DD或空字串", "latestUpdate": "" }
    // 2. 改派/移動給別人: { "op": "reassign", "todoId": "從下方清單選最符合的ID", "newOwner": "新主辦人姓名", "note": "改派說明" }
    // 3. 消除/結案: { "op": "close", "todoId": "從下方清單選最符合的ID", "note": "結案說明" }
    // 4. 快速查找: { "op": "find", "todoIds": ["符合的ID..."], "answer": "條列回答" }
  ]
}

現有追蹤中待辦（前35筆最相關）：
${candidateTodos.join('\n')}

已知主辦人：${owners.join('、')}

管理者指令：
"""
${rawInput}
"""`;

  const raw = await callAdminGemini(prompt, { jsonMode: true });
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned);
  return {
    summary: String(parsed?.summary || 'AI 已完成判讀'),
    operations: Array.isArray(parsed?.operations) ? parsed.operations : []
  };
}

