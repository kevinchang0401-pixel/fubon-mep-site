import { PROJECT } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, openReadOnlyDocViewer } from '../utils.js';

const ui = {
  cat: 'ALL', // ALL | 工程週報 | 合約圖 | 施工圖 | 已送審設備 | 計畫書與教育訓練 | 合約規範
  floor: 'ALL',
  system: 'ALL',
  search: ''
};

export function matchDocFloor(doc, targetFloor) {
  if (!targetFloor || targetFloor === 'ALL') return true;
  const df = String(doc.floor || '').toUpperCase().trim();
  const textAll = `${df} ${doc.title || ''} ${doc.folder || ''}`.toUpperCase();
  if (targetFloor === 'BF') {
    return df === 'BF' || df === 'BF 筏基' || df === 'BF/B5F' || /\bBF\b|筏基|基礎/.test(textAll);
  }
  if (targetFloor === 'RF') {
    return /^R[1-3]?F$/.test(df) || /\bRF\b|屋突|屋頂/.test(textAll);
  }
  if (targetFloor === '8F-11F') {
    return df === '8F-11F' || ['8F', '9F', '10F', '11F'].includes(df);
  }
  if (/^([89]|1[01])F$/.test(targetFloor) && df === '8F-11F') {
    return true;
  }
  if (targetFloor === 'B5F' && df === 'BF/B5F') {
    return true;
  }
  return df === targetFloor.toUpperCase();
}

export function renderDocs(container, state) {
  const docs = (state.docsCatalog || []).map((d) => ({
    ...d,
    category: d.category === '合約圖與合約' ? '合約圖' : d.category
  }));
  const categories = ['ALL', '工程週報', '施工圖', '合約圖', '已送審設備', '計畫書與教育訓練', '合約規範'];
  const floors = [
    'ALL', '全區', 'BF', 'B5F', 'B4F', 'B3F', 'B2F', 'B1F',
    '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '8F-11F', '9F', '10F',
    '11F', '12F', '13F', '14F', '15F', '16F', '17F', '18F', '19F', '20F',
    '21F', '22F', '23F', '24F', '25F', '26F', '27F', 'RF', 'R1F', 'R2F', 'R3F'
  ];

  const catScoped = ui.cat === 'ALL' ? docs : docs.filter((d) => d.category === ui.cat);
  const systems = Array.from(new Set(catScoped.map((d) => d.system).filter(Boolean)));
  const isAdmin = Boolean(state.settings.isAdminUnlocked);

  const filtered = docs.filter((d) => {
    if (ui.cat !== 'ALL' && d.category !== ui.cat) return false;
    if (!matchDocFloor(d, ui.floor)) return false;
    if (ui.system !== 'ALL' && d.system !== ui.system) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${d.title} ${d.system} ${d.floor} ${d.folder}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const shown = filtered.slice(0, 120);

  container.innerHTML = `
    <div class="tabs-bar">
      ${categories.map((c) => `
        <button type="button" class="tab-btn ${ui.cat === c ? 'active' : ''}" data-doc-cat="${c}">
          ${c === 'ALL' ? `全部文件 (${docs.length})` : `${c === '工程週報' ? '📊 ' : ''}${c} (${docs.filter((d) => d.category === c).length})`}
        </button>
      `).join('')}
    </div>

    <div class="filter-toolbar">
      <div class="filter-row" style="justify-content:space-between;">
        <div class="chips-row">
          <select id="doc-flt-floor" class="select">
            ${floors.map((f) => {
              const lbl = f === 'ALL' ? '全部樓層 (BF–RF)' : (f === 'BF' ? 'BF (筏基／基礎層)' : f);
              return `<option value="${f}" ${ui.floor === f ? 'selected' : ''}>${lbl}</option>`;
            }).join('')}
          </select>
          <select id="doc-flt-sys" class="select">
            <option value="ALL">全部系統別 (${systems.length})</option>
            ${systems.map((s) => `<option value="${escapeHtml(s)}" ${ui.system === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
          <input id="doc-search" class="input" style="min-width:240px;" placeholder="搜尋圖號、BF、CSD、週報日期、SR編號..." value="${escapeHtml(ui.search)}" />
        </div>
        <div class="chips-row">
          <span class="pill pill-dark">🔒 線上唯讀模式（禁止下載）</span>
          ${isAdmin ? `<button type="button" class="btn btn-sm btn-primary" id="btn-doc-add">＋ 新增圖面／週報連結</button>` : `<span class="pill pill-gray">🔒 圖面連結僅管理者可編輯</span>`}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h3 class="card-title">📁 工程圖面、規範、送審與計畫書清冊（符合 ${filtered.length} 筆${filtered.length > 120 ? '，顯示前 120 筆，請搭配篩選縮小範圍' : ''}）</h3>
      </div>

      <div class="desktop-only">
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead>
              <tr><th>分類</th><th>樓層</th><th>系統別</th><th>文件／圖面名稱</th><th>線上唯讀查閱（禁止下載）</th></tr>
            </thead>
            <tbody>
              ${shown.length ? shown.map((d) => `
                <tr>
                  <td><span class="pill ${d.category === '工程週報' ? 'pill-blue' : 'pill-gray'}">${escapeHtml(d.category)}</span></td>
                  <td class="mono"><strong>${escapeHtml(d.floor || '全區')}</strong></td>
                  <td><span class="pill pill-blue">${escapeHtml(d.system)}</span></td>
                  <td>
                    <strong>${d.isFolder ? '📁 ' : (d.category === '工程週報' ? '📊 ' : '📄 ')}${escapeHtml(d.title)}</strong>
                    ${d.folder ? `<div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(d.folder)}</div>` : ''}
                  </td>
                  <td>
                    <button type="button" class="btn btn-sm btn-primary" data-doc-view="${escapeHtml(d.id)}">👁️ 線上唯讀檢視</button>
                  </td>
                </tr>
              `).join('') : `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted);">查無符合條件的工程文件</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
        <div class="m-card-list">
          ${shown.length ? shown.map((d) => `
            <article class="m-card m-accent-ark">
              <div class="m-card-head">
                <div class="chips-row">
                  <span class="pill pill-gray">${escapeHtml(d.category)}</span>
                  <span class="pill pill-blue">${escapeHtml(d.system)}</span>
                </div>
                <span class="pill pill-dark mono">${escapeHtml(d.floor || '全區')}</span>
              </div>
              <div class="m-card-title">${d.isFolder ? '📁 ' : '📄 '}${escapeHtml(d.title)}</div>
              ${d.folder ? `<div class="m-card-meta" style="margin-top:3px;">資料夾：${escapeHtml(d.folder)}</div>` : ''}
              <div class="m-card-actions">
                <button type="button" class="btn btn-sm btn-primary" data-doc-view="${escapeHtml(d.id)}">👁️ 線上唯讀檢視</button>
              </div>
            </article>
          `).join('') : `<div class="m-card" style="text-align:center;color:var(--text-muted);padding:20px;">查無符合條件的工程文件</div>`}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-doc-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const doc = docs.find((x) => x.id === btn.dataset.docView);
      if (!doc) return;
      const folderKey = String(doc.folder || '').trim();
      const childDocs = doc.isFolder && folderKey
        ? docs.filter((x) => !x.isFolder && (x.folder === folderKey || String(x.folder || '').startsWith(folderKey + '/') || (doc.category === x.category && doc.system === x.system)))
        : [];
      openReadOnlyDocViewer({
        title: doc.title,
        url: doc.url,
        category: doc.category,
        isFolder: doc.isFolder,
        childDocs
      });
    });
  });

  container.querySelectorAll('[data-doc-cat]').forEach((b) => b.addEventListener('click', () => {
    ui.cat = b.dataset.docCat;
    ui.system = 'ALL';
    renderDocs(container, state);
  }));
  document.getElementById('doc-flt-floor')?.addEventListener('change', (e) => { ui.floor = e.target.value; renderDocs(container, state); });
  document.getElementById('doc-flt-sys')?.addEventListener('change', (e) => { ui.system = e.target.value; renderDocs(container, state); });
  document.getElementById('doc-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderDocs(container, state); });

  document.getElementById('btn-doc-add')?.addEventListener('click', () => {
    openModal({
      title: '➕ 新增圖面／規範／週報連結（管理者）',
      maxWidth: '500px',
      bodyHtml: `
        <div class="form-grid" style="grid-template-columns:1fr 1fr;margin-bottom:10px;">
          <div class="field">
            <label for="nd-cat">文件分類</label>
            <select id="nd-cat" class="select">${categories.slice(1).map((c) => `<option>${c}</option>`).join('')}</select>
          </div>
          <div class="field">
            <label for="nd-floor">適用樓層</label>
            <input id="nd-floor" class="input" value="全區" />
          </div>
        </div>
        <div class="field" style="margin-bottom:10px;"><label for="nd-sys">系統別</label><input id="nd-sys" class="input" value="空調排煙" /></div>
        <div class="field" style="margin-bottom:10px;"><label for="nd-title">文件／圖說名稱</label><input id="nd-title" class="input" placeholder="例：15F 冰水幹管調整施工圖 Rev.2" /></div>
        <div class="field"><label for="nd-url">Google Drive 分享網址</label><input id="nd-url" class="input mono" placeholder="https://drive.google.com/..." /></div>
      `,
      footerHtml: `<button type="button" class="btn" id="nd-cancel">取消</button><button type="button" class="btn btn-primary" id="nd-save">儲存連結</button>`,
      onMount: () => {
        document.getElementById('nd-cancel')?.addEventListener('click', closeModal);
        document.getElementById('nd-save')?.addEventListener('click', async () => {
          const item = {
            id: `DOC-ADM-${Date.now()}`,
            category: document.getElementById('nd-cat').value,
            floor: document.getElementById('nd-floor').value.trim() || '全區',
            system: document.getElementById('nd-sys').value.trim() || '綜合',
            title: document.getElementById('nd-title').value.trim(),
            url: document.getElementById('nd-url').value.trim(),
            isFolder: false,
            folder: '管理者新增'
          };
          if (!item.title || !item.url) { toast('請填寫名稱與網址', 'error'); return; }
          saveState((prev) => ({ ...prev, docsCatalog: [item, ...prev.docsCatalog] }), 'doc-add');
          closeModal();
          renderDocs(container, getState());
          await postToGas({ action: 'adminSaveDoc', doc: item });
          toast('已新增工程文件連結並同步試算表！', 'success');
        });
      }
    });
  });
}
