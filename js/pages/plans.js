import { MEP_SYSTEMS, getSystemMeta, BOARD_FLOORS } from '../config.js';
import { getState, saveState, idbGet, idbSet } from '../storage.js';
import {
  escapeHtml, toast, compressImageFile, openModal, closeModal, downloadBlob, todayIso
} from '../utils.js';

const ui = {
  subTab: 'pins', // pins | overlay
  selectedPlanId: '',
  activeSysCode: 'EL',
  filterPinSys: 'ALL',
  zoom: 1,
  overlayProjectId: ''
};

async function fileToImageDataUrl(file) {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    if (!window.pdfjsLib) {
      throw new Error('PDF 轉檔模組尚未載入，請改傳圖片或確認網路連線');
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

  // Blueprint border & grid
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 1052, 632);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (let x = 140; x < 1050; x += 150) {
    ctx.beginPath(); ctx.moveTo(x, 36); ctx.lineTo(x, 644); ctx.stroke();
  }
  for (let y = 120; y < 640; y += 130) {
    ctx.beginPath(); ctx.moveTo(36, y); ctx.lineTo(1064, y); ctx.stroke();
  }

  // Zones: AB Office, MEP Core, C Toilet
  ctx.strokeStyle = '#0f3460';
  ctx.lineWidth = 3;
  ctx.strokeRect(50, 60, 560, 560); // AB Zone
  ctx.strokeRect(610, 60, 250, 560); // MEP Core
  ctx.strokeRect(860, 60, 190, 560); // C Zone

  // MEP Sub-rooms
  ctx.lineWidth = 2;
  ctx.strokeRect(610, 60, 250, 175);
  ctx.strokeRect(610, 235, 250, 165);
  ctx.strokeRect(610, 400, 250, 220);

  ctx.fillStyle = '#0f3460';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`台北富邦產險總部 ${floorLabel} 機電整合平面底圖 (CSD 示意)`, 66, 98);
  ctx.font = 'bold 16px sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText('AB 區｜辦公區域 (空調主風管 / 撒水支管 / 照明幹線)', 70, 140);
  ctx.fillText('電氣室 (EL)', 640, 145);
  ctx.fillText('弱電機房 (LC/FE)', 640, 315);
  ctx.fillText('空調機房 (HV)', 640, 495);
  ctx.fillText('C 區｜廁所給排水', 882, 145);

  // Sample MEP trunk lines
  ctx.strokeStyle = '#0d9488'; ctx.lineWidth = 4;
  ctx.strokeRect(120, 200, 420, 42);
  ctx.strokeStyle = '#d97706'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(680, 175); ctx.lineTo(680, 300); ctx.lineTo(160, 300); ctx.stroke();
  ctx.strokeStyle = '#dc2626'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(640, 540); ctx.lineTo(180, 540); ctx.stroke();

  return canvas.toDataURL('image/png');
}

function generateSampleOverlayLayer(sysCode) {
  const canvas = document.createElement('canvas');
  canvas.width = 1100;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 1100, 680);
  if (sysCode === 'EL') {
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 5;
    ctx.strokeRect(100, 160, 540, 260);
    ctx.fillStyle = '#d97706';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('EL 電力 Busway 與幹線圖層', 110, 150);
  } else if (sysCode === 'HV') {
    ctx.strokeStyle = '#0d9488';
    ctx.lineWidth = 6;
    ctx.strokeRect(140, 210, 470, 55);
    ctx.fillStyle = '#0d9488';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('HV 空調主風管與冰水圖層', 150, 290);
  } else {
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(90, 490); ctx.lineTo(820, 490); ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('FW 消防撒水主幹管圖層', 110, 475);
  }
  return canvas.toDataURL('image/png');
}

export async function renderPlans(container, state) {
  let bodyHtml = '';

  if (ui.subTab === 'pins') {
    if (!ui.selectedPlanId && state.planNotes.length) {
      ui.selectedPlanId = state.planNotes[0].id;
    }
    const curPlan = state.planNotes.find((p) => p.id === ui.selectedPlanId) || null;
    const planImg = curPlan ? (curPlan.imageDataUrl || await idbGet(`plan_${curPlan.id}`)) : null;
    const visiblePins = curPlan
      ? (curPlan.pins || []).filter((pin) => ui.filterPinSys === 'ALL' || pin.sysCode === ui.filterPinSys)
      : [];

    bodyHtml = `
      <div class="filter-toolbar no-print">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row">
            <select id="plan-select" class="select" style="min-width:200px;">
              ${state.planNotes.length
                ? state.planNotes.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === ui.selectedPlanId ? 'selected' : ''}>${escapeHtml(p.floor)} · ${escapeHtml(p.title)} (${(p.pins || []).length} 點)</option>`).join('')
                : '<option value="">尚未建立巡查平面圖</option>'}
            </select>
            <label class="btn btn-sm btn-primary" style="cursor:pointer;">
              ＋ 上傳平面圖 (PDF/JPG/PNG)
              <input type="file" id="plan-upload-input" accept="image/*,.pdf,application/pdf" class="hidden" />
            </label>
            <button type="button" class="btn btn-sm" id="btn-plan-sample">📐 載入 10F 示範圖面</button>
          </div>
          ${curPlan ? `
            <div class="chips-row">
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-out">🔍−</button>
              <span class="mono" style="font-size:0.82rem;">${Math.round(ui.zoom * 100)}%</span>
              <button type="button" class="btn btn-sm" id="btn-plan-zoom-in">🔍＋</button>
              <button type="button" class="btn btn-sm btn-success" id="btn-plan-export-png">⬇ 匯出標註圖</button>
              <button type="button" class="btn btn-sm" id="btn-plan-print">🖨 列印圖面報告</button>
            </div>
          ` : ''}
        </div>
        ${curPlan ? `
          <div class="filter-row">
            <span style="font-size:0.8rem;font-weight:700;">點擊圖面新增標註系統：</span>
            <div class="chips-row">
              ${MEP_SYSTEMS.map((s) => `
                <button type="button" class="chip-btn ${ui.activeSysCode === s.code ? 'active' : ''}"
                  style="${ui.activeSysCode === s.code ? `background:${s.color};border-color:${s.color};` : ''}"
                  data-pin-sys="${s.code}">${escapeHtml(s.short)}</button>
              `).join('')}
            </div>
            <select id="pin-filter-sys" class="select" style="margin-left:auto;">
              <option value="ALL">顯示全部圖釘 (${(curPlan.pins || []).length})</option>
              ${MEP_SYSTEMS.map((s) => `<option value="${s.code}" ${ui.filterPinSys === s.code ? 'selected' : ''}>僅顯示：${s.short}</option>`).join('')}
            </select>
          </div>
        ` : ''}
      </div>

      ${curPlan && planImg ? `
        <div class="split-2col" style="grid-template-columns:minmax(0,1fr) 320px;">
          <div class="plan-stage-wrap">
            <div class="plan-canvas-box" id="plan-stage-box" style="width:${Math.round(900 * ui.zoom)}px;">
              <img src="${escapeHtml(planImg)}" id="plan-base-img" alt="${escapeHtml(curPlan.title)}" style="width:100%;height:auto;cursor:crosshair;border-radius:4px;" />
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
              <h3 class="card-title">📌 巡查點位清單 (${visiblePins.length})</h3>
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
              }).join('') : `<p style="color:var(--text-muted);font-size:0.84rem;margin:0;">請直接在左側圖面上點擊任一位置，即可釘選標註現場問題或管線介面。</p>`}
            </div>
          </div>
        </div>
      ` : `
        <div class="card"><div class="card-body" style="text-align:center;padding:40px 20px;">
          <div style="font-size:2.4rem;margin-bottom:8px;">📐</div>
          <h3 style="margin:0 0 8px;">尚未載入巡查平面圖</h3>
          <p style="color:var(--text-secondary);max-width:480px;margin:0 auto 16px;font-size:0.88rem;">
            可上傳您的 (C)CSD 機電整合平面施工圖 PDF 或現場翻拍圖片，點擊圖面即可依系統色碼釘選標記；或點擊「載入 10F 示範圖面」立即體驗。
          </p>
        </div></div>
      `}
    `;
  } else {
    // Overlay Comparison Tab
    if (!ui.overlayProjectId && state.overlayProjects.length) {
      ui.overlayProjectId = state.overlayProjects[0].id;
    }
    const proj = state.overlayProjects.find((p) => p.id === ui.overlayProjectId) || null;
    const baseSrc = proj ? await idbGet(`ov_base_${proj.id}`) : null;
    const layerSources = {};
    if (proj) {
      for (const l of proj.layers || []) {
        layerSources[l.id] = await idbGet(`ov_layer_${proj.id}_${l.id}`);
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
            <button type="button" class="btn btn-sm" id="btn-ov-sample">✨ 建立三系統疊圖示範</button>
          </div>
          ${proj && baseSrc ? `<button type="button" class="btn btn-sm btn-success" id="btn-ov-export">⬇ 匯出疊圖合併 PNG</button>` : ''}
        </div>
      </div>

      ${proj ? `
        <div class="split-2col" style="grid-template-columns:320px minmax(0,1fr);">
          <div class="card">
            <div class="card-header"><h3 class="card-title">🗂 圖層控制 (${escapeHtml(proj.name)})</h3></div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
              <div style="padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-muted);">
                <div style="font-weight:700;font-size:0.85rem;margin-bottom:6px;">底圖（建築／結構基準圖）</div>
                <label class="btn btn-sm" style="cursor:pointer;width:100%;">
                  ${baseSrc ? '更換底圖 (PDF/圖)' : '上傳底圖 (PDF/圖)'}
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
                  <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:6px;font-size:0.74rem;">
                    <div>X 位移：<input type="number" class="input" style="min-height:28px;padding:2px 6px;" value="${l.dx || 0}" data-ov-dx="${idx}" /></div>
                    <div>Y 位移：<input type="number" class="input" style="min-height:28px;padding:2px 6px;" value="${l.dy || 0}" data-ov-dy="${idx}" /></div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="plan-stage-wrap">
            <div class="plan-canvas-box" id="ov-stage-box" style="width:900px;background:#fff;">
              ${baseSrc ? `<img src="${escapeHtml(baseSrc)}" alt="建築底圖" style="width:100%;height:auto;display:block;" />` : `<div style="padding:120px 20px;text-align:center;color:#64748b;">請先上傳左側建築底圖</div>`}
              ${(proj.layers || []).map((l) => {
                const lSrc = layerSources[l.id];
                if (!l.visible || !lSrc) return '';
                return `<img src="${escapeHtml(lSrc)}" alt="${escapeHtml(l.name)}" style="position:absolute;left:${l.dx || 0}px;top:${l.dy || 0}px;width:100%;height:auto;opacity:${l.opacity};mix-blend-mode:multiply;pointer-events:none;" />`;
              }).join('')}
            </div>
          </div>
        </div>
      ` : `
        <div class="card"><div class="card-body" style="text-align:center;padding:40px 20px;">
          <h3 style="margin:0 0 8px;">機電多系統疊圖衝突檢查</h3>
          <p style="color:var(--text-secondary);font-size:0.88rem;max-width:480px;margin:0 auto 14px;">
            可將建築平面作為底圖，疊加電力、空調風管、消防管線等最多 4 組透明圖層，快速檢查穿梁衝突與管道淨距。
          </p>
        </div></div>
      `}
    `;
  }

  container.innerHTML = `
    <div class="tabs-bar no-print">
      <button type="button" class="tab-btn ${ui.subTab === 'pins' ? 'active' : ''}" data-plan-tab="pins">📌 平面圖巡查筆記</button>
      <button type="button" class="tab-btn ${ui.subTab === 'overlay' ? 'active' : ''}" data-plan-tab="overlay">🗂 機電多系統疊圖比對</button>
    </div>
    ${bodyHtml}
  `;

  container.querySelectorAll('[data-plan-tab]').forEach((b) => {
    b.addEventListener('click', () => { ui.subTab = b.dataset.planTab; renderPlans(container, getState()); });
  });

  if (ui.subTab === 'pins') {
    document.getElementById('plan-select')?.addEventListener('change', (e) => {
      ui.selectedPlanId = e.target.value;
      renderPlans(container, getState());
    });
    document.getElementById('pin-filter-sys')?.addEventListener('change', (e) => {
      ui.filterPinSys = e.target.value;
      renderPlans(container, getState());
    });
    container.querySelectorAll('[data-pin-sys]').forEach((b) => {
      b.addEventListener('click', () => { ui.activeSysCode = b.dataset.pinSys; renderPlans(container, getState()); });
    });
    document.getElementById('btn-plan-zoom-in')?.addEventListener('click', () => { ui.zoom = Math.min(2.2, ui.zoom + 0.2); renderPlans(container, getState()); });
    document.getElementById('btn-plan-zoom-out')?.addEventListener('click', () => { ui.zoom = Math.max(0.6, ui.zoom - 0.2); renderPlans(container, getState()); });

    document.getElementById('plan-upload-input')?.addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      try {
        toast('正在處理圖面...', 'info', 1500);
        const dataUrl = await fileToImageDataUrl(f);
        const newPlan = {
          id: `PLAN-${Date.now()}`,
          floor: '10F',
          title: f.name.replace(/\.[^.]+$/, ''),
          pins: []
        };
        await idbSet(`plan_${newPlan.id}`, dataUrl);
        saveState((prev) => ({ ...prev, planNotes: [newPlan, ...prev.planNotes] }), 'plan-add');
        ui.selectedPlanId = newPlan.id;
        renderPlans(container, getState());
        toast('已匯入巡查平面圖！點擊圖面即可標註點位。', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.getElementById('btn-plan-sample')?.addEventListener('click', async () => {
      const dataUrl = generateSampleMepFloorPlan('10F');
      const newPlan = {
        id: `PLAN-${Date.now()}`,
        floor: '10F',
        title: '10F 機電整合平面圖 (示範)',
        pins: [
          { id: 'PIN-1', num: 1, xPct: 35, yPct: 31, sysCode: 'HV', status: '待處理', note: '空調主風管與 AB 區結構梁底淨距需複測' }
        ]
      };
      await idbSet(`plan_${newPlan.id}`, dataUrl);
      saveState((prev) => ({ ...prev, planNotes: [newPlan, ...prev.planNotes] }), 'plan-sample');
      ui.selectedPlanId = newPlan.id;
      renderPlans(container, getState());
      toast('已載入 10F 機電整合示範圖面', 'success');
    });

    const curPlan = state.planNotes.find((p) => p.id === ui.selectedPlanId);
    const baseImg = document.getElementById('plan-base-img');
    if (curPlan && baseImg) {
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
                id: `PIN-${Date.now()}`,
                num: nextNum,
                xPct,
                yPct,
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

    container.querySelectorAll('[data-open-pin]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const pinId = el.dataset.openPin;
        const pin = curPlan?.pins?.find((x) => x.id === pinId);
        if (!pin) return;
        openModal({
          title: `📌 巡查點位 #${pin.num}`,
          maxWidth: '420px',
          bodyHtml: `
            <div class="field" style="margin-bottom:10px;">
              <label for="ep-status">狀態</label>
              <select id="ep-status" class="select">
                ${['待處理', '追蹤中', '已解決'].map((st) => `<option ${pin.status === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label for="ep-note">說明</label><textarea id="ep-note" class="textarea" rows="3">${escapeHtml(pin.note)}</textarea></div>
          `,
          footerHtml: `<button type="button" class="btn btn-danger" id="ep-del">刪除</button><button type="button" class="btn btn-primary" id="ep-save">儲存</button>`,
          onMount: () => {
            document.getElementById('ep-del')?.addEventListener('click', () => {
              saveState((prev) => ({
                ...prev,
                planNotes: prev.planNotes.map((p) => p.id === curPlan.id ? { ...p, pins: p.pins.filter((x) => x.id !== pin.id) } : p)
              }), 'pin-del');
              closeModal();
              renderPlans(container, getState());
            });
            document.getElementById('ep-save')?.addEventListener('click', () => {
              const status = document.getElementById('ep-status').value;
              const note = document.getElementById('ep-note').value.trim();
              saveState((prev) => ({
                ...prev,
                planNotes: prev.planNotes.map((p) => p.id === curPlan.id
                  ? { ...p, pins: p.pins.map((x) => x.id === pin.id ? { ...x, status, note } : x) }
                  : p)
              }), 'pin-edit');
              closeModal();
              renderPlans(container, getState());
            });
          }
        });
      });
    });

    document.getElementById('btn-plan-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-plan-export-png')?.addEventListener('click', async () => {
      const imgEl = document.getElementById('plan-base-img');
      if (!imgEl || !curPlan) return;
      const canvas = document.createElement('canvas');
      canvas.width = imgEl.naturalWidth || 1100;
      canvas.height = imgEl.naturalHeight || 680;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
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
    });
  } else {
    document.getElementById('ov-select')?.addEventListener('change', (e) => {
      ui.overlayProjectId = e.target.value;
      renderPlans(container, getState());
    });
    document.getElementById('btn-ov-new')?.addEventListener('click', () => {
      const proj = {
        id: `OV-${Date.now()}`,
        name: `疊圖專案 #${state.overlayProjects.length + 1}`,
        layers: [
          { id: 'L1', name: '電力系統 (EL)', color: '#d97706', visible: true, opacity: 0.75, dx: 0, dy: 0 },
          { id: 'L2', name: '空調排煙 (HV)', color: '#0d9488', visible: true, opacity: 0.75, dx: 0, dy: 0 },
          { id: 'L3', name: '消防管線 (FW)', color: '#dc2626', visible: true, opacity: 0.75, dx: 0, dy: 0 },
          { id: 'L4', name: '給排水 (PL)', color: '#2563eb', visible: true, opacity: 0.75, dx: 0, dy: 0 }
        ]
      };
      saveState((prev) => ({ ...prev, overlayProjects: [proj, ...prev.overlayProjects] }), 'ov-new');
      ui.overlayProjectId = proj.id;
      renderPlans(container, getState());
    });

    document.getElementById('btn-ov-sample')?.addEventListener('click', async () => {
      const id = `OV-${Date.now()}`;
      const proj = {
        id,
        name: '10F 建築＋電力＋空調＋消防疊圖示範',
        layers: [
          { id: 'L1', name: '電力 Busway 圖層 (EL)', color: '#d97706', visible: true, opacity: 0.85, dx: 0, dy: 0 },
          { id: 'L2', name: '空調風管圖層 (HV)', color: '#0d9488', visible: true, opacity: 0.85, dx: 0, dy: 0 },
          { id: 'L3', name: '消防撒水圖層 (FW)', color: '#dc2626', visible: true, opacity: 0.85, dx: 0, dy: 0 }
        ]
      };
      await idbSet(`ov_base_${id}`, generateSampleMepFloorPlan('10F'));
      await idbSet(`ov_layer_${id}_L1`, generateSampleOverlayLayer('EL'));
      await idbSet(`ov_layer_${id}_L2`, generateSampleOverlayLayer('HV'));
      await idbSet(`ov_layer_${id}_L3`, generateSampleOverlayLayer('FW'));
      saveState((prev) => ({ ...prev, overlayProjects: [proj, ...prev.overlayProjects] }), 'ov-sample');
      ui.overlayProjectId = id;
      renderPlans(container, getState());
      toast('已建立三系統疊圖示範組', 'success');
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
          overlayProjects: prev.overlayProjects.map((p) => p.id === curProj.id
            ? { ...p, layers: p.layers.map((l, i) => i === idx ? { ...l, ...patch } : l) }
            : p)
        }), 'ov-prop');
        renderPlans(container, getState());
      };
      container.querySelectorAll('[data-ov-vis]').forEach((cb) => cb.addEventListener('change', () => updateLayerProp(Number(cb.dataset.ovVis), { visible: cb.checked })));
      container.querySelectorAll('[data-ov-alpha]').forEach((rg) => rg.addEventListener('change', () => updateLayerProp(Number(rg.dataset.ovAlpha), { opacity: Number(rg.value) })));
      container.querySelectorAll('[data-ov-dx]').forEach((inp) => inp.addEventListener('change', () => updateLayerProp(Number(inp.dataset.ovDx), { dx: Number(inp.value) || 0 })));
      container.querySelectorAll('[data-ov-dy]').forEach((inp) => inp.addEventListener('change', () => updateLayerProp(Number(inp.dataset.ovDy), { dy: Number(inp.value) || 0 })));

      document.getElementById('btn-ov-export')?.addEventListener('click', async () => {
        const baseSrc = await idbGet(`ov_base_${curProj.id}`);
        if (!baseSrc) return;
        const loadImg = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.src = src; });
        const baseIm = await loadImg(baseSrc);
        const canvas = document.createElement('canvas');
        canvas.width = baseIm.naturalWidth || 1100;
        canvas.height = baseIm.naturalHeight || 680;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(baseIm, 0, 0, canvas.width, canvas.height);
        for (const l of curProj.layers) {
          if (!l.visible) continue;
          const src = await idbGet(`ov_layer_${curProj.id}_${l.id}`);
          if (!src) continue;
          const im = await loadImg(src);
          ctx.save();
          ctx.globalAlpha = l.opacity;
          ctx.globalCompositeOperation = 'multiply';
          ctx.drawImage(im, l.dx || 0, l.dy || 0, canvas.width, canvas.height);
          ctx.restore();
        }
        canvas.toBlob((blob) => { if (blob) downloadBlob(blob, `${curProj.name}_${todayIso()}.png`); }, 'image/png');
        toast('已匯出疊圖合成 PNG', 'success');
      });
    }
  }
}
