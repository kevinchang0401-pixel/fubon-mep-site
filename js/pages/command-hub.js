import { PROJECT } from '../config.js';
import { getState, saveState } from '../storage.js';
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

export function renderCommandHub(container, state) {
  const c = getConnectors(state);
  const isAdmin = Boolean(state?.settings?.isAdminUnlocked);
  const workerBase = (c.workerBaseUrl || '').replace(/\/+$/, '');

  const modules = [
    {
      id: 'line-bot',
      icon: '💬',
      color: '#10b981',
      bg: '#ecfdf5',
      title: 'LINE 訊息管理＆叫料模組',
      status: workerBase ? '🟢 已建置外部端點（可直連）' : '🟡 框架預備中',
      items: ['文字 / 圖片 / 檔案收集（v50.11-Pro）', 'AI 關鍵詞分類與今日重點整理', '叫料追蹤 (P編號) / 出工比對', '發信箱橋接 & LINE 群組推播'],
      links: [
        workerBase ? { label: '📅 Worker 線上月曆 ↗', href: `${workerBase}${c.workerCalPath}`, external: true } : null,
        workerBase ? { label: '📦 Worker 叫料看板 ↗', href: `${workerBase}${c.workerPoPath}`, external: true } : null,
        { label: '📌 本站會議與待辦', href: '#/tracker', external: false }
      ].filter(Boolean)
    },
    {
      id: 'ai-photo',
      icon: '📸',
      color: '#f59e0b',
      bg: '#fffbeb',
      title: 'AI 照片分析與工地安全辨識模組',
      status: '🟡 框架預備中（未上線）',
      items: ['照片來源：LINE / NAS / WEB 現場拍照', 'AI 安全帽 / 反光背心 / 職安宣導辨識', '工程分類、失敗重試機制與人工複檢', '自動歸檔至樓層實況照片牆'],
      links: [
        { label: '📊 前往照片牆看板', href: '#/board', external: false },
        c.nasRootUrl ? { label: '🗄️ 開啟 NAS 相簿 ↗', href: c.nasRootUrl, external: true } : null
      ].filter(Boolean)
    },
    {
      id: 'daily-log',
      icon: '📝',
      color: '#ea580c',
      bg: '#fff7ed',
      title: '線上施工日誌＆出工比對模組',
      status: '🟢 已有對應模組',
      items: ['高畫質 PDF 報表與 Excel 匯出', '每日施工資訊、廠商矩陣與比值', '異常事件記錄、停工/阻礙管理', '版本控制與雲端雙向同步'],
      links: [
        { label: '👷 前往每日施工與出工', href: '#/diary', external: false },
        { label: '📧 前往報表寄送', href: '#/reports', external: false }
      ]
    },
    {
      id: 'rfi-submittal',
      icon: '📑',
      color: '#7c3aed',
      bg: '#f5f3ff',
      title: 'RFI / Submittal 與 Procore 介接模組',
      status: c.procoreUrl ? '🟢 已綁定外部連結' : '🟡 已建送審模組・待接 Procore API',
      items: ['期程匯入 (Autodesk / Procore)', '送審提報作業、待回覆 / 已回覆管理', '期限與逾期警示、附件雲端連結', '歷史審查紀錄與歷程時間軸'],
      links: [
        { label: '📑 前往送審追蹤', href: '#/submittals', external: false },
        c.procoreUrl ? { label: '🔗 開啟 Procore / Autodesk ↗', href: c.procoreUrl, external: true } : null
      ].filter(Boolean)
    },
    {
      id: 'iot-cctv',
      icon: '📹',
      color: '#dc2626',
      bg: '#fef2f2',
      title: 'IoT 感測 / CCTV 工地影像模組',
      status: (c.cctvStreamUrl || c.iotApiUrl) ? '🟢 已設定串流端點' : '⚪ 預留擴充槽位（未上線）',
      items: ['CCTV 設備管理與即時影像串流', 'IoT 溫濕度 / 電力 / 揚塵感測整合', '異常自動警示與單一專案視角', '影像歷史回放與巡檢連動'],
      links: [
        c.cctvStreamUrl ? { label: '📹 開啟即時 CCTV ↗', href: c.cctvStreamUrl, external: true } : null,
        c.iotApiUrl ? { label: '📡 開啟 IoT 儀表板 ↗', href: c.iotApiUrl, external: true } : null
      ].filter(Boolean)
    },
    {
      id: 'multi-project',
      icon: '🏛️',
      color: '#0284c7',
      bg: '#f0f9ff',
      title: '多專案主管管理＆資料庫底層',
      status: '🟡 預備框架（目前聚焦 Y2225701）',
      items: ['公司 / 區域 / 專案編碼管理', '人員管理、角色與權限控管（已啟用）', '主權資料庫 + 專案資料庫 + NAS/雲端檔案層', '外部系統介接 (Apps Script v15.3 / SFTP)'],
      links: [
        { label: '⚙️ 前往主系統權限設置', href: '#/settings', external: false },
        c.gasBridgeUrl ? { label: '☁️ Apps Script v15.3 端點 ↗', href: c.gasBridgeUrl, external: true } : null
      ].filter(Boolean)
    }
  ];

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      <section class="card" style="border-left:4px solid var(--brand-ark);">
        <div class="card-header" style="flex-wrap:wrap;gap:10px;">
          <div>
            <h3 class="card-title">🏛️ 營建業戰情中心系統擴充框架（預備架構・不影響現有上線流程）</h3>
            <div style="font-size:0.8rem;color:var(--text-muted);margin-top:3px;">
              依據「富邦建設營建業戰情中心系統架構」建立 6 大模組與外部資料來源連結槽位；可先保留框架，日後需要時再逐項啟用。
            </div>
          </div>
          <div class="chips-row">
            <button type="button" class="btn btn-sm ${isAdmin ? 'btn-primary' : ''}" id="btn-hub-config">
              ${isAdmin ? '🔗 設定外部系統連結' : '🔑 管理者解鎖設定連結'}
            </button>
          </div>
        </div>
        <div class="card-body" style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;background:#f8fafc;">
          <span class="pill pill-blue">專案代號：${escapeHtml(PROJECT.code)}</span>
          <span class="pill pill-green">Worker：${escapeHtml(workerBase || '未設定')}</span>
          <span class="pill ${c.gasBridgeUrl ? 'pill-green' : 'pill-gray'}">GAS v15.3 橋接：${c.gasBridgeUrl ? '已登記端點' : '未設定'}</span>
          <span class="pill ${c.nasRootUrl ? 'pill-green' : 'pill-gray'}">NAS 儲存：${c.nasRootUrl ? '已設定' : '待連結'}</span>
          <span class="pill ${c.procoreUrl ? 'pill-green' : 'pill-gray'}">Autodesk/Procore：${c.procoreUrl ? '已設定' : '待連結'}</span>
          <span class="pill ${c.cctvStreamUrl ? 'pill-green' : 'pill-gray'}">CCTV/IoT：${c.cctvStreamUrl ? '已設定' : '待連結'}</span>
        </div>
      </section>

      <section style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;">
        ${modules.map((m) => `
          <article class="card" style="border-top:3px solid ${m.color};display:flex;flex-direction:column;">
            <div class="card-header" style="background:${m.bg};padding:10px 14px;">
              <h4 class="card-title" style="font-size:0.94rem;">${m.icon} ${escapeHtml(m.title)}</h4>
            </div>
            <div class="card-body" style="flex:1;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
              <div>
                <div style="margin-bottom:8px;">
                  <span class="pill pill-gray" style="font-size:0.74rem;">${escapeHtml(m.status)}</span>
                </div>
                <ul style="margin:0;padding-left:18px;font-size:0.82rem;color:var(--text-secondary);line-height:1.6;">
                  ${m.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('')}
                </ul>
              </div>
              <div class="chips-row" style="padding-top:6px;border-top:1px solid var(--border);">
                ${m.links.length ? m.links.map((lk) => lk.external
                  ? `<a href="${escapeHtml(lk.href)}" target="_blank" rel="noopener" class="btn btn-sm">${escapeHtml(lk.label)}</a>`
                  : `<a href="${escapeHtml(lk.href)}" class="btn btn-sm btn-primary">${escapeHtml(lk.label)}</a>`
                ).join('') : `<span style="font-size:0.76rem;color:var(--text-muted);">尚未填入外部網址，可由管理者點擊上方「設定外部系統連結」預先綁定</span>`}
              </div>
            </div>
          </article>
        `).join('')}
      </section>
    </div>
  `;

  document.getElementById('btn-hub-config')?.addEventListener('click', () => openConnectorConfigModal(container, getState()));
}
