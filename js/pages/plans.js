import { MEP_SYSTEMS, getSystemMeta, BOARD_FLOORS } from '../config.js';
import { getState, saveState, idbGet, idbSet } from '../storage.js';
import {
  escapeHtml, toast, compressImageFile, openModal, closeModal, downloadBlob, todayIso, openReadOnlyDocViewer
} from '../utils.js';

const ui = {
  subTab: 'pins', // pins | overlay
  selectedPlanId: '',
  activeSysCode: 'EL',
  filterPinSys: 'ALL',
  zoom: 1,
  drawTool: 'pen', // pin | pen | highlight | rect
  drawColor: '#dc2626',
  drawWidth: 3,
  driveFloorFilter: '10F',
  driveSysFilter: 'ALL',
  overlayProjectId: ''
};

function extractDriveFileId(url) {
  const m = String(url || '').match(/\/file\/d\/([A-Za-z0-9_-]+)/) || String(url || '').match(/[?&]id=([A-Za-z0-9_-]+)/);
  return m ? m[1] : '';
}

function getDriveImageUrls(fileId) {
  if (!fileId) return { primary: '', fallback: '' };
  return {
    primary: `https://lh3.googleusercontent.com/d/${fileId}=w2000`,
    fallback: `https://drive.google.com/thumbnail?id=${fileId}&sz=w2000`
  };
}

function getRealPlanCatalog(state) {
  return (state.docsCatalog || []).filter((d) => {
    if (d.isFolder) return false;
    const fid = extractDriveFileId(d.url);
    return Boolean(fid && (d.category === '施工圖' || d.category === '合約圖'));
  }).map((d) => {
    const fid = extractDriveFileId(d.url);
    const urls = getDriveImageUrls(fid);
    return {
      ...d,
      fileId: fid,
      imgUrl: urls.primary,
      fallbackImgUrl: urls.fallback
    };
  });
}

async function fileToImageDataUrl(file) {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    if (!window.pdfjsLib) {
      throw new Error('PDF 轉檔模組尚未載入，請改傳圖片或直接點選本案實際施工圖');
    }
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const buf = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 1.8 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    return canvas.toDataURL('image/png');
  }
  return compressImageFile(file, 1800, 0.85);
}

function generateSampleMepFloorPlan(floorLabel = '10F') {
  const canvas = document.createElement('canvas');
  canvas.width = 1100;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1100, 680);
  ctx.strokeStyle = '#0f3460';
  ctx.lineWidth = 3;
  ctx.strokeRect(50, 60, 560, 560);
  ctx.strokeRect(610, 60, 250, 560);
  ctx.strokeRect(860, 60, 190, 560);
  ctx.fillStyle = '#0f3460';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`台北富邦產險總部 ${floorLabel} 機電整合示意圖`, 66, 98);
  return canvas.toDataURL('image/png');
}

function ensureDefaultRealPlan(state) {
  if (state.planNotes.length) return state.planNotes;
  const catalog = getRealPlanCatalog(state);
  const preferred = catalog.find((d) => d.floor === '10F' && /CSD-10F-EQ|CSD-10F/.test(d.title))
    || catalog.find((d) => /CSD/.test(d.title))
    || catalog[0];
  if (!preferred) return [];
  const autoPlan = {
    id: `PLAN-REAL-${preferred.fileId.slice(0, 8)}`,
    floor: preferred.floor || '10F',
    title: preferred.title.replace(/\.pdf$/i, ''),
    imageUrl: preferred.imgUrl,
    fallbackImgUrl: preferred.fallbackImgUrl,
    driveUrl: preferred.url,
    pins: [
      { id: 'PIN-INIT-1', num: 1, xPct: 38, yPct: 36, sysCode: 'HV', status: '追蹤中', note: 'AB區主風管與照明線槽介面巡查標註（可直接在真實圖面上切換畫筆手繪或點擊新增圖釘）' }
    ],
    strokes: []
  };
  saveState((prev) => ({
    ...prev,
    planNotes: prev.planNotes.length ? prev.planNotes : [autoPlan]
  }), 'plan-init-real');
  ui.selectedPlanId = autoPlan.id;
  return [autoPlan];
}

function redrawStrokesOnCanvas(canvas, strokes = [], draftStroke = null) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const drawOne = (st) => {
    if (!st || !st.pts || !st.pts.length) return;
    ctx.save();
    ctx.strokeStyle = st.color || '#dc2626';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = (st.width || 3) * (w / 900);
    ctx.globalAlpha = st.tool === 'highlight' ? 0.36 : 1;
    if (st.tool === 'highlight') ctx.lineWidth = (st.width || 3) * 4 * (w / 900);

    if (st.tool === 'rect' && st.pts.length >= 2) {
      const p0 = st.pts[0];
      const p1 = st.pts[st.pts.length - 1];
      const x = (p0[0] / 100) * w;
      const y = (p0[1] / 100) * h;
      const rw = ((p1[0] - p0[0]) / 100) * w;
      const rh = ((p1[1] - p0[1]) / 100) * h;
      ctx.strokeRect(x, y, rw, rh);
    } else {
      ctx.beginPath();
      ctx.moveTo((st.pts[0][0] / 100) * w, (st.pts[0][1] / 100) * h);
      for (let i = 1; i < st.pts.length; i++) {
        ctx.lineTo((st.pts[i][0] / 100) * w, (st.pts[i][1] / 100) * h);
      }
      ctx.stroke();
    }
    ctx.restore();
  };

  strokes.forEach(drawOne);
  if (draftStroke) drawOne(draftStroke);
}

export async function renderPlans(container, state) {
  let bodyHtml = '';
  const realCatalog = getRealPlanCatalog(state);
  const availFloors = ['BF', 'B5F', 'B4F', 'B3F', 'B2F', 'B1F', ...[...BOARD_FLOORS].reverse(), 'R1F', 'R2F', 'R3F']
    .filter((fl) => realCatalog.some((d) => d.floor === fl));
  const filteredCatalog = realCatalog.filter((d) => {
    if (ui.driveFloorFilter !== 'ALL' && d.floor !== ui.driveFloorFilter) return false;
    if (ui.driveSysFilter !== 'ALL' && d.system !== ui.driveSysFilter) return false;
    return true;
  });
  const catalogSystems = Array.from(new Set(realCatalog.map((d) => d.system).filter(Boolean)));

  if (ui.subTab === 'pins') {
    const planNotes = ensureDefaultRealPlan(state);
    if (!ui.selectedPlanId && planNotes.length) {
      ui.selectedPlanId = planNotes[0].id;
    }
    const curPlan = (getState().planNotes || []).find((p) => p.id === ui.selectedPlanId) || null;
    const planImg = curPlan
      ? (curPlan.imageUrl || curPlan.imageDataUrl || await idbGet(`plan_${curPlan.id}`))
      : null;
    const visiblePins = curPlan
      ? (curPlan.pins || []).filter((pin) => ui.filterPinSys === 'ALL' || pin.sysCode === ui.filterPinSys)
      : [];

    bodyHtml = `
      <div class="card no-print" style="margin-bottom:12px;border-left:4px solid var(--brand-ark);">
        <div class="card-header">
          <h3 class="card-title">🗂 套入本案 Google Drive 實際施工圖 (共 ${realCatalog.length} 張真實圖面直接疊圖繪製)</h3>
        </div>
        <div class="card-body" style="padding:12px 14px;display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <select id="plan-drive-floor" class="select" style="max-width:130px;">
            <option value="ALL">全部樓層</option>
            ${availFloors.map((f) => `<option value="${escapeHtml(f)}" ${ui.driveFloorFilter === f ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
          </select>
          <select id="plan-drive-sys" class="select" style="max-width:160px;">
            <option value="ALL">全部系統</option>
            ${catalogSystems.map((s) => `<option value="${escapeHtml(s)}" ${ui.driveSysFilter === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
          <select id="plan-drive-pick" class="select" style="flex:1;min-width:240px;">
            ${filteredCatalog.slice(0, 80).map((d) => `<option value="${escapeHtml(d.fileId)}">[${escapeHtml(d.floor)} · ${escapeHtml(d.system)}] ${escapeHtml(d.title)}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm btn-primary" id="btn-plan-load-drive">📐 套入實際圖面</button>
          <label class="btn btn-sm" style="cursor:pointer;">
            ＋ 自傳檔案 (PDF/圖)
            <input type="file" id="plan-upload-input" accept="image/*,.pdf,application/pdf" class="hidden" />
          </label>
        </div>
      </div>

      <div class="filter-toolbar no-print">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row">
            <select id="plan-select" class="select" style="min-width:220px;">
              ${(getState().planNotes || []).length
                ? (getState().planNotes || []).map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === ui.selectedPlanId ? 'selected' : ''}>${escapeHtml(p.floor)} · ${escapeHtml(p.title)} (${(p.pins || []).length}點 / ${(p.strokes || []).length}筆)</option>`).join('')
                : '<option value="">尚未建立巡查平面圖</option>'}
            </select>
            ${curPlan?.driveUrl ? `<button type="button" class="btn btn-sm" id="btn-plan-view-pdf">👁️ 唯讀檢視原圖</button>` : ''}
          </div>
          ${curPlan ? `
            <div class="chips-row">
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-out">🔍−</button>
              <span class="mono" style="font-size:0.82rem;">${Math.round(ui.zoom * 100)}%</span>
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-in">🔍＋</button>
              ${(!curPlan.driveUrl || state.settings.isAdminUnlocked) ? `
                <button type="button" class="btn btn-sm btn-success" id="btn-plan-export-png">⬇ 匯出標註</button>
                <button type="button" class="btn btn-sm" id="btn-plan-print">🖨 列印圖面</button>
              ` : `<span class="pill pill-gray" style="font-size:0.74rem;">🔒 圖面僅供巡查繪製・禁止下載</span>`}
            </div>
          ` : ''}
        </div>

        ${curPlan ? `
          <div class="filter-row" style="justify-content:space-between;">
            <div class="chips-row scroll-strip">
              <span style="font-size:0.78rem;font-weight:700;">繪圖／標註工具：</span>
              ${[
                { id: 'pen', label: '✏️ 畫筆手繪' },
                { id: 'highlight', label: '🖍️ 螢光標記' },
                { id: 'rect', label: '▭ 框選標記' },
                { id: 'pin', label: '📌 釘選點位' }
              ].map((t) => `<button type="button" class="chip-btn ${ui.drawTool === t.id ? 'active' : ''}" data-draw-tool="${t.id}">${t.label}</button>`).join('')}
              <span style="width:1px;height:20px;background:var(--border);margin:0 2px;"></span>
              ${['#dc2626', '#d97706', '#00876b', '#0284c7', '#0b151e'].map((col) => `
                <button type="button" class="plan-color-dot ${ui.drawColor === col ? 'active' : ''}" style="background:${col};" data-draw-color="${col}" aria-label="顏色"></button>
              `).join('')}
              <button type="button" class="btn btn-sm" id="btn-draw-undo">↺ 復原一筆 (${(curPlan.strokes || []).length})</button>
              <button type="button" class="btn btn-sm btn-ghost" id="btn-draw-clear">🧹 清除手繪</button>
            </div>
            <select id="pin-filter-sys" class="select" style="max-width:190px;">
              <option value="ALL">全部圖釘 (${(curPlan.pins || []).length})</option>
              ${MEP_SYSTEMS.map((s) => `<option value="${s.code}" ${ui.filterPinSys === s.code ? 'selected' : ''}>${s.short}</option>`).join('')}
            </select>
          </div>
          ${ui.drawTool === 'pin' ? `
            <div class="filter-row">
              <span style="font-size:0.78rem;font-weight:700;">圖釘系統色碼：</span>
              <div class="chips-row scroll-strip">
                ${MEP_SYSTEMS.map((s) => `
                  <button type="button" class="chip-btn ${ui.activeSysCode === s.code ? 'active' : ''}"
                    style="${ui.activeSysCode === s.code ? `background:${s.color};border-color:${s.color};` : ''}"
                    data-pin-sys="${s.code}">${escapeHtml(s.short)}</button>
                `).join('')}
              </div>
            </div>
          ` : ''}
        ` : ''}
      </div>

      ${curPlan && planImg ? `
        <div class="split-2col split-2col-plan">
          <div class="plan-stage-wrap">
            <div class="plan-canvas-box" id="plan-stage-box" style="width:${ui.zoom === 1 ? 'min(100%, 920px)' : `${Math.round(920 * ui.zoom)}px`};">
              <img src="${escapeHtml(planImg)}" referrerpolicy="no-referrer" id="plan-base-img" alt="${escapeHtml(curPlan.title)}"
                draggable="false" oncontextmenu="return false"
                style="width:100%;height:auto;display:block;border-radius:4px;user-select:none;-webkit-user-drag:none;" />
              <canvas id="plan-draw-canvas" class="plan-draw-overlay"
                style="pointer-events:${ui.drawTool === 'pin' ? 'none' : 'auto'};cursor:${ui.drawTool === 'pin' ? 'crosshair' : 'crosshair'};"></canvas>
              ${visiblePins.map((pin) => {
                const meta = getSystemMeta(pin.sysCode);
                return `
                  <button type="button" class="plan-pin" data-open-pin="${escapeHtml(pin.id)}"
                    style="left:${pin.xPct}%;top:${pin.yPct}%;background:${meta.color};"
                    title="#${pin.num} ${escapeHtml(pin.note)}">${pin.num}</button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <h3 class="card-title">📌 圖面巡查記錄 (${visiblePins.length} 點｜手繪 ${(curPlan.strokes || []).length} 筆)</h3>
            </div>
            <div class="card-body" style="max-height:65vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
              ${visiblePins.length ? visiblePins.map((pin) => {
                const meta = getSystemMeta(pin.sysCode);
                return `
                  <div style="border:1px solid var(--border);border-radius:8px;padding:9px 10px;border-left:4px solid ${meta.color};cursor:pointer;" data-open-pin="${escapeHtml(pin.id)}">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:3px;">
                      <strong class="mono">#${pin.num} · ${escapeHtml(meta.short)}</strong>
                      <span class="pill ${pin.status === '已解決' ? 'pill-green' : 'pill-red'}" style="font-size:0.7rem;">${escapeHtml(pin.status)}</span>
                    </div>
                    <div style="font-size:0.83rem;">${escapeHtml(pin.note || '（無文字說明）')}</div>
                  </div>
                `;
              }).join('') : `<p style="color:var(--text-muted);font-size:0.84rem;margin:0;">可切換「✏️ 畫筆手繪／🖍️ 螢光／▭ 框選」直接在實際圖面上畫線，或切回「📌 釘選點位」點擊標註文字！</p>`}
            </div>
          </div>
        </div>
      ` : `
        <div class="card"><div class="card-body" style="text-align:center;padding:36px 20px;">
          <div style="font-size:2.4rem;margin-bottom:8px;">📐</div>
          <h3 style="margin:0 0 8px;">請選擇上方任一張實際施工圖套入畫布</h3>
        </div></div>
      `}
    `;
  } else {
    // Overlay Comparison Tab (also supports loading real Drive floor plans!)
    if (!ui.overlayProjectId && state.overlayProjects.length) {
      ui.overlayProjectId = state.overlayProjects[0].id;
    }
    const proj = state.overlayProjects.find((p) => p.id === ui.overlayProjectId) || null;
    const baseSrc = proj ? (proj.baseUrl || await idbGet(`ov_base_${proj.id}`)) : null;
    const layerSources = {};
    if (proj) {
      for (const l of proj.layers || []) {
        layerSources[l.id] = l.url || await idbGet(`ov_layer_${proj.id}_${l.id}`);
      }
    }

    bodyHtml = `
      <div class="filter-toolbar no-print">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row">
            <select id="ov-select" class="select">
              ${state.overlayProjects.length
                ? state.overlayProjects.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === ui.overlayProjectId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('')
                : '<option value="">尚未建立疊圖組</option>'}
            </select>
            <button type="button" class="btn btn-sm btn-primary" id="btn-ov-new">＋ 新增疊圖專案</button>
            <button type="button" class="btn btn-sm" id="btn-ov-load-real">📐 直接載入本案實際樓層多系統圖</button>
          </div>
        </div>
      </div>

      ${proj ? `
        <div class="split-2col split-2col-overlay">
          <div class="card">
            <div class="card-header"><h3 class="card-title">🗂 圖層控制 (${escapeHtml(proj.name)})</h3></div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
              <div style="padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-muted);">
                <div style="font-weight:700;font-size:0.85rem;margin-bottom:6px;">底圖（CSD／建築底圖）</div>
                <label class="btn btn-sm" style="cursor:pointer;width:100%;">
                  ${baseSrc ? '更換自訂底圖 (PDF/圖)' : '上傳自訂底圖 (PDF/圖)'}
                  <input type="file" id="ov-base-upload" accept="image/*,.pdf,application/pdf" class="hidden" />
                </label>
              </div>
              ${(proj.layers || []).map((l, idx) => `
                <div style="padding:10px;border:1px solid var(--border);border-radius:8px;border-left:4px solid ${l.color};">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                    <label style="font-weight:700;font-size:0.84rem;display:flex;align-items:center;gap:6px;cursor:pointer;">
                      <input type="checkbox" data-ov-vis="${idx}" ${l.visible ? 'checked' : ''} /> ${escapeHtml(l.name)}
                    </label>
                    <label class="btn btn-sm btn-ghost" style="cursor:pointer;min-height:26px;padding:2px 6px;font-size:0.75rem;">
                      上傳
                      <input type="file" accept="image/*,.pdf,application/pdf" class="hidden" data-ov-upload="${idx}" />
                    </label>
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;font-size:0.76rem;">
                    <span>透明度</span>
                    <input type="range" min="0.1" max="1" step="0.05" value="${l.opacity}" data-ov-alpha="${idx}" style="flex:1;" />
                    <span class="mono">${Math.round(l.opacity * 100)}%</span>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="plan-stage-wrap">
            <div class="plan-canvas-box" id="ov-stage-box" style="width:min(100%, 920px);background:#fff;">
              ${baseSrc ? `<img src="${escapeHtml(baseSrc)}" referrerpolicy="no-referrer" alt="建築底圖" style="width:100%;height:auto;display:block;" />` : `<div style="padding:120px 20px;text-align:center;color:#64748b;">請先上傳左側底圖或點選「直接載入本案實際樓層多系統圖」</div>`}
              ${(proj.layers || []).map((l) => {
                const lSrc = layerSources[l.id];
                if (!l.visible || !lSrc) return '';
                return `<img src="${escapeHtml(lSrc)}" referrerpolicy="no-referrer" alt="${escapeHtml(l.name)}" style="position:absolute;left:${l.dx || 0}px;top:${l.dy || 0}px;width:100%;height:auto;opacity:${l.opacity};mix-blend-mode:multiply;pointer-events:none;" />`;
              }).join('')}
            </div>
          </div>
        </div>
      ` : `<div class="card"><div class="card-body" style="text-align:center;padding:36px;">點擊「📐 直接載入本案實際樓層多系統圖」即可快速疊合本案機電施工圖。</div></div>`}
    `;
  }

  container.innerHTML = `
    <div class="tabs-bar no-print">
      <button type="button" class="tab-btn ${ui.subTab === 'pins' ? 'active' : ''}" data-plan-tab="pins">📐 實際施工圖巡查與現場手繪</button>
      <button type="button" class="tab-btn ${ui.subTab === 'overlay' ? 'active' : ''}" data-plan-tab="overlay">🗂 機電多系統疊圖比對</button>
    </div>
    ${bodyHtml}
  `;

  container.querySelectorAll('[data-plan-tab]').forEach((b) => {
    b.addEventListener('click', () => { ui.subTab = b.dataset.planTab; renderPlans(container, getState()); });
  });

  if (ui.subTab === 'pins') {
    document.getElementById('plan-drive-floor')?.addEventListener('change', (e) => { ui.driveFloorFilter = e.target.value; renderPlans(container, getState()); });
    document.getElementById('plan-drive-sys')?.addEventListener('change', (e) => { ui.driveSysFilter = e.target.value; renderPlans(container, getState()); });
    document.getElementById('btn-plan-load-drive')?.addEventListener('click', () => {
      const fid = document.getElementById('plan-drive-pick')?.value;
      const doc = realCatalog.find((d) => d.fileId === fid);
      if (!doc) { toast('目前篩選無可選施工圖', 'warn'); return; }
      const newPlan = {
        id: `PLAN-REAL-${doc.fileId.slice(0, 8)}-${Date.now() % 1000}`,
        floor: doc.floor || '全區',
        title: doc.title.replace(/\.pdf$/i, ''),
        imageUrl: doc.imgUrl,
        fallbackImgUrl: doc.fallbackImgUrl,
        driveUrl: doc.url,
        pins: [],
        strokes: []
      };
      saveState((prev) => ({ ...prev, planNotes: [newPlan, ...prev.planNotes] }), 'plan-load-drive');
      ui.selectedPlanId = newPlan.id;
      renderPlans(container, getState());
      toast(`已套入實際圖面：${newPlan.title}`, 'success');
    });

    document.getElementById('plan-select')?.addEventListener('change', (e) => { ui.selectedPlanId = e.target.value; renderPlans(container, getState()); });
    document.getElementById('pin-filter-sys')?.addEventListener('change', (e) => { ui.filterPinSys = e.target.value; renderPlans(container, getState()); });
    container.querySelectorAll('[data-pin-sys]').forEach((b) => b.addEventListener('click', () => { ui.activeSysCode = b.dataset.pinSys; renderPlans(container, getState()); }));
    container.querySelectorAll('[data-draw-tool]').forEach((b) => b.addEventListener('click', () => { ui.drawTool = b.dataset.drawTool; renderPlans(container, getState()); }));
    container.querySelectorAll('[data-draw-color]').forEach((b) => b.addEventListener('click', () => { ui.drawColor = b.dataset.drawColor; renderPlans(container, getState()); }));
    document.getElementById('btn-plan-zoom-in')?.addEventListener('click', () => { ui.zoom = Math.min(2.2, ui.zoom + 0.2); renderPlans(container, getState()); });
    document.getElementById('btn-plan-zoom-out')?.addEventListener('click', () => { ui.zoom = Math.max(0.6, ui.zoom - 0.2); renderPlans(container, getState()); });

    const curPlan = getState().planNotes.find((p) => p.id === ui.selectedPlanId);

    document.getElementById('btn-draw-undo')?.addEventListener('click', () => {
      if (!curPlan || !(curPlan.strokes || []).length) { toast('尚無可復原之繪圖線條', 'info', 1600); return; }
      saveState((prev) => ({
        ...prev,
        planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, strokes: (p.strokes || []).slice(0, -1) } : p)
      }), 'stroke-undo');
      renderPlans(container, getState());
    });
    document.getElementById('btn-draw-clear')?.addEventListener('click', () => {
      if (!curPlan || !(curPlan.strokes || []).length) return;
      saveState((prev) => ({
        ...prev,
        planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, strokes: [] } : p)
      }), 'stroke-clear');
      renderPlans(container, getState());
      toast('已清除本張圖面全部手繪線條', 'info');
    });

    document.getElementById('plan-upload-input')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        toast('正在轉檔匯入圖面...', 'info', 1500);
        const dataUrl = await fileToImageDataUrl(f);
        const newPlan = { id: `PLAN-${Date.now()}`, floor: ui.driveFloorFilter === 'ALL' ? '10F' : ui.driveFloorFilter, title: f.name.replace(/\.[^.]+$/, ''), pins: [], strokes: [] };
        await idbSet(`plan_${newPlan.id}`, dataUrl);
        saveState((prev) => ({ ...prev, planNotes: [newPlan, ...prev.planNotes] }), 'plan-add');
        ui.selectedPlanId = newPlan.id;
        renderPlans(container, getState());
        toast('已匯入自訂平面圖！', 'success');
      } catch (err) { toast(err.message, 'error'); }
    });

    const baseImg = document.getElementById('plan-base-img');
    const drawCanvas = document.getElementById('plan-draw-canvas');
    if (curPlan && baseImg && drawCanvas) {
      let triedFallback = false;
      const syncOverlaySize = () => {
        const w = Math.max(baseImg.clientWidth || 900, 300);
        const h = Math.max(baseImg.clientHeight || 600, 220);
        drawCanvas.width = w * 2;
        drawCanvas.height = h * 2;
        redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || []);
      };

      baseImg.addEventListener('error', () => {
        if (!triedFallback && curPlan.fallbackImgUrl) {
          triedFallback = true;
          baseImg.src = curPlan.fallbackImgUrl;
        }
      });
      baseImg.addEventListener('load', syncOverlaySize);
      if (baseImg.complete) syncOverlaySize();

      if (ui.drawTool !== 'pin') {
        let activeStroke = null;
        const getPct = (e) => {
          const r = drawCanvas.getBoundingClientRect();
          const cx = e.touches ? e.touches[0].clientX : e.clientX;
          const cy = e.touches ? e.touches[0].clientY : e.clientY;
          return [
            Number(Math.max(0, Math.min(100, ((cx - r.left) / r.width) * 100)).toFixed(2)),
            Number(Math.max(0, Math.min(100, ((cy - r.top) / r.height) * 100)).toFixed(2))
          ];
        };
        drawCanvas.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          try { drawCanvas.setPointerCapture?.(e.pointerId); } catch (_) {}
          activeStroke = { tool: ui.drawTool, color: ui.drawColor, width: ui.drawWidth, pts: [getPct(e)] };
          redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || [], activeStroke);
        });
        drawCanvas.addEventListener('pointermove', (e) => {
          if (!activeStroke) return;
          e.preventDefault();
          activeStroke.pts.push(getPct(e));
          redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || [], activeStroke);
        });
        const finishStroke = () => {
          if (!activeStroke) return;
          const finalized = activeStroke;
          activeStroke = null;
          if (finalized.pts.length >= 2) {
            saveState((prev) => ({
              ...prev,
              planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, strokes: [...(p.strokes || []), finalized] } : p)
            }), 'stroke-add');
            const undoBtn = document.getElementById('btn-draw-undo');
            const nextPlan = getState().planNotes.find((p) => p.id === curPlan.id);
            if (undoBtn && nextPlan) undoBtn.textContent = `↺ 復原一筆 (${(nextPlan.strokes || []).length})`;
          }
        };
        drawCanvas.addEventListener('pointerup', finishStroke);
        drawCanvas.addEventListener('pointercancel', finishStroke);
      } else {
        baseImg.addEventListener('click', (e) => {
          const rect = baseImg.getBoundingClientRect();
          const xPct = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2));
          const yPct = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2));
          const nextNum = (curPlan.pins?.length || 0) + 1;
          openModal({
            title: `📌 新增圖面標註 #${nextNum}`,
            maxWidth: '440px',
            bodyHtml: `
              <div class="field" style="margin-bottom:10px;">
                <label for="pin-sys-sel">所屬機電系統</label>
                <select id="pin-sys-sel" class="select">
                  ${MEP_SYSTEMS.map((s) => `<option value="${s.code}" ${ui.activeSysCode === s.code ? 'selected' : ''}>${s.name}</option>`).join('')}
                </select>
              </div>
              <div class="field" style="margin-bottom:10px;">
                <label for="pin-status-sel">處理狀態</label>
                <select id="pin-status-sel" class="select"><option>待處理</option><option>追蹤中</option><option>已解決</option></select>
              </div>
              <div class="field"><label for="pin-note-txt">現場巡查說明</label><textarea id="pin-note-txt" class="textarea" rows="3" placeholder="輸入管線衝突、開孔預留或施工備註..."></textarea></div>
            `,
            footerHtml: `<button type="button" class="btn" id="pin-cancel">取消</button><button type="button" class="btn btn-primary" id="pin-save">加入標註</button>`,
            onMount: () => {
              document.getElementById('pin-cancel')?.addEventListener('click', closeModal);
              document.getElementById('pin-save')?.addEventListener('click', () => {
                const newPin = {
                  id: `PIN-${Date.now()}`, num: nextNum, xPct, yPct,
                  sysCode: document.getElementById('pin-sys-sel').value,
                  status: document.getElementById('pin-status-sel').value,
                  note: document.getElementById('pin-note-txt').value.trim() || '現場巡查註記'
                };
                saveState((prev) => ({
                  ...prev,
                  planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, pins: [...(p.pins || []), newPin] } : p)
                }), 'pin-add');
                closeModal();
                renderPlans(container, getState());
                toast(`已新增 #${nextNum} 巡查標註`, 'success');
              });
            }
          });
        });
      }
    }

    container.querySelectorAll('[data-open-pin]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const pin = curPlan?.pins?.find((x) => x.id === el.dataset.openPin);
        if (!pin) return;
        openModal({
          title: `📌 巡查點位 #${pin.num}`,
          maxWidth: '420px',
          bodyHtml: `
            <div class="field" style="margin-bottom:10px;"><label for="ep-status">狀態</label><select id="ep-status" class="select">${['待處理', '追蹤中', '已解決'].map((st) => `<option ${pin.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></div>
            <div class="field"><label for="ep-note">說明</label><textarea id="ep-note" class="textarea" rows="3">${escapeHtml(pin.note)}</textarea></div>
          `,
          footerHtml: `<button type="button" class="btn btn-danger" id="ep-del">刪除</button><button type="button" class="btn btn-primary" id="ep-save">儲存</button>`,
          onMount: () => {
            document.getElementById('ep-del')?.addEventListener('click', () => {
              saveState((prev) => ({ ...prev, planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, pins: p.pins.filter((x) => x.id !== pin.id) } : p) }), 'pin-del');
              closeModal();
              renderPlans(container, getState());
            });
            document.getElementById('ep-save')?.addEventListener('click', () => {
              const status = document.getElementById('ep-status').value;
              const note = document.getElementById('ep-note').value.trim();
              saveState((prev) => ({ ...prev, planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, pins: p.pins.map((x) => x.id === pin.id ? { ...x, status, note } : x) } : p) }), 'pin-edit');
              closeModal();
              renderPlans(container, getState());
            });
          }
        });
      });
    });

    document.getElementById('btn-plan-view-pdf')?.addEventListener('click', () => {
      if (curPlan?.driveUrl) {
        openReadOnlyDocViewer({ title: curPlan.title, url: curPlan.driveUrl, category: '施工平面圖' });
      }
    });
    document.getElementById('btn-plan-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-plan-export-png')?.addEventListener('click', () => {
      const imgEl = document.getElementById('plan-base-img');
      if (!imgEl || !curPlan) return;
      const canvas = document.createElement('canvas');
      canvas.width = imgEl.naturalWidth || 1200;
      canvas.height = imgEl.naturalHeight || 800;
      const ctx = canvas.getContext('2d');
      try {
        ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
        redrawStrokesOnCanvas(canvas, curPlan.strokes || []);
        (curPlan.pins || []).forEach((pin) => {
          const x = (pin.xPct / 100) * canvas.width;
          const y = (pin.yPct / 100) * canvas.height;
          const meta = getSystemMeta(pin.sysCode);
          ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2);
          ctx.fillStyle = meta.color; ctx.fill();
          ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(String(pin.num), x, y);
        });
        canvas.toBlob((blob) => {
          if (blob) downloadBlob(blob, `${curPlan.floor}_${curPlan.title}_標註.png`);
          toast('已匯出標註圖面 PNG', 'success');
        }, 'image/png');
      } catch (err) {
        // Cross-origin Drive image taints canvas.toBlob — export overlay annotation layer or print PDF cleanly
        const ovCanvas = document.createElement('canvas');
        ovCanvas.width = canvas.width;
        ovCanvas.height = canvas.height;
        redrawStrokesOnCanvas(ovCanvas, curPlan.strokes || []);
        ovCanvas.toBlob((blob) => {
          if (blob) downloadBlob(blob, `${curPlan.floor}_${curPlan.title}_手繪標註透明層.png`);
        }, 'image/png');
        toast('因雲端圖面跨域安全限制，已改存透明手繪標註層 PNG；若需含底圖建議使用「🖨 列印／另存 PDF」', 'info', 4500);
      }
    });
  } else {
    document.getElementById('ov-select')?.addEventListener('change', (e) => { ui.overlayProjectId = e.target.value; renderPlans(container, getState()); });
    document.getElementById('btn-ov-new')?.addEventListener('click', () => {
      const proj = {
        id: `OV-${Date.now()}`,
        name: `疊圖專案 #${state.overlayProjects.length + 1}`,
        layers: [
          { id: 'L1', name: '電力系統 (EL)', color: '#d97706', visible: true, opacity: 0.75, dx: 0, dy: 0 },
          { id: 'L2', name: '空調排煙 (HV)', color: '#0d9488', visible: true, opacity: 0.75, dx: 0, dy: 0 },
          { id: 'L3', name: '消防管線 (FW)', color: '#dc2626', visible: true, opacity: 0.75, dx: 0, dy: 0 }
        ]
      };
      saveState((prev) => ({ ...prev, overlayProjects: [proj, ...prev.overlayProjects] }), 'ov-new');
      ui.overlayProjectId = proj.id;
      renderPlans(container, getState());
    });

    document.getElementById('btn-ov-load-real')?.addEventListener('click', () => {
      const floor = ui.driveFloorFilter === 'ALL' ? '10F' : ui.driveFloorFilter;
      const flDocs = realCatalog.filter((d) => d.floor === floor);
      const baseD = flDocs.find((d) => /CSD/.test(d.title) && !/EQ/.test(d.title)) || flDocs[0] || realCatalog[0];
      const elD = flDocs.find((d) => d.system === '電力系統');
      const hvD = flDocs.find((d) => d.system === '空調排煙');
      const fwD = flDocs.find((d) => d.system === '消防系統');
      const id = `OV-REAL-${Date.now()}`;
      const proj = {
        id,
        name: `${floor} 本案實際施工圖多系統疊圖`,
        baseUrl: baseD?.imgUrl || '',
        layers: [
          { id: 'L1', name: `電力圖 (${elD ? elD.title.slice(0, 14) : '待上傳'})`, color: '#d97706', visible: Boolean(elD), opacity: 0.65, dx: 0, dy: 0, url: elD?.imgUrl || '' },
          { id: 'L2', name: `空調圖 (${hvD ? hvD.title.slice(0, 14) : '待上傳'})`, color: '#0d9488', visible: Boolean(hvD), opacity: 0.65, dx: 0, dy: 0, url: hvD?.imgUrl || '' },
          { id: 'L3', name: `消防圖 (${fwD ? fwD.title.slice(0, 14) : '待上傳'})`, color: '#dc2626', visible: Boolean(fwD), opacity: 0.65, dx: 0, dy: 0, url: fwD?.imgUrl || '' }
        ]
      };
      saveState((prev) => ({ ...prev, overlayProjects: [proj, ...prev.overlayProjects] }), 'ov-real');
      ui.overlayProjectId = id;
      renderPlans(container, getState());
      toast(`已載入 ${floor} 實際施工圖組進行疊圖！`, 'success');
    });

    const curProj = state.overlayProjects.find((p) => p.id === ui.overlayProjectId);
    if (curProj) {
      document.getElementById('ov-base-upload')?.addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const dataUrl = await fileToImageDataUrl(f);
        await idbSet(`ov_base_${curProj.id}`, dataUrl);
        renderPlans(container, getState());
      });
      container.querySelectorAll('[data-ov-upload]').forEach((inp) => {
        inp.addEventListener('change', async (e) => {
          const idx = Number(inp.dataset.ovUpload);
          const f = e.target.files?.[0];
          if (!f) return;
          const dataUrl = await fileToImageDataUrl(f);
          await idbSet(`ov_layer_${curProj.id}_${curProj.layers[idx].id}`, dataUrl);
          renderPlans(container, getState());
        });
      });
      const updateLayerProp = (idx, patch) => {
        saveState((prev) => ({
          ...prev,
          overlayProjects: prev.overlayProjects.map((p) => p.id === curProj.id ? { ...p, layers: p.layers.map((l, i) => i === idx ? { ...l, ...patch } : l) } : p)
        }), 'ov-prop');
        renderPlans(container, getState());
      };
      container.querySelectorAll('[data-ov-vis]').forEach((cb) => cb.addEventListener('change', () => updateLayerProp(Number(cb.dataset.ovVis), { visible: cb.checked })));
      container.querySelectorAll('[data-ov-alpha]').forEach((rg) => rg.addEventListener('change', () => updateLayerProp(Number(rg.dataset.ovAlpha), { opacity: Number(rg.value) })));
    }
  }
}
