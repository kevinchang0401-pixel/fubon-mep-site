import { PROJECT, getStatusLight } from '../config.js';
import { getTemplateMeta, templateIncludes } from '../templates.js';
import { SPEC_REFERENCE } from '../seed-data.js';
import { escapeHtml } from '../utils.js';

export function renderHome(container, state) {
  const tplMeta = getTemplateMeta(state.settings.activeTemplate);
  const totalBoard = state.boardRows.length || 1;
  const greenCount = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'green').length;
  const redCount = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'red').length;
  const photoCount = state.boardRows.filter((r) => r['照片連結']).length + state.basementRows.filter((b) => b['照片連結']).length;
  const mepProgress = Math.round((state.boardRows.filter((r) => /已完工|待查驗|油漆/.test(r['目前現況'] || '')).length / totalBoard) * 100);
  const activeTodos = state.todos.filter((t) => t.status !== '已結案').length;
  const todoOwnersCount = new Set((state.todos || []).map((t) => t.owner).filter(Boolean)).size;
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  const blockerCount = (state.blockers || []).length;
  const calCount = (state.calendarEvents || []).length;
  const subCount = (state.submittals || []).length;
  const qaCount = (state.qaItems || []).length;
  const laborDays = new Set((state.vendorLaborLogs || []).map((l) => l.date).filter(Boolean)).size;
  const weeklyCount = (state.docsCatalog || []).filter((d) => d.category === '工程週報').length;
  const specCount = (state.equipSpecs || []).filter((s) => templateIncludes(state.settings.activeTemplate, s.template)).length;
  const floorKbCount = (state.floorEquipment || []).length;

  const tools = [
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
      desc: '依 Mail 日報自動彙整 W1–W3 緊急提醒、BF–RF 14 日卡關阻礙、廠商障礙與 P1–P8 逾期請購追蹤。',
      meta: `${blockerCount} 項阻礙預警 • 自動同步`
    },
    {
      href: '#/diary',
      icon: '👷',
      bg: '#dcfce7',
      title: '施工日報・管理職比值＆天候',
      desc: '優先同步正式「出工人數」信件、自動抓取台北當天天氣，並納入工程/品管/工安人數與每日工班÷管理職比值。',
      meta: `已彙整 ${laborDays} 日出工 • 即時天候與比值分析`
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
      title: '實圖平面巡查 & 機電疊圖',
      desc: '直接選取 Google Drive 現場實際平面施工圖，於圖面手繪標註、框選與釘選缺失座標點位。',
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
          <span>YKE ARK v4.3</span>
          <span>•</span>
          <span>ACTIVE 積極主動</span>
          <span>•</span>
          <span>RESILIENCE 韌性不屈</span>
          <span>•</span>
          <span>KNOWLEDGE 知識系統</span>
        </div>
        <h2 class="hero-title">${PROJECT.brandName} — ${escapeHtml(PROJECT.name)}</h2>
        <p class="hero-sub">
          ${escapeHtml(tplMeta.icon)} 現行工作模板：<strong>${escapeHtml(tplMeta.name)}</strong>（12/15 彙報全面同步）。已連動官方 Google 試算表與近 2 日 Mail 報告，新增月曆衝突預警、品管管制、送審追蹤、條列式阻礙看板、廠商累計出工與實圖繪製。
        </p>
      </div>
      <div class="hero-cta-row">
        <a href="#/assistant" class="btn btn-primary">🤖 問 YKE 助理</a>
        <a href="#/board" class="btn" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(0,184,148,0.45);">📷 現場照片牆</a>
        <a href="#/calendar" class="btn" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(255,255,255,0.28);">📅 進料月曆</a>
      </div>
    </section>

    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--brand-ark);">
        <span class="kpi-label">⚡ 全棟工程現況進度</span>
        <span class="kpi-value" style="color:var(--brand-ark-dark);">${mepProgress}%</span>
        <span class="kpi-foot">🟢 ${greenCount} 區完工 ｜ 📷 ${photoCount} 張實況照片</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
        <span class="kpi-label">📌 全員待辦 (${state.todos.length}) & 阻礙</span>
        <span class="kpi-value" style="color:var(--status-amber);">${activeTodos} 項</span>
        <span class="kpi-foot">${todoOwnersCount} 位主辦 ｜ 🚨 ${blockerCount} 項阻礙 ｜ ${state.meetings.length} 場會議</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #0284c7;">
        <span class="kpi-label">👷 廠商出工 & 進料月曆</span>
        <span class="kpi-value" style="color:#0284c7;">${laborDays} 日</span>
        <span class="kpi-foot">${(state.vendorLaborLogs || []).length} 筆分廠商出工 ｜ 📅 ${calCount} 筆排程</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--brand-navy);">
        <span class="kpi-label">📁 圖面・週報 & 設備知識庫</span>
        <span class="kpi-value" style="color:var(--brand-navy);">${state.docsCatalog.length}</span>
        <span class="kpi-foot">${weeklyCount} 份週報＋BF 圖面 ｜ ${floorKbCount} 項設備</span>
      </div>
    </section>

    ${(state.todayHighlights || []).length ? `
      <section class="card" style="margin-bottom:16px;border-left:4px solid var(--brand-ark);">
        <div class="card-header">
          <h3 class="card-title">⚡ 今日現場戰術重點快報 (12/15 彙整)</h3>
          <div class="chips-row">
            <a href="#/blockers" class="btn btn-sm btn-danger">🚨 阻礙提醒 (${blockerCount})</a>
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
            <li><strong>現場人員免受限作業</strong>：可瀏覽全部圖面/規範/規格、上傳現場照片、填寫出工人數、施工日誌、自主檢查 (✓/✗/數值)、查驗單與更新待辦進度。</li>
            <li><strong>核心基準僅管理者可改</strong>：核定時程、工程圖面連結、設備管材規格標準與 EPC 模板切換（辦公大樓／無塵室／土建）均已鎖定保護。</li>
            <li><strong>防亂改歷史快照</strong>：每次變更皆自動保留變更前後紀錄於後台，確保工程資料安全可追溯。</li>
          </ul>
        </div>
      </section>
    </div>
  `;
}
