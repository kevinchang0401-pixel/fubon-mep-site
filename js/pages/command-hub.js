import { PROJECT, getStatusLight } from '../config.js';
import { getState, saveState } from '../storage.js';
import { computeBillingSummary } from '../billing-engine.js';
import { isBlockerClosed } from './blockers.js';
import { escapeHtml, toast, openModal, closeModal } from '../utils.js';
import { openUnlockModal } from '../app.js';

const DEFAULT_CONNECTORS = {
  workerBaseUrl: 'https://line-bot.kevinchang0401.workers.dev',
  workerCalPath: '/cal',
  workerPoPath: '/procurement',
  gasBridgeUrl: 'https://script.google.com/macros/s/AKfycby62pW4Jy7mhIDyeN38_DeX3W0Kln3zEgmiLXK7AsP6ZIAIOTUe0603G3ax3_X0pO_N/exec',
  nasRootUrl: '',
  procoreUrl: '',
  cctvStreamUrl: '',
  iotApiUrl: '',
  multiProjectCode: 'Y2225701'
};

const ui = {
  activeTab: 'overview', // overview | line | ai-photo | iot-cctv | multi-proj
  selectedProject: 'Y2225701'
};

function getConnectors(state) {
  return {
    ...DEFAULT_CONNECTORS,
    ...(state?.settings?.commandHubConnectors || {})
  };
}

function openConnectorConfigModal(container, state) {
  if (!state?.settings?.isAdminUnlocked) {
    openUnlockModal();
    return;
  }
  const c = getConnectors(state);
  openModal({
    title: '🔗 戰情中心外部系統連結設定（預備框架・不影響現有上線功能）',
    maxWidth: '620px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:10px;font-size:0.84rem;">
        <div style="padding:8px 10px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;">
          此處僅儲存連結端點設定（不會自動推播或變更現有試算表同步流程），可先建立框架、日後隨時啟用。請勿在此填入機密 API 金鑰。
        </div>
        <div class="field">
          <label>LINE Bot Cloudflare Worker 主網址 (v50.11-Pro)</label>
          <input id="hub-worker-url" class="input mono" value="${escapeHtml(c.workerBaseUrl)}" placeholder="https://line-bot.kevinchang0401.workers.dev" />
        </div>
        <div class="field">
          <label>Google Apps Script v15.3 橋接端點 (/exec)</label>
          <input id="hub-gas-bridge" class="input mono" value="${escapeHtml(c.gasBridgeUrl)}" placeholder="https://script.google.com/macros/s/.../exec" />
        </div>
        <div class="field">
          <label>NAS 檔案儲存 / 照片歸檔網址 (選填)</label>
          <input id="hub-nas-url" class="input mono" value="${escapeHtml(c.nasRootUrl)}" placeholder="https://nas.example.com/..." />
        </div>
        <div class="field">
          <label>Autodesk / Procore RFI 專案網址 (選填)</label>
          <input id="hub-procore-url" class="input mono" value="${escapeHtml(c.procoreUrl)}" placeholder="https://app.procore.com/..." />
        </div>
        <div class="field">
          <label>工地 CCTV 即時影像串流網址 (HLS / WebView，選填)</label>
          <input id="hub-cctv-url" class="input mono" value="${escapeHtml(c.cctvStreamUrl)}" placeholder="https://..." />
        </div>
        <div class="field">
          <label>IoT 感測設備整合 API / 儀表板網址 (選填)</label>
          <input id="hub-iot-url" class="input mono" value="${escapeHtml(c.iotApiUrl)}" placeholder="https://..." />
        </div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="btn-hub-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="btn-hub-save">💾 儲存框架連結</button>
    `,
    onMount: () => {
      document.getElementById('btn-hub-cancel')?.addEventListener('click', closeModal);
      document.getElementById('btn-hub-save')?.addEventListener('click', () => {
        const nextConn = {
          ...c,
          workerBaseUrl: document.getElementById('hub-worker-url').value.trim() || DEFAULT_CONNECTORS.workerBaseUrl,
          gasBridgeUrl: document.getElementById('hub-gas-bridge').value.trim(),
          nasRootUrl: document.getElementById('hub-nas-url').value.trim(),
          procoreUrl: document.getElementById('hub-procore-url').value.trim(),
          cctvStreamUrl: document.getElementById('hub-cctv-url').value.trim(),
          iotApiUrl: document.getElementById('hub-iot-url').value.trim()
        };
        saveState((prev) => ({
          ...prev,
          settings: { ...prev.settings, commandHubConnectors: nextConn }
        }), 'hub-connectors');
        closeModal();
        toast('已儲存戰情中心外部系統連結框架', 'success');
        renderCommandHub(container, getState());
      });
    }
  });
}

function renderPipelineBar(c) {
  const workerBase = (c.workerBaseUrl || '').replace(/\/+$/, '');
  const steps = [
    { icon: '💬', title: 'LINE 各群組機器人', sub: '蒐集對話／出工／叫料／排程', badge: '🟢 運行中', href: workerBase ? `${workerBase}${c.workerCalPath}` : '' },
    { icon: '☁️', title: 'Cloudflare Worker', sub: 'v50.11-Pro 解析並寫入試算表', badge: '🟢 已串接', href: workerBase ? `${workerBase}${c.workerPoPath}` : '' },
    { icon: '🤖', title: 'Gemini 彙整 → Gmail 草稿', sub: '自動彙整試算表資料存成草稿', badge: '🟢 運行中', href: '' },
    { icon: '⚡', title: 'Apps Script v15.3 偵測寄信', sub: '定期偵測草稿寄至 kevinchang@yankey.com.tw', badge: '🟢 已登記', href: c.gasBridgeUrl || '' },
    { icon: '🏛️', title: 'YKE 戰情網站雙向同步', sub: '進度・計價・待辦・照片牆即時匯集', badge: '🟢 已上線', href: '#/' }
  ];
  return `
    <section class="card" style="border-top:3px solid var(--brand-ark);">
      <div class="card-header" style="padding:10px 14px;">
        <h4 class="card-title" style="font-size:0.92rem;">🔄 現有全自動工程資訊流（LINE → Cloudflare → 試算表 → Gemini／Gmail 草稿 → Apps Script → 戰情中心）</h4>
      </div>
      <div class="card-body" style="padding:10px 14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:8px;">
        ${steps.map((s, idx) => `
          <div style="border:1px solid var(--border);border-radius:10px;padding:9px 10px;background:#f8fafc;display:flex;flex-direction:column;justify-content:space-between;gap:6px;">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:3px;">
                <span style="font-weight:800;font-size:0.82rem;color:var(--brand-navy);">${idx + 1}. ${s.icon} ${escapeHtml(s.title)}</span>
              </div>
              <div style="font-size:0.74rem;color:var(--text-secondary);line-height:1.4;">${escapeHtml(s.sub)}</div>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
              <span class="pill pill-green" style="font-size:0.68rem;">${s.badge}</span>
              ${s.href ? `<a href="${escapeHtml(s.href)}" ${s.href.startsWith('#') ? '' : 'target="_blank" rel="noopener"'} class="btn btn-sm" style="min-height:22px;padding:1px 6px;font-size:0.7rem;">開啟 ↗</a>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    </section>
  `;
}

export function renderCommandHub(container, state) {
  const c = getConnectors(state);
  const isAdmin = Boolean(state?.settings?.isAdminUnlocked);
  const workerBase = (c.workerBaseUrl || '').replace(/\/+$/, '');

  // Live metrics from existing site modules
  const boardRows = state.boardRows || [];
  const basementRows = state.basementRows || [];
  const greenCount = boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'green').length;
  const redCount = boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'red').length;
  const photoCount = [...boardRows, ...basementRows].filter((r) => Boolean(r['照片連結'])).length;
  const activeTodos = (state.todos || []).filter((t) => t.status !== '已結案').length;
  const openBlockers = (state.blockers || []).filter((b) => !isBlockerClosed(b)).length;
  const pendingSubmittals = (state.submittals || []).filter((s) => s.statusCategory !== '已完成').length;
  const diaryCount = (state.diaries || []).length;
  const billingPct = state.billing ? computeBillingSummary(state.billing).prevPct : 0;
  const groupUpdates = state.groupUpdates || [];
  const todayHighlights = state.todayHighlights || [];

  const modules = [
    {
      id: 'line-bot',
      icon: '💬',
      color: '#10b981',
      bg: '#ecfdf5',
      title: 'LINE 訊息管理模組',
      status: '🟢 已有實作（Worker v50.11-Pro + 本站同步）',
      liveBadge: `群組動態 ${groupUpdates.length} 則 · 重點 ${todayHighlights.length} 項`,
      items: [
        '文字 / 圖片 / 檔案收集（各群組機器人）',
        'AI 關鍵詞分類 & 今日重點整理（Gemini → Gmail 草稿）',
        '狀態追蹤、叫料單 (P編號) 與出工比對',
        '訊息轉發 / 連線告警 / 精要標籤 / 附件雲端管理'
      ],
      links: [
        workerBase ? { label: '📅 Worker 月曆 ↗', href: `${workerBase}${c.workerCalPath}`, external: true } : null,
        workerBase ? { label: '📦 Worker 叫料看板 ↗', href: `${workerBase}${c.workerPoPath}`, external: true } : null,
        { label: '📌 會議與待辦', href: '#/tracker', external: false }
      ].filter(Boolean)
    },
    {
      id: 'ai-photo',
      icon: '📸',
      color: '#f59e0b',
      bg: '#fffbeb',
      title: 'AI 照片分析模組',
      status: '🟡 已匯集照片牆・AI 辨識為預備框架',
      liveBadge: `已收錄 ${photoCount} 張實況照片`,
      items: [
        '照片來源管理（LINE / NAS / WEB 三源整合）',
        'AI 分析關鍵字：安全帽 / 反光背心 / 職安宣導 / 吊掛重物 / 安全錐 / 混凝土澆置',
        '分析標題設定、工程分類與排程器',
        '失敗重試機制 & 人工複檢分析（框架預留）'
      ],
      links: [
        { label: '📊 前往照片牆看板', href: '#/board', external: false },
        { label: '🔬 查看 AI 分析框架', tabJump: 'ai-photo' },
        c.nasRootUrl ? { label: '🗄️ NAS 相簿 ↗', href: c.nasRootUrl, external: true } : null
      ].filter(Boolean)
    },
    {
      id: 'daily-log',
      icon: '📝',
      color: '#ea580c',
      bg: '#fff7ed',
      title: '線上施工日誌模組',
      status: '🟢 已上線（含出工矩陣與 PDF/Excel）',
      liveBadge: `已登錄 ${diaryCount} 份日報 · 阻礙 ${openBlockers} 項`,
      items: [
        '高畫質 PDF 擷取（含 6 張照片橫式報表）',
        '每日施工資訊、廠商出工矩陣與管理職比值',
        '異常事件記錄、停工檢與阻礙管理',
        '版本控制與自動排程寄信（Apps Script v15.3）'
      ],
      links: [
        { label: '👷 每日施工與出工', href: '#/diary', external: false },
        { label: '🚨 阻礙預警', href: '#/blockers', external: false },
        { label: '📧 報表寄送', href: '#/reports', external: false }
      ]
    },
    {
      id: 'rfi-submittal',
      icon: '📑',
      color: '#7c3aed',
      bg: '#f5f3ff',
      title: 'RFI / Submittal 模組',
      status: c.procoreUrl ? '🟢 已綁定 Procore 連結' : '🟡 送審追蹤已上線・Procore API 待串接',
      liveBadge: `送審 ${(state.submittals || []).length} 件（待回覆 ${pendingSubmittals}）`,
      items: [
        '期程匯入（Autodesk / Procore 外部介接框架）',
        '提報作業、列表管理（待回覆 / 已回覆）',
        '期限與逾期天數管理、附件雲端連結',
        '歷史審查紀錄查詢與時間軸'
      ],
      links: [
        { label: '📑 送審追蹤與歷程', href: '#/submittals', external: false },
        { label: '📁 圖面規範週報', href: '#/docs', external: false },
        c.procoreUrl ? { label: '🔗 Procore / Autodesk ↗', href: c.procoreUrl, external: true } : null
      ].filter(Boolean)
    },
    {
      id: 'iot-cctv',
      icon: '📹',
      color: '#dc2626',
      bg: '#fef2f2',
      title: 'IoT / CCTV 模組',
      status: (c.cctvStreamUrl || c.iotApiUrl) ? '🟢 已綁定串流端點' : '⚪ 預留擴充框架（尚未接設備）',
      liveBadge: '預備 4 組攝影機 ＋ 3 組感測槽位',
      items: [
        'CCTV 設備管理與即時影像串流（RTSP / HLS）',
        'IoT 感測資料整合（溫濕度、PM2.5、用電需量）',
        '異常警示與單一專案視角畫面',
        '影像歷史回放（NAS 錄影連結預留）'
      ],
      links: [
        { label: '📹 檢視影像／IoT 框架', tabJump: 'iot-cctv' },
        c.cctvStreamUrl ? { label: '▶ 開啟即時串流 ↗', href: c.cctvStreamUrl, external: true } : null
      ].filter(Boolean)
    },
    {
      id: 'multi-project',
      icon: '🏛️',
      color: '#0284c7',
      bg: '#f0f9ff',
      title: '多專案主管管理模組',
      status: '🟡 權限控管已上線・跨專案為預備框架',
      liveBadge: `當前專案 ${PROJECT.code} · 請款 ${billingPct.toFixed(1)}%`,
      items: [
        '公司 / 區域 / 專案管理（跨案監控視角框架）',
        '人員管理、角色與權限管理（主系統設置已上線）',
        'RFI 類別管理、專案編碼設定、專案用語管理',
        '總公司管理者 / 專案經理 / 現場 / 協力廠商 / 外部顧問分級'
      ],
      links: [
        { label: '⚙️ 角色與權限設置', href: '#/settings', external: false },
        { label: '🏢 跨專案框架', tabJump: 'multi-proj' }
      ]
    }
  ];

  const tabBodyHtml = (() => {
    if (ui.activeTab === 'line') {
      return `
        <section class="card">
          <div class="card-header">
            <h3 class="card-title">💬 LINE 群組機器人蒐集動態（已串接 Cloudflare Worker v50.11-Pro）</h3>
            <div class="chips-row">
              ${workerBase ? `<a href="${escapeHtml(workerBase + c.workerCalPath)}" target="_blank" rel="noopener" class="btn btn-sm btn-primary">📅 Worker 月曆 ↗</a>` : ''}
              ${workerBase ? `<a href="${escapeHtml(workerBase + c.workerPoPath)}" target="_blank" rel="noopener" class="btn btn-sm">📦 叫料看板 ↗</a>` : ''}
            </div>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;">
              ${groupUpdates.length ? groupUpdates.slice(0, 6).map((g) => `
                <div style="border:1px solid var(--border);border-radius:8px;padding:10px 12px;background:#fff;">
                  <div style="font-weight:800;font-size:0.86rem;color:var(--brand-navy);margin-bottom:4px;">💬 ${escapeHtml(g.group || g['群組'] || '工程群組')}</div>
                  <div style="font-size:0.8rem;color:var(--text-secondary);line-height:1.5;">${escapeHtml(g.summary || g['重點摘要'] || g['內容'] || '已同步群組對話紀錄')}</div>
                </div>
              `).join('') : '<div style="color:var(--text-muted);font-size:0.84rem;">目前尚無群組摘要資料，待 Worker / Gmail 彙整同步後自動顯示。</div>'}
            </div>
          </div>
        </section>
      `;
    }

    if (ui.activeTab === 'ai-photo') {
      const safetyTags = ['安全帽', '反光背心', '職安宣導', '工地討論', '吊掛重物', '安全錐', '臨時堆放', '混凝土攪拌車', '混凝土澆置', '安全帽佩戴'];
      return `
        <section class="card">
          <div class="card-header">
            <h3 class="card-title">📸 AI 照片分析模組框架（LINE / NAS / WEB 三源整合）</h3>
            <a href="#/board" class="btn btn-sm btn-primary">📊 查看現有 ${photoCount} 張實況照片</a>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
            <div style="padding:10px 12px;border-radius:8px;background:#fffbeb;border:1px solid #fde68a;font-size:0.82rem;color:#92400e;">
              <strong>框架說明（預備中・未上線）：</strong>日後若接入 Vision AI 模型或 NAS 相簿排程器，系統將自動針對現場照片標註下列安全與施工關鍵字，並提供「失敗重試」與「人工複檢」清單。
            </div>
            <div>
              <div style="font-size:0.8rem;font-weight:700;margin-bottom:6px;">🏷️ 預設 AI 辨識關鍵字標籤庫（依架構圖建立）：</div>
              <div class="chips-row">
                ${safetyTags.map((t) => `<span class="pill pill-blue">${escapeHtml(t)}</span>`).join('')}
              </div>
            </div>
            <div class="table-scroll-wrap">
              <table class="data-table">
                <thead><tr><th>來源管道</th><th>同步狀態</th><th>排程頻率</th><th>分析狀態</th></tr></thead>
                <tbody>
                  <tr><td>LINE 群組照片</td><td><span class="pill pill-green">🟢 已透過試算表彙入</span></td><td>即時 / 每日彙整</td><td>人工標註＋照片牆 (${photoCount} 張)</td></tr>
                  <tr><td>WEB 手機現場拍照</td><td><span class="pill pill-green">🟢 已上線</span></td><td>即時上傳 Google Drive</td><td>已綁定樓層分區</td></tr>
                  <tr><td>NAS 檔案儲存同步</td><td><span class="pill ${c.nasRootUrl ? 'pill-green' : 'pill-gray'}">${c.nasRootUrl ? '🟢 已設網址' : '⚪ 預留槽位'}</span></td><td>待設定排程器</td><td>待啟用 AI 批次辨識</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>
      `;
    }

    if (ui.activeTab === 'iot-cctv') {
      const cams = [
        { id: 'CAM-01', name: '工地大門出入口／車輛管制', zone: '1F 外部', status: '⚪ 預留槽位' },
        { id: 'CAM-02', name: '塔吊高空／吊裝作業區', zone: '屋頂 / 高空', status: '⚪ 預留槽位' },
        { id: 'CAM-03', name: 'B1F 冰水主機房／電氣室', zone: 'B1F 機房', status: '⚪ 預留槽位' },
        { id: 'CAM-04', name: '標準層管道間施工巡檢', zone: '10F–20F', status: '⚪ 預留槽位' }
      ];
      return `
        <section class="card">
          <div class="card-header">
            <h3 class="card-title">📹 IoT 感測 / CCTV 即時影像監控框架（未上線預備）</h3>
            <button type="button" class="btn btn-sm" id="btn-hub-config-inline">🔗 綁定串流／IoT 端點</button>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
              ${cams.map((cam) => `
                <div style="border:1px solid var(--border);border-radius:10px;overflow:hidden;background:#0b151e;color:#e2e8f0;">
                  <div style="height:110px;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,#0f172a,#1e293b);gap:4px;">
                    <span style="font-size:1.4rem;">📹</span>
                    <span class="mono" style="font-size:0.72rem;color:#94a3b8;">${cam.id} · ${c.cctvStreamUrl ? '串流就緒' : '尚未接入影像串流'}</span>
                  </div>
                  <div style="padding:8px 10px;background:#fff;color:var(--text-primary);display:flex;justify-content:space-between;align-items:center;gap:6px;">
                    <div>
                      <div style="font-weight:700;font-size:0.8rem;">${escapeHtml(cam.name)}</div>
                      <div style="font-size:0.72rem;color:var(--text-muted);">${escapeHtml(cam.zone)}</div>
                    </div>
                    <span class="pill pill-gray" style="font-size:0.68rem;">${cam.status}</span>
                  </div>
                </div>
              `).join('')}
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;">
              <div class="kpi-card" style="padding:10px 12px;"><span class="kpi-label">🌡️ 工地溫濕度感測</span><span class="kpi-value mono" style="font-size:1.1rem;color:var(--text-muted);">— °C / — %</span><span class="kpi-foot">IoT 預留槽位</span></div>
              <div class="kpi-card" style="padding:10px 12px;"><span class="kpi-label">🌫️ 揚塵 PM2.5</span><span class="kpi-value mono" style="font-size:1.1rem;color:var(--text-muted);">— μg/m³</span><span class="kpi-foot">IoT 預留槽位</span></div>
              <div class="kpi-card" style="padding:10px 12px;"><span class="kpi-label">⚡ 臨時用電需量</span><span class="kpi-value mono" style="font-size:1.1rem;color:var(--text-muted);">— kW</span><span class="kpi-foot">IoT 預留槽位</span></div>
            </div>
          </div>
        </section>
      `;
    }

    if (ui.activeTab === 'multi-proj') {
      const projects = [
        { code: 'Y2225701', name: '台北富邦產險總部大樓危老新建工程', role: '主專案（運行中）', progress: `${Math.round((greenCount / Math.max(boardRows.length, 1)) * 100)}%`, billing: `${billingPct.toFixed(2)}%`, active: true },
        { code: 'Y23-DEMO', name: '總公司跨專案預留槽位 B（待擴充）', role: '預備專案框架', progress: '—', billing: '—', active: false },
        { code: 'Y24-DEMO', name: '總公司跨專案預留槽位 C（待擴充）', role: '預備專案框架', progress: '—', billing: '—', active: false }
      ];
      return `
        <section class="card">
          <div class="card-header">
            <h3 class="card-title">🏢 多專案主管管理＆總公司跨專案視角框架</h3>
            <a href="#/settings" class="btn btn-sm btn-primary">⚙️ 角色與權限管理</a>
          </div>
          <div class="card-body">
            <div class="table-scroll-wrap">
              <table class="data-table">
                <thead><tr><th>專案編碼</th><th>專案名稱</th><th>狀態</th><th>現況完成度</th><th>請款進度</th><th>操作</th></tr></thead>
                <tbody>
                  ${projects.map((p) => `
                    <tr>
                      <td class="mono"><strong>${escapeHtml(p.code)}</strong></td>
                      <td>${escapeHtml(p.name)}</td>
                      <td><span class="pill ${p.active ? 'pill-green' : 'pill-gray'}">${escapeHtml(p.role)}</span></td>
                      <td class="mono">${p.progress}</td>
                      <td class="mono">${p.billing}</td>
                      <td>${p.active ? '<a href="#/" class="btn btn-sm btn-primary">進入戰情首頁</a>' : '<span style="font-size:0.76rem;color:var(--text-muted);">預留槽位</span>'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      `;
    }

    // overview tab
    return `
      <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;">
        ${modules.map((m) => `
          <article class="card" style="border-top:3px solid ${m.color};display:flex;flex-direction:column;">
            <div class="card-header" style="background:${m.bg};padding:10px 14px;flex-wrap:wrap;gap:6px;">
              <h4 class="card-title" style="font-size:0.94rem;">${m.icon} ${escapeHtml(m.title)}</h4>
              <span class="pill pill-blue mono" style="font-size:0.7rem;">${escapeHtml(m.liveBadge)}</span>
            </div>
            <div class="card-body" style="flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
              <div>
                <div style="margin-bottom:8px;">
                  <span class="pill pill-gray" style="font-size:0.73rem;">${escapeHtml(m.status)}</span>
                </div>
                <ul style="margin:0;padding-left:18px;font-size:0.81rem;color:var(--text-secondary);line-height:1.58;">
                  ${m.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}
                </ul>
              </div>
              <div class="chips-row" style="padding-top:6px;border-top:1px solid var(--border);">
                ${m.links.map((lk) => {
                  if (lk.tabJump) return `<button type="button" class="btn btn-sm" data-hub-tab="${lk.tabJump}">${escapeHtml(lk.label)}</button>`;
                  return lk.external
                    ? `<a href="${escapeHtml(lk.href)}" target="_blank" rel="noopener" class="btn btn-sm">${escapeHtml(lk.label)}</a>`
                    : `<a href="${escapeHtml(lk.href)}" class="btn btn-sm btn-primary">${escapeHtml(lk.label)}</a>`;
                }).join('')}
              </div>
            </div>
          </article>
        `).join('')}
      </section>

      <section class="card">
        <div class="card-header" style="padding:10px 14px;">
          <h4 class="card-title" style="font-size:0.9rem;">🗄️ 資料庫層 ＆ 基礎架構層（依系統架構圖預備）</h4>
        </div>
        <div class="card-body" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;font-size:0.78rem;">
          <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;">
            <strong>主權 / 專案資料庫</strong><br><span style="color:var(--text-secondary);">Google 試算表 + IndexedDB 雙向快取（🟢 已上線）</span>
          </div>
          <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;">
            <strong>檔案儲存層</strong><br><span style="color:var(--text-secondary);">Google Drive 雲端資料夾 ＋ NAS 預留槽位（🟢/⚪）</span>
          </div>
          <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;">
            <strong>AI 分析與排程服務</strong><br><span style="color:var(--text-secondary);">Gemini 彙整草稿 + Apps Script 定時寄信（🟢 已上線）</span>
          </div>
          <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:#f8fafc;">
            <strong>資安與防篡改備份</strong><br><span style="color:var(--text-secondary);">管理者密碼解鎖 + 權限開關 + 歷史快照（🟢 已上線）</span>
          </div>
        </div>
      </section>
    `;
  })();

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <section class="card" style="border-left:4px solid var(--brand-ark);">
        <div class="card-header" style="flex-wrap:wrap;gap:10px;">
          <div>
            <h3 class="card-title">🏛️ 富邦建設 營建業戰情中心系統（整合架構與擴充框架）</h3>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">
              彙整 LINE 群組機器人、Cloudflare Worker、Gemini/Gmail 草稿、Apps Script 與現有現場系統；未上線模組先保留完整框架與端點槽位。
            </div>
          </div>
          <div class="chips-row">
            <button type="button" class="btn btn-sm ${isAdmin ? 'btn-primary' : ''}" id="btn-hub-config">
              ${isAdmin ? '🔗 設定外部系統連結' : '🔑 管理者解鎖設定連結'}
            </button>
          </div>
        </div>
        <div class="card-body" style="padding:8px 14px;display:flex;flex-wrap:wrap;gap:6px;background:#f8fafc;">
          ${[
            { k: 'overview', lbl: '🏛️ 戰情架構總覽 (6 大模組)' },
            { k: 'line', lbl: `💬 LINE 群組動態 (${groupUpdates.length})` },
            { k: 'ai-photo', lbl: `📸 AI 照片分析框架 (${photoCount})` },
            { k: 'iot-cctv', lbl: '📹 IoT / CCTV 影像框架' },
            { k: 'multi-proj', lbl: '🏢 多專案跨案框架' }
          ].map((t) => `<button type="button" class="chip-btn ${ui.activeTab === t.k ? 'active' : ''}" data-hub-tab="${t.k}">${t.lbl}</button>`).join('')}
        </div>
      </section>

      ${renderPipelineBar(c)}
      ${tabBodyHtml}
    </div>
  `;

  document.getElementById('btn-hub-config')?.addEventListener('click', () => openConnectorConfigModal(container, getState()));
  document.getElementById('btn-hub-config-inline')?.addEventListener('click', () => openConnectorConfigModal(container, getState()));
  container.querySelectorAll('[data-hub-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ui.activeTab = btn.dataset.hubTab;
      renderCommandHub(container, getState());
    });
  });
}
