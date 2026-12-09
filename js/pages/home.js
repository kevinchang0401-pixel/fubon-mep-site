import { PROJECT, getStatusLight } from '../config.js';
import { SPEC_REFERENCE } from '../seed-data.js';
import { escapeHtml } from '../utils.js';

export function renderHome(container, state) {
  const totalBoard = state.boardRows.length || 1;
  const greenCount = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'green').length;
  const redCount = state.boardRows.filter((r) => getStatusLight(r['目前現況']) === 'red').length;
  const mepProgress = Math.round((state.boardRows.filter((r) => /已完工|待查驗|油漆/.test(r['目前現況'] || '')).length / totalBoard) * 100);
  const openNcr = state.defects.filter((d) => d.status !== '已改善').length;
  const okPressure = state.pressureMatrix.filter((p) => p.status === 'OK').length;
  const totalPressure = state.pressureMatrix.length || 1;
  const hasApi = Boolean(state.settings.gasApiUrl);

  const tools = [
    {
      href: '#/board',
      icon: '📊',
      bg: '#dbeafe',
      title: '工地現況看板 (RF–B5F)',
      desc: '全棟 27F–1F 紅黃綠燈大表、地下室與機房移交追蹤、現場拍照與歷史紀錄。',
      meta: `${state.boardRows.length} 樓層區域 • 🔴 ${redCount} 卡關 • 🟢 ${greenCount} 完工`
    },
    {
      href: '#/diary',
      icon: '📝',
      bg: '#dcfce7',
      title: '機電每日施工紀錄',
      desc: '上下午天候、電力/空調/消防/給排水出工人數、施工機具、介面異常與明日排程。',
      meta: `已記錄 ${state.diaries.length} 份日誌 • 支援一鍵寄出日報`
    },
    {
      href: '#/self-check',
      icon: '✅',
      bg: '#ccfbf1',
      title: '機電自主檢查表 (18 份)',
      desc: '內建電氣/匯流排/空調/保溫/風管/撒水/火警/給排水/防火填塞檢查與雙人手寫簽名。',
      meta: `18 份合約規範表單 • 已存 ${state.selfChecks.length} 份紀錄`
    },
    {
      href: '#/inspect',
      icon: '📋',
      bg: '#fef3c7',
      title: '施工查驗 WIR & 試水試壓',
      desc: '7 種機電 WIR 會驗表單，搭配 B5F–27F 全棟水平管與立管試水試壓矩陣看板。',
      meta: `試壓通過 ${okPressure}/${totalPressure} 項 • 查驗單 ${state.inspections.length} 份`
    },
    {
      href: '#/defects',
      icon: '⚠️',
      bg: '#fee2e2',
      title: '缺失改善追蹤 (NCR)',
      desc: '自動彙整自主檢查不合格 (✕) 與業主監造 NCR，支援改善前後照片對比與通知單列印。',
      meta: `待改善 ${openNcr} 件 • 總計 ${state.defects.length} 件缺失`
    },
    {
      href: '#/plans',
      icon: '📐',
      bg: '#e0f2fe',
      title: '平面圖巡查 & 機電疊圖',
      desc: '匯入 PDF 或平面圖標註系統色碼問題點位，並可進行各系統多圖層透明度疊圖比對。',
      meta: `圖面巡查 ${state.planNotes.length} 份 • 疊圖 ${state.overlayProjects.length} 組`
    },
    {
      href: '#/calc',
      icon: '🧮',
      bg: '#f1f5f9',
      title: '機電規範速查與計算器',
      desc: '管路試壓與保溫、電力線徑壓降、風管風速壓損、冰水管徑與消防 22 項竣工測試速查。',
      meta: '整合第15068–15834章規範重點'
    },
    {
      href: '#/reports',
      icon: '📧',
      bg: '#e0e7ff',
      title: '報表產出與一鍵寄送',
      desc: '6 種標準工程報表即時預覽，支援 A4 PDF 列印、Excel、LINE 摘要、.eml 及雲端一鍵寄信。',
      meta: `通訊錄 ${state.recipients.length} 筆 • 已寄送 ${state.mailLogs.length} 筆`
    }
  ];

  container.innerHTML = `
    <section class="hero-banner">
      <div>
        <div style="font-size:0.78rem;font-family:var(--font-mono);color:#93c5fd;margin-bottom:4px;">
          ${PROJECT.code} • 離線優先 PWA × Google Sheets 雲端後台
        </div>
        <h2 class="hero-title">${escapeHtml(PROJECT.name)}</h2>
        <p class="hero-sub">
          手機與電腦極速開啟（免除 Apps Script 讀取等待），完整延續您原有的「台北富邦_工地現況看板」試算表資料，並整合現場紀錄、自主檢查、試壓查驗、NCR 缺失追蹤與報表寄送。
        </p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="#/board" class="btn btn-primary">📊 進入現況看板</a>
        <a href="#/reports" class="btn" style="background:rgba(255,255,255,0.14);color:#fff;border-color:rgba(255,255,255,0.28);">📧 產出／寄送報表</a>
      </div>
    </section>

    <section class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">⚡ 全棟機電進度估算</span>
        <span class="kpi-value" style="color:var(--brand-blue);">${mepProgress}%</span>
        <span class="kpi-foot">共 ${totalBoard} 區（27F–1F）</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">🔴 紅燈／介面卡關</span>
        <span class="kpi-value" style="color:var(--status-red);">${redCount}</span>
        <span class="kpi-foot">🟢 已完工／合格 ${greenCount} 區</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">⚠️ 未結案 NCR 缺失</span>
        <span class="kpi-value" style="color:var(--status-amber);">${openNcr}</span>
        <span class="kpi-foot">試壓 OK：${okPressure}/${totalPressure} 項</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">☁️ 試算表後台狀態</span>
        <span class="kpi-value" style="font-size:1.15rem;color:${hasApi ? 'var(--status-green)' : 'var(--brand-navy)'};">
          ${hasApi ? '已連動同步' : '本機示範中'}
        </span>
        <span class="kpi-foot">${hasApi ? (state.settings.lastSyncAt || '等待同步') : '<a href="#/settings">1 分鐘完成試算表連動 →</a>'}</span>
      </div>
    </section>

    <section class="launcher-grid">
      ${tools.map((t) => `
        <a href="${t.href}" class="tool-card">
          <div class="tool-icon" style="background:${t.bg};">${t.icon}</div>
          <div class="tool-body">
            <div class="tool-head">
              <span class="tool-name">${escapeHtml(t.title)}</span>
              <span style="color:var(--text-muted);font-weight:700;">›</span>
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
          <h3 class="card-title">📅 本案每週例行會議時程提醒</h3>
          <a href="#/settings" class="btn btn-sm">⚙️ 雲端設定</a>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead>
                <tr><th>會議名稱</th><th>時間</th><th>主辦</th></tr>
              </thead>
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
          <h3 class="card-title">📢 版本與架構說明</h3>
          <span class="pill pill-blue">${PROJECT.version}</span>
        </div>
        <div class="card-body">
          <ul style="margin:0;padding-left:18px;font-size:0.86rem;color:var(--text-secondary);display:flex;flex-direction:column;gap:8px;">
            <li><strong>GitHub Pages 極速載入</strong>：靜態網頁直接由 CDN 快取與 Service Worker 載入，地下室離線也能查閱規範與填表，恢復網路自動補傳。</li>
            <li><strong>完全相容原試算表</strong>：保留「現況看板」「地下室看板」「歷史紀錄」「設定」欄位，並自動於需要時新增擴充工作表。</li>
            <li><strong>一鍵產出並寄出報表</strong>：除了匯出 Excel / PDF 與下載 <code>.eml</code> 郵件草稿，連動 Apps Script 後更可直接透過 Google 寄信（附 PDF）給團隊與廠商。</li>
          </ul>
        </div>
      </section>
    </div>
  `;
}
