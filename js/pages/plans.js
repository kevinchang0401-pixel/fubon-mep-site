import { MEP_SYSTEMS, getSystemMeta, BOARD_FLOORS } from '../config.js';
import { getState, saveState, idbGet, idbSet } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, compressImageFile, openModal, closeModal, downloadBlob, openReadOnlyDocViewer, nowTimestamp
} from '../utils.js';

const ui = {
  subTab: 'pins', // pins | overlay
  selectedPlanId: '',
  activeSysCode: 'EL',
  filterPinSys: 'ALL',
  listStatusFilter: 'ALL', // ALL | OPEN | RESOLVED
  zoom: 1,
  drawTool: 'browse', // browse | select | pen | highlight | rect | pin
  drawColor: '#dc2626',
  drawWidth: 3,
  driveFloorFilter: '10F',
  driveSysFilter: 'ALL',
  highlightedId: '',
  overlayProjectId: ''
};

// Per-plan Undo / Redo history stacks (max 30 actions per plan)
const planHistoryMap = new Map();
let pendingPhotoTarget = null; // { kind: 'pin'|'stroke', id: string }

function getHistory(planId) {
  if (!planHistoryMap.has(planId)) {
    planHistoryMap.set(planId, { undo: [], redo: [] });
  }
  return planHistoryMap.get(planId);
}

function clonePlanSnapshot(plan) {
  return {
    pins: JSON.parse(JSON.stringify(plan?.pins || [])),
    strokes: JSON.parse(JSON.stringify(plan?.strokes || []))
  };
}

function normalizeStrokes(strokes = []) {
  return (Array.isArray(strokes) ? strokes : []).map((st, idx) => ({
    ...st,
    id: st?.id || `STK-INIT-${idx + 1}`,
    num: Number(st?.num || idx + 1),
    status: st?.status || '待處理',
    note: st?.note || '',
    photo: st?.photo || '',
    photoId: st?.photoId || '',
    createdAt: st?.createdAt || '',
    resolvedAt: st?.resolvedAt || '',
    updatedBy: st?.updatedBy || ''
  }));
}

function isResolvedStatus(st) {
  const s = String(st || '').trim();
  return s === '已解決' || s === '已銷案';
}

function openZoomablePhotoModal(src, title = '缺失照片放大檢視') {
  if (!src) return;
  let imgZoom = 1;
  openModal({
    title: `🔍 ${title}`,
    maxWidth: '920px',
    bodyHtml: `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
        <span style="font-size:0.78rem;color:var(--text-secondary);">點擊按鈕或使用滑鼠滾輪縮放照片（可拖曳捲動檢視細節）</span>
        <div class="chips-row">
          <button type="button" class="btn btn-sm" id="zp-out">🔍− 縮小</button>
          <span class="pill pill-gray mono" id="zp-lbl">100%</span>
          <button type="button" class="btn btn-sm" id="zp-in">🔍+ 放大</button>
          <button type="button" class="btn btn-sm" id="zp-reset">↺ 100%</button>
        </div>
      </div>
      <div id="zp-wrap" style="max-height:70vh;overflow:auto;border:1px solid var(--border);border-radius:10px;background:#0f172a;text-align:center;padding:8px;">
        <img id="zp-img" src="${escapeHtml(src)}" alt="${escapeHtml(title)}" style="width:100%;max-width:none;height:auto;border-radius:6px;transition:width 0.12s ease;" />
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-primary" id="zp-close">關閉</button>`,
    onMount: () => {
      const img = document.getElementById('zp-img');
      const lbl = document.getElementById('zp-lbl');
      const wrap = document.getElementById('zp-wrap');
      const apply = () => {
        if (img) img.style.width = `${Math.round(imgZoom * 100)}%`;
        if (lbl) lbl.textContent = `${Math.round(imgZoom * 100)}%`;
      };
      document.getElementById('zp-in')?.addEventListener('click', () => { imgZoom = Math.min(4, +(imgZoom + 0.35).toFixed(2)); apply(); });
      document.getElementById('zp-out')?.addEventListener('click', () => { imgZoom = Math.max(0.5, +(imgZoom - 0.35).toFixed(2)); apply(); });
      document.getElementById('zp-reset')?.addEventListener('click', () => { imgZoom = 1; apply(); });
      document.getElementById('zp-close')?.addEventListener('click', closeModal);
      wrap?.addEventListener('wheel', (e) => {
        e.preventDefault();
        imgZoom = e.deltaY < 0 ? Math.min(4, +(imgZoom + 0.2).toFixed(2)) : Math.max(0.5, +(imgZoom - 0.2).toFixed(2));
        apply();
      }, { passive: false });
    }
  });
}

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
      { id: 'PIN-INIT-1', num: 1, xPct: 38, yPct: 36, sysCode: 'HV', status: '追蹤中', note: 'AB區主風管與照明線槽介面巡查標註（可直接點擊定位、附加現場照片、誤畫復原或一鍵已解決銷案）', photo: '' }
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

function getStrokeBounds(st) {
  const pts = Array.isArray(st?.pts) ? st.pts : [];
  if (!pts.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, cx: 0, cy: 0 };
  let minX = 100, minY = 100, maxX = 0, maxY = 0;
  pts.forEach(([x, y]) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  });
  return { minX, minY, maxX, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

function pointToSegDistSq(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-6) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return (px - cx) * (px - cx) + (py - cy) * (py - cy);
}

function hitTestStroke(strokes, xPct, yPct) {
  const tolSq = 3.8 * 3.8;
  for (let i = strokes.length - 1; i >= 0; i -= 1) {
    const st = strokes[i];
    const pts = st.pts || [];
    if (!pts.length) continue;
    if (st.tool === 'rect' && pts.length >= 2) {
      const b = getStrokeBounds(st);
      if (xPct >= b.minX - 2.5 && xPct <= b.maxX + 2.5 && yPct >= b.minY - 2.5 && yPct <= b.maxY + 2.5) {
        return st;
      }
    }
    for (let j = 0; j < pts.length; j += 1) {
      const p0 = pts[j];
      const p1 = pts[Math.min(j + 1, pts.length - 1)];
      if (pointToSegDistSq(xPct, yPct, p0[0], p0[1], p1[0], p1[1]) <= tolSq) {
        return st;
      }
    }
  }
  return null;
}

function redrawStrokesOnCanvas(canvas, strokes = [], draftStroke = null, highlightedId = '', pins = []) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const drawOne = (st, idx, isDraft = false) => {
    if (!st || !st.pts || !st.pts.length) return;
    const resolved = !isDraft && isResolvedStatus(st.status);
    const isHl = !isDraft && highlightedId && st.id === highlightedId;

    ctx.save();
    ctx.strokeStyle = resolved ? '#10b981' : (st.color || '#dc2626');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = (st.width || 3) * (w / 900);
    if (st.tool === 'highlight') {
      ctx.globalAlpha = resolved ? 0.25 : 0.36;
      ctx.lineWidth = (st.width || 3) * 4 * (w / 900);
    } else if (resolved) {
      ctx.globalAlpha = 0.65;
      ctx.setLineDash([8 * (w / 900), 6 * (w / 900)]);
    }

    if (st.tool === 'rect' && st.pts.length >= 2) {
      const p0 = st.pts[0];
      const p1 = st.pts[st.pts.length - 1];
      ctx.strokeRect((p0[0] / 100) * w, (p0[1] / 100) * h, ((p1[0] - p0[0]) / 100) * w, ((p1[1] - p0[1]) / 100) * h);
    } else {
      ctx.beginPath();
      ctx.moveTo((st.pts[0][0] / 100) * w, (st.pts[0][1] / 100) * h);
      for (let i = 1; i < st.pts.length; i += 1) {
        ctx.lineTo((st.pts[i][0] / 100) * w, (st.pts[i][1] / 100) * h);
      }
      ctx.stroke();
    }
    ctx.restore();

    if (!isDraft) {
      const b = getStrokeBounds(st);
      const scale = Math.max(0.9, w / 900);
      const bx = (b.minX / 100) * w;
      const by = (b.minY / 100) * h;

      // Highlight halo around selected stroke
      if (isHl) {
        const pad = 10 * scale;
        const rx = Math.max(4, bx - pad);
        const ry = Math.max(4, by - pad);
        const rw = Math.max(28 * scale, ((b.maxX - b.minX) / 100) * w + pad * 2);
        const rh = Math.max(28 * scale, ((b.maxY - b.minY) / 100) * h + pad * 2);
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 4 * scale;
        ctx.setLineDash([10 * scale, 5 * scale]);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fillRect(rx, ry, rw, rh);
        ctx.restore();
      }

      // Draw crisp S1 / ✓S1 pill label at stroke origin
      const lbl = `${resolved ? '✓' : ''}S${st.num || idx + 1}`;
      ctx.save();
      ctx.font = `bold ${Math.round(12 * scale)}px sans-serif`;
      const tw = ctx.measureText(lbl).width + 10 * scale;
      const th = 19 * scale;
      const lx = Math.max(4, Math.min(w - tw - 4, bx - 4 * scale));
      const ly = Math.max(4, by - th - 3 * scale);
      ctx.fillStyle = isHl ? '#f59e0b' : (resolved ? '#059669' : (st.color || '#dc2626'));
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, ly, tw, th, 6 * scale);
      else ctx.rect(lx, ly, tw, th);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, lx + tw / 2, ly + th / 2);
      ctx.restore();
    }
  };

  strokes.forEach((st, idx) => drawOne(st, idx, false));
  if (draftStroke) drawOne(draftStroke, strokes.length, true);

  // Highlight ring around selected pin on canvas
  if (highlightedId) {
    const pin = (pins || []).find((p) => p.id === highlightedId);
    if (pin) {
      const px = (pin.xPct / 100) * w;
      const py = (pin.yPct / 100) * h;
      const scale = Math.max(0.9, w / 900);
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 26 * scale, 0, Math.PI * 2);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 4 * scale;
      ctx.setLineDash([7 * scale, 4 * scale]);
      ctx.stroke();
      ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.fill();
      ctx.restore();
    }
  }
}

function openPhotoLightbox(title, src) {
  if (!src) return;
  openModal({
    title: `📷 現場巡查缺失照片｜${title}`,
    maxWidth: '720px',
    bodyHtml: `
      <div style="text-align:center;">
        <img src="${escapeHtml(src)}" alt="現場缺失照片" style="max-width:100%;max-height:70vh;border-radius:8px;border:1px solid var(--border);" />
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-navy" id="btn-lb-close">關閉檢視</button>`,
    onMount: () => document.getElementById('btn-lb-close')?.addEventListener('click', closeModal)
  });
}

async function resolveItemPhotos(items = []) {
  const map = {};
  for (const it of items) {
    if (it.photo) {
      map[it.id] = it.photo;
    } else if (it.photoId) {
      const stored = await idbGet(it.photoId);
      if (stored) map[it.id] = stored;
    }
  }
  return map;
}

function trimJsonForSheet(arr, maxLen = 45000) {
  const full = JSON.stringify(arr || []);
  if (full.length <= maxLen) return full;
  // Strip inline base64 photos to stay within Google Sheets 50k char cell limit while keeping IDB local photos intact
  const stripped = (arr || []).map((x) => ({
    ...x,
    photo: (x.photo && x.photo.startsWith('data:')) ? '' : (x.photo || '')
  }));
  return JSON.stringify(stripped).slice(0, maxLen);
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
    const rawPlan = (getState().planNotes || []).find((p) => p.id === ui.selectedPlanId) || null;
    const curPlan = rawPlan
      ? { ...rawPlan, strokes: normalizeStrokes(rawPlan.strokes), pins: rawPlan.pins || [] }
      : null;

    const planImg = curPlan
      ? (curPlan.imageUrl || curPlan.imageDataUrl || await idbGet(`plan_${curPlan.id}`))
      : null;

    const allPins = curPlan ? curPlan.pins : [];
    const allStrokes = curPlan ? curPlan.strokes : [];
    const photoMap = curPlan ? await resolveItemPhotos([...allPins, ...allStrokes]) : {};

    const visiblePins = allPins.filter((pin) => {
      if (ui.filterPinSys !== 'ALL' && pin.sysCode !== ui.filterPinSys) return false;
      if (ui.listStatusFilter === 'OPEN' && isResolvedStatus(pin.status)) return false;
      if (ui.listStatusFilter === 'RESOLVED' && !isResolvedStatus(pin.status)) return false;
      return true;
    });
    const visibleStrokes = allStrokes.filter((st) => {
      if (ui.listStatusFilter === 'OPEN' && isResolvedStatus(st.status)) return false;
      if (ui.listStatusFilter === 'RESOLVED' && !isResolvedStatus(st.status)) return false;
      return true;
    });

    const hist = curPlan ? getHistory(curPlan.id) : { undo: [], redo: [] };
    const openCnt = allPins.filter((p) => !isResolvedStatus(p.status)).length + allStrokes.filter((s) => !isResolvedStatus(s.status)).length;
    const resolvedCnt = (allPins.length + allStrokes.length) - openCnt;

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
        <div class="filter-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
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
              <button type="button" class="btn btn-sm btn-primary" id="btn-plan-save">💾 存檔巡查紀錄${curPlan.dirty ? ' *' : ''}</button>
              ${(!curPlan.driveUrl || state.settings.isAdminUnlocked) ? `
                <button type="button" class="btn btn-sm btn-success" id="btn-plan-export-png">⬇ 匯出標註</button>
                <button type="button" class="btn btn-sm" id="btn-plan-print">🖨 列印圖面</button>
              ` : `<span class="pill pill-gray" style="font-size:0.74rem;">🔒 禁止下載原圖</span>`}
            </div>
          ` : ''}
        </div>

        ${curPlan ? `
          <div class="filter-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <div class="chips-row scroll-strip">
              <span style="font-size:0.78rem;font-weight:700;">工具：</span>
              ${[
                { id: 'browse', label: '🔍 瀏覽縮放(不畫線)' },
                { id: 'select', label: '👆 選取筆跡' },
                { id: 'pen', label: '✏️ 畫筆手繪' },
                { id: 'highlight', label: '🖍️ 螢光標記' },
                { id: 'rect', label: '▭ 框選標記' },
                { id: 'pin', label: '📌 釘選點位' }
              ].map((t) => `<button type="button" class="chip-btn ${ui.drawTool === t.id ? 'active' : ''}" data-draw-tool="${t.id}">${t.label}</button>`).join('')}
              <span style="width:1px;height:20px;background:var(--border);margin:0 2px;"></span>
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-out" title="縮小圖面">🔍−</button>
              <span class="pill pill-gray mono" id="plan-zoom-lbl" style="font-size:0.74rem;">${Math.round(ui.zoom * 100)}%</span>
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-in" title="放大圖面">🔍+</button>
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-reset" title="重設為 100%">↺</button>
              <span style="width:1px;height:20px;background:var(--border);margin:0 2px;"></span>
              ${['#dc2626', '#d97706', '#00876b', '#0284c7', '#0b151e'].map((col) => `
                <button type="button" class="plan-color-dot ${ui.drawColor === col ? 'active' : ''}" style="background:${col};" data-draw-color="${col}" aria-label="顏色"></button>
              `).join('')}
              <button type="button" class="btn btn-sm" id="btn-draw-undo" title="復原上一個動作（含誤畫刪除／銷案／手繪）">↺ 復原 (${hist.undo.length})</button>
              <button type="button" class="btn btn-sm" id="btn-draw-redo" ${!hist.redo.length ? 'disabled' : ''}>↪ 重做 (${hist.redo.length})</button>
              <button type="button" class="btn btn-sm btn-ghost" id="btn-draw-clear">🧹 清空</button>
            </div>
            <select id="pin-filter-sys" class="select" style="max-width:170px;">
              <option value="ALL">全部系統圖釘 (${allPins.length})</option>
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
        <input type="file" id="plan-item-photo-input" accept="image/*" class="hidden" />
        <div class="split-2col split-2col-plan">
          <div class="plan-stage-wrap" id="plan-stage-wrap" style="overflow:auto;">
            <div class="plan-canvas-box" id="plan-stage-box" style="width:${ui.zoom === 1 ? 'min(100%, 920px)' : `${Math.round(920 * ui.zoom)}px`};">
              <img src="${escapeHtml(planImg)}" referrerpolicy="no-referrer" id="plan-base-img" alt="${escapeHtml(curPlan.title)}"
                draggable="false" oncontextmenu="return false"
                style="width:100%;height:auto;display:block;border-radius:4px;user-select:none;-webkit-user-drag:none;" />
              <canvas id="plan-draw-canvas" class="plan-draw-overlay"
                style="pointer-events:${ui.drawTool === 'pin' ? 'none' : 'auto'};cursor:${ui.drawTool === 'browse' ? 'grab' : (ui.drawTool === 'select' ? 'pointer' : 'crosshair')};"></canvas>
              ${visiblePins.map((pin) => {
                const meta = getSystemMeta(pin.sysCode);
                const resolved = isResolvedStatus(pin.status);
                const isHl = ui.highlightedId === pin.id;
                return `
                  <button type="button" class="plan-pin" data-open-pin="${escapeHtml(pin.id)}"
                    style="left:${pin.xPct}%;top:${pin.yPct}%;background:${resolved ? '#10b981' : meta.color};${isHl ? 'transform:translate(-50%,-50%) scale(1.28);box-shadow:0 0 0 4px #f59e0b;' : ''}"
                    title="#${pin.num} ${escapeHtml(pin.note)}">${resolved ? '✓' : pin.num}</button>
                `;
              }).join('')}
            </div>
          </div>

          <div class="card">
            <div class="card-header" style="flex-direction:column;align-items:stretch;gap:8px;">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                <h3 class="card-title">📓 缺失筆記本 ＆ 照片預覽 (${allPins.length} 點｜${allStrokes.length} 筆)</h3>
                <span class="mono" style="font-size:0.74rem;color:var(--text-muted);">${curPlan.savedAt ? `已存：${escapeHtml(curPlan.savedAt)}` : '尚有變更未雲端存檔'}</span>
              </div>
              <div class="chips-row">
                <button type="button" class="chip-btn ${ui.listStatusFilter === 'ALL' ? 'active' : ''}" data-lst-flt="ALL">全部 (${allPins.length + allStrokes.length})</button>
                <button type="button" class="chip-btn ${ui.listStatusFilter === 'OPEN' ? 'active' : ''}" data-lst-flt="OPEN">🔴 待解決 (${openCnt})</button>
                <button type="button" class="chip-btn ${ui.listStatusFilter === 'RESOLVED' ? 'active' : ''}" data-lst-flt="RESOLVED">✅ 已解決 (${resolvedCnt})</button>
              </div>
            </div>
            ${(() => {
              const allCombined = [...allStrokes.map((s) => ({ ...s, _kind: 'stroke' })), ...allPins.map((p) => ({ ...p, _kind: 'pin' }))];
              const picked = allCombined.find((x) => x.id === ui.highlightedId) || allCombined.find((x) => photoMap[x.id]);
              if (!picked) return '';
              const pSrc = photoMap[picked.id] || '';
              const tag = picked._kind === 'stroke' ? `✏️ S${picked.num}` : `📌 #${picked.num}`;
              return `
                <div style="margin:8px 12px 0;padding:10px;border-radius:10px;background:#f8fafc;border:1.5px solid #cbd5e1;" id="plan-notebook-preview">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
                    <strong style="font-size:0.84rem;color:var(--brand-navy);">📸 筆記本焦點預覽：${escapeHtml(tag)}</strong>
                    <div class="chips-row">
                      ${pSrc ? `<button type="button" class="btn btn-sm btn-primary" data-view-photo="${escapeHtml(picked.id)}">🔍 放大照片</button>` : ''}
                    </div>
                  </div>
                  ${pSrc
                    ? `<img src="${escapeHtml(pSrc)}" data-view-photo="${escapeHtml(picked.id)}" alt="缺失預覽" style="width:100%;max-height:210px;object-fit:contain;background:#0f172a;border-radius:8px;cursor:zoom-in;margin-bottom:6px;" title="點擊放大檢視細節" />`
                    : `<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:0.78rem;background:#fff;border:1px dashed #cbd5e1;border-radius:8px;margin-bottom:6px;">此筆缺失尚未附加現場照片</div>`}
                  <div style="font-size:0.8rem;color:var(--text-primary);">${escapeHtml(picked.note || '（無文字說明）')}</div>
                </div>
              `;
            })()}
            <div class="card-body" style="max-height:54vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
              ${(visiblePins.length + visibleStrokes.length) ? `
                ${visibleStrokes.map((st, idx) => {
                  const resolved = isResolvedStatus(st.status);
                  const isHl = ui.highlightedId === st.id;
                  const toolName = st.tool === 'highlight' ? '螢光' : (st.tool === 'rect' ? '框選' : '畫筆');
                  const photoSrc = photoMap[st.id] || '';
                  return `
                    <div data-item-card="${escapeHtml(st.id)}" style="border:1.5px solid ${isHl ? '#f59e0b' : 'var(--border)'};border-radius:10px;padding:9px 10px;border-left:4px solid ${resolved ? '#10b981' : (st.color || '#dc2626')};background:${isHl ? '#fffbeb' : (resolved ? '#f0fdf4' : '#fff')};">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                        <strong class="mono" style="font-size:0.84rem;">✏️ S${st.num || idx + 1} · ${toolName}</strong>
                        <span class="pill ${resolved ? 'pill-green' : 'pill-red'}" style="font-size:0.7rem;">${resolved ? '✅ 已解決' : escapeHtml(st.status)}</span>
                      </div>
                      <div style="font-size:0.82rem;color:${st.note ? 'var(--text-primary)' : 'var(--text-muted)'};margin-bottom:6px;${resolved ? 'text-decoration:line-through;opacity:0.75;' : ''}">
                        ${escapeHtml(st.note || '（尚未補充缺失說明，點「✏️ 說明」填寫或附加現場照片）')}
                      </div>
                      ${photoSrc ? `
                        <div style="margin-bottom:6px;">
                          <img src="${escapeHtml(photoSrc)}" data-view-photo="${escapeHtml(st.id)}" alt="缺失照片" style="width:100%;max-height:110px;object-fit:cover;border-radius:6px;border:1px solid var(--border);cursor:pointer;" title="點擊放大檢視照片" />
                        </div>
                      ` : ''}
                      <div class="chips-row" style="gap:4px;">
                        <button type="button" class="btn btn-sm" data-locate-item="${escapeHtml(st.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">🎯 定位在哪</button>
                        <button type="button" class="btn btn-sm ${resolved ? '' : 'btn-success'}" data-toggle-item="stroke:${escapeHtml(st.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">${resolved ? '↺ 重開' : '✅ 已解決銷案'}</button>
                        <button type="button" class="btn btn-sm" data-attach-photo="stroke:${escapeHtml(st.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">📷 ${photoSrc ? '換照片' : '附照片'}</button>
                        <button type="button" class="btn btn-sm" data-edit-item="stroke:${escapeHtml(st.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">✏️ 說明</button>
                        <button type="button" class="btn btn-sm btn-ghost" data-del-item="stroke:${escapeHtml(st.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;color:var(--status-red);" title="誤畫刪除此筆">🗑️ 誤畫刪除</button>
                      </div>
                    </div>
                  `;
                }).join('')}
                ${visiblePins.map((pin) => {
                  const meta = getSystemMeta(pin.sysCode);
                  const resolved = isResolvedStatus(pin.status);
                  const isHl = ui.highlightedId === pin.id;
                  const photoSrc = photoMap[pin.id] || '';
                  return `
                    <div data-item-card="${escapeHtml(pin.id)}" style="border:1.5px solid ${isHl ? '#f59e0b' : 'var(--border)'};border-radius:10px;padding:9px 10px;border-left:4px solid ${resolved ? '#10b981' : meta.color};background:${isHl ? '#fffbeb' : (resolved ? '#f0fdf4' : '#fff')};">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;">
                        <strong class="mono" style="font-size:0.84rem;">📌 #${pin.num} · ${escapeHtml(meta.short)}</strong>
                        <span class="pill ${resolved ? 'pill-green' : 'pill-red'}" style="font-size:0.7rem;">${resolved ? '✅ 已解決' : escapeHtml(pin.status)}</span>
                      </div>
                      <div style="font-size:0.82rem;margin-bottom:6px;${resolved ? 'text-decoration:line-through;opacity:0.75;' : ''}">${escapeHtml(pin.note || '（無文字說明）')}</div>
                      ${photoSrc ? `
                        <div style="margin-bottom:6px;">
                          <img src="${escapeHtml(photoSrc)}" data-view-photo="${escapeHtml(pin.id)}" alt="缺失照片" style="width:100%;max-height:110px;object-fit:cover;border-radius:6px;border:1px solid var(--border);cursor:pointer;" title="點擊放大檢視照片" />
                        </div>
                      ` : ''}
                      <div class="chips-row" style="gap:4px;">
                        <button type="button" class="btn btn-sm" data-locate-item="${escapeHtml(pin.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">🎯 定位在哪</button>
                        <button type="button" class="btn btn-sm ${resolved ? '' : 'btn-success'}" data-toggle-item="pin:${escapeHtml(pin.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">${resolved ? '↺ 重開' : '✅ 已解決銷案'}</button>
                        <button type="button" class="btn btn-sm" data-attach-photo="pin:${escapeHtml(pin.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">📷 ${photoSrc ? '換照片' : '附照片'}</button>
                        <button type="button" class="btn btn-sm" data-edit-item="pin:${escapeHtml(pin.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;">✏️ 說明</button>
                        <button type="button" class="btn btn-sm btn-ghost" data-del-item="pin:${escapeHtml(pin.id)}" style="min-height:26px;padding:2px 7px;font-size:0.72rem;color:var(--status-red);">🗑️ 刪除</button>
                      </div>
                    </div>
                  `;
                }).join('')}
              ` : `<p style="color:var(--text-muted);font-size:0.84rem;margin:0;">切換「✏️ 畫筆手繪／🖍️ 螢光／▭ 框選」在實際圖面上標記後，右側會自動條列每一筆筆跡，可隨時「🎯 定位在哪」「📷 附照片」「✅ 已解決銷案」或「🗑️ 誤畫刪除」。</p>`}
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
    // Overlay Comparison Tab (kept intact)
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
      ui.highlightedId = '';
      renderPlans(container, getState());
      toast(`已套入實際圖面：${newPlan.title}`, 'success');
    });

    document.getElementById('plan-select')?.addEventListener('change', (e) => { ui.selectedPlanId = e.target.value; ui.highlightedId = ''; renderPlans(container, getState()); });
    document.getElementById('pin-filter-sys')?.addEventListener('change', (e) => { ui.filterPinSys = e.target.value; renderPlans(container, getState()); });
    container.querySelectorAll('[data-lst-flt]').forEach((b) => b.addEventListener('click', () => { ui.listStatusFilter = b.dataset.lstFlt; renderPlans(container, getState()); }));
    container.querySelectorAll('[data-pin-sys]').forEach((b) => b.addEventListener('click', () => { ui.activeSysCode = b.dataset.pinSys; renderPlans(container, getState()); }));
    container.querySelectorAll('[data-draw-tool]').forEach((b) => b.addEventListener('click', () => { ui.drawTool = b.dataset.drawTool; renderPlans(container, getState()); }));
    container.querySelectorAll('[data-draw-color]').forEach((b) => b.addEventListener('click', () => { ui.drawColor = b.dataset.drawColor; renderPlans(container, getState()); }));

    const rawCur = getState().planNotes.find((p) => p.id === ui.selectedPlanId);
    const curPlan = rawCur ? { ...rawCur, strokes: normalizeStrokes(rawCur.strokes), pins: rawCur.pins || [] } : null;

    const mutateCurPlan = (mutatorFn, reason = 'plan-edit') => {
      if (!curPlan) return;
      const h = getHistory(curPlan.id);
      h.undo.push(clonePlanSnapshot(curPlan));
      if (h.undo.length > 30) h.undo.shift();
      h.redo = [];
      saveState((prev) => ({
        ...prev,
        planNotes: prev.planNotes.map((p) => {
          if (p.id !== curPlan.id) return p;
          const draft = { ...clonePlanSnapshot({ pins: p.pins, strokes: normalizeStrokes(p.strokes) }), dirty: true };
          mutatorFn(draft);
          return { ...p, pins: draft.pins, strokes: draft.strokes, dirty: true };
        })
      }), reason);
    };

    // Undo / Redo / Clear
    document.getElementById('btn-draw-undo')?.addEventListener('click', () => {
      if (!curPlan) return;
      const h = getHistory(curPlan.id);
      if (!h.undo.length) {
        if ((curPlan.strokes || []).length) {
          mutateCurPlan((d) => { d.strokes = d.strokes.slice(0, -1); }, 'stroke-undo');
          renderPlans(container, getState());
          return;
        }
        toast('尚無可復原之上一個動作', 'info', 1600);
        return;
      }
      const prevSnap = h.undo.pop();
      h.redo.push(clonePlanSnapshot(curPlan));
      saveState((prev) => ({
        ...prev,
        planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, pins: prevSnap.pins, strokes: prevSnap.strokes, dirty: true } : p)
      }), 'plan-undo');
      renderPlans(container, getState());
      toast('已復原上一個動作', 'info', 1400);
    });

    document.getElementById('btn-draw-redo')?.addEventListener('click', () => {
      if (!curPlan) return;
      const h = getHistory(curPlan.id);
      if (!h.redo.length) return;
      const nextSnap = h.redo.pop();
      h.undo.push(clonePlanSnapshot(curPlan));
      saveState((prev) => ({
        ...prev,
        planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, pins: nextSnap.pins, strokes: nextSnap.strokes, dirty: true } : p)
      }), 'plan-redo');
      renderPlans(container, getState());
    });

    document.getElementById('btn-draw-clear')?.addEventListener('click', () => {
      if (!curPlan || !(curPlan.strokes || []).length) return;
      mutateCurPlan((d) => { d.strokes = []; }, 'stroke-clear');
      renderPlans(container, getState());
      toast('已清空手繪線條（誤按可點「↺ 復原上一步」救回）', 'info', 2200);
    });

    // Save & sync plan inspection record to Google Sheets
    document.getElementById('btn-plan-save')?.addEventListener('click', async () => {
      if (!curPlan) return;
      const actor = getState().settings?.userName || '現場工程師';
      const ts = nowTimestamp();
      saveState((prev) => ({
        ...prev,
        planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, dirty: false, savedAt: ts } : p)
      }), 'plan-save-local');

      toast('正在儲存巡查筆跡、點位並同步至試算表...', 'info', 1800);
      const res = await postToGas({
        action: 'saveRecord',
        sheetName: '平面巡查紀錄',
        record: {
          id: curPlan.id,
          floor: curPlan.floor || '',
          title: curPlan.title || '',
          imageUrl: curPlan.imageUrl || '',
          driveUrl: curPlan.driveUrl || '',
          pinsJson: trimJsonForSheet(curPlan.pins),
          strokesJson: trimJsonForSheet(curPlan.strokes),
          updatedBy: actor,
          updatedAt: ts
        }
      });
      renderPlans(container, getState());
      toast(res.queued ? '已安全存檔本機（待連網自動同步雲端）' : '✅ 已存檔巡查點位／筆跡並同步 Google 試算表！', res.queued ? 'warn' : 'success', 3200);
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
        ui.highlightedId = '';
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
        redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || [], null, ui.highlightedId, curPlan.pins || []);
      };

      baseImg.addEventListener('error', () => {
        if (!triedFallback && curPlan.fallbackImgUrl) {
          triedFallback = true;
          baseImg.src = curPlan.fallbackImgUrl;
        }
      });
      baseImg.addEventListener('load', syncOverlaySize);
      if (baseImg.complete) syncOverlaySize();

      const applyStageZoom = (nextZoom) => {
        ui.zoom = Math.max(0.75, Math.min(3.5, +Number(nextZoom).toFixed(2)));
        const box = document.getElementById('plan-stage-box');
        const lbl = document.getElementById('plan-zoom-lbl');
        if (box) box.style.width = ui.zoom === 1 ? 'min(100%, 920px)' : `${Math.round(920 * ui.zoom)}px`;
        if (lbl) lbl.textContent = `${Math.round(ui.zoom * 100)}%`;
        requestAnimationFrame(syncOverlaySize);
      };
      document.getElementById('btn-plan-zoom-in')?.addEventListener('click', () => applyStageZoom(ui.zoom + 0.25));
      document.getElementById('btn-plan-zoom-out')?.addEventListener('click', () => applyStageZoom(ui.zoom - 0.25));
      document.getElementById('btn-plan-zoom-reset')?.addEventListener('click', () => applyStageZoom(1));

      const stageWrap = document.getElementById('plan-stage-wrap');
      if (ui.drawTool === 'browse' && stageWrap) {
        stageWrap.addEventListener('wheel', (e) => {
          if (e.ctrlKey || Math.abs(e.deltaY) > 0) {
            e.preventDefault();
            applyStageZoom(e.deltaY < 0 ? ui.zoom + 0.15 : ui.zoom - 0.15);
          }
        }, { passive: false });
      }

      if (ui.drawTool === 'browse' || ui.drawTool === 'select') {
        let panStart = null;
        let didPan = false;
        drawCanvas.addEventListener('pointerdown', (e) => {
          if (ui.drawTool !== 'browse' || !stageWrap) return;
          panStart = { x: e.clientX, y: e.clientY, sl: stageWrap.scrollLeft, st: stageWrap.scrollTop };
          didPan = false;
          drawCanvas.style.cursor = 'grabbing';
        });
        drawCanvas.addEventListener('pointermove', (e) => {
          if (!panStart || !stageWrap) return;
          const dx = e.clientX - panStart.x;
          const dy = e.clientY - panStart.y;
          if (Math.abs(dx) > 4 || Math.abs(dy) > 4) didPan = true;
          stageWrap.scrollLeft = panStart.sl - dx;
          stageWrap.scrollTop = panStart.st - dy;
        });
        const endPan = () => {
          panStart = null;
          drawCanvas.style.cursor = ui.drawTool === 'browse' ? 'grab' : 'pointer';
        };
        drawCanvas.addEventListener('pointerup', endPan);
        drawCanvas.addEventListener('pointercancel', endPan);

        drawCanvas.addEventListener('click', (e) => {
          if (didPan) { didPan = false; return; }
          const r = drawCanvas.getBoundingClientRect();
          const xPct = Number((((e.clientX - r.left) / r.width) * 100).toFixed(2));
          const yPct = Number((((e.clientY - r.top) / r.height) * 100).toFixed(2));
          const hit = hitTestStroke(curPlan.strokes || [], xPct, yPct);
          if (hit) {
            ui.highlightedId = hit.id;
            renderPlans(container, getState());
            setTimeout(() => document.getElementById('plan-notebook-preview')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
            toast(`已選取筆跡 S${hit.num}（右側可放大查看缺失照片或銷案）`, 'info', 2200);
          } else {
            ui.highlightedId = '';
            redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || [], null, '', curPlan.pins || []);
          }
        });
      } else if (ui.drawTool !== 'pin') {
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
          activeStroke = {
            id: `STK-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            num: (curPlan.strokes || []).reduce((mx, s) => Math.max(mx, Number(s.num || 0)), 0) + 1,
            tool: ui.drawTool,
            color: ui.drawColor,
            width: ui.drawWidth,
            status: '待處理',
            note: '',
            photo: '',
            createdAt: nowTimestamp(),
            pts: [getPct(e)]
          };
          redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || [], activeStroke, ui.highlightedId, curPlan.pins || []);
        });
        drawCanvas.addEventListener('pointermove', (e) => {
          if (!activeStroke) return;
          e.preventDefault();
          activeStroke.pts.push(getPct(e));
          redrawStrokesOnCanvas(drawCanvas, curPlan.strokes || [], activeStroke, ui.highlightedId, curPlan.pins || []);
        });
        const finishStroke = () => {
          if (!activeStroke) return;
          const finalized = activeStroke;
          activeStroke = null;
          if (finalized.pts.length >= 2) {
            mutateCurPlan((d) => { d.strokes.push(finalized); }, 'stroke-add');
            ui.highlightedId = finalized.id;
            renderPlans(container, getState());
          }
        };
        drawCanvas.addEventListener('pointerup', finishStroke);
        drawCanvas.addEventListener('pointercancel', finishStroke);
      } else {
        baseImg.addEventListener('click', (e) => {
          const rect = baseImg.getBoundingClientRect();
          const xPct = Number((((e.clientX - rect.left) / rect.width) * 100).toFixed(2));
          const yPct = Number((((e.clientY - rect.top) / rect.height) * 100).toFixed(2));
          const nextNum = (curPlan.pins || []).reduce((mx, p) => Math.max(mx, Number(p.num || 0)), 0) + 1;
          let pendingNewPinPhoto = '';
          openModal({
            title: `📌 新增圖面缺失標註 #${nextNum}`,
            maxWidth: '460px',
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
              <div class="field" style="margin-bottom:10px;">
                <label for="pin-note-txt">現場巡查說明</label>
                <textarea id="pin-note-txt" class="textarea" rows="3" placeholder="輸入管線衝突、開孔預留或施工缺失..."></textarea>
              </div>
              <div class="field">
                <label>📷 附加現場缺失照片（選填）</label>
                <input type="file" id="pin-new-photo" accept="image/*" class="input" />
                <div id="pin-new-photo-prev" style="margin-top:6px;"></div>
              </div>
            `,
            footerHtml: `<button type="button" class="btn" id="pin-cancel">取消</button><button type="button" class="btn btn-primary" id="pin-save">加入標註</button>`,
            onMount: () => {
              document.getElementById('pin-cancel')?.addEventListener('click', closeModal);
              document.getElementById('pin-new-photo')?.addEventListener('change', async (ev) => {
                const f = ev.target.files?.[0];
                if (!f) return;
                pendingNewPinPhoto = await compressImageFile(f, 800, 0.72);
                const prevEl = document.getElementById('pin-new-photo-prev');
                if (prevEl) prevEl.innerHTML = `<img src="${pendingNewPinPhoto}" style="max-height:110px;border-radius:6px;border:1px solid var(--border);" />`;
              });
              document.getElementById('pin-save')?.addEventListener('click', async () => {
                const pid = `PIN-${Date.now()}`;
                const photoId = pendingNewPinPhoto ? `plan_photo_${pid}` : '';
                if (photoId) await idbSet(photoId, pendingNewPinPhoto);
                const newPin = {
                  id: pid, num: nextNum, xPct, yPct,
                  sysCode: document.getElementById('pin-sys-sel').value,
                  status: document.getElementById('pin-status-sel').value,
                  note: document.getElementById('pin-note-txt').value.trim() || '現場巡查註記',
                  photo: pendingNewPinPhoto,
                  photoId
                };
                mutateCurPlan((d) => { d.pins.push(newPin); }, 'pin-add');
                ui.highlightedId = pid;
                closeModal();
                renderPlans(container, getState());
                toast(`已新增 #${nextNum} 巡查標註`, 'success');
              });
            }
          });
        });
      }
    }

    // Shared photo attachment input for both strokes and pins
    const itemPhotoInput = document.getElementById('plan-item-photo-input');
    itemPhotoInput?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      itemPhotoInput.value = '';
      if (!f || !pendingPhotoTarget || !curPlan) return;
      const target = pendingPhotoTarget;
      pendingPhotoTarget = null;
      try {
        toast('正在壓縮並附加缺失現場照片...', 'info', 1600);
        const dataUrl = await compressImageFile(f, 800, 0.72);
        const pKey = `plan_photo_${target.id}`;
        await idbSet(pKey, dataUrl);
        mutateCurPlan((d) => {
          const list = target.kind === 'stroke' ? d.strokes : d.pins;
          const idx = list.findIndex((x) => x.id === target.id);
          if (idx >= 0) {
            list[idx] = { ...list[idx], photo: dataUrl, photoId: pKey };
          }
        }, 'plan-attach-photo');
        ui.highlightedId = target.id;
        renderPlans(container, getState());
        toast('📷 已附加現場缺失照片（別忘了點上方「💾 存檔巡查紀錄」）', 'success', 2800);
      } catch (err) {
        toast(`照片讀取失敗：${err.message || err}`, 'error');
      }
    });

    container.querySelectorAll('[data-attach-photo]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const [kind, id] = btn.dataset.attachPhoto.split(':');
        pendingPhotoTarget = { kind, id };
        itemPhotoInput?.click();
      });
    });

    container.querySelectorAll('[data-view-photo]').forEach((img) => {
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        const itemId = img.dataset.viewPhoto;
        const found = [...(curPlan?.strokes || []), ...(curPlan?.pins || [])].find((x) => x.id === itemId);
        const title = found ? (found.num ? `#${found.num} ${found.note || ''}` : '現場缺失照片') : '現場缺失照片';
        openZoomablePhotoModal(img.getAttribute('src'), title);
      });
    });

    // Locate where a stroke or pin is on the floor plan
    container.querySelectorAll('[data-locate-item]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        ui.highlightedId = btn.dataset.locateItem;
        renderPlans(container, getState());
        document.getElementById('plan-stage-box')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        toast('🎯 已於平面圖面標出該處缺失／筆跡位置', 'info', 2000);
      });
    });

    // Quick resolve / reopen toggle for either stroke or pin
    container.querySelectorAll('[data-toggle-item]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!curPlan) return;
        const [kind, id] = btn.dataset.toggleItem.split(':');
        const ts = nowTimestamp();
        const actor = getState().settings?.userName || '現場工程師';
        let nowResolved = false;
        mutateCurPlan((d) => {
          const list = kind === 'stroke' ? d.strokes : d.pins;
          const idx = list.findIndex((x) => x.id === id);
          if (idx >= 0) {
            nowResolved = !isResolvedStatus(list[idx].status);
            list[idx] = {
              ...list[idx],
              status: nowResolved ? '已解決' : '待處理',
              resolvedAt: nowResolved ? ts : '',
              updatedBy: actor
            };
          }
        }, 'plan-toggle-status');
        renderPlans(container, getState());
        toast(nowResolved ? '✅ 已標記為「已解決銷案」（別忘了點💾存檔同步）' : '↺ 已重新開啟追蹤', nowResolved ? 'success' : 'info', 2400);
      });
    });

    // Delete single stroke or pin (undoable!)
    container.querySelectorAll('[data-del-item]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!curPlan) return;
        const [kind, id] = btn.dataset.delItem.split(':');
        mutateCurPlan((d) => {
          if (kind === 'stroke') d.strokes = d.strokes.filter((x) => x.id !== id);
          else d.pins = d.pins.filter((x) => x.id !== id);
        }, 'plan-del-item');
        if (ui.highlightedId === id) ui.highlightedId = '';
        renderPlans(container, getState());
        toast('🗑️ 已刪除該筆（若誤刪可按「↺ 復原上一步」救回）', 'info', 2400);
      });
    });

    const openEditModalFor = (kind, id) => {
      if (!curPlan) return;
      const list = kind === 'stroke' ? curPlan.strokes : curPlan.pins;
      const item = list.find((x) => x.id === id);
      if (!item) return;
      let tempPhoto = item.photo || '';
      openModal({
        title: kind === 'stroke' ? `✏️ 編輯手繪筆跡 S${item.num}` : `📌 編輯巡查點位 #${item.num}`,
        maxWidth: '460px',
        bodyHtml: `
          <div class="field" style="margin-bottom:10px;">
            <label for="ep-status">狀態</label>
            <select id="ep-status" class="select">${['待處理', '追蹤中', '已解決'].map((st) => `<option ${item.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select>
          </div>
          <div class="field" style="margin-bottom:10px;">
            <label for="ep-note">缺失說明</label>
            <textarea id="ep-note" class="textarea" rows="3">${escapeHtml(item.note || '')}</textarea>
          </div>
          <div class="field">
            <label>📷 現場缺失照片</label>
            <input type="file" id="ep-photo-file" accept="image/*" class="input" />
            <div id="ep-photo-prev" style="margin-top:6px;">
              ${tempPhoto ? `<img src="${escapeHtml(tempPhoto)}" style="max-height:130px;border-radius:6px;border:1px solid var(--border);" />` : '<span style="font-size:0.78rem;color:var(--text-muted);">尚未附加現場缺失照片</span>'}
            </div>
          </div>
        `,
        footerHtml: `<button type="button" class="btn btn-danger" id="ep-del">🗑️ 刪除</button><button type="button" class="btn btn-primary" id="ep-save">💾 確認修改</button>`,
        onMount: () => {
          document.getElementById('ep-photo-file')?.addEventListener('change', async (ev) => {
            const f = ev.target.files?.[0];
            if (!f) return;
            tempPhoto = await compressImageFile(f, 800, 0.72);
            const prevEl = document.getElementById('ep-photo-prev');
            if (prevEl) prevEl.innerHTML = `<img src="${tempPhoto}" style="max-height:130px;border-radius:6px;border:1px solid var(--border);" />`;
          });
          document.getElementById('ep-del')?.addEventListener('click', () => {
            mutateCurPlan((d) => {
              if (kind === 'stroke') d.strokes = d.strokes.filter((x) => x.id !== id);
              else d.pins = d.pins.filter((x) => x.id !== id);
            }, 'plan-del-modal');
            closeModal();
            renderPlans(container, getState());
            toast('已刪除該項（可用「↺ 復原上一步」救回）', 'info');
          });
          document.getElementById('ep-save')?.addEventListener('click', async () => {
            const status = document.getElementById('ep-status').value;
            const note = document.getElementById('ep-note').value.trim();
            const photoId = tempPhoto ? `plan_photo_${id}` : '';
            if (photoId && tempPhoto) await idbSet(photoId, tempPhoto);
            mutateCurPlan((d) => {
              const targetList = kind === 'stroke' ? d.strokes : d.pins;
              const idx = targetList.findIndex((x) => x.id === id);
              if (idx >= 0) {
                targetList[idx] = {
                  ...targetList[idx],
                  status,
                  note,
                  photo: tempPhoto,
                  photoId,
                  resolvedAt: isResolvedStatus(status) ? nowTimestamp() : ''
                };
              }
            }, 'plan-edit-modal');
            ui.highlightedId = id;
            closeModal();
            renderPlans(container, getState());
          });
        }
      });
    };

    container.querySelectorAll('[data-open-pin]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        openEditModalFor('pin', el.dataset.openPin);
      });
    });
    container.querySelectorAll('[data-edit-item]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const [kind, id] = el.dataset.editItem.split(':');
        openEditModalFor(kind, id);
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
        redrawStrokesOnCanvas(canvas, curPlan.strokes || [], null, '', curPlan.pins || []);
        (curPlan.pins || []).forEach((pin) => {
          const x = (pin.xPct / 100) * canvas.width;
          const y = (pin.yPct / 100) * canvas.height;
          const meta = getSystemMeta(pin.sysCode);
          ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2);
          ctx.fillStyle = isResolvedStatus(pin.status) ? '#10b981' : meta.color;
          ctx.fill();
          ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(isResolvedStatus(pin.status) ? '✓' : String(pin.num), x, y);
        });
        canvas.toBlob((blob) => {
          if (blob) downloadBlob(blob, `${curPlan.floor}_${curPlan.title}_標註.png`);
          toast('已匯出標註圖面 PNG', 'success');
        }, 'image/png');
      } catch (err) {
        const ovCanvas = document.createElement('canvas');
        ovCanvas.width = canvas.width;
        ovCanvas.height = canvas.height;
        redrawStrokesOnCanvas(ovCanvas, curPlan.strokes || [], null, '', curPlan.pins || []);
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
