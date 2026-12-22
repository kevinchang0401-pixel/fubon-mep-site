import { ALL_SELF_CHECK_TEMPLATES } from '../seed-data.js';
import { getTemplateMeta, templateIncludes } from '../templates.js';
import { getSystemMeta, BOARD_FLOORS } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, todayIso, nowTimestamp, compressImageFile, initSignaturePad, openModal, closeModal, copyText
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';
import { MIR_ATTACHMENTS, MIR_RESULTS, buildMirLineSummary, openMirPdfPreview, convertPdfOrImagesToEntries } from './mir-pdf.js';

const CHECK_STAGES = ['進料檢查', '施工完成', '運轉測試'];

const ui = {
  view: 'templates', // templates | records | fill
  filterSystem: 'ALL',
  search: '',
  editingRecord: null,
  editingIsNew: false
};

let sigInspector = null;
let sigReviewer = null;

function canDeleteRecord(rec, state) {
  if (!rec) return false;
  if (state.settings.isAdminUnlocked) return true;
  const user = String(state.settings.userName || '').trim();
  const creator = String(rec.createdBy || rec.inspector || '').trim();
  if (!creator || !user) return true;
  return creator === user;
}

function createSpecItemFromObj(spec) {
  return {
    id: Date.now() % 100000,
    text: `【核定規格檢核】${spec.name}`,
    standard: spec.acceptanceRule || '符合 100R2 核定規格與設計圖說',
    hold: true,
    hasMeasure: Boolean(spec.measureUnit),
    minVal: spec.minVal ?? 0,
    maxVal: spec.maxVal ?? 99999,
    measureUnit: spec.measureUnit || '',
    measuredValue: '',
    result: '✓',
    actual: `100R2 核定數量：${spec.qty100R2} ${spec.unit}`,
    photo: ''
  };
}

export function queueSpecForSelfCheck(spec) {
  const state = getState();
  const tpl = ALL_SELF_CHECK_TEMPLATES.find((t) => t.id === spec.checkTemplateId)
    || ALL_SELF_CHECK_TEMPLATES.find((t) => t.system === spec.system)
    || ALL_SELF_CHECK_TEMPLATES[0];
  startFillFromTemplate(tpl, state);
  ui.editingRecord.items.unshift(createSpecItemFromObj(spec));
  ui.editingRecord.boundSpecName = spec.name;
}

function startFillFromTemplate(tpl, state) {
  ui.editingIsNew = true;
  ui.editingRecord = {
    id: `SC-${Date.now()}`,
    code: tpl.code,
    templateId: tpl.id,
    title: tpl.title,
    system: tpl.system,
    floor: '10F',
    location: '',
    vendor: '',
    subVendor: '洋基工程',
    date: todayIso(),
    entryDate: todayIso(),
    mirDocNo: `MIR-YKE-${tpl.code || '001'}`,
    specRefBasis: tpl.specRef || '',
    entryQty: '詳附件',
    attachments: ['自主檢查表', '材料/設備送審核可文件'],
    mirResult: MIR_RESULTS[0],
    defectNote: '',
    extraPhotos: [],
    inspectPhotos: [],
    submittalDocs: [],
    deliveryDocs: [],
    otherDocs: [],
    stage: ['施工完成'],
    createdBy: state.settings.userName || '現場品管人員',
    boundSpecName: '',
    items: (tpl.items || []).map((it) => ({
      ...it,
      result: '✓',
      measuredValue: '',
      actual: '',
      photo: ''
    })),
    inspector: state.settings.userName || '現場品管人員',
    reviewer: '',
    inspectorSig: '',
    reviewerSig: '',
    autoCreateNcr: true,
    updatedAt: nowTimestamp()
  };
  ui.view = 'fill';
}

function evaluateMeasure(item, rawVal) {
  if (!item.hasMeasure) return null;
  const s = String(rawVal ?? '').trim();
  if (s === '') return null;
  const num = Number(s);
  if (Number.isNaN(num)) return null;
  const min = Number(item.minVal ?? -Infinity);
  const max = Number(item.maxVal ?? Infinity);
  return num >= min && num <= max;
}

function buildSelfCheckEmailHtml(rec) {
  const rows = (rec.items || []).map((it, idx) => `
    <tr>
      <td>${idx + 1}${it.hold ? ' ★' : ''}</td>
      <td>${escapeHtml(it.text)}</td>
      <td>${escapeHtml(it.standard)}</td>
      <td style="text-align:center;font-weight:700;color:${it.result === '✗' ? '#dc2626' : '#16a34a'};">${escapeHtml(it.result)}</td>
      <td>${it.hasMeasure && it.measuredValue !== '' ? `${escapeHtml(it.measuredValue)} ${escapeHtml(it.measureUnit || '')} · ` : ''}${escapeHtml(it.actual || '-')}</td>
    </tr>
  `).join('');
  return `
    <h2>洋基工程 YKE｜台北富邦 (Y2225701) — ${escapeHtml(rec.title)}</h2>
    <p><strong>表單編號：</strong>${escapeHtml(rec.code)} ｜ <strong>系統別：</strong>${escapeHtml(rec.system)} ｜ <strong>檢查時機：</strong>${escapeHtml((rec.stage || []).join('、'))}</p>
    <p><strong>樓層位置：</strong>${escapeHtml(rec.floor)} ${escapeHtml(rec.location)} ｜ <strong>檢查日期：</strong>${escapeHtml(rec.date)} ｜ <strong>協力廠商：</strong>${escapeHtml(rec.vendor || '-')} ｜ <strong>判定結果：</strong>${escapeHtml(rec.status || '')}</p>
    <table>
      <thead><tr><th>項次</th><th>檢查項目</th><th>管理標準</th><th>判定</th><th>實測數值／說明</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p>檢查人員：${escapeHtml(rec.inspector)} ｜ 複核人員：${escapeHtml(rec.reviewer || '-')}</p>
  `;
}

async function confirmAndDeleteSelfCheck(container, rec) {
  const state = getState();
  if (!canDeleteRecord(rec, state)) {
    toast(`僅限原開啟／檢查人員（${rec.createdBy || rec.inspector}）或管理者可刪除此表單`, 'error', 4000);
    return;
  }
  openModal({
    title: '🗑 確認刪除誤開之自主檢查表',
    maxWidth: '440px',
    bodyHtml: `
      <p style="margin-top:0;font-size:0.9rem;">
        確定要刪除以下誤開之檢查紀錄嗎？刪除後將從本機與試算表移除（並保留刪除軌跡於後台歷史快照）。
      </p>
      <div style="padding:10px 12px;background:var(--bg-muted);border:1px solid var(--border);border-radius:8px;font-size:0.84rem;">
        <strong>${escapeHtml(rec.floor)} · ${escapeHtml(rec.title)}</strong><br>
        <span style="color:var(--text-muted);">日期：${escapeHtml(rec.date)} ｜ 開啟者：${escapeHtml(rec.createdBy || rec.inspector)}</span>
      </div>
    `,
    footerHtml: `<button type="button" class="btn" id="sc-del-cancel">取消</button><button type="button" class="btn btn-danger" id="sc-del-ok">🗑 確定刪除</button>`,
    onMount: () => {
      document.getElementById('sc-del-cancel')?.addEventListener('click', closeModal);
      document.getElementById('sc-del-ok')?.addEventListener('click', async () => {
        saveState((prev) => ({
          ...prev,
          selfChecks: prev.selfChecks.filter((c) => c.id !== rec.id)
        }), 'selfcheck-delete');
        ui.editingRecord = null;
        ui.editingIsNew = false;
        ui.view = 'records';
        closeModal();
        renderSelfCheck(container, getState());
        await postToGas({ action: 'deleteSelfCheck', id: rec.id, createdBy: rec.createdBy || rec.inspector || '' });
        toast('已刪除該筆自主檢查紀錄！', 'success');
      });
    }
  });
}

export function renderSelfCheck(container, state) {
  const activeTplId = state.settings.activeTemplate || 'office_mep';
  const tplMeta = getTemplateMeta(activeTplId);
  const allTemplates = [
    ...ALL_SELF_CHECK_TEMPLATES.filter((t) => templateIncludes(activeTplId, t.template)),
    ...(state.customCheckTemplates || [])
  ];
  const categories = ['ALL', ...Array.from(new Set(allTemplates.map((t) => t.system)))];

  if (ui.view === 'fill' && ui.editingRecord) {
    const rec = ui.editingRecord;
    const failCount = (rec.items || []).filter((i) => i.result === '✗').length;
    // Strictly filter 100R2 specs matching THIS self-check's system!
    const matchingSpecs = (state.equipSpecs || []).filter((s) =>
      templateIncludes(activeTplId, s.template) &&
      (s.system === rec.system || (rec.system === '消防系統' && /消防/.test(s.system)) || (rec.system === '弱電監控' && /弱電/.test(s.system)) || (rec.system === '防火填塞' && /防火/.test(s.system)))
    );
    const allowDelete = canDeleteRecord(rec, state);

    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div style="font-size:0.76rem;color:var(--text-muted);" class="mono">${escapeHtml(rec.code)} · ★ 停留點 · 僅載入「${escapeHtml(rec.system)}」相關項目（不適用項可單筆移除）</div>
            <h3 class="card-title">${escapeHtml(rec.title)}</h3>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm" id="btn-sc-back">← 返回清單</button>
            ${ui.editingIsNew
              ? `<button type="button" class="btn btn-sm btn-danger" id="btn-sc-discard">🗑 放棄誤開</button>`
              : (allowDelete ? `<button type="button" class="btn btn-sm btn-danger" id="btn-sc-del-rec">🗑 刪除此紀錄</button>` : '')}
            <button type="button" class="btn btn-sm btn-navy" id="btn-sc-mir-pdf">📄 產出 PDF (MIR+自檢表)</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-sc-line">💬 傳送 LINE</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-sc-email">📧 Mail 寄出</button>
          </div>
        </div>

        <div class="card-body" style="display:flex;flex-direction:column;gap:16px;">
          <div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg-muted);" class="no-print">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <label for="sc-spec-binder" style="font-size:0.82rem;font-weight:700;color:var(--brand-navy);">
                🔗 帶入 100R2「${escapeHtml(rec.system)}」專屬核定規格標準：
              </label>
              <div style="display:flex;gap:8px;flex:1;min-width:240px;">
                <select id="sc-spec-binder" class="select" style="min-height:34px;font-size:0.82rem;">
                  <option value="">-- 選擇 ${escapeHtml(rec.system)} 設備／管材規格 (${matchingSpecs.length} 項) --</option>
                  ${matchingSpecs.slice(0, 60).map((s) => `<option value="${escapeHtml(s.id)}">[${escapeHtml(s.system)}] ${escapeHtml(s.name)}</option>`).join('')}
                </select>
                <button type="button" class="btn btn-sm btn-navy" id="btn-sc-bind-spec">＋ 帶入標準</button>
              </div>
            </div>
          </div>

          <div style="padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;">
            <div style="font-weight:800;font-size:0.84rem;color:var(--brand-navy);margin-bottom:8px;">📄 達欣／洋基 材料設備查驗申請單（MIR 表頭資料）</div>
            <div class="form-grid" style="gap:8px;">
              <div class="field"><label for="sc-mir-docno">文件編號 (MIR No.)</label><input id="sc-mir-docno" class="input mono" value="${escapeHtml(rec.mirDocNo || `MIR-YKE-${rec.code || '001'}`)}" placeholder="例：MIR-YKE-M-036" /></div>
              <div class="field"><label for="sc-spec-basis">依據 (送審核可編號)</label><input id="sc-spec-basis" class="input mono" value="${escapeHtml(rec.specRefBasis || '')}" placeholder="例：SR-16000-M-030" /></div>
              <div class="field"><label for="sc-entry-qty">進場／檢查數量</label><input id="sc-entry-qty" class="input" value="${escapeHtml(rec.entryQty || '詳附件')}" placeholder="例：詳附件 / 18&quot; 6支..." /></div>
              <div class="field">
                <label for="sc-mir-result">查驗試驗結果</label>
                <select id="sc-mir-result" class="select">
                  ${MIR_RESULTS.map((r) => `<option value="${escapeHtml(r)}" ${(rec.mirResult || MIR_RESULTS[0]) === r ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:10px;font-size:0.78rem;align-items:center;">
              <strong style="color:var(--text-secondary);">檢附資料：</strong>
              ${MIR_ATTACHMENTS.map((a) => {
                const chk = (rec.attachments || ['自主檢查表', '材料/設備送審核可文件']).includes(a);
                return `<label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer;"><input type="checkbox" data-sc-att="${escapeHtml(a)}" ${chk ? 'checked' : ''} /> ${escapeHtml(a)}</label>`;
              }).join('')}
            </div>
            <div class="field" style="margin-top:8px;">
              <label for="sc-defect-note">缺失說明／備註（同步列印於 MIR 與自檢表）</label>
              <input id="sc-defect-note" class="input" value="${escapeHtml(rec.defectNote || '')}" placeholder="若無缺失可留空，有缺失請填寫說明..." />
            </div>
          </div>

          <div class="form-grid">
            <div class="field"><label>系統別</label><input id="sc-system" class="input" value="${escapeHtml(rec.system)}" readonly /></div>
            <div class="field">
              <label for="sc-floor">檢查樓層</label>
              <select id="sc-floor" class="select">
                ${['BF', 'B5F', 'B4F', 'B3F', 'B2F', 'B1F', 'RF', ...BOARD_FLOORS].map((f) => `<option value="${f}" ${rec.floor === f ? 'selected' : ''}>${f}</option>`).join('')}
              </select>
            </div>
            <div class="field"><label for="sc-location">詳細位置／機房區</label><input id="sc-location" class="input" value="${escapeHtml(rec.location)}" placeholder="例：AB區辦公區 / 空調機房" /></div>
            <div class="field"><label for="sc-vendor">協力廠商</label><input id="sc-vendor" class="input" value="${escapeHtml(rec.vendor)}" placeholder="例：森築 / 樺憶 / 海達" /></div>
            <div class="field"><label for="sc-date">檢查日期</label><input id="sc-date" type="date" class="input mono" value="${escapeHtml(rec.date)}" /></div>
            <div class="field">
              <label>檢查時機（限進料檢查／施工完成／運轉測試）</label>
              <div class="chips-row">
                ${CHECK_STAGES.map((st) => `
                  <button type="button" class="chip-btn ${(rec.stage || []).includes(st) ? 'active' : ''}" data-sc-stage="${st}">${st}</button>
                `).join('')}
              </div>
            </div>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
              <strong>📋 ${escapeHtml(rec.system)} 檢查項目明細（共 ${(rec.items || []).length} 項）</strong>
              <div class="chips-row">
                <span id="sc-fail-pill" class="pill ${failCount > 0 ? 'pill-red' : 'pill-green'}">
                  ${failCount > 0 ? `✗ 不合格 ${failCount} 項` : '✓ 全數合格／待確認'}
                </span>
                <button type="button" class="btn btn-sm no-print" id="btn-sc-add-row">＋ 新增自訂檢查項</button>
              </div>
            </div>

            ${(rec.items || []).map((it, idx) => {
              const evalRes = evaluateMeasure(it, it.measuredValue);
              return `
                <div class="check-item-row ${it.result === '✗' ? 'state-fail' : it.result === '✓' ? 'state-pass' : ''}" id="sc-row-${idx}">
                  <div class="check-item-top">
                    <div style="flex:1;min-width:220px;">
                      <div style="font-weight:700;font-size:0.92rem;">
                        <span class="mono">${idx + 1}.</span>
                        ${it.hold ? `<span class="pill pill-red" style="padding:1px 6px;font-size:0.7rem;">★ 停留點</span>` : ''}
                        ${escapeHtml(it.text)}
                      </div>
                      <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:4px;">
                        <strong>管理標準：</strong>${escapeHtml(it.standard)}
                        ${it.hasMeasure ? `<span class="pill pill-blue" style="margin-left:6px;padding:1px 7px;font-size:0.72rem;">定量基準：${it.minVal} ~ ${it.maxVal} ${escapeHtml(it.measureUnit || '')}</span>` : ''}
                      </div>
                    </div>
                    <div class="chips-row no-print" style="align-items:center;">
                      <div class="check-toggle-group" role="group" aria-label="判定">
                        <button type="button" class="check-toggle-btn ${it.result === '✓' ? 'active-pass' : ''}" data-item-idx="${idx}" data-res="✓" title="打V合格">✓</button>
                        <button type="button" class="check-toggle-btn ${it.result === '✗' ? 'active-fail' : ''}" data-item-idx="${idx}" data-res="✗" title="打X不合格">✗</button>
                        <button type="button" class="check-toggle-btn ${it.result === 'N/A' ? 'active-na' : ''}" data-item-idx="${idx}" data-res="N/A" title="免檢">N/A</button>
                      </div>
                      <button type="button" class="btn btn-sm btn-ghost" style="color:var(--status-red);padding:4px 8px;min-height:34px;" data-del-item-idx="${idx}" title="移除不適用此系統的檢查項目">✕ 移除</button>
                    </div>
                  </div>

                  <div style="display:flex;gap:8px;margin-top:8px;align-items:center;flex-wrap:wrap;">
                    ${it.hasMeasure ? `
                      <div class="num-check-wrap">
                        <span style="font-size:0.76rem;color:var(--text-muted);font-weight:700;">實測數值</span>
                        <input type="number" step="0.01" data-item-measure="${idx}" value="${escapeHtml(it.measuredValue || '')}" placeholder="輸入數值" />
                        <span class="mono" style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(it.measureUnit || '')}</span>
                      </div>
                      <span id="sc-m-badge-${idx}" class="pill ${evalRes === null ? 'pill-gray' : evalRes ? 'pill-green' : 'pill-red'}" style="font-size:0.74rem;">
                        ${evalRes === null ? '請填實測值' : evalRes ? '✓ 符合標準' : '✗ 超出容許範圍'}
                      </span>
                    ` : ''}
                    <input class="input" style="min-height:34px;font-size:0.83rem;flex:1;min-width:190px;" data-item-actual="${idx}"
                      value="${escapeHtml(it.actual || '')}" placeholder="填寫現場位置、量測儀器或異常備註..." />
                    <label class="btn btn-sm no-print" style="cursor:pointer;">
                      📷 ${it.photo ? '更換照片' : '附照'}
                      <input type="file" accept="image/*" class="hidden" data-item-photo="${idx}" />
                    </label>
                  </div>
                  ${it.photo ? `<div style="margin-top:8px;"><img src="${escapeHtml(it.photo)}" alt="檢查照片" style="max-height:130px;border-radius:6px;border:1px solid var(--border);" /></div>` : ''}
                </div>
              `;
            }).join('')}
          </div>

          <div style="padding:10px 12px;border:1px dashed var(--border-strong);border-radius:10px;background:#fff;" class="no-print">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
              <strong style="font-size:0.84rem;">📷 自主檢查照片（PDF 自動排版為 2×3 六格照片頁，目前已附 ${(rec.extraPhotos || []).length} 張）</strong>
              <label class="btn btn-sm btn-navy" style="cursor:pointer;">
                ＋ 拍照 / 新增自檢照片
                <input type="file" accept="image/*" multiple class="hidden" id="sc-extra-photo-input" />
              </label>
            </div>
            ${(rec.extraPhotos || []).length ? `
              <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;">
                ${(rec.extraPhotos || []).map((ep, pIdx) => `
                  <div style="border:1px solid var(--border);border-radius:8px;padding:6px;background:#f8fafc;">
                    <img src="${escapeHtml(ep.src)}" alt="自檢照片" style="width:100%;height:96px;object-fit:cover;border-radius:4px;" />
                    <input class="input" style="min-height:28px;font-size:0.75rem;margin-top:4px;" data-ep-cap="${pIdx}" value="${escapeHtml(ep.caption || '')}" placeholder="照片說明（如：遠照/近照）" />
                    <button type="button" class="btn btn-sm btn-ghost" style="color:var(--status-red);width:100%;min-height:24px;font-size:0.72rem;margin-top:2px;" data-ep-del="${pIdx}">✕ 移除</button>
                  </div>
                `).join('')}
              </div>
            ` : '<div style="font-size:0.76rem;color:var(--text-muted);">尚未新增額外照片（各檢查項目內附的照片也會自動合併列印至 6 格照片頁）。</div>'}
          </div>

          <div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:#f8fafc;" class="no-print">
            <div style="font-weight:800;font-size:0.84rem;color:var(--brand-navy);margin-bottom:8px;">
              📥 檢附文件與查驗照片（支援直接匯入 PDF 檔自動拆頁、或上傳圖片合併產出完整 MIR PDF）
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;">
              ${[
                { key: 'inspectPhotos', title: '🔍 查驗照片 (6格排版)', accept: 'image/*', btn: '＋ 上傳查驗照片' },
                { key: 'submittalDocs', title: '📑 送審核可文件 (PDF/圖)', accept: 'application/pdf,image/*', btn: '📥 匯入 PDF / 圖片' },
                { key: 'deliveryDocs', title: '🧾 出貨單／銷貨單 (PDF/圖)', accept: 'application/pdf,image/*', btn: '📥 匯入 PDF / 圖片' },
                { key: 'otherDocs', title: '📎 其他證明文件 (PDF/圖)', accept: 'application/pdf,image/*', btn: '📥 匯入 PDF / 圖片' }
              ].map((cat) => {
                const list = rec[cat.key] || [];
                return `
                  <div style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
                      <strong style="font-size:0.78rem;">${cat.title} (${list.length})</strong>
                      <label class="btn btn-sm btn-navy" style="cursor:pointer;min-height:26px;padding:2px 8px;font-size:0.72rem;">
                        ${cat.btn}
                        <input type="file" accept="${cat.accept}" multiple class="hidden" data-att-upload="${cat.key}" />
                      </label>
                    </div>
                    ${list.length ? `
                      <div style="display:flex;flex-direction:column;gap:4px;max-height:130px;overflow-y:auto;">
                        ${list.map((d, i) => `
                          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:0.72rem;background:#f1f5f9;padding:3px 6px;border-radius:4px;">
                            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(d.caption || `附件 ${i + 1}`)}</span>
                            <button type="button" class="btn btn-sm btn-ghost" style="color:var(--status-red);min-height:20px;padding:0 5px;font-size:0.7rem;" data-att-del="${cat.key}:${i}">✕</button>
                          </div>
                        `).join('')}
                      </div>
                    ` : '<div style="font-size:0.72rem;color:var(--text-muted);">尚未附檔（可選 PDF 自動轉頁匯入）</div>'}
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;">
            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                <label for="sc-inspector">現場檢查人員簽名 (YKE)</label>
                <div class="chips-row no-print">
                  <button type="button" class="btn btn-sm" id="btn-undo-sig1" style="min-height:28px;padding:2px 9px;font-size:0.76rem;">↺ 一鍵復原</button>
                  <button type="button" class="btn btn-sm btn-ghost" id="btn-clear-sig1" style="min-height:28px;padding:2px 8px;font-size:0.76rem;">🗑 清除重簽</button>
                </div>
              </div>
              <input id="sc-inspector" class="input" style="margin-bottom:6px;" value="${escapeHtml(rec.inspector || '')}" placeholder="檢查人員姓名" />
              <div class="sig-box"><canvas id="sig-canvas-1" class="sig-canvas"></canvas></div>
            </div>
            <div class="field">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
                <label for="sc-reviewer">工地主任／品管複核簽名</label>
                <div class="chips-row no-print">
                  <button type="button" class="btn btn-sm" id="btn-undo-sig2" style="min-height:28px;padding:2px 9px;font-size:0.76rem;">↺ 一鍵復原</button>
                  <button type="button" class="btn btn-sm btn-ghost" id="btn-clear-sig2" style="min-height:28px;padding:2px 8px;font-size:0.76rem;">🗑 清除重簽</button>
                </div>
              </div>
              <input id="sc-reviewer" class="input" style="margin-bottom:6px;" value="${escapeHtml(rec.reviewer || '')}" placeholder="複核人員姓名" />
              <div class="sig-box"><canvas id="sig-canvas-2" class="sig-canvas"></canvas></div>
            </div>
          </div>

          <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;padding-top:10px;border-top:1px solid var(--border);">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.86rem;font-weight:600;cursor:pointer;">
              <input type="checkbox" id="sc-auto-ncr" ${rec.autoCreateNcr !== false ? 'checked' : ''} />
              若含不合格項目 (✗)，儲存時自動轉入「缺失改善 NCR」追蹤
            </label>
            <div class="chips-row">
              <button type="button" class="btn btn-navy" id="btn-sc-mir-pdf-btm">📄 產出 PDF</button>
              <button type="button" class="btn btn-success" id="btn-sc-line-btm">💬 傳送 LINE</button>
              <button type="button" class="btn btn-primary" id="btn-sc-save">💾 儲存自主檢查表</button>
            </div>
          </div>
        </div>
      </div>
    `;

    sigInspector = initSignaturePad(document.getElementById('sig-canvas-1'), rec.inspectorSig, {
      onChange: () => { rec.inspectorSig = sigInspector?.getDataUrl() || ''; }
    });
    sigReviewer = initSignaturePad(document.getElementById('sig-canvas-2'), rec.reviewerSig, {
      onChange: () => { rec.reviewerSig = sigReviewer?.getDataUrl() || ''; }
    });

    const syncForm = () => {
      rec.floor = document.getElementById('sc-floor')?.value || rec.floor;
      rec.location = document.getElementById('sc-location')?.value || '';
      rec.vendor = document.getElementById('sc-vendor')?.value || '';
      rec.date = document.getElementById('sc-date')?.value || todayIso();
      rec.mirDocNo = document.getElementById('sc-mir-docno')?.value.trim() || rec.mirDocNo || '';
      rec.specRefBasis = document.getElementById('sc-spec-basis')?.value.trim() || '';
      rec.entryQty = document.getElementById('sc-entry-qty')?.value.trim() || '詳附件';
      rec.mirResult = document.getElementById('sc-mir-result')?.value || MIR_RESULTS[0];
      rec.defectNote = document.getElementById('sc-defect-note')?.value.trim() || '';
      const checkedAtts = Array.from(document.querySelectorAll('[data-sc-att]:checked')).map((el) => el.dataset.scAtt);
      if (checkedAtts.length) rec.attachments = checkedAtts;
      rec.inspector = document.getElementById('sc-inspector')?.value || '';
      rec.reviewer = document.getElementById('sc-reviewer')?.value || '';
      rec.autoCreateNcr = Boolean(document.getElementById('sc-auto-ncr')?.checked);
      if (sigInspector) rec.inspectorSig = sigInspector.isEmpty() ? '' : sigInspector.getDataUrl();
      if (sigReviewer) rec.reviewerSig = sigReviewer.isEmpty() ? '' : sigReviewer.getDataUrl();
    };

    const refreshRowVisual = (idx) => {
      const it = rec.items[idx];
      const row = document.getElementById(`sc-row-${idx}`);
      if (row) {
        row.className = `check-item-row ${it.result === '✗' ? 'state-fail' : it.result === '✓' ? 'state-pass' : ''}`;
        row.querySelectorAll('[data-item-idx]').forEach((btn) => {
          const r = btn.dataset.res;
          btn.className = `check-toggle-btn ${it.result === r ? (r === '✓' ? 'active-pass' : r === '✗' ? 'active-fail' : 'active-na') : ''}`;
        });
      }
      const failCnt = rec.items.filter((x) => x.result === '✗').length;
      const failPill = document.getElementById('sc-fail-pill');
      if (failPill) {
        failPill.className = `pill ${failCnt > 0 ? 'pill-red' : 'pill-green'}`;
        failPill.textContent = failCnt > 0 ? `✗ 不合格 ${failCnt} 項` : '✓ 全數合格／待確認';
      }
    };

    document.getElementById('btn-sc-bind-spec')?.addEventListener('click', () => {
      syncForm();
      const spId = document.getElementById('sc-spec-binder')?.value;
      const spec = matchingSpecs.find((s) => s.id === spId);
      if (!spec) { toast(`請先選擇「${rec.system}」設備或管材規格`, 'warn'); return; }
      rec.items.unshift(createSpecItemFromObj(spec));
      renderSelfCheck(container, getState());
      toast(`已帶入規格標準：${spec.name}`, 'success');
    });

    document.getElementById('btn-undo-sig1')?.addEventListener('click', () => {
      if (sigInspector?.undo()) {
        rec.inspectorSig = sigInspector.getDataUrl();
        toast('已復原檢查人員上一筆簽名', 'info', 1800);
      } else {
        toast('已無可復原之簽名筆畫', 'warn', 1800);
      }
    });
    document.getElementById('btn-undo-sig2')?.addEventListener('click', () => {
      if (sigReviewer?.undo()) {
        rec.reviewerSig = sigReviewer.getDataUrl();
        toast('已復原複核人員上一筆簽名', 'info', 1800);
      } else {
        toast('已無可復原之簽名筆畫', 'warn', 1800);
      }
    });
    document.getElementById('btn-clear-sig1')?.addEventListener('click', () => {
      sigInspector?.clear();
      rec.inspectorSig = '';
      toast('已清除簽名（若誤按可點「↺ 一鍵復原」）', 'info', 2200);
    });
    document.getElementById('btn-clear-sig2')?.addEventListener('click', () => {
      sigReviewer?.clear();
      rec.reviewerSig = '';
      toast('已清除複核簽名（若誤按可點「↺ 一鍵復原」）', 'info', 2200);
    });

    document.getElementById('btn-sc-back')?.addEventListener('click', () => { ui.view = 'records'; renderSelfCheck(container, getState()); });
    document.getElementById('btn-sc-discard')?.addEventListener('click', () => {
      ui.editingRecord = null;
      ui.editingIsNew = false;
      ui.view = 'templates';
      renderSelfCheck(container, getState());
      toast('已放棄未儲存之誤開檢查表', 'info');
    });
    document.getElementById('btn-sc-del-rec')?.addEventListener('click', () => confirmAndDeleteSelfCheck(container, rec));

    const handleMirPdf = () => {
      syncForm();
      openMirPdfPreview(rec);
    };
    const handleLineSend = async () => {
      syncForm();
      const summary = buildMirLineSummary(rec);
      await copyText(summary);
      toast('已複製查驗摘要，正在開啟 LINE 傳送...', 'success', 2500);
      window.open(`https://line.me/R/msg/text/?${encodeURIComponent(summary)}`, '_blank', 'noopener');
    };
    document.getElementById('btn-sc-mir-pdf')?.addEventListener('click', handleMirPdf);
    document.getElementById('btn-sc-mir-pdf-btm')?.addEventListener('click', handleMirPdf);
    document.getElementById('btn-sc-line')?.addEventListener('click', handleLineSend);
    document.getElementById('btn-sc-line-btm')?.addEventListener('click', handleLineSend);

    document.getElementById('sc-extra-photo-input')?.addEventListener('change', async (e) => {
      syncForm();
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      rec.extraPhotos = rec.extraPhotos || [];
      for (const f of files.slice(0, 12)) {
        try {
          const src = await compressImageFile(f, 1000, 0.72);
          rec.extraPhotos.push({ src, caption: `${rec.title} 查驗照片` });
        } catch {}
      }
      renderSelfCheck(container, getState());
    });
    container.querySelectorAll('[data-ep-cap]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.epCap);
        if (rec.extraPhotos?.[i]) rec.extraPhotos[i].caption = inp.value;
      });
    });
    container.querySelectorAll('[data-ep-del]').forEach((b) => {
      b.addEventListener('click', () => {
        syncForm();
        const i = Number(b.dataset.epDel);
        rec.extraPhotos = (rec.extraPhotos || []).filter((_, idx) => idx !== i);
        renderSelfCheck(container, getState());
      });
    });

    container.querySelectorAll('[data-att-upload]').forEach((inp) => {
      inp.addEventListener('change', async (e) => {
        syncForm();
        const key = inp.dataset.attUpload;
        const files = Array.from(e.target.files || []);
        if (!files.length) return;
        toast('正在處理並匯入檔案（PDF 將自動拆頁）...', 'info', 2500);
        const entries = await convertPdfOrImagesToEntries(files, key);
        if (entries.length) {
          rec[key] = [...(rec[key] || []), ...entries];
          const firstTxt = entries.find((x) => x.detectedText)?.detectedText || '';
          if (firstTxt) {
            const mirM = firstTxt.match(/MIR-[A-Z0-9\-]+/i);
            const srM = firstTxt.match(/SR-[A-Z0-9\-]+/i);
            if (mirM && (!rec.mirDocNo || rec.mirDocNo.startsWith('MIR-YKE-YKE'))) rec.mirDocNo = mirM[0];
            if (srM && !rec.specRefBasis) rec.specRefBasis = srM[0];
          }
          toast(`✅ 已成功匯入 ${entries.length} 頁／張附件！`, 'success');
          renderSelfCheck(container, getState());
        }
      });
    });
    container.querySelectorAll('[data-att-del]').forEach((b) => {
      b.addEventListener('click', () => {
        syncForm();
        const [key, idxStr] = b.dataset.attDel.split(':');
        const idx = Number(idxStr);
        rec[key] = (rec[key] || []).filter((_, i) => i !== idx);
        renderSelfCheck(container, getState());
      });
    });
    document.getElementById('btn-sc-email')?.addEventListener('click', () => {
      syncForm();
      rec.status = (rec.items || []).some((i) => i.result === '✗') ? '有缺失待改善' : '合格';
      openEmailDispatchModal({
        reportType: '工程自主檢查表',
        subject: `【YKE 自主檢查】${rec.floor} ${rec.title} (${rec.date})`,
        htmlBody: buildSelfCheckEmailHtml(rec)
      });
    });

    container.querySelectorAll('[data-sc-stage]').forEach((b) => {
      b.addEventListener('click', () => {
        syncForm();
        const s = b.dataset.scStage;
        const set = new Set((rec.stage || []).filter((x) => CHECK_STAGES.includes(x)));
        if (set.has(s)) {
          if (set.size > 1) set.delete(s);
        } else {
          set.add(s);
        }
        rec.stage = Array.from(set);
        renderSelfCheck(container, getState());
      });
    });

    container.querySelectorAll('[data-item-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.itemIdx);
        rec.items[idx].result = b.dataset.res;
        refreshRowVisual(idx);
      });
    });

    container.querySelectorAll('[data-del-item-idx]').forEach((b) => {
      b.addEventListener('click', () => {
        if ((rec.items || []).length <= 1) {
          toast('至少須保留 1 項檢查項目', 'warn');
          return;
        }
        syncForm();
        const idx = Number(b.dataset.delItemIdx);
        rec.items = rec.items.filter((_, i) => i !== idx);
        renderSelfCheck(container, getState());
        toast('已移除該檢查項目', 'info', 1800);
      });
    });

    container.querySelectorAll('[data-item-measure]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const idx = Number(inp.dataset.itemMeasure);
        const it = rec.items[idx];
        it.measuredValue = inp.value;
        const ok = evaluateMeasure(it, inp.value);
        const badge = document.getElementById(`sc-m-badge-${idx}`);
        if (ok === null) {
          if (badge) { badge.className = 'pill pill-gray'; badge.textContent = '請填實測值'; }
        } else if (ok) {
          it.result = '✓';
          if (badge) { badge.className = 'pill pill-green'; badge.textContent = '✓ 符合標準'; }
          refreshRowVisual(idx);
        } else {
          it.result = '✗';
          if (badge) { badge.className = 'pill pill-red'; badge.textContent = '✗ 超出容許範圍'; }
          refreshRowVisual(idx);
        }
      });
    });

    container.querySelectorAll('[data-item-actual]').forEach((inp) => {
      inp.addEventListener('input', () => {
        rec.items[Number(inp.dataset.itemActual)].actual = inp.value;
      });
    });

    container.querySelectorAll('[data-item-photo]').forEach((inp) => {
      inp.addEventListener('change', async (e) => {
        syncForm();
        const idx = Number(inp.dataset.itemPhoto);
        const f = e.target.files?.[0];
        if (!f) return;
        try {
          rec.items[idx].photo = await compressImageFile(f, 1000, 0.72);
          renderSelfCheck(container, getState());
        } catch (err) { toast('照片讀取失敗', 'error'); }
      });
    });

    document.getElementById('btn-sc-add-row')?.addEventListener('click', () => {
      syncForm();
      rec.items.push({ id: Date.now() % 100000, text: `【${rec.system}】自訂檢查項目`, standard: '符合圖說與規範要求', hold: false, hasMeasure: true, minVal: 0, maxVal: 99999, measureUnit: '單位', measuredValue: '', result: '✓', actual: '', photo: '' });
      renderSelfCheck(container, getState());
    });

    document.getElementById('btn-sc-save')?.addEventListener('click', async () => {
      syncForm();
      const fails = (rec.items || []).filter((i) => i.result === '✗');
      rec.failCount = fails.length;
      rec.status = fails.length > 0 ? `有缺失 (${fails.length})` : '合格';
      rec.updatedAt = nowTimestamp();
      rec.createdBy = rec.createdBy || rec.inspector || state.settings.userName || '現場人員';
      if (!rec.stage || !rec.stage.length) rec.stage = ['施工完成'];

      const savedCopy = JSON.parse(JSON.stringify(rec));
      let createdNcrs = [];

      saveState((prev) => {
        const idx = prev.selfChecks.findIndex((c) => c.id === savedCopy.id);
        const nextChecks = [...prev.selfChecks];
        if (idx >= 0) nextChecks[idx] = savedCopy;
        else nextChecks.unshift(savedCopy);

        let nextDefects = [...prev.defects];
        if (savedCopy.autoCreateNcr && fails.length > 0) {
          fails.forEach((fItem, nIdx) => {
            const autoId = `NCR-${savedCopy.id}-${fItem.id}`;
            if (!nextDefects.some((d) => d.id === autoId)) {
              const measStr = fItem.hasMeasure && fItem.measuredValue !== '' ? `（實測 ${fItem.measuredValue} ${fItem.measureUnit || ''}，標準 ${fItem.minVal}~${fItem.maxVal}）` : '';
              const ncrObj = {
                id: autoId,
                ncrNo: `自主檢查-${savedCopy.code}-${nIdx + 1}`,
                source: `自主檢查 (${savedCopy.title})`,
                system: savedCopy.system,
                floor: savedCopy.floor,
                location: savedCopy.location || savedCopy.floor,
                vendor: savedCopy.vendor || '待指派廠商',
                description: `${fItem.text}${measStr}${fItem.actual ? '｜現場：' + fItem.actual : ''}`,
                dueDate: todayIso(),
                status: '未改善',
                fixNote: '',
                closedDate: '',
                beforePhoto: fItem.photo || '',
                afterPhoto: '',
                updatedAt: nowTimestamp()
              };
              nextDefects.unshift(ncrObj);
              createdNcrs.push(ncrObj);
            }
          });
        }
        return { ...prev, selfChecks: nextChecks, defects: nextDefects };
      }, 'selfcheck-save');

      await postToGas({
        action: 'saveRecord',
        sheetName: '自主檢查',
        record: {
          id: savedCopy.id,
          code: savedCopy.code,
          templateId: savedCopy.templateId,
          title: savedCopy.title,
          system: savedCopy.system,
          floor: savedCopy.floor,
          location: savedCopy.location,
          vendor: savedCopy.vendor,
          subVendor: savedCopy.subVendor,
          date: savedCopy.date,
          stage: (savedCopy.stage || []).join('、'),
          itemsJson: JSON.stringify(savedCopy.items.map((i) => ({ ...i, photo: '' }))),
          failCount: savedCopy.failCount,
          status: savedCopy.status,
          inspector: savedCopy.inspector,
          reviewer: savedCopy.reviewer,
          createdBy: savedCopy.createdBy
        }
      });

      for (const ncr of createdNcrs) {
        await postToGas({ action: 'saveRecord', sheetName: '缺失改善', record: ncr });
      }

      ui.editingIsNew = false;
      ui.view = 'records';
      renderSelfCheck(container, getState());
      toast(
        createdNcrs.length
          ? `已儲存檢查表，並自動建立 ${createdNcrs.length} 筆 NCR 缺失追蹤！`
          : '已儲存自主檢查表！',
        'success'
      );
    });
    return;
  }

  // Main Templates & Records View
  const filteredTemplates = allTemplates.filter((t) => {
    if (ui.filterSystem !== 'ALL' && t.system !== ui.filterSystem) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${t.title} ${t.code} ${t.system} ${t.specRef}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  container.innerHTML = `
    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.view === 'templates' ? 'active' : ''}" data-sc-view="templates">📑 ${tplMeta.name} 檢查表範本 (${allTemplates.length})</button>
      <button type="button" class="tab-btn ${ui.view === 'records' ? 'active' : ''}" data-sc-view="records">🗂 已填寫檢查紀錄 (${state.selfChecks.length})</button>
      <button type="button" class="btn btn-sm btn-primary" id="btn-sc-custom" style="margin-left:auto;">＋ 自訂空白檢查表</button>
    </div>

    ${ui.view === 'templates' ? `
      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row scroll-strip">
            ${categories.map((cat) => `
              <button type="button" class="chip-btn ${ui.filterSystem === cat ? 'active' : ''}" data-sc-cat="${cat}">
                ${cat === 'ALL' ? `全部 (${allTemplates.length})` : cat}
              </button>
            `).join('')}
          </div>
          <input id="sc-search" class="input" style="max-width:240px;min-height:36px;" placeholder="搜尋表單名稱、章節..." value="${escapeHtml(ui.search)}" />
        </div>
      </div>

      <div class="launcher-grid">
        ${filteredTemplates.map((tpl) => {
          const meta = getSystemMeta(tpl.system);
          const numMeas = (tpl.items || []).filter((i) => i.hasMeasure).length;
          return `
            <div class="card" style="display:flex;flex-direction:column;justify-content:space-between;">
              <div class="card-body">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
                  <span class="sys-tag ${meta.tagClass}">${escapeHtml(tpl.system)}</span>
                  <span class="mono" style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(tpl.code)}</span>
                </div>
                <div style="font-weight:700;font-size:0.96rem;margin-bottom:6px;">${escapeHtml(tpl.title)}</div>
                <div style="font-size:0.78rem;color:var(--text-secondary);">依據：${escapeHtml(tpl.specRef || '合約規範')} · 共 ${(tpl.items || []).length} 項（含 ${numMeas} 項數值檢驗）</div>
              </div>
              <div style="padding:10px 16px;border-top:1px solid var(--border);display:flex;justify-content:flex-end;">
                <button type="button" class="btn btn-sm btn-primary" data-start-tpl="${escapeHtml(tpl.id)}">✎ 開始填表 (✓/✗)</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    ` : `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">🗂 已填寫自主檢查紀錄 (${state.selfChecks.length} 份)</h3>
        </div>
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead>
              <tr><th>日期</th><th>時機</th><th>樓層／位置</th><th>檢查表名稱</th><th>判定</th><th>開啟／檢查人</th><th>操作</th></tr>
            </thead>
            <tbody>
              ${state.selfChecks.length ? state.selfChecks.map((r) => `
                <tr>
                  <td class="mono">${escapeHtml(r.date)}</td>
                  <td><span class="pill pill-gray" style="font-size:0.72rem;">${escapeHtml((r.stage || ['施工完成']).join('、'))}</span></td>
                  <td><strong>${escapeHtml(r.floor)}</strong> <span style="color:var(--text-muted);">${escapeHtml(r.location)}</span></td>
                  <td>
                    <span class="sys-tag ${getSystemMeta(r.system).tagClass}">${escapeHtml(r.system)}</span>
                    <strong style="margin-left:6px;">${escapeHtml(r.title)}</strong>
                  </td>
                  <td><span class="pill ${r.failCount > 0 ? 'pill-red' : 'pill-green'}">${escapeHtml(r.status || '合格')}</span></td>
                  <td>${escapeHtml(r.createdBy || r.inspector || '-')}</td>
                  <td>
                    <div class="chips-row">
                      <button type="button" class="btn btn-sm" data-open-rec="${escapeHtml(r.id)}">檢視／編輯</button>
                      ${canDeleteRecord(r, state) ? `<button type="button" class="btn btn-sm btn-danger" data-del-rec="${escapeHtml(r.id)}">🗑 刪除</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('') : `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text-muted);">尚無已填寫紀錄</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `}
  `;

  container.querySelectorAll('[data-sc-view]').forEach((b) => b.addEventListener('click', () => { ui.view = b.dataset.scView; renderSelfCheck(container, state); }));
  container.querySelectorAll('[data-sc-cat]').forEach((b) => b.addEventListener('click', () => { ui.filterSystem = b.dataset.scCat; renderSelfCheck(container, state); }));
  document.getElementById('sc-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderSelfCheck(container, state); });

  container.querySelectorAll('[data-start-tpl]').forEach((b) => {
    b.addEventListener('click', () => {
      const tpl = allTemplates.find((t) => t.id === b.dataset.startTpl);
      if (tpl) { startFillFromTemplate(tpl, state); renderSelfCheck(container, state); }
    });
  });

  container.querySelectorAll('[data-open-rec]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.selfChecks.find((r) => r.id === b.dataset.openRec);
      if (rec) {
        ui.editingIsNew = false;
        ui.editingRecord = JSON.parse(JSON.stringify(rec));
        ui.view = 'fill';
        renderSelfCheck(container, state);
      }
    });
  });

  container.querySelectorAll('[data-del-rec]').forEach((b) => {
    b.addEventListener('click', () => {
      const rec = state.selfChecks.find((r) => r.id === b.dataset.delRec);
      if (rec) confirmAndDeleteSelfCheck(container, rec);
    });
  });

  document.getElementById('btn-sc-custom')?.addEventListener('click', () => {
    openModal({
      title: '📋 建立自訂自主檢查表',
      maxWidth: '500px',
      bodyHtml: `
        <div class="field" style="margin-bottom:10px;"><label for="cust-sc-title">檢查表名稱</label><input id="cust-sc-title" class="input" placeholder="例：13F 中繼冰水板式熱交換器檢查表" /></div>
        <div class="field" style="margin-bottom:10px;">
          <label for="cust-sc-sys">所屬系統</label>
          <select id="cust-sc-sys" class="select">${tplMeta.systems.map((s) => `<option>${escapeHtml(s)}</option>`).join('')}</select>
        </div>
        <div class="field"><label for="cust-sc-items">檢查項目（每行一項）</label><textarea id="cust-sc-items" class="textarea" rows="5" placeholder="基座水平及防震鎖固確認&#10;試壓 12 kgf/cm² 持壓 2 小時無滲漏"></textarea></div>
      `,
      footerHtml: `<button type="button" class="btn" id="cust-sc-cancel">取消</button><button type="button" class="btn btn-primary" id="cust-sc-ok">建立並填寫</button>`,
      onMount: () => {
        document.getElementById('cust-sc-cancel')?.addEventListener('click', closeModal);
        document.getElementById('cust-sc-ok')?.addEventListener('click', () => {
          const title = document.getElementById('cust-sc-title').value.trim() || '自訂工程檢查表';
          const sys = document.getElementById('cust-sc-sys').value;
          const lines = document.getElementById('cust-sc-items').value.split('\n').map((s) => s.trim()).filter(Boolean);
          const customTpl = {
            id: `SC-CUST-${Date.now()}`,
            code: `YKE-CUST-${String((state.customCheckTemplates?.length || 0) + 1).padStart(2, '0')}`,
            system: sys,
            title,
            specRef: '自訂現場規範',
            items: (lines.length ? lines : ['外觀與規格型號核對', '安裝水平與固定牢固確認', '功能／試壓數值測試']).map((t, i) => ({
              id: i + 1, text: t, standard: '符合圖說與規範要求', hold: i === 0, hasMeasure: i === 2, minVal: 0, maxVal: 99999, measureUnit: '實測'
            }))
          };
          saveState((prev) => ({
            ...prev,
            customCheckTemplates: [...(prev.customCheckTemplates || []), customTpl]
          }), 'custom-tpl');
          closeModal();
          startFillFromTemplate(customTpl, getState());
          renderSelfCheck(container, getState());
        });
      }
    });
  });
}
