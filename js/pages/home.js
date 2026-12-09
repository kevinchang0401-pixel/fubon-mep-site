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
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  const specCount = (state.equipSpecs || []).filter((s) => templateIncludes(state.settings.activeTemplate, s.template)).length;
  const floorKbCount = (state.floorEquipment || []).length;

  const tools = [
    {
      href: '#/assistant',
      icon: '🤖',
      bg: '#d1fae5',
      title: 'YKE 專案全能助理',
      desc: '直接提問查詢樓層現況、主辦待辦、會議結論、各樓層設備數量或雲端施工圖連結。',
      meta: '全案資料秒查 • 直連 Drive 圖面'
    },
    {
      href: '#/board',
      icon: '📊',
      bg: '#e0f2fe',
      title: '工地現況看板 (27F–B5F)',
      desc: '無痛匯入既有 171 張現場照片與紅黃綠燈大表，手機現場更新現況、備註與拍照。',
      meta: `${state.boardRows.length}+22 區 • 📷 ${photoCount} 張實況照片`
    },
    {
      href: '#/tracker',
      icon: '📌',
      bg: '#fef3c7',
      title: '會議記錄 & 主辦待辦事項',
      desc: '自動同步每日信箱 Gemini 報告：分會議列主題、分主辦追蹤，手機直接更新結案。',
      meta: `${state.meetings.length} 場會議 • 待追蹤 ${activeTodos} 項`
    },
    {
      href: '#/docs',
      icon: '📁',
      bg: '#ede9fe',
      title: '合約圖・施工圖・規範・送審',
      desc: '依 B5F–RF 樓層與電力/空調/消防/給排水/弱電分類，一鍵開啟 Google Drive 檔案。',
      meta: `共 ${state.docsCatalog.length} 份圖面與規範連結`
    },
    {
      href: '#/specs',
      icon: '📚',
      bg: '#ccfbf1',
      title: '分樓層 × 分系統設備知識庫',
      desc: '依 100R2 成本數量表統整 B5F–R3F 全 37 層設備規格、數量與驗收基準，唯讀防誤用。',
      meta: `${tplMeta.name} • ${floorKbCount} 項分層設備清冊`
    },
    {
      href: '#/self-check',
      icon: '✅',
      bg: '#dcfce7',
      title: '定量自主檢查表 (✓/✗/數值)',
      desc: '支援打 ✓、打 ✗ 與數值容許範圍自動判讀、雙人簽名與 ✗ 自動轉立 NCR 缺失。',
      meta: `含辦公/無塵室/土建模板 • 已存 ${state.selfChecks.length} 份`
    },
    {
      href: '#/inspect',
      icon: '📋',
      bg: '#fef9c3',
      title: 'WIR 施工查驗 & 全棟試壓矩陣',
      desc: '7 種 WIR 查驗表單與 B5F–27F 水平/立管試水試壓矩陣，實測進度一目了然。',
      meta: `查驗單 ${state.inspections.length} 份 • 全棟試壓追蹤`
    },
    {
      href: '#/defects',
      icon: '⚠️',
      bg: '#fee2e2',
      title: '缺失改善追蹤 NCR',
      desc: '追蹤業主/監造 NCR 與自主檢查 ✗ 轉立缺失，比較改善前後照片並產出通知單。',
      meta: `待改善 ${openNcr} 件 • 總計 ${state.defects.length} 件`
    },
    {
      href: '#/plans',
      icon: '📐',
      bg: '#e2e8f0',
      title: '平面圖巡查 & 機電疊圖比對',
      desc: 'PDF/圖面釘選系統標註點位，並可進行電力、空調、消防多圖層透明度疊圖衝突檢核。',
      meta: `圖面巡查 ${state.planNotes.length} 份 • 疊圖 ${state.overlayProjects.length} 組`
    },
    {
      href: '#/reports',
      icon: '📧',
      bg: '#e6faf5',
      title: '報表產出與雲端一鍵寄送',
      desc: '6 種標準報表即時預覽，匯出 A4 PDF、Excel、LINE 摘要、.eml 或一鍵寄送給專案團隊。',
      meta: `通訊錄 ${state.recipients.length} 位主辦 • 雲端寄信`
    }
  ];

  container.innerHTML = `
    <section class="hero-banner">
      <div>
        <div class="ark-pillars">
          <span>YKE ARK</span>
          <span>•</span>
          <span>ACTIVE 積極主動</span>
          <span>•</span>
          <span>RESILIENCE 韌性不屈</span>
          <span>•</span>
          <span>KNOWLEDGE 知識系統</span>
        </div>
        <h2 class="hero-title">${PROJECT.brandName} — ${escapeHtml(PROJECT.name)}</h2>
        <p class="hero-sub">
          ${escapeHtml(tplMeta.icon)} 現行工作模板：<strong>${escapeHtml(tplMeta.name)}</strong>（${escapeHtml(tplMeta.tagline)}）。已固定連動原官方試算表引擎（無痛保留 171 張照片與每日信箱同步），並彙整 B5F–R3F 全 37 層設備規格知識庫與嚴格唯讀權限防護。
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="#/assistant" class="btn btn-primary">🤖 問 YKE 助理</a>
        <a href="#/specs" class="btn" style="background:rgba(255,255,255,0.12);color:#fff;border-color:rgba(0,184,148,0.45);">📚 樓層設備知識庫</a>
      </div>
    </section>

    <section class="kpi-grid">
      <div class="kpi-card" style="border-top:3px solid var(--brand-ark);">
        <span class="kpi-label">⚡ 全棟工程現況進度</span>
        <span class="kpi-value" style="color:var(--brand-ark-dark);">${mepProgress}%</span>
        <span class="kpi-foot">🟢 ${greenCount} 區完工 ｜ 🔴 ${redCount} 區卡關</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid #0284c7;">
        <span class="kpi-label">📷 無痛匯入現場照片</span>
        <span class="kpi-value" style="color:#0284c7;">${photoCount} 張</span>
        <span class="kpi-foot">地上層 + 地下室/機房現況直連</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
        <span class="kpi-label">📌 會議與待辦追蹤</span>
        <span class="kpi-value" style="color:var(--status-amber);">${activeTodos} 項</span>
        <span class="kpi-foot">${state.meetings.length} 場會議 ｜ 每日自動同步更新</span>
      </div>
      <div class="kpi-card" style="border-top:3px solid var(--brand-navy);">
        <span class="kpi-label">📚 樓層設備與圖面庫</span>
        <span class="kpi-value" style="color:var(--brand-navy);">${floorKbCount}</span>
        <span class="kpi-foot">37層規格數量 ｜ ${state.docsCatalog.length} 份雲端圖說</span>
      </div>
    </section>

    ${(state.todayHighlights || []).length ? `
      <section class="card" style="margin-bottom:16px;border-left:4px solid var(--brand-ark);">
        <div class="card-header">
          <h3 class="card-title">⚡ 今日現場戰術重點快報 (12/09 彙整)</h3>
          <a href="#/tracker" class="btn btn-sm btn-primary">查看待辦與會議詳情 →</a>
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
        <div class="card-body" style="padding:0;">
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead><tr><th>會議名稱</th><th>時間</th><th>主辦</th></tr></thead>
              <tbody>
                ${SPEC_REFERENCE.meetings.map((m) => `
                  <tr>
                    <td><strong>${escapeHtml(m.name)}</strong></td>
                    <td class="mono">${escapeHtml(m.day)} ${escapeHtml(m.time)}</td>
                    <td>${escapeHtml(m.host)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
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
