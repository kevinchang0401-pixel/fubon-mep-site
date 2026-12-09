import { getStatusLight } from '../config.js';
import { SPEC_REFERENCE } from '../seed-data.js';
import { getTemplateMeta, templateIncludes } from '../templates.js';
import { escapeHtml } from '../utils.js';

const chatHistory = [
  {
    role: 'bot',
    title: '👋 您好！我是 YKE 工程助理（台北富邦 Y2225701 專案資料庫）',
    summary: '我已匯入全案 162 區地上層與 22 處地下室機房現況（含 171 張既有現場照片）、最新每日信箱會議紀錄與 44 筆待辦事項、1,485 份雲端圖面/規範/送審連結，以及全 37 層分系統設備規格數量知識庫（1,383 項）。請問您想查詢什麼？',
    sections: []
  }
];

function tokenizeQuery(q) {
  const clean = String(q || '').trim();
  const upper = clean.toUpperCase();

  let floorToken = '';
  if (clean.includes('立管')) {
    floorToken = '立管';
  } else if (/\bBF\b/.test(upper) || clean.includes('筏基')) {
    floorToken = 'BF';
  } else {
    const floorMatch = upper.match(/\b(B[1-5]F?|R[1-3]F?|RF|\d{1,2}F)\b/);
    if (floorMatch) {
      const f = floorMatch[1];
      if (f === 'RF') floorToken = 'R1F';
      else if (/^(B[1-5]|R[1-3])$/.test(f)) floorToken = f + 'F';
      else floorToken = f;
    }
  }

  let matchedSystem = '';
  if (/電力|電氣|配電|變壓|電盤|BUSWAY|匯流排|EMT|發電機/.test(upper)) matchedSystem = '電力系統';
  else if (/空調|冰水|主機|水塔|泵浦|風機|風管|保溫|熱交換|排煙|中繼/.test(clean)) matchedSystem = '空調排煙';
  else if (/消防|撒水|感知器|中繼器|受信|火警|廣播|滅火/.test(clean)) matchedSystem = '消防系統';
  else if (/給水|排水|衛生|拖布|龍頭|水錘|凡而|逆止閥|虹吸/.test(clean)) matchedSystem = '給排水';
  else if (/弱電|電信|監控|MDF|RJ-45|攝影|門禁/.test(upper)) matchedSystem = '弱電監控';
  else if (/防火|填塞|截火/.test(clean)) matchedSystem = '防火填塞';

  const ownerNames = ['張瑋哲', '張之謙', '劉宏凱', '陳威翰', '孫開明', '邱子容', '彭鈺欣', '洪珮瑄', '蕭政毅', '鄭亦盛'];
  const matchedOwner = ownerNames.find((o) => clean.includes(o)) || '';

  const rawWords = clean
    .replace(/[？?！!。，,、]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 1);

  return { raw: clean, upper, floorToken, matchedSystem, matchedOwner, words: rawWords };
}

function scoreMatch(haystack, tok) {
  const h = String(haystack || '').toLowerCase();
  let score = 0;
  if (tok.floorToken && h.includes(tok.floorToken.toLowerCase())) score += 8;
  if (tok.matchedOwner && h.includes(tok.matchedOwner.toLowerCase())) score += 10;
  tok.words.forEach((w) => {
    const wl = w.toLowerCase();
    if (wl.length >= 2 && h.includes(wl)) score += 3;
  });
  return score;
}

function queryKnowledgeBase(query, state) {
  const tok = tokenizeQuery(query);
  const q = tok.raw;
  const tpl = getTemplateMeta(state.settings.activeTemplate);
  const sections = [];
  const isAdmin = Boolean(state.settings.isAdminUnlocked);

  // 0. Special Admin Audit query (strictly hidden unless admin unlocked!)
  if (isAdmin && /(引用|異常|校正|錯誤|比對)/.test(q)) {
    sections.push({
      heading: '🔐 管理者專屬｜引用數據異常校正清冊',
      items: (state.adminAuditItems || []).map((a) => ({
        tag: `嚴重度：${a.severity}`,
        title: a.source,
        desc: `${a.issue} ｜ 建議：${a.suggestion}`
      }))
    });
  }

  // 1. Floor × System 100R2 Equipment & Pipe Knowledge Base
  const equipTrigger = Boolean(
    (tok.floorToken && /設備|數量|主設備|系統|有哪些|哪些|規格|泵|主機|盤|管|風管|消防|電力|空調|給排水|弱電|防火/.test(q)) ||
    /設備|數量|100R2|冰水主機|冷卻水塔|泵浦|配電盤|匯流排|感知器|中繼器|拖布盆|幾台|多少/.test(q)
  );
  if (equipTrigger && Array.isArray(state.floorEquipment) && state.floorEquipment.length) {
    const isMainCat = (c) => c === '主設備與配電盤' ? 4 : (c === '管材／風管／電纜' ? 2 : 0);
    const fk = tok.floorToken;
    const eqMatches = state.floorEquipment
      .filter((eq) => {
        if (fk && (!eq.floors || !(Number(eq.floors[fk] || 0) > 0))) return false;
        if (tok.matchedSystem && eq.system !== tok.matchedSystem && scoreMatch(`${eq.spec} ${eq.subSystem}`, tok) < 3) return false;
        return true;
      })
      .map((eq) => ({
        item: eq,
        sc: isMainCat(eq.category) + scoreMatch(`${eq.system} ${eq.subSystem} ${eq.spec}`, tok)
      }))
      .filter((x) => fk ? (tok.matchedSystem ? true : x.sc >= 1) : x.sc >= 3)
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 10);

    if (eqMatches.length) {
      sections.push({
        heading: `📚 分樓層設備與管材知識庫${fk ? `（${fk}）` : ''} — ${eqMatches.length} 項`,
        linkRoute: '#/specs',
        linkLabel: '開啟 37 層設備知識庫 →',
        items: eqMatches.map(({ item: eq }) => {
          const flQty = fk && eq.floors?.[fk] ? `${fk}：${eq.floors[fk]} ${eq.unit}` : eq.floorSummary;
          return {
            tag: `${eq.system} · ${flQty}`,
            title: eq.spec || eq.name,
            desc: `全棟 100R2 合計：${eq.qty100R2} ${eq.unit} ｜ 驗收：${eq.acceptanceRule}`
          };
        })
      });
    }
  }

  // 2. Red-light / blockers / status board
  if (/紅燈|卡關|漏水|滲水|阻礙|現況|進度|未移交/.test(q) || tok.floorToken) {
    const boardMatches = [
      ...state.boardRows.map((r) => ({ ...r, _src: '現況看板' })),
      ...state.basementRows.map((b) => ({ ...b, '分區': '地下室/機房', _src: '地下室看板' }))
    ]
      .filter((r) => {
        if (/紅燈|卡關|漏水|滲水/.test(q) && getStatusLight(r['目前現況']) !== 'red' && !String(r['備註'] || '').includes('漏')) {
          return false;
        }
        if (tok.floorToken) return r['樓層'] === tok.floorToken;
        return scoreMatch(`${r['樓層']} ${r['分區']} ${r['區域']} ${r['目前現況']} ${r['備註']}`, tok) > 0 || /紅燈|卡關/.test(q);
      })
      .slice(0, 8);

    if (boardMatches.length) {
      sections.push({
        heading: `📊 工地現況看板結果 (${boardMatches.length} 筆)`,
        linkRoute: '#/board',
        linkLabel: '前往現況看板 →',
        items: boardMatches.map((r) => ({
          tag: r['目前現況'],
          title: `${r['樓層']} ${r['區域']}`,
          desc: r['備註'] || `排程：${r['洋基機電配管'] || r['土建移交時間'] || '依核定時程'}`,
          url: r['照片連結'] || ''
        }))
      });
    }
  }

  // 3. Todos (Owner / Vendor / System)
  const todoMatches = state.todos
    .map((t) => ({ item: t, sc: scoreMatch(`${t.owner} ${t.dept} ${t.systemGroup} ${t.vendor} ${t.title} ${t.latestUpdate}`, tok) }))
    .filter((x) => x.sc > 0 || /待辦|交辦|逾期/.test(q))
    .sort((a, b) => b.sc - a.sc || b.item.overdueDays - a.item.overdueDays)
    .slice(0, 6);

  if (todoMatches.length && (/待辦|交辦|逾期|進度|會議|廠商/.test(q) || tok.matchedOwner || todoMatches[0].sc >= 3)) {
    sections.push({
      heading: `📌 主辦待辦事項 (${todoMatches.length} 筆)`,
      linkRoute: '#/tracker',
      linkLabel: '開啟待辦追蹤更新 →',
      items: todoMatches.map(({ item: t }) => ({
        tag: `${t.owner} · ${t.overdueDays > 0 ? `逾期${t.overdueDays}天` : t.status}`,
        title: t.title,
        desc: t.latestUpdate || t.process
      }))
    });
  }

  // 4. Meetings
  const mtgMatches = state.meetings
    .map((m) => ({ item: m, sc: scoreMatch(`${m.title} ${m.host} ${m.summary} ${(m.topics || []).join(' ')}`, tok) }))
    .filter((x) => x.sc > 0 || /會議|例會|結論|決議/.test(q))
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 4);

  if (mtgMatches.length && (/會議|例會|結論|茶水|15|16|物管|TAB/.test(q) || mtgMatches[0].sc >= 3)) {
    sections.push({
      heading: `🗓 最新會議紀錄主題 (${mtgMatches.length} 場)`,
      linkRoute: '#/tracker',
      linkLabel: '查看完整會議記錄 →',
      items: mtgMatches.map(({ item: m }) => ({
        tag: m.host,
        title: m.title,
        desc: (m.topics || []).slice(0, 2).join(' ／ ') || m.summary
      }))
    });
  }

  // 5. Docs Catalog (Contract drawings, construction drawings, specs, submittals, plans)
  const docMatches = (state.docsCatalog || [])
    .map((d) => ({ item: d, sc: scoreMatch(`${d.category} ${d.system} ${d.floor} ${d.title} ${d.folder}`, tok) }))
    .filter((x) => {
      if (tok.floorToken && x.item.floor === tok.floorToken) return true;
      return x.sc >= 3 || (/圖|規範|送審|計畫|廠驗|教育訓練|週報/.test(q) && x.sc > 0);
    })
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 8);

  if (docMatches.length) {
    sections.push({
      heading: `📁 雲端圖面／規範／送審連結 (${docMatches.length} 筆)`,
      linkRoute: '#/docs',
      linkLabel: '瀏覽全部 1,485 份文件 →',
      items: docMatches.map(({ item: d }) => ({
        tag: `${d.category} · ${d.floor}`,
        title: d.title,
        desc: d.folder || d.system,
        url: d.url
      }))
    });
  }

  // 6. Core Template Specs (when cleanroom/civil or general acceptance rule queried)
  const specMatches = (state.equipSpecs || [])
    .filter((s) => templateIncludes(state.settings.activeTemplate, s.template))
    .map((s) => ({ item: s, sc: scoreMatch(`${s.system} ${s.category} ${s.name} ${s.specValue} ${s.acceptanceRule}`, tok) }))
    .filter((x) => x.sc > 0)
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 5);

  if (specMatches.length && /標準|驗收|容許|保溫|無塵室|土建/.test(q)) {
    sections.push({
      heading: `🔩 核心定量驗收標準 (${specMatches.length} 項)`,
      linkRoute: '#/specs',
      linkLabel: '查看驗收標準 →',
      items: specMatches.map(({ item: s }) => ({
        tag: `${s.system} · ${s.qty100R2} ${s.unit}`,
        title: s.name,
        desc: `驗收基準：${s.acceptanceRule}`
      }))
    });
  }

  // 7. Spec chapters & pressure / fire tests
  const refMatches = [
    ...SPEC_REFERENCE.pressureSpecs.map((p) => ({ tag: '試壓基準', title: p.sys, desc: `${p.testP} · ${p.hold} · 保溫：${p.insulation}` })),
    ...SPEC_REFERENCE.chapters.map((c) => ({ tag: c.chap, title: `${c.title} (${c.sys})`, desc: c.keyPoint })),
    ...SPEC_REFERENCE.fireTests22.map((t) => ({ tag: t.id, title: `${t.sys}｜${t.item}`, desc: t.criteria }))
  ]
    .map((r) => ({ item: r, sc: scoreMatch(`${r.tag} ${r.title} ${r.desc}`, tok) }))
    .filter((x) => x.sc >= 3)
    .sort((a, b) => b.sc - a.sc)
    .slice(0, 5);

  if (refMatches.length) {
    sections.push({
      heading: '📘 合約規範與測試標準速查',
      linkRoute: '#/calc',
      linkLabel: '開啟規範與計算器 →',
      items: refMatches.map((x) => x.item)
    });
  }

  if (!sections.length) {
    return {
      role: 'bot',
      title: `查無與「${q}」完全相符的紀錄`,
      summary: `目前模板為【${tpl.name}】。建議嘗試輸入樓層＋系統（如 B5F 空調主設備、10F 消防數量、13F 泵浦）、主辦姓名（如 張之謙、劉宏凱、陳威翰）或「紅燈卡關」「送審」。`,
      sections: []
    };
  }

  return {
    role: 'bot',
    title: `🔍 「${q}」查詢結果（依 ${tpl.name} 檢索）`,
    summary: `共從樓層設備知識庫、現況看板、會議紀錄、主辦待辦與雲端圖面規範找到 ${sections.reduce((a, s) => a + s.items.length, 0)} 筆關聯資料：`,
    sections
  };
}

export function renderAssistant(container, state) {
  const quickPrompts = [
    'B5F 空調主設備與數量',
    '10F 消防設備與數量',
    '13F 中繼層泵浦與設備數量',
    '目前紅燈卡關與漏水項目有哪些？',
    '10F 施工圖連結與現況',
    '張之謙待辦事項與進料進度',
    '最新機電例會與 15/16F 結論'
  ];

  if (state.settings.isAdminUnlocked) {
    quickPrompts.push('🔐 檢視引用數據異常校正');
  }

  container.innerHTML = `
    <div class="chat-shell">
      <div class="card-header" style="background:var(--brand-navy);color:#ffffff;">
        <div style="display:flex;align-items:center;gap:10px;">
          <span style="font-size:1.3rem;">🤖</span>
          <div>
            <div style="font-weight:800;font-size:0.98rem;">YKE 專案全能查詢助理</div>
            <div style="font-size:0.74rem;color:#6ee7b7;">即時檢索 171 張現場現況、會議待辦、1,485 份雲端圖面規範與 100R2 規格庫</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm" id="btn-ai-clear" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.25);">↺ 清除對話</button>
      </div>

      <div style="padding:10px 14px;border-bottom:1px solid var(--border);background:#ffffff;">
        <div style="font-size:0.75rem;font-weight:700;color:var(--text-muted);margin-bottom:6px;">常用一鍵發問（可左右滑動）：</div>
        <div class="chips-row scroll-strip">
          ${quickPrompts.map((p) => `<button type="button" class="chip-btn" data-ai-prompt="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join('')}
        </div>
      </div>

      <div class="chat-messages" id="chat-scroll-area">
        ${chatHistory.map((msg) => {
          if (msg.role === 'user') {
            return `<div class="chat-bubble user">${escapeHtml(msg.text)}</div>`;
          }
          return `
            <div class="chat-bubble bot">
              <div style="font-weight:800;font-size:0.95rem;color:var(--brand-navy);margin-bottom:4px;">${escapeHtml(msg.title)}</div>
              <div style="color:var(--text-secondary);margin-bottom:${msg.sections.length ? '12px' : '0'};">${escapeHtml(msg.summary)}</div>
              ${msg.sections.map((sec) => `
                <div style="margin-top:10px;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:var(--bg-muted);">
                  <div style="padding:8px 12px;background:#ffffff;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;">
                    <strong style="font-size:0.84rem;">${escapeHtml(sec.heading)}</strong>
                    ${sec.linkRoute ? `<a href="${escapeHtml(sec.linkRoute)}" style="font-size:0.78rem;font-weight:700;">${escapeHtml(sec.linkLabel)}</a>` : ''}
                  </div>
                  <div style="padding:8px 12px;display:flex;flex-direction:column;gap:8px;">
                    ${sec.items.map((it) => `
                      <div style="background:#ffffff;border:1px solid var(--border);border-radius:8px;padding:8px 10px;">
                        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                          <strong style="font-size:0.85rem;">${escapeHtml(it.title)}</strong>
                          ${it.tag ? `<span class="pill pill-blue" style="font-size:0.72rem;">${escapeHtml(it.tag)}</span>` : ''}
                        </div>
                        ${it.desc ? `<div style="font-size:0.8rem;color:var(--text-secondary);margin-top:3px;">${escapeHtml(it.desc)}</div>` : ''}
                        ${it.url ? `<div style="margin-top:5px;"><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener" class="btn btn-sm" style="min-height:28px;padding:2px 10px;font-size:0.76rem;">🔗 開啟檔案／照片 ↗</a></div>` : ''}
                      </div>
                    `).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          `;
        }).join('')}
      </div>

      <form class="chat-input-bar" id="chat-form">
        <input id="chat-input" class="input" style="flex:1;" placeholder="輸入任何工程問題（例：10F 施工圖、B1F 電盤、張之謙待辦、冰水主機規格...）" />
        <button type="submit" class="btn btn-primary">發送查詢</button>
      </form>
    </div>
  `;

  const scrollArea = document.getElementById('chat-scroll-area');
  if (scrollArea) scrollArea.scrollTop = scrollArea.scrollHeight;

  const submitQuery = (text) => {
    const q = String(text || '').trim();
    if (!q) return;
    chatHistory.push({ role: 'user', text: q });
    chatHistory.push(queryKnowledgeBase(q, state));
    renderAssistant(container, state);
  };

  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const inp = document.getElementById('chat-input');
    submitQuery(inp?.value || '');
  });

  container.querySelectorAll('[data-ai-prompt]').forEach((b) => {
    b.addEventListener('click', () => submitQuery(b.dataset.aiPrompt));
  });

  document.getElementById('btn-ai-clear')?.addEventListener('click', () => {
    chatHistory.splice(1);
    renderAssistant(container, state);
  });
}
