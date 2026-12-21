import { getStatusLight } from '../config.js';
import { SPEC_REFERENCE } from '../seed-data.js';
import { getTemplateMeta, templateIncludes } from '../templates.js';
import { escapeHtml, openReadOnlyDocViewer } from '../utils.js';

const CATEGORY_META = [
  { id: 'ALL',        label: '全部結果' },
  { id: 'docs',       label: '📁 圖面／規範／週報' },
  { id: 'todos',      label: '📌 待辦事項' },
  { id: 'blockers',   label: '🚨 阻礙與時程' },
  { id: 'meetings',   label: '🗓 會議紀錄' },
  { id: 'submittals', label: '📑 送審歷程' },
  { id: 'qa',         label: '🛡️ 品管／NCR' },
  { id: 'calendar',   label: '📅 進料月曆' },
  { id: 'board',      label: '📊 現況看板' },
  { id: 'specs',      label: '📚 設備規格' }
];

const chatHistory = [
  {
    role: 'bot',
    title: '👋 您好！我是 YKE 工程助理（台北富邦 Y2225701 v4.4）',
    summary: '已完整匯入 445 筆主辦待辦（57 位主辦）、8 場會議與 12/15 工程週報、18 筆 Procore 送審、37 筆進料月曆與衝突檢查、27 筆品管 NCR、36 筆樓層/廠商阻礙、40 個工作日正式出工與管理職（工程/品管/工安）比值及台北即時天候，以及 1,544 份圖面週報。搜尋任意關鍵字（如「10樓」「BF」「張之謙」「分電盤」）即可透過下方分類標籤快速過濾！',
    activeFilter: 'ALL',
    expandedCats: {},
    sections: []
  }
];

const ui = {
  preCategory: 'ALL'
};

function tokenizeQuery(q) {
  const clean = String(q || '').trim();
  const upper = clean.toUpperCase();

  let floorToken = '';
  if (clean.includes('立管')) {
    floorToken = '立管';
  } else if (/\bBF\b/.test(upper) || clean.includes('筏基') || clean.includes('基礎層')) {
    floorToken = 'BF';
  } else {
    // Support both "10F" / "B5F" and Chinese "10樓" / "十樓" / "地下五樓"
    const cnMap = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10 };
    const fMatch = upper.match(/\b(B[1-5]F?|R[1-3]F?|RF|\d{1,2}F)\b/);
    const lMatch = clean.match(/地下([1-5一二三四五])(?:樓|層)|(\d{1,2})\s*(?:樓|層)|([一二三四五六七八九十]{1,3})\s*(?:樓|層)/);
    if (fMatch) {
      const f = fMatch[1];
      if (/^B[1-5]$/.test(f)) floorToken = f + 'F';
      else if (/^R[1-3]$/.test(f)) floorToken = f + 'F';
      else floorToken = f;
    } else if (lMatch) {
      if (lMatch[1]) {
        floorToken = `B${cnMap[lMatch[1]] || lMatch[1]}F`;
      } else if (lMatch[2]) {
        floorToken = `${lMatch[2]}F`;
      } else if (lMatch[3]) {
        const txt = lMatch[3];
        let num = cnMap[txt];
        if (!num && txt.startsWith('十') && txt.length === 2 && cnMap[txt[1]]) num = 10 + cnMap[txt[1]];
        else if (!num && txt.length >= 2 && cnMap[txt[0]]) {
          num = cnMap[txt[0]] * 10 + (txt.length === 3 && cnMap[txt[2]] ? cnMap[txt[2]] : 0);
        }
        if (num) floorToken = `${num}F`;
      }
    } else if (clean.includes('屋頂') || clean.includes('屋突')) {
      floorToken = 'RF';
    }
  }

  let matchedSystem = '';
  if (/電力|電氣|配電|變壓|電盤|BUSWAY|匯流排|EMT|發電機/.test(upper)) matchedSystem = '電力系統';
  else if (/空調|冰水|主機|水塔|泵浦|風機|風管|保溫|熱交換|排煙|中繼/.test(clean)) matchedSystem = '空調排煙';
  else if (/消防|撒水|感知器|中繼器|受信|火警|廣播|滅火/.test(clean)) matchedSystem = '消防系統';
  else if (/給水|排水|衛生|拖布|龍頭|水錘|凡而|逆止閥|虹吸/.test(clean)) matchedSystem = '給排水';
  else if (/弱電|電信|監控|MDF|RJ-45|攝影|門禁/.test(upper)) matchedSystem = '弱電監控';
  else if (/防火|填塞|截火/.test(clean)) matchedSystem = '防火填塞';

  const rawWords = clean
    .replace(/[？?！!。，,、]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 1);

  return { raw: clean, upper, floorToken, matchedSystem, words: rawWords };
}

function matchFloor(haystack, floorToken) {
  if (!floorToken) return false;
  const h = String(haystack || '').toUpperCase();
  const f = floorToken.toUpperCase();
  if (f === 'BF') return /\bBF\b|筏基|基礎/.test(h);
  if (f === 'RF') return /\bR[1-3]?F\b|屋頂|屋突/.test(h);
  const numM = f.match(/^(\d{1,2})F$/);
  if (numM) {
    const n = numM[1];
    const reExact = new RegExp(`(^|[^0-9])${n}F([^0-9]|$)|${n}樓`);
    if (reExact.test(h)) return true;
  }
  return h.includes(f);
}

function scoreMatch(haystack, tok, ownerMatch = '') {
  const h = String(haystack || '').toLowerCase();
  let score = 0;
  if (tok.floorToken && matchFloor(haystack, tok.floorToken)) score += 9;
  if (ownerMatch && h.includes(ownerMatch.toLowerCase())) score += 10;
  tok.words.forEach((w) => {
    const wl = w.toLowerCase();
    if (wl.length >= 2 && h.includes(wl)) score += 3;
  });
  return score;
}

function queryKnowledgeBase(query, state, catFilter = 'ALL') {
  const tok = tokenizeQuery(query);
  const q = tok.raw;
  const tpl = getTemplateMeta(state.settings.activeTemplate);
  const allOwners = Array.from(new Set((state.todos || []).map((t) => t.owner).filter((o) => o && o.length >= 2)));
  const matchedOwner = allOwners.find((o) => q.includes(o)) || '';
  const isAdmin = Boolean(state.settings.isAdminUnlocked);
  const sections = [];
  const allow = (catKey) => catFilter === 'ALL' || catFilter === catKey;

  if (isAdmin && /(引用|異常|校正|錯誤|比對)/.test(q)) {
    sections.push({
      catKey: 'qa',
      catShort: '🔐 校正警示',
      heading: '🔐 管理者專屬｜引用數據異常校正清冊',
      items: (state.adminAuditItems || []).map((a) => ({
        tag: `嚴重度：${a.severity}`,
        title: a.source,
        desc: `${a.issue} ｜ 建議：${a.suggestion}`
      }))
    });
  }

  // 1. 圖面・規範・週報 (docs)
  if (allow('docs')) {
    const docMatches = (state.docsCatalog || [])
      .map((d) => ({ item: d, sc: scoreMatch(`${d.category} ${d.system} ${d.floor} ${d.title} ${d.folder}`, tok, matchedOwner) }))
      .filter((x) => {
        if (tok.floorToken && matchFloor(`${x.item.floor} ${x.item.title} ${x.item.folder}`, tok.floorToken)) return true;
        return x.sc >= 3 || (/圖|規範|週報|送審|計畫/.test(q) && x.sc > 0);
      })
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 15);
    if (docMatches.length) {
      sections.push({
        catKey: 'docs',
        catShort: '📁 圖面／週報',
        heading: `📁 雲端圖面／規範／工程週報 (${docMatches.length} 筆)`,
        linkRoute: '#/docs',
        linkLabel: '開啟圖面・週報庫 →',
        items: docMatches.map(({ item: d }) => ({
          tag: `${d.category} · ${d.floor}`,
          title: d.title,
          desc: `${d.system}${d.folder ? ' ｜ ' + d.folder : ''}`,
          url: d.url
        }))
      });
    }
  }

  // 2. 待辦事項 (todos - across all 415+ items)
  if (allow('todos')) {
    const todoMatches = (state.todos || [])
      .map((t) => ({ item: t, sc: scoreMatch(`${t.owner} ${t.dept} ${t.systemGroup} ${t.vendor} ${t.title} ${t.latestUpdate}`, tok, matchedOwner) }))
      .filter((x) => x.sc > 0 || (catFilter === 'todos') || (/待辦|交辦|逾期/.test(q) && x.item.overdueDays > 0))
      .sort((a, b) => b.sc - a.sc || (b.item.overdueDays || 0) - (a.item.overdueDays || 0))
      .slice(0, 18);
    if (todoMatches.length && (tok.floorToken || matchedOwner || /待辦|交辦|逾期|廠商|進料|茶水/.test(q) || catFilter === 'todos' || todoMatches[0].sc >= 3)) {
      sections.push({
        catKey: 'todos',
        catShort: '📌 待辦事項',
        heading: `📌 主辦待辦事項 (${todoMatches.length} 筆)`,
        linkRoute: '#/tracker',
        linkLabel: '開啟 415 項待辦總表 →',
        items: todoMatches.map(({ item: t }) => ({
          tag: `${t.owner} · ${t.overdueDays > 0 ? `逾期${t.overdueDays}天` : t.status}`,
          title: t.title,
          desc: t.latestUpdate || t.process
        }))
      });
    }
  }

  // 3. 阻礙與時程提醒 (blockers)
  if (allow('blockers')) {
    const blkMatches = (state.blockers || [])
      .map((b) => ({ item: b, sc: scoreMatch(`${b.floor} ${b.system} ${b.owner} ${b.vendor} ${b.title} ${b.status} ${b.detail}`, tok, matchedOwner) }))
      .filter((x) => x.sc > 0 || /阻礙|障礙|卡關|叫料|逾時|時程|到期/.test(q))
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 12);
    if (blkMatches.length && (tok.floorToken || matchedOwner || /阻礙|障礙|卡關|叫料|逾時|漏水|時程|到期/.test(q) || blkMatches[0].sc >= 3)) {
      sections.push({
        catKey: 'blockers',
        catShort: '🚨 阻礙提醒',
        heading: `🚨 阻礙與 14 天時程提醒 (${blkMatches.length} 筆)`,
        linkRoute: '#/blockers',
        linkLabel: '開啟阻礙提醒專頁 →',
        items: blkMatches.map(({ item: b }) => ({
          tag: `${b.floor} · ${b.status}`,
          title: b.title,
          desc: b.detail.slice(0, 180)
        }))
      });
    }
  }

  // 4. 會議紀錄與週報追蹤 (meetings)
  if (allow('meetings')) {
    const mtgMatches = (state.meetings || [])
      .map((m) => ({
        item: m,
        sc: scoreMatch(`${m.title} ${m.host} ${m.summary} ${(m.topics || []).join(' ')} ${(m.items || []).map((i) => `${i.owner} ${i.title} ${i.latestUpdate}`).join(' ')}`, tok, matchedOwner)
      }))
      .filter((x) => x.sc > 0 || /會議|例會|週報|結論|決議/.test(q))
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 8);
    if (mtgMatches.length && (tok.floorToken || matchedOwner || /會議|例會|週報|結論|茶水|15|16|物管|TAB|裝修/.test(q) || mtgMatches[0].sc >= 3)) {
      sections.push({
        catKey: 'meetings',
        catShort: '🗓 會議紀錄',
        heading: `🗓 會議紀錄與週報追蹤 (${mtgMatches.length} 場)`,
        linkRoute: '#/tracker',
        linkLabel: '依會議篩選檢視 →',
        items: mtgMatches.map(({ item: m }) => ({
          tag: `${m.date} · ${m.host}（${(m.items || []).length || (m.topics || []).length} 項）`,
          title: m.title,
          desc: (m.topics || []).slice(0, 3).join(' ／ ') || m.summary,
          url: m.docUrl || ''
        }))
      });
    }
  }

  // 5. 送審歷程 (submittals)
  if (allow('submittals')) {
    const subMatches = (state.submittals || [])
      .map((s) => ({ item: s, sc: scoreMatch(`${s.srNo} ${s.title} ${s.owner} ${s.system} ${s.statusDetail} ${s.process} ${s.latestUpdate}`, tok, matchedOwner) }))
      .filter((x) => x.sc > 0 || /送審|SR|Procore|廠驗|退件/.test(q))
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 10);
    if (subMatches.length && (/送審|SR|Procore|廠驗|退件|RSHP|YTS|消音|水塔|閘門/.test(q) || matchedOwner || subMatches[0].sc >= 3)) {
      sections.push({
        catKey: 'submittals',
        catShort: '📑 送審歷程',
        heading: `📑 Procore 送審與廠驗歷程 (${subMatches.length} 筆)`,
        linkRoute: '#/submittals',
        linkLabel: '開啟送審追蹤專頁 →',
        items: subMatches.map(({ item: s }) => ({
          tag: `${s.srNo} · ${s.statusDetail}`,
          title: `${s.owner}｜${s.title}`,
          desc: s.latestUpdate || s.process,
          url: s.docUrl || ''
        }))
      });
    }
  }

  // 6. 品管／NCR／缺失 (qa)
  if (allow('qa')) {
    const qaCombined = [
      ...(state.defects || []).map((d) => ({ tag: `NCR · ${d.status}`, title: `${d.ncrNo} (${d.floor} ${d.vendor})`, desc: `${d.description}｜${d.fixNote || ''}` })),
      ...(state.qaItems || []).map((q2) => ({ tag: `${q2.status}`, title: `${q2.floor} · ${q2.title}`, desc: q2.latestUpdate || q2.detail }))
    ];
    const qaMatches = qaCombined
      .map((r) => ({ item: r, sc: scoreMatch(`${r.tag} ${r.title} ${r.desc}`, tok, matchedOwner) }))
      .filter((x) => x.sc > 0 || /品管|NCR|缺失|自檢|查驗|試壓/.test(q))
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 12);
    if (qaMatches.length && (tok.floorToken || /品管|NCR|缺失|自檢|查驗|試壓|滿水/.test(q) || qaMatches[0].sc >= 3)) {
      sections.push({
        catKey: 'qa',
        catShort: '🛡️ 品管／NCR',
        heading: `🛡️ 品管管制與 NCR 缺失 (${qaMatches.length} 筆)`,
        linkRoute: '#/qa',
        linkLabel: '開啟品管管制中心 →',
        items: qaMatches.map((x) => x.item)
      });
    }
  }

  // 7. 進料與施工月曆 (calendar)
  if (allow('calendar')) {
    const calMatches = (state.calendarEvents || [])
      .map((c) => ({ item: c, sc: scoreMatch(`${c.startDate} ${c.category} ${c.floor} ${c.system} ${c.vendor} ${c.owner} ${c.title} ${c.status}`, tok, matchedOwner) }))
      .filter((x) => x.sc > 0 || /月曆|進料|進設備|吊裝|分電盤|泵浦|衝突/.test(q))
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 10);
    if (calMatches.length && (/月曆|進料|進設備|吊裝|分電盤|泵浦|冰機|風機|衝突/.test(q) || calMatches[0].sc >= 4)) {
      sections.push({
        catKey: 'calendar',
        catShort: '📅 進料月曆',
        heading: `📅 進料與施工月曆 (${calMatches.length} 筆)`,
        linkRoute: '#/calendar',
        linkLabel: '開啟月曆登記與衝突檢核 →',
        items: calMatches.map(({ item: c }) => ({
          tag: `${c.startDate} · ${c.floor} · ${c.status}`,
          title: c.title,
          desc: `${c.category} ｜ 資源：${c.resource}${c.vendor ? ' ｜ 廠商：' + c.vendor : ''}`
        }))
      });
    }
  }

  // 8. 工地現況看板 (board)
  if (allow('board')) {
    const boardMatches = [
      ...state.boardRows.map((r) => ({ ...r, _src: '現況看板' })),
      ...state.basementRows.map((b) => ({ ...b, '分區': '地下室/機房', _src: '地下室看板' }))
    ]
      .filter((r) => {
        if (/紅燈|卡關|漏水|滲水/.test(q) && getStatusLight(r['目前現況'], r) !== 'red' && !String(r['備註'] || '').includes('漏')) {
          return false;
        }
        if (tok.floorToken) return matchFloor(r['樓層'], tok.floorToken);
        return scoreMatch(`${r['樓層']} ${r['分區']} ${r['區域']} ${r['目前現況']} ${r['備註']}`, tok) > 0 || /紅燈|卡關/.test(q);
      })
      .slice(0, 10);

    if (boardMatches.length) {
      sections.push({
        catKey: 'board',
        catShort: '📊 現況看板',
        heading: `📊 工地現況看板 (${boardMatches.length} 筆)`,
        linkRoute: '#/board',
        linkLabel: '前往現況看板／照片牆 →',
        items: boardMatches.map((r) => ({
          tag: r['目前現況'],
          title: `${r['樓層']} ${r['區域']}`,
          desc: r['備註'] || `排程：${r['洋基機電配管'] || r['土建移交時間'] || '依核定時程'}`,
          url: r['照片連結'] || ''
        }))
      });
    }
  }

  // 9. 分樓層設備與規範 (specs)
  if (allow('specs')) {
    const fk = tok.floorToken;
    const eqMatches = (state.floorEquipment || [])
      .filter((eq) => {
        if (fk && (!eq.floors || !(Number(eq.floors[fk] || 0) > 0))) return false;
        if (tok.matchedSystem && eq.system !== tok.matchedSystem && scoreMatch(`${eq.spec} ${eq.subSystem}`, tok) < 3) return false;
        return true;
      })
      .map((eq) => ({
        item: eq,
        sc: (eq.category === '主設備與配電盤' ? 4 : 2) + scoreMatch(`${eq.system} ${eq.subSystem} ${eq.spec}`, tok)
      }))
      .filter((x) => fk ? true : x.sc >= 4)
      .sort((a, b) => b.sc - a.sc)
      .slice(0, 12);

    const specMatches = (state.equipSpecs || [])
      .filter((s) => templateIncludes(state.settings.activeTemplate, s.template))
      .map((s) => ({ item: s, sc: scoreMatch(`${s.system} ${s.category} ${s.name} ${s.specValue} ${s.acceptanceRule}`, tok) }))
      .filter((x) => x.sc >= 3)
      .slice(0, 6);

    const refMatches = [
      ...SPEC_REFERENCE.pressureSpecs.map((p) => ({ tag: '試壓基準', title: p.sys, desc: `${p.testP} · ${p.hold}` })),
      ...SPEC_REFERENCE.chapters.map((c) => ({ tag: c.chap, title: `${c.title} (${c.sys})`, desc: c.keyPoint }))
    ]
      .map((r) => ({ item: r, sc: scoreMatch(`${r.tag} ${r.title} ${r.desc}`, tok) }))
      .filter((x) => x.sc >= 3)
      .slice(0, 5);

    const combinedSpecItems = [
      ...eqMatches.map(({ item: eq }) => ({
        tag: `${eq.system} · ${fk && eq.floors?.[fk] ? `${fk}：${eq.floors[fk]} ${eq.unit}` : eq.floorSummary}`,
        title: eq.spec || eq.name,
        desc: `全棟 100R2：${eq.qty100R2} ${eq.unit} ｜ 驗收：${eq.acceptanceRule}`
      })),
      ...specMatches.map(({ item: s }) => ({ tag: `${s.system} · ${s.qty100R2} ${s.unit}`, title: s.name, desc: s.acceptanceRule })),
      ...refMatches.map((x) => x.item)
    ];

    if (combinedSpecItems.length && (fk || /設備|數量|100R2|冰水|泵|電盤|規範|試壓|保溫/.test(q))) {
      sections.push({
        catKey: 'specs',
        catShort: '📚 設備／規範',
        heading: `📚 分樓層設備數量與規範 (${combinedSpecItems.length} 項)`,
        linkRoute: '#/specs',
        linkLabel: '開啟 37 層設備知識庫 →',
        items: combinedSpecItems
      });
    }
  }

  if (!sections.length) {
    return {
      role: 'bot',
      title: `查無與「${q}」完全相符的紀錄`,
      summary: `目前模板為【${tpl.name}】。請嘗試輸入「10樓」「BF」「張之謙」「分電盤」「NCR」或先點擊上方分類再發問。`,
      activeFilter: 'ALL',
      expandedCats: {},
      sections: []
    };
  }

  const totalCount = sections.reduce((a, s) => a + s.items.length, 0);
  // If multiple categories returned, prompt clean category switching
  return {
    role: 'bot',
    title: `🔍 「${q}」跨庫檢索結果（共 ${sections.length} 大類・${totalCount} 筆）`,
    summary: sections.length > 1
      ? '結果已依模組自動分群，請點擊下方類別膠囊快速切換過濾（如僅看圖面、待辦或阻礙）：'
      : `從【${sections[0].catShort}】找到 ${totalCount} 筆關聯資料：`,
    activeFilter: 'ALL',
    expandedCats: {},
    sections
  };
}

export function renderAssistant(container, state) {
  const quickPrompts = [
    '10樓',
    'BF 筏基圖面與施工現況',
    '15樓／16樓 會議與阻礙',
    '12/15 進料衝突與分電盤',
    '張之謙待辦與逾時叫料',
    'NCR 與品管缺失追蹤',
    '最新工程週報追蹤'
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
            <div style="font-weight:800;font-size:0.98rem;">YKE 專案全能查詢助理（分類檢索版）</div>
            <div style="font-size:0.74rem;color:#6ee7b7;">檢索「圖面週報・待辦・阻礙・會議・送審・品管・月曆・看板・設備」，回答自動分群過濾</div>
          </div>
        </div>
        <button type="button" class="btn btn-sm" id="btn-ai-clear" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.25);">↺ 清除對話</button>
      </div>

      <div style="padding:10px 14px;border-bottom:1px solid var(--border);background:#ffffff;display:flex;flex-direction:column;gap:8px;">
        <div class="chips-row scroll-strip">
          <span style="font-size:0.74rem;font-weight:700;color:var(--text-muted);flex-shrink:0;">限定查詢分類：</span>
          ${CATEGORY_META.map((c) => `
            <button type="button" class="chip-btn ${ui.preCategory === c.id ? 'active' : ''}" data-pre-cat="${c.id}" style="min-height:30px;padding:3px 10px;font-size:0.76rem;">
              ${escapeHtml(c.label)}
            </button>
          `).join('')}
        </div>
        <div class="chips-row scroll-strip">
          <span style="font-size:0.74rem;font-weight:700;color:var(--text-muted);flex-shrink:0;">常用快速發問：</span>
          ${quickPrompts.map((p) => `<button type="button" class="chip-btn" data-ai-prompt="${escapeHtml(p)}" style="min-height:30px;padding:3px 10px;font-size:0.76rem;">${escapeHtml(p)}</button>`).join('')}
        </div>
      </div>

      <div class="chat-messages" id="chat-scroll-area">
        ${chatHistory.map((msg, msgIdx) => {
          if (msg.role === 'user') {
            return `<div class="chat-bubble user">${escapeHtml(msg.text)}</div>`;
          }
          const activeCat = msg.activeFilter || 'ALL';
          const visibleSecs = activeCat === 'ALL' ? msg.sections : msg.sections.filter((s) => s.catKey === activeCat);
          const totalItems = msg.sections.reduce((a, s) => a + s.items.length, 0);

          return `
            <div class="chat-bubble bot">
              <div style="font-weight:800;font-size:0.95rem;color:var(--brand-navy);margin-bottom:4px;">${escapeHtml(msg.title)}</div>
              <div style="color:var(--text-secondary);margin-bottom:${msg.sections.length ? '10px' : '0'};">${escapeHtml(msg.summary)}</div>

              ${msg.sections.length > 1 ? `
                <div class="ai-cat-bar scroll-strip" style="margin-bottom:10px;">
                  <button type="button" class="chip-btn ${activeCat === 'ALL' ? 'active' : ''}" data-msg-cat="${msgIdx}:ALL">
                    全部 (${totalItems})
                  </button>
                  ${msg.sections.map((sec) => `
                    <button type="button" class="chip-btn ${activeCat === sec.catKey ? 'active' : ''}" data-msg-cat="${msgIdx}:${escapeHtml(sec.catKey)}">
                      ${escapeHtml(sec.catShort)} (${sec.items.length})
                    </button>
                  `).join('')}
                </div>
              ` : ''}

              ${visibleSecs.map((sec) => {
                const isMultiCollapse = activeCat === 'ALL' && visibleSecs.length > 1 && !msg.expandedCats?.[sec.catKey];
                const shownItems = isMultiCollapse ? sec.items.slice(0, 4) : sec.items;
                return `
                  <div style="margin-top:10px;border:1px solid var(--border);border-radius:10px;overflow:hidden;background:var(--bg-muted);">
                    <div style="padding:8px 12px;background:#ffffff;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                      <strong style="font-size:0.84rem;">${escapeHtml(sec.heading)}</strong>
                      <div class="chips-row">
                        ${sec.items.length > 4 && activeCat === 'ALL' && visibleSecs.length > 1 ? `
                          <button type="button" class="btn btn-sm" style="min-height:26px;padding:2px 8px;font-size:0.74rem;" data-msg-expand="${msgIdx}:${escapeHtml(sec.catKey)}">
                            ${isMultiCollapse ? `展開全部 (${sec.items.length})` : '收合'}
                          </button>
                        ` : ''}
                        ${sec.linkRoute ? `<a href="${escapeHtml(sec.linkRoute)}" style="font-size:0.78rem;font-weight:700;">${escapeHtml(sec.linkLabel)}</a>` : ''}
                      </div>
                    </div>
                    <div style="padding:8px 12px;display:flex;flex-direction:column;gap:8px;">
                      ${shownItems.map((it) => {
                        const isReadOnlyDrive = it.url && sec.catKey !== 'board' && /drive\.google\.com\/(file\/d|folders|drive\/folders)/.test(it.url);
                        return `
                        <div style="background:#ffffff;border:1px solid var(--border);border-radius:8px;padding:8px 10px;">
                          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                            <strong style="font-size:0.85rem;">${escapeHtml(it.title)}</strong>
                            ${it.tag ? `<span class="pill pill-blue" style="font-size:0.72rem;">${escapeHtml(it.tag)}</span>` : ''}
                          </div>
                          ${it.desc ? `<div style="font-size:0.8rem;color:var(--text-secondary);margin-top:3px;">${escapeHtml(it.desc)}</div>` : ''}
                          ${isReadOnlyDrive
                            ? `<div style="margin-top:5px;"><button type="button" class="btn btn-sm btn-primary" data-ai-view-url="${escapeHtml(it.url)}" data-ai-view-title="${escapeHtml(it.title)}" data-ai-view-cat="${escapeHtml(sec.heading)}" style="min-height:28px;padding:2px 10px;font-size:0.76rem;">👁️ 線上唯讀檢視</button></div>`
                            : (it.url ? `<div style="margin-top:5px;"><a href="${escapeHtml(it.url)}" target="_blank" rel="noopener" class="btn btn-sm" style="min-height:28px;padding:2px 10px;font-size:0.76rem;">🔗 查看現場照片 ↗</a></div>` : '')}
                        </div>
                      `;
                      }).join('')}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `;
        }).join('')}
      </div>

      <form class="chat-input-bar" id="chat-form">
        <input id="chat-input" class="input" style="flex:1;" placeholder="輸入任何查詢（例：10樓、BF 施工圖、張之謙待辦、15樓阻礙、12/15 進料...）" />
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
    chatHistory.push(queryKnowledgeBase(q, state, ui.preCategory));
    renderAssistant(container, state);
  };

  container.querySelectorAll('[data-pre-cat]').forEach((b) => {
    b.addEventListener('click', () => {
      ui.preCategory = b.dataset.preCat;
      renderAssistant(container, state);
    });
  });

  container.querySelectorAll('[data-msg-cat]').forEach((b) => {
    b.addEventListener('click', () => {
      const [idxStr, cat] = b.dataset.msgCat.split(':');
      const m = chatHistory[Number(idxStr)];
      if (m) {
        m.activeFilter = cat;
        renderAssistant(container, state);
      }
    });
  });

  container.querySelectorAll('[data-msg-expand]').forEach((b) => {
    b.addEventListener('click', () => {
      const [idxStr, cat] = b.dataset.msgExpand.split(':');
      const m = chatHistory[Number(idxStr)];
      if (m) {
        m.expandedCats = m.expandedCats || {};
        m.expandedCats[cat] = !m.expandedCats[cat];
        renderAssistant(container, state);
      }
    });
  });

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

  container.querySelectorAll('[data-ai-view-url]').forEach((b) => {
    b.addEventListener('click', () => {
      const url = b.dataset.aiViewUrl || '';
      const title = b.dataset.aiViewTitle || '雲端資料';
      const category = b.dataset.aiViewCat || '資料查詢';
      const allDocs = state.docsCatalog || [];
      const matched = allDocs.find((d) => d.url === url);
      const isFolder = Boolean(matched?.isFolder || /drive\.google\.com\/(?:drive\/)?folders\//.test(url));
      const childDocs = isFolder
        ? allDocs.filter((d) => !d.isFolder && (
            (matched && (d.folder === matched.title || (matched.folder && d.folder === matched.folder && d.category === matched.category))) ||
            (!matched && d.folder && title.includes(d.folder))
          ))
        : [];
      openReadOnlyDocViewer({ title, url, category, isFolder, childDocs });
    });
  });
}
