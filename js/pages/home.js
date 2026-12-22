import { PROJECT, getStatusLight, getBoardStepIndex, getAreaStatusOptions } from '../config.js';
import { getTemplateMeta, templateIncludes } from '../templates.js';
import { SPEC_REFERENCE } from '../seed-data.js';
import { computeBillingSummary, computeSystemDeliveryStats } from '../billing-engine.js';
import { getMergedCableItems, computeCableFloorMatrix, computeCableStageStats } from '../cable-engine.js';
import { isBlockerClosed } from './blockers.js';
import { openBoardCableList } from './board.js';
import { navigate } from '../app.js';
import { escapeHtml } from '../utils.js';

function get14DayLaborChartData(state) {
  const byDate = new Map();
  (state.vendorLaborLogs || []).forEach((l) => {
    if (!l?.date) return;
    if (!byDate.has(l.date)) byDate.set(l.date, { date: l.date, workers: 0, mgmt: null, eng: null, hse: null, qa: null });
    byDate.get(l.date).workers += Number(l.actual || 0);
  });
  (state.diaries || []).forEach((d) => {
    if (!d?.date) return;
    const entryMen = Array.isArray(d.vendorEntries) && d.vendorEntries.length
      ? d.vendorEntries.reduce((acc, v) => acc + Number(v.actual || 0), 0)
      : (Number(d.workerTotal || 0) || Object.values(d.workforce || {}).reduce((a, v) => a + Number(v || 0), 0));
    const eng = d.mgmtEng === '' || d.mgmtEng === null || d.mgmtEng === undefined ? null : Number(d.mgmtEng);
    const qa = d.mgmtQa === '' || d.mgmtQa === null || d.mgmtQa === undefined ? null : Number(d.mgmtQa);
    const hse = d.mgmtHse === '' || d.mgmtHse === null || d.mgmtHse === undefined ? null : Number(d.mgmtHse);
    const explicit = d.mgmtTotal === '' || d.mgmtTotal === null || d.mgmtTotal === undefined ? null : Number(d.mgmtTotal);
    const mgmt = (eng !== null || qa !== null || hse !== null)
      ? ((eng || 0) + (qa || 0) + (hse || 0))
      : explicit;
    const prev = byDate.get(d.date) || { date: d.date, workers: 0, mgmt: null, eng: null, hse: null, qa: null };
    byDate.set(d.date, {
      date: d.date,
      workers: prev.workers > 0 ? prev.workers : entryMen,
      mgmt: Number.isFinite(mgmt) ? mgmt : prev.mgmt,
      eng: Number.isFinite(eng) ? eng : prev.eng,
      hse: Number.isFinite(hse) ? hse : prev.hse,
      qa: Number.isFinite(qa) ? qa : prev.qa
    });
  });

  return Array.from(byDate.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-14);
}

function render14DayLaborTrendSvg(days) {
  if (!days.length) {
    return '<div style="padding:20px;text-align:center;color:var(--text-muted);">尚無近 14 日出工統計資料</div>';
  }
  const svgW = 860;
  const svgH = 140;
  const padL = 38;
  const padR = 20;
  const padT = 18;
  const padB = 24;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;
  const maxVal = Math.max(20, ...days.map((d) => Math.max(d.workers || 0, d.mgmt || 0)));
  const yMax = Math.ceil(maxVal / 10) * 10;
  const slotW = plotW / Math.max(days.length, 1);
  const barW = Math.min(28, Math.max(12, slotW * 0.45));
  const yPos = (v) => padT + plotH - (v / yMax) * plotH;

  const yTicks = [0, Math.round(yMax * 0.5), yMax];
  const gridSvg = yTicks.map((t) => {
    const y = yPos(t).toFixed(1);
    return `<line x1="${padL}" y1="${y}" x2="${svgW - padR}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="3,3" />
      <text x="${padL - 6}" y="${Number(y) + 3.5}" text-anchor="end" font-size="10" fill="#64748b" font-family="JetBrains Mono, monospace">${t}</text>`;
  }).join('');

  const barsSvg = days.map((d, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const x = cx - barW / 2;
    const y = yPos(d.workers);
    const h = Math.max(2, padT + plotH - y);
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="#00a884" opacity="0.88" />
      <text x="${cx.toFixed(1)}" y="${(y - 4).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#00755c" font-family="JetBrains Mono, monospace">${d.workers}</text>
      <text x="${cx.toFixed(1)}" y="${svgH - 6}" text-anchor="middle" font-size="9.5" fill="#475569" font-family="JetBrains Mono, monospace">${escapeHtml(d.date.slice(5))}</text>
    `;
  }).join('');

  // Break orange polyline on days missing management data (never fake 0)
  const segments = [];
  let curSeg = [];
  days.forEach((d, idx) => {
    if (d.mgmt === null || d.mgmt === undefined) {
      if (curSeg.length) { segments.push(curSeg); curSeg = []; }
    } else {
      const cx = padL + idx * slotW + slotW / 2;
      curSeg.push({ x: cx, y: yPos(d.mgmt), val: d.mgmt });
    }
  });
  if (curSeg.length) segments.push(curSeg);

  const mgmtSvg = segments.map((seg) => {
    const pts = seg.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const dots = seg.map((p) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.8" fill="#f59e0b" stroke="#fff" stroke-width="1.5" />
      <text x="${p.x.toFixed(1)}" y="${(p.y - 6).toFixed(1)}" text-anchor="middle" font-size="9.5" font-weight="800" fill="#b45309" font-family="JetBrains Mono, monospace">${p.val}</text>
    `).join('');
    return `<polyline fill="none" stroke="#f59e0b" stroke-width="2.2" points="${pts}" />${dots}`;
  }).join('');

  return `
    <div style="width:100%;overflow-x:auto;">
      <svg id="home-14d-labor-svg" viewBox="0 0 ${svgW} ${svgH}" style="width:100%;min-width:480px;max-height:145px;height:auto;display:block;">
        ${gridSvg}
        ${barsSvg}
        ${mgmtSvg}
      </svg>
    </div>
  `;
}

export function renderHome(container, state) {
  const tplMeta = getTemplateMeta(state.settings.activeTemplate);
  const totalBoard = state.boardRows.length || 1;
  const greenCount = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'green').length;
  const redCount = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'red').length;
  const photoCount = state.boardRows.filter((r) => r['照片連結']).length + state.basementRows.filter((b) => b['照片連結']).length;
  const mepProgress = Math.round((state.boardRows.filter((r) => /已完工|待查驗|油漆/.test(r['目前現況'] || '')).length / totalBoard) * 100);
  const activeTodos = state.todos.filter((t) => t.status !== '已結案').length;
  const todoOwnersCount = new Set((state.todos || []).map((t) => t.owner).filter(Boolean)).size;
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  const openBlockers = (state.blockers || []).filter((b) => !isBlockerClosed(b)).length;
  const calCount = (state.calendarEvents || []).length;
  const subCount = (state.submittals || []).length;
  const qaCount = (state.qaItems || []).length;
  const laborDays = new Set((state.vendorLaborLogs || []).map((l) => l.date).filter(Boolean)).size;
  const totalLaborMenDays = (state.vendorLaborLogs || []).reduce((acc, l) => acc + Number(l.actual || 0), 0);
  const weeklyCount = (state.docsCatalog || []).filter((d) => d.category === '工程週報').length;
  const specCount = (state.equipSpecs || []).filter((s) => templateIncludes(state.settings.activeTemplate, s.template)).length;
  const floorKbCount = (state.floorEquipment || []).length;

  const billingSummary = computeBillingSummary(state.billing);
  const deliveryStats = computeSystemDeliveryStats(state.floorEquipment || [], state.deliveryLogs || {});
  const boardPctSum = (state.boardRows || []).reduce((acc, r) => {
    const opts = getAreaStatusOptions(r['區域'] || '');
    const idx = getBoardStepIndex(r['目前現況'], r['區域'] || '');
    if (idx < 0 || !opts.length) return acc;
    return acc + (((idx + 1) / opts.length) * 100);
  }, 0);
  const constructionPct = state.boardRows.length ? Number((boardPctSum / state.boardRows.length).toFixed(1)) : 0;
  const inspectedBoardCount = (state.boardRows || []).filter((r) => /查驗完成|已完工|移交匯僑|天花板/.test(r['目前現況'] || '')).length;
  const pipeVals = Object.values(state.pipePressureGrid || {});
  const pipeDoneCount = pipeVals.filter((v) => v === '試壓完成' || (v && v.status === '試壓完成')).length;
  const selfChecksDoneCount = (state.selfChecks || []).length;
  const trend14Days = get14DayLaborChartData(state);
  const latestTrend = trend14Days[trend14Days.length - 1] || null;
  const avg14Days = trend14Days.length
    ? Math.round(trend14Days.reduce((acc, d) => acc + Number(d.workers || 0), 0) / trend14Days.length)
    : 0;
  const latestRatioStr = (latestTrend && latestTrend.mgmt > 0) ? (latestTrend.workers / latestTrend.mgmt).toFixed(2) : '—';

  const tools = [
    {
      href: '#/billing',
      icon: '💰',
      bg: '#fef3c7',
      title: '工程計價與三個月請款比例',
      desc: '無金額純百分比估驗矩陣：灰/橘計價模擬、未來三個月目標色標與已查驗／未查驗／業主不同意差異追蹤。',
      meta: `${billingSummary.periodLabel} • 已請 ${billingSummary.prevPct.toFixed(2)}%`
    },
    {
      href: '#/assistant',
      icon: '🤖',
      bg: '#d1fae5',
      title: 'YKE 專案全能助理',
      desc: '支援「10樓／BF」精準分類篩選（圖面、週報、待辦、阻礙、會議、送審、品管、月曆、設備），直覺一秒查。',
      meta: '分類精準篩選 • 直連 Drive 圖面與規範'
    },
    {
      href: '#/board',
      icon: '📊',
      bg: '#e0f2fe',
      title: '工地現況看板 (27F–B5F)',
      desc: '手機預設直達現場照片牆，無痛保留既有 171 張照片與紅黃綠燈大表，即時回報現場進度。',
      meta: `${state.boardRows.length}+22 區 • 📷 ${photoCount} 張實況照片`
    },
    {
      href: '#/tracker',
      icon: '📌',
      bg: '#fef3c7',
      title: '會議記錄 & 全員待辦追蹤',
      desc: '近 2 日信箱報告全量匯入：分會議檢視全部追蹤主題（含工程週報），提供主辦／系統統計總表與手機結案。',
      meta: `${state.meetings.length} 場會議 • ${state.todos.length} 筆待辦 (${todoOwnersCount} 位主辦)`
    },
    {
      href: '#/calendar',
      icon: '📅',
      bg: '#dbeafe',
      title: '進料・設備與施工月曆',
      desc: '參考工程週報進料計畫，登記現場預定進料／設備吊裝時程，自動偵測同日同區排程衝突並預警。',
      meta: `${calCount} 筆進料與查驗時程 • 衝突預警`
    },
    {
      href: '#/qa',
      icon: '🛡️',
      bg: '#fef9c3',
      title: '品管管制中心 (NCR / 缺失 / 查驗)',
      desc: '集中管制業主／監造 NCR、開出缺失、待查驗 WIR 與自主檢查表，進度狀態一頁總覽。',
      meta: `${qaCount} 筆品管管制 • ${openNcr} 件待改善缺失`
    },
    {
      href: '#/submittals',
      icon: '📑',
      bg: '#e0e7ff',
      title: '送審追蹤與歷程紀錄',
      desc: '列出 Procore / SR 送審案件完整送審歷程、意見往返與核定狀態，雲端送審書直連。',
      meta: `${subCount} 件送審追蹤 • 含歷程時間軸`
    },
    {
      href: '#/blockers',
      icon: '🚨',
      bg: '#fee2e2',
      title: '阻礙與時程預警總表',
      desc: '依 Mail 日報彙整 W1–W3 提醒、14 日卡關與逾時叫料，支援勾選、更新處置進度與一鍵／批次銷案。',
      meta: `${openBlockers} 項待處理阻礙 • 支援批次銷案`
    },
    {
      href: '#/diary',
      icon: '👷',
      bg: '#dcfce7',
      title: '施工日報・廠商矩陣＆比值',
      desc: '左廠商 × 上日期出工矩陣與重點廠商趨勢圖、正式出工優先彙入、台北即時天氣與工班÷管理職比值。',
      meta: `已彙整 ${laborDays} 日出工 • 廠商趨勢比較與 Excel`
    },
    {
      href: '#/docs',
      icon: '📁',
      bg: '#ede9fe',
      title: '圖面・規範・工程週報',
      desc: `修正 BF 筏基精準篩選，分類呈現合約圖、CSD/施工圖、規範書與 ${weeklyCount} 份歷次工程週報，一鍵開檔。`,
      meta: `${weeklyCount} 份週報＋全棟圖說 共 ${state.docsCatalog.length} 份`
    },
    {
      href: '#/specs',
      icon: '📚',
      bg: '#ccfbf1',
      title: '分樓層 × 分系統設備知識庫',
      desc: '依 100R2 成本數量表統整 B5F–R3F 全 37 層設備規格、數量與驗收基準，唯讀防誤用。',
      meta: `${tplMeta.name} • ${floorKbCount} 項設備 (${specCount} 規範)`
    },
    {
      href: '#/self-check',
      icon: '✅',
      bg: '#dcfce7',
      title: '定量自主檢查表 (✓/✗/數值)',
      desc: '嚴格對應所選系統項目並可手動移除、限定三段檢查時機，簽名支援「↺ 一鍵復原」與誤開刪除。',
      meta: `進料檢查/施工完成/運轉測試 • 已存 ${state.selfChecks.length} 份`
    },
    {
      href: '#/plans',
      icon: '📐',
      bg: '#e2e8f0',
      title: '實圖平面巡查 & 缺失照片',
      desc: '於實圖手繪標註、支援復原/重做/誤畫刪除、挑選筆跡定位銷案與附加缺失現場照片。',
      meta: `實圖巡查 ${state.planNotes.length} 份 • 疊圖 ${state.overlayProjects.length} 組`
    },
    {
      href: '#/reports',
      icon: '📧',
      bg: '#e6faf5',
      title: '報表產出與一鍵寄送',
      desc: '彙整日報（含分廠商出工）、看板異常、試壓與 NCR，支援本機預設信箱寄出或雲端寄發 PDF。',
      meta: `支援個人預設寄信名單 • Excel / PDF`
    }
  ];

  container.innerHTML = `
    <section class="hero-banner">
      <div>
        <div class="ark-pillars">
          <span>YKE ARK v4.4</span>
          <span>•</span>
          <span>ACTIVE 積極主動</span>
          <span>•</span>
          <span>RESILIENCE 韌性不屈</span>
          <span>•</span>
          <span>KNOWLEDGE 知識系統</span>
        </div>
        <h2 class="hero-title">${PROJECT.brandName} — ${escapeHtml(PROJECT.name)}</h2>
        <p class="hero-sub">
          ${escapeHtml(tplMeta.icon)} 現行工作模板：<strong>${escapeHtml(tplMeta.name)}</strong>（12/15 彙報全面同步）。整合近 14 日工班與管理職趨勢、廠商×日期矩陣比較、無金額工程計價比例與三個月預測、阻礙批次銷案與圖面手繪筆跡追蹤。
        </p>
      </div>
      <div class="hero-cta-row">
        <a href="#/billing" class="btn btn-primary">💰 計價請款 (${billingSummary.prevPct.toFixed(2)}%)</a>
        <a href="#/diary?tab=matrix" class="btn" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(0,184,148,0.45);">📈 廠商出工矩陣</a>
        <a href="#/assistant" class="btn" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.28);">🤖 問助理</a>
      </div>
    </section>

    <section id="home-three-core-kpis" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-bottom:12px;">
      <a href="#/billing" class="card" style="text-decoration:none;color:inherit;border-top:4px solid #d97706;padding:12px 14px;display:block;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:0.84rem;font-weight:800;color:var(--brand-navy);">💰 計價比例</span>
          <span class="pill pill-amber mono">${escapeHtml(billingSummary.periodLabel.split(' ')[1] || '31')}期</span>
        </div>
        <div class="mono" style="font-size:1.65rem;font-weight:900;color:#d97706;margin:4px 0 6px;">${(Number(billingSummary.prevPct || 0) + Number(billingSummary.currentPct || 0)).toFixed(2)}%</div>
        <div style="height:6px;background:#fef3c7;border-radius:99px;overflow:hidden;margin-bottom:6px;">
          <div style="height:100%;width:${Math.min(100, Number(billingSummary.prevPct || 0) + Number(billingSummary.currentPct || 0))}%;background:#d97706;border-radius:99px;"></div>
        </div>
        <div class="muted" style="font-size:0.76rem;">上期 ${Number(billingSummary.prevPct || 0).toFixed(2)}% ＋ 本期 ${Number(billingSummary.currentPct || 0).toFixed(2)}%</div>
      </a>

      <a href="#/specs" class="card" style="text-decoration:none;color:inherit;border-top:4px solid #0284c7;padding:12px 14px;display:block;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:0.84rem;font-weight:800;color:var(--brand-navy);">📦 實際到貨進度</span>
          <span class="pill pill-blue mono">${deliveryStats.deliveredItemCount}/${deliveryStats.totalItemCount} 項</span>
        </div>
        <div class="mono" style="font-size:1.65rem;font-weight:900;color:#0284c7;margin:4px 0 6px;">${deliveryStats.overallPct.toFixed(2)}%</div>
        <div style="height:6px;background:#e0f2fe;border-radius:99px;overflow:hidden;margin-bottom:6px;">
          <div style="height:100%;width:${Math.min(100, deliveryStats.overallPct)}%;background:#0284c7;border-radius:99px;"></div>
        </div>
        <div class="muted" style="font-size:0.76rem;">依 100R2 成本數量累計到貨（已到 ${deliveryStats.deliveredItemCount} 項）</div>
      </a>

      <a href="#/board" class="card" style="text-decoration:none;color:inherit;border-top:4px solid #059669;padding:12px 14px;display:block;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <span style="font-size:0.84rem;font-weight:800;color:var(--brand-navy);">🏗️ 施工查驗進度</span>
          <span class="pill pill-green mono">查驗 ${inspectedBoardCount} 區</span>
        </div>
        <div class="mono" style="font-size:1.65rem;font-weight:900;color:#059669;margin:4px 0 6px;">${constructionPct.toFixed(1)}%</div>
        <div style="height:6px;background:#dcfce7;border-radius:99px;overflow:hidden;margin-bottom:6px;">
          <div style="height:100%;width:${Math.min(100, constructionPct)}%;background:#059669;border-radius:99px;"></div>
        </div>
        <div class="muted" style="font-size:0.76rem;">裝修步驟平均 ｜ 試壓完成 ${pipeDoneCount} 區 ｜ 自檢 ${selfChecksDoneCount} 份</div>
      </a>
    </section>

    <section class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px;margin-bottom:12px;">
      <a href="#/billing" class="kpi-card" style="border-top:3px solid #d97706;text-decoration:none;color:inherit;cursor:pointer;padding:12px 14px;">
        <span class="kpi-label">💰 目前累計請款佔比 (${escapeHtml(billingSummary.periodLabel.split(' ')[1] || '31')}期)</span>
        <span class="kpi-value mono" style="color:#d97706;">${billingSummary.prevPct.toFixed(2)}%</span>
        <span class="kpi-foot">壹機電 ${billingSummary.part1PrevPct.toFixed(2)}% ＋ 貳管理 ${billingSummary.part2PrevPct.toFixed(2)}%${billingSummary.currentPct > 0 ? ` ｜ 模擬 +${billingSummary.currentPct.toFixed(2)}%` : ''}</span>
      </a>
      <div class="kpi-card" style="border-top:3px solid var(--brand-ark);padding:12px 14px;">
        <span class="kpi-label">⚡ 全棟工程現況進度</span>
        <span class="kpi-value" style="color:var(--brand-ark-dark);">${mepProgress}%</span>
        <span class="kpi-foot">🟢 ${greenCount} 區完工 ｜ 🔴 ${redCount} 卡關 ｜ 📷 ${photoCount} 張照</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);padding:12px 14px;">
        <span class="kpi-label">📌 全員待辦 (${state.todos.length}) & 阻礙</span>
        <span class="kpi-value" style="color:var(--status-amber);">${activeTodos} 項</span>
        <span class="kpi-foot">${todoOwnersCount} 位主辦 ｜ 🚨 ${openBlockers} 待銷案阻礙</span>
      </div>
      <a href="#/diary?tab=matrix" class="kpi-card" style="border-top:3px solid #0284c7;text-decoration:none;color:inherit;cursor:pointer;padding:12px 14px;">
        <span class="kpi-label">👷 當天出工 / 工程 / 工安 / 品管 (${latestTrend ? escapeHtml(latestTrend.date.slice(5)) : '—'})</span>
        <span class="kpi-value mono" style="color:#0284c7;font-size:1.35rem;">${latestTrend ? latestTrend.workers : 0} / ${latestTrend?.eng ?? '—'} / ${latestTrend?.hse ?? '—'} / ${latestTrend?.qa ?? '—'}</span>
        <span class="kpi-foot">14天內均 ${avg14Days} 人/日 ｜ 累積 ${totalLaborMenDays.toLocaleString()} 人日 (${laborDays}天)</span>
      </a>
      <div class="kpi-card" style="border-top:3px solid var(--brand-navy);padding:12px 14px;">
        <span class="kpi-label">📁 圖面・週報 & 設備庫</span>
        <span class="kpi-value" style="color:var(--brand-navy);">${state.docsCatalog.length}</span>
        <span class="kpi-foot">${weeklyCount} 份週報＋BF 圖 ｜ ${floorKbCount} 項設備</span>
      </div>
    </section>

    <section class="card" style="margin-bottom:12px;border-top:3px solid #00a884;">
      <div class="card-header" style="padding:10px 14px;flex-wrap:wrap;gap:6px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <h3 class="card-title" style="font-size:0.94rem;">📈 近 14 日出工趨勢（工班 vs 管理職）</h3>
          <span class="mono" style="font-size:0.76rem;color:var(--text-muted);">
            14天內均 <strong>${avg14Days}</strong> 人/日 ｜ 累積 <strong>${totalLaborMenDays.toLocaleString()}</strong> 人日 ｜ ${latestTrend ? `最新 ${escapeHtml(latestTrend.date.slice(5))}：出工 <strong>${latestTrend.workers}</strong> · 工程 <strong>${latestTrend.eng ?? '—'}</strong> · 工安 <strong>${latestTrend.hse ?? '—'}</strong> · 品管 <strong>${latestTrend.qa ?? '—'}</strong> · 比值 <strong>${latestRatioStr}</strong>` : ''}
          </span>
        </div>
        <div class="chips-row" style="font-size:0.74rem;gap:8px;">
          <span style="display:inline-flex;align-items:center;gap:4px;"><span style="width:10px;height:8px;border-radius:2px;background:#00a884;display:inline-block;"></span>工班</span>
          <span style="display:inline-flex;align-items:center;gap:4px;"><span style="width:8px;height:8px;border-radius:99px;background:#f59e0b;display:inline-block;"></span>管理職</span>
          <a href="#/diary?tab=matrix" class="btn btn-sm btn-primary" style="min-height:26px;padding:2px 8px;font-size:0.75rem;">📊 廠商矩陣與趨勢 →</a>
        </div>
      </div>
      <div class="card-body" style="padding:8px 12px;">
        ${render14DayLaborTrendSvg(trend14Days)}
      </div>
    </section>

    ${(() => {
      const cableItems = getMergedCableItems(state.cableProgress);
      const cm = computeCableFloorMatrix(cableItems);
      const fireItems = cableItems.filter((it) => it.sys === '消防');
      const fireStats = computeCableStageStats(fireItems);
      const firePull = fireStats.stages[1] || { count: 0, remaining: 0, pct: 0 };
      const heatBg = (pct) => {
        if (pct === null || pct === undefined) return '#f8fafc';
        if (pct <= 0) return '#ffffff';
        const alpha = (0.14 + (Math.min(100, pct) / 100) * 0.56).toFixed(2);
        return `rgba(16, 185, 129, ${alpha})`;
      };
      return `
        <section class="card" style="margin-bottom:16px;border-top:3px solid #0f766e;" id="home-cable-progress-card">
          <div class="card-header" style="padding:8px 14px;flex-wrap:wrap;gap:8px;">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <h3 class="card-title" style="font-size:0.95rem;">⚡ 電力 Cable List 各樓層施工進度總表</h3>
              <span class="pill pill-green mono" style="font-size:0.75rem;">整體 ${cm.overallPct.toFixed(1)}% · ${cm.totalCircuits} 迴路</span>
            </div>
            <div class="chips-row">
              <span style="font-size:0.73rem;color:var(--text-muted);">點擊任一樓層或用途格，可直達「電力-Cable list」明細</span>
              <button type="button" class="btn btn-sm btn-danger" id="btn-home-go-fire-cable">🚒 只看消防 (${fireStats.total}) →</button>
              <button type="button" class="btn btn-sm btn-primary" id="btn-home-go-cable">⚡ 電力-Cable list →</button>
            </div>
          </div>
          <div id="home-fire-pull-banner" style="padding:10px 14px;background:#fef2f2;border-top:1px solid #fecaca;border-bottom:1px solid #fecaca;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <strong style="font-size:0.86rem;color:#991b1b;">🚒 消防拉線進度：</strong>
              <span class="pill pill-red mono" style="font-size:0.8rem;">${firePull.pct.toFixed(1)}%（已拉線 ${firePull.count} / 尚差 ${firePull.remaining} 迴路）</span>
              <div style="width:120px;height:8px;background:#fee2e2;border:1px solid #fca5a5;border-radius:99px;overflow:hidden;">
                <div style="width:${Math.min(100, firePull.pct).toFixed(1)}%;height:100%;background:#dc2626;"></div>
              </div>
            </div>
            <div class="chips-row" style="font-size:0.72rem;gap:5px;">
              <span class="pill pill-gray mono">未施工 ${fireStats.unstartedPct.toFixed(1)}% (${fireStats.unstarted})</span>
              ${fireStats.stages.map((s) => `<span class="pill ${s.pct >= 80 ? 'pill-green' : 'pill-amber'} mono">${escapeHtml(s.name)} ${s.pct.toFixed(0)}% (差${s.remaining})</span>`).join('')}
            </div>
          </div>
          <div class="table-scroll-wrap" style="max-height:420px;border:none;">
            <table class="data-table" style="font-size:0.75rem;">
              <thead style="position:sticky;top:0;z-index:2;background:#1e293b;color:#fff;">
                <tr>
                  <th style="position:sticky;left:0;z-index:3;background:#0f172a;color:#fff;min-width:60px;">樓層</th>
                  ${cm.systems.map((sys) => `<th style="text-align:center;min-width:68px;background:#1e293b;color:#fff;">${escapeHtml(sys)}</th>`).join('')}
                  <th style="text-align:center;min-width:74px;background:#0f172a;color:#fff;">樓層合計</th>
                </tr>
              </thead>
              <tbody>
                ${cm.rows.map((r) => `
                  <tr>
                    <td class="mono" style="position:sticky;left:0;background:#f1f5f9;font-weight:800;cursor:pointer;" data-home-cable-fl="${escapeHtml(r.floor)}">${escapeHtml(r.floor)}</td>
                    ${cm.systems.map((sys) => {
                      const c = r.cells[sys];
                      if (!c) return `<td style="text-align:center;background:#f8fafc;color:#cbd5e1;">—</td>`;
                      return `<td class="mono" style="text-align:center;background:${heatBg(c.pct)};font-weight:${c.pct > 0 ? '800' : '500'};cursor:pointer;" data-home-cable-cell="${escapeHtml(r.floor)}|${escapeHtml(sys)}" title="${escapeHtml(r.floor)} ${escapeHtml(sys)}：${c.circuits} 迴路">${c.pct.toFixed(1)}%</td>`;
                    }).join('')}
                    <td class="mono" style="text-align:center;background:${heatBg(r.totalPct)};font-weight:800;border-left:2px solid #cbd5e1;">${r.totalPct.toFixed(1)}%</td>
                  </tr>
                `).join('')}
              </tbody>
              <tfoot style="position:sticky;bottom:0;z-index:2;background:#e2e8f0;font-weight:800;">
                <tr>
                  <td style="position:sticky;left:0;background:#cbd5e1;">樓層合計</td>
                  ${cm.systems.map((sys) => `<td class="mono" style="text-align:center;">${(cm.sysTotals[sys]?.pct ?? 0).toFixed(1)}%</td>`).join('')}
                  <td class="mono" style="text-align:center;background:#0f766e;color:#fff;">${cm.overallPct.toFixed(1)}%</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      `;
    })()}

    ${(state.todayHighlights || []).length ? `
      <section class="card" style="margin-bottom:16px;border-left:4px solid var(--brand-ark);">
        <div class="card-header">
          <h3 class="card-title">⚡ 今日現場戰術重點快報 (12/15 彙整)</h3>
          <div class="chips-row">
            <a href="#/blockers" class="btn btn-sm btn-danger">🚨 阻礙提醒 (${openBlockers})</a>
            <a href="#/tracker" class="btn btn-sm btn-primary">📌 查看待辦與會議 →</a>
          </div>
        </div>
        <div class="card-body">
          <ul style="margin:0;padding-left:18px;font-size:0.86rem;display:flex;flex-direction:column;gap:6px;">
            ${state.todayHighlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
          </ul>
        </div>
      </section>
    ` : ''}

    <section class="launcher-grid">
      ${tools.map((t) => `
        <a href="${t.href}" class="tool-card">
          <div class="tool-icon" style="background:${t.bg};">${t.icon}</div>
          <div class="tool-body">
            <div class="tool-head">
              <span class="tool-name">${escapeHtml(t.title)}</span>
              <span style="color:var(--brand-ark-dark);font-weight:800;">›</span>
            </div>
            <div class="tool-desc">${escapeHtml(t.desc)}</div>
            <div class="tool-meta">${escapeHtml(t.meta)}</div>
          </div>
        </a>
      `).join('')}
    </section>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px;">
      <section class="card">
        <div class="card-header">
          <h3 class="card-title">📅 本案每週例行會議節奏</h3>
          <a href="#/tracker" class="btn btn-sm">📌 待辦總表</a>
        </div>
        <div class="agenda-list">
          ${SPEC_REFERENCE.meetings.map((m) => `
            <div class="agenda-row">
              <div class="agenda-row-title">${escapeHtml(m.name)}</div>
              <div class="agenda-row-meta">
                <span class="pill pill-blue mono" style="font-size:0.73rem;">🗓 ${escapeHtml(m.day)} ${escapeHtml(m.time)}</span>
                <span class="pill pill-gray" style="font-size:0.73rem;">主辦：${escapeHtml(m.host)}</span>
              </div>
            </div>
          `).join('')}
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <h3 class="card-title">🛡️ 分級權限與防呆機制</h3>
          <span class="pill pill-dark">${state.settings.isAdminUnlocked ? '🔓 管理者模式' : '👷 現場人員模式'}</span>
        </div>
        <div class="card-body">
          <ul style="margin:0;padding-left:18px;font-size:0.85rem;color:var(--text-secondary);display:flex;flex-direction:column;gap:7px;">
            <li><strong>現場人員免受限作業</strong>：可瀏覽圖面/規範/規格、填寫日誌、自主檢查、阻礙進度銷案、平面圖手繪標註與計價請款模擬。</li>
            <li><strong>核心基準僅管理者可改</strong>：核定時程、工程圖面連結、每月估驗 Excel 上傳同步與 EPC 模板切換均已鎖定保護。</li>
            <li><strong>防亂改歷史快照</strong>：每次變更皆自動保留變更前後紀錄於後台，確保工程資料安全可追溯。</li>
          </ul>
        </div>
      </section>
    </div>
  `;

  document.getElementById('btn-home-go-fire-cable')?.addEventListener('click', () => {
    openBoardCableList({ sys: '消防' });
    navigate('/board');
  });

  document.getElementById('btn-home-go-cable')?.addEventListener('click', () => {
    openBoardCableList({});
    navigate('/board');
  });

  container.querySelectorAll('[data-home-cable-fl]').forEach((el) => {
    el.addEventListener('click', () => {
      openBoardCableList({ dstFl: el.dataset.homeCableFl });
      navigate('/board');
    });
  });

  container.querySelectorAll('[data-home-cable-cell]').forEach((el) => {
    el.addEventListener('click', () => {
      const [fl, sys] = el.dataset.homeCableCell.split('|');
      openBoardCableList({ dstFl: fl, sys });
      navigate('/board');
    });
  });
}
