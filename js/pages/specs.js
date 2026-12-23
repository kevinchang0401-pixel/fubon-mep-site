import { getTemplateMeta, templateIncludes } from '../templates.js';
import { getState, saveState, canEditFeature } from '../storage.js';
import { postToGas, syncFromCloud } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, exportWorkbook, todayIso } from '../utils.js';
import { navigate } from '../app.js';
import { queueSpecForSelfCheck } from './self-check.js';
import { computeSystemDeliveryStats, computeBillingSummary } from '../billing-engine.js';
import { CONTRACT_SYSTEM_PCT, CONTRACT_EQUIP_PCT } from '../contract-pct-data.js';
import { EQUIP_STATUS_OPTIONS, getEquipItemProgressPct, getEquipLight, openEquipIssueModal } from './project-progress.js';

export function openSpecsCheckFilter({ floor = 'ALL', system = 'ALL', subSystem = '' } = {}) {
  ui.tab = 'floor_kb';
  ui.kbFloor = floor || 'ALL';
  ui.kbSystem = system || 'ALL';
  ui.kbSearch = subSystem || '';
  ui.kbShowAll = false;
}

export const ALL_37_FLOORS = [
  'BF', 'B5F', 'B4F', 'B3F', 'B2F', 'B1F',
  '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '9F',
  '10F', '11F', '12F', '13F', '14F', '15F', '16F', '17F', '18F',
  '19F', '20F', '21F', '22F', '23F', '24F', '25F', '26F', '27F',
  'R1F', 'R2F', 'R3F', '立管'
];

const QUICK_FLOOR_PILLS = ['ALL', 'B5F', 'B2F', 'B1F', '1F', '7F', '10F', '13F', '15F', '16F', '27F', 'R2F', '立管'];
const SYSTEM_ORDER = ['電力系統', '空調排煙', '消防系統', '給排水', '弱電監控', '防火填塞'];
const CAT_ORDER = { '主設備與配電盤': 0, '管材／風管／電纜': 1, '防火填塞與配件': 2, '閥件／末端／器具': 3 };

const ui = {
  tab: 'floor_kb', // 'floor_kb' | 'core_specs'
  kbFloor: 'ALL',
  kbSystem: 'ALL',
  kbCategory: 'EQUIP_ONLY',
  kbDeliveryFilter: 'ALL', // 'ALL' | 'UNDELIVERED' | 'DELIVERED'
  kbSearch: '',
  kbShowAll: false,
  coreSystem: 'ALL',
  coreCategory: 'ALL',
  coreSearch: ''
};

export function renderSpecs(container, state) {
  const activeTplId = state.settings.activeTemplate || 'office_mep';
  const tplMeta = getTemplateMeta(activeTplId);
  const isAdmin = Boolean(state.settings.isAdminUnlocked);
  const floorItems = state.floorEquipment || [];
  const tplSpecs = (state.equipSpecs || []).filter((s) => templateIncludes(activeTplId, s.template));

  function openFloorDetailModal(eq) {
    const entries = ALL_37_FLOORS
      .filter((fl) => eq.floors && Number(eq.floors[fl] || 0) > 0)
      .map((fl) => [fl, eq.floors[fl]]);
    const rec = (getState().deliveryLogs || {})[eq.id] || {};
    const floorDone = rec.floorDone || {};

    openModal({
      title: `📍 各樓層數量與到貨勾選 — ${eq.system}`,
      maxWidth: '620px',
      bodyHtml: `
        <div style="margin-bottom:10px;">
          <div style="font-weight:800;font-size:0.95rem;">${escapeHtml(eq.spec || eq.name)}</div>
          <div style="font-size:0.8rem;color:var(--text-secondary);margin-top:4px;">
            所屬分項：${escapeHtml(eq.subSystem || '-')} ｜ 全棟 100R2 數量：<strong class="mono">${eq.qty100R2} ${escapeHtml(eq.unit)}</strong>
            ${eq.qtyAdd > 0 ? `（+衍生 ${eq.qtyAdd} ${escapeHtml(eq.unit)}）` : ''}
          </div>
          <div style="margin-top:6px;padding:8px 10px;background:var(--bg-muted);border-radius:8px;font-size:0.82rem;">
            <strong>定量驗收標準：</strong>${escapeHtml(eq.acceptanceRule)}
          </div>
        </div>
        ${entries.length ? `
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;padding:8px 10px;background:#F8FAFC;border:1px solid var(--border);border-radius:8px;">
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.8rem;font-weight:700;color:var(--brand-navy);">
              📅 進貨日期：
              <input type="date" id="fld-modal-date" class="form-control mono" style="width:138px;padding:3px 6px;font-size:0.78rem;" value="${escapeHtml(rec.deliveryDate || '')}" />
            </label>
            <div class="chips-row" style="gap:6px;">
              <button type="button" class="btn btn-sm btn-primary" id="fld-modal-all" style="min-height:28px;font-size:0.76rem;">⚡ 全選到貨</button>
              <button type="button" class="btn btn-sm" id="fld-modal-clear" style="min-height:28px;font-size:0.76rem;">↺ 全部取消</button>
            </div>
          </div>
          <div style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:6px;">勾選已到貨樓層後按「💾 儲存」（或直接點選即時計算）：</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;max-height:290px;overflow-y:auto;">
            ${entries.map(([fl, qty]) => {
              const done = Boolean(floorDone[fl] ?? rec.checked);
              return `
                <label style="border:1.5px solid ${done ? 'var(--status-green)' : 'var(--border)'};border-radius:8px;padding:8px 10px;background:${done ? '#ecfdf5' : (ui.kbFloor === fl ? 'var(--brand-ark-soft)' : '#fff')};display:flex;justify-content:space-between;align-items:center;cursor:pointer;gap:4px;">
                  <span style="display:inline-flex;align-items:center;gap:5px;">
                    <input type="checkbox" data-dl-fl-chk="${escapeHtml(eq.id)}:${escapeHtml(fl)}" ${done ? 'checked' : ''} />
                    <strong class="mono">${escapeHtml(fl)}</strong>
                  </span>
                  <span class="pill pill-blue mono">${qty} ${escapeHtml(eq.unit)}</span>
                </label>
              `;
            }).join('')}
          </div>
        ` : `<div style="padding:14px;background:var(--bg-muted);border-radius:8px;font-size:0.84rem;color:var(--text-secondary);">本項目於 100R2 數量表中為全棟／管道間統整項目（總量 ${eq.qty100R2} ${escapeHtml(eq.unit)}），未拆列單一樓層欄位。</div>`}
      `,
      footerHtml: `
        <button type="button" class="btn btn-success" id="fld-modal-save">💾 儲存到貨樓層</button>
        <button type="button" class="btn btn-primary" id="fld-modal-check">✅ 帶入自主檢查表</button>
        <button type="button" class="btn" id="fld-modal-close">關閉</button>
      `,
      onMount: () => {
        const saveFloorSelection = () => {
          const cur = ((getState().deliveryLogs || {})[eq.id] || {});
          const nextFlDone = { ...(cur.floorDone || {}) };
          document.querySelectorAll('[data-dl-fl-chk]').forEach((chk) => {
            const [, fl] = chk.dataset.dlFlChk.split(':');
            nextFlDone[fl] = chk.checked;
            const lbl = chk.closest('label');
            if (lbl) {
              lbl.style.borderColor = chk.checked ? 'var(--status-green)' : 'var(--border)';
              lbl.style.background = chk.checked ? '#ecfdf5' : '#fff';
            }
          });
          const sumDelivered = entries.reduce((acc, [f, q]) => acc + (nextFlDone[f] ? Number(q || 0) : 0), 0);
          const allDone = entries.length > 0 && entries.every(([f]) => nextFlDone[f]);
          const dateVal = document.getElementById('fld-modal-date')?.value || cur.deliveryDate || '';
          updateDeliveryLog(eq.id, {
            floorDone: nextFlDone,
            deliveredQty: sumDelivered,
            checked: allDone,
            deliveryDate: dateVal,
            status: allDone ? '已到貨待裝' : (sumDelivered > 0 ? '部分到貨' : '未進貨')
          });
          renderKbResults();
        };

        document.querySelectorAll('[data-dl-fl-chk]').forEach((chk) => {
          chk.addEventListener('change', saveFloorSelection);
        });
        document.getElementById('fld-modal-date')?.addEventListener('change', saveFloorSelection);
        document.getElementById('fld-modal-all')?.addEventListener('click', () => {
          document.querySelectorAll('[data-dl-fl-chk]').forEach((chk) => { chk.checked = true; });
          saveFloorSelection();
        });
        document.getElementById('fld-modal-clear')?.addEventListener('click', () => {
          document.querySelectorAll('[data-dl-fl-chk]').forEach((chk) => { chk.checked = false; });
          saveFloorSelection();
        });
        document.getElementById('fld-modal-save')?.addEventListener('click', () => {
          saveFloorSelection();
          closeModal();
          toast('✅ 已儲存各樓層到貨勾選與進貨日期', 'success');
        });
        document.getElementById('fld-modal-close')?.addEventListener('click', closeModal);
        document.getElementById('fld-modal-check')?.addEventListener('click', () => {
          closeModal();
          queueSpecForSelfCheck({
            ...eq,
            floor: ui.kbFloor !== 'ALL' ? ui.kbFloor : (entries[0]?.[0] || '')
          });
          navigate('/self-check');
        });
      }
    });
  }

  function openFloorEquipEditorModal(existing = null) {
    const eq = existing ? JSON.parse(JSON.stringify(existing)) : {
      id: `EQ-ADM-${Date.now()}`,
      system: ui.kbSystem !== 'ALL' ? ui.kbSystem : '電力系統',
      subSystem: '管理者新增項目',
      category: '主設備與配電盤',
      name: '',
      spec: '',
      unit: '台',
      qty100R2: 1,
      qtyAdd: 0,
      floors: ui.kbFloor !== 'ALL' ? { [ui.kbFloor]: 1 } : {},
      floorSummary: '',
      acceptanceRule: '',
      minVal: 0,
      maxVal: 100,
      measureUnit: '',
      checkTemplateId: 'SC-EL-01'
    };

    openModal({
      title: existing ? `✎ 編輯樓層設備知識庫 — ${eq.id}` : '＋ 新增樓層設備知識庫項目（管理者）',
      maxWidth: '600px',
      bodyHtml: `
        <div class="form-grid" style="grid-template-columns:1fr 1fr;">
          <div class="field"><label for="fe-sys">系統別</label><input id="fe-sys" class="input" value="${escapeHtml(eq.system)}" /></div>
          <div class="field"><label for="fe-cat">分類</label><input id="fe-cat" class="input" value="${escapeHtml(eq.category)}" /></div>
          <div class="field"><label for="fe-name">設備／管材名稱</label><input id="fe-name" class="input" value="${escapeHtml(eq.name)}" /></div>
          <div class="field"><label for="fe-unit">單位</label><input id="fe-unit" class="input" value="${escapeHtml(eq.unit)}" /></div>
          <div class="field"><label for="fe-q1">全棟 100R2 總量</label><input id="fe-q1" type="number" step="0.1" class="input mono" value="${eq.qty100R2}" /></div>
          <div class="field"><label for="fe-q2">新增衍生數量</label><input id="fe-q2" type="number" step="0.1" class="input mono" value="${eq.qtyAdd}" /></div>
          <div class="field"><label for="fe-min">檢驗下限 (Min)</label><input id="fe-min" type="number" step="0.01" class="input mono" value="${eq.minVal}" /></div>
          <div class="field"><label for="fe-max">檢驗上限 (Max)</label><input id="fe-max" type="number" step="0.01" class="input mono" value="${eq.maxVal}" /></div>
        </div>
        <div class="field" style="margin-top:10px;"><label for="fe-floors">各樓層數量 JSON（例：{"B5F":2,"10F":4}）</label><input id="fe-floors" class="input mono" value="${escapeHtml(JSON.stringify(eq.floors || {}))}" /></div>
        <div class="field" style="margin-top:10px;"><label for="fe-rule">定量驗收標準</label><textarea id="fe-rule" class="textarea" rows="2">${escapeHtml(eq.acceptanceRule)}</textarea></div>
      `,
      footerHtml: `<button type="button" class="btn" id="fe-cancel">取消</button><button type="button" class="btn btn-primary" id="fe-save">💾 儲存知識庫項目</button>`,
      onMount: () => {
        document.getElementById('fe-cancel')?.addEventListener('click', closeModal);
        document.getElementById('fe-save')?.addEventListener('click', async () => {
          eq.system = document.getElementById('fe-sys').value.trim() || '電力系統';
          eq.category = document.getElementById('fe-cat').value.trim() || '主設備與配電盤';
          eq.name = document.getElementById('fe-name').value.trim();
          eq.spec = eq.name;
          eq.unit = document.getElementById('fe-unit').value.trim() || '台';
          eq.qty100R2 = Number(document.getElementById('fe-q1').value) || 0;
          eq.qtyAdd = Number(document.getElementById('fe-q2').value) || 0;
          eq.minVal = Number(document.getElementById('fe-min').value) || 0;
          eq.maxVal = Number(document.getElementById('fe-max').value) || 99999;
          eq.acceptanceRule = document.getElementById('fe-rule').value.trim();
          try {
            eq.floors = JSON.parse(document.getElementById('fe-floors').value || '{}');
          } catch (e) {
            toast('各樓層數量 JSON 格式有誤', 'error');
            return;
          }
          if (!eq.name) { toast('請填寫設備或管材名稱', 'error'); return; }
          const flEntries = Object.entries(eq.floors);
          eq.floorSummary = flEntries.length
            ? flEntries.slice(0, 6).map(([f, q]) => `${f}:${q}${eq.unit}`).join('、')
            : '全棟共用（未分層列）';

          saveState((prev) => {
            const list = [...(prev.floorEquipment || [])];
            const idx = list.findIndex((x) => x.id === eq.id);
            if (idx >= 0) list[idx] = eq;
            else list.unshift(eq);
            return { ...prev, floorEquipment: list };
          }, 'floor-kb-save');
          closeModal();
          renderKbResults();
          await postToGas({ action: 'adminSaveFloorEquip', item: { ...eq, floorsJson: JSON.stringify(eq.floors) } });
          toast('已儲存樓層設備知識庫項目（含稽核備份）', 'success');
        });
      }
    });
  }

  function openCoreSpecEditorModal(existing = null) {
    const s = existing ? JSON.parse(JSON.stringify(existing)) : {
      id: `SPEC-ADM-${Date.now()}`,
      template: activeTplId === 'epc_all' ? 'office_mep' : activeTplId,
      system: '電力系統',
      category: '主設備',
      name: '',
      specValue: '',
      unit: '台',
      qty100R2: 1,
      qtyAdd: 0,
      acceptanceRule: '',
      minVal: 0,
      maxVal: 100,
      measureUnit: '',
      checkTemplateId: 'SC-EL-01'
    };

    openModal({
      title: existing ? `✎ 編輯核定規格 — ${s.id}` : '＋ 新增設備／管材核定規格（管理者）',
      maxWidth: '580px',
      bodyHtml: `
        <div class="form-grid" style="grid-template-columns:1fr 1fr;">
          <div class="field"><label for="sp-sys">系統別</label><input id="sp-sys" class="input" value="${escapeHtml(s.system)}" /></div>
          <div class="field"><label for="sp-cat">設備／材料分類</label><input id="sp-cat" class="input" value="${escapeHtml(s.category)}" /></div>
          <div class="field"><label for="sp-name">設備／管材名稱</label><input id="sp-name" class="input" value="${escapeHtml(s.name)}" /></div>
          <div class="field"><label for="sp-unit">單位</label><input id="sp-unit" class="input" value="${escapeHtml(s.unit)}" /></div>
          <div class="field"><label for="sp-qty1">100R2 數量</label><input id="sp-qty1" type="number" class="input mono" value="${s.qty100R2}" /></div>
          <div class="field"><label for="sp-qty2">新增衍生數量</label><input id="sp-qty2" type="number" class="input mono" value="${s.qtyAdd}" /></div>
          <div class="field"><label for="sp-min">檢驗下限值 (Min)</label><input id="sp-min" type="number" step="0.01" class="input mono" value="${s.minVal}" /></div>
          <div class="field"><label for="sp-max">檢驗上限值 (Max)</label><input id="sp-max" type="number" step="0.01" class="input mono" value="${s.maxVal}" /></div>
          <div class="field"><label for="sp-munit">量測單位</label><input id="sp-munit" class="input" value="${escapeHtml(s.measureUnit)}" placeholder="kgf/cm² / mm / MΩ" /></div>
          <div class="field"><label for="sp-sctpl">對應自檢表代碼</label><input id="sp-sctpl" class="input mono" value="${escapeHtml(s.checkTemplateId)}" /></div>
        </div>
        <div class="field" style="margin-top:10px;"><label for="sp-rule">定量驗收標準說明</label><textarea id="sp-rule" class="textarea" rows="2">${escapeHtml(s.acceptanceRule)}</textarea></div>
      `,
      footerHtml: `<button type="button" class="btn" id="sp-cancel">取消</button><button type="button" class="btn btn-primary" id="sp-save">💾 儲存規格標準</button>`,
      onMount: () => {
        document.getElementById('sp-cancel')?.addEventListener('click', closeModal);
        document.getElementById('sp-save')?.addEventListener('click', async () => {
          s.system = document.getElementById('sp-sys').value.trim();
          s.category = document.getElementById('sp-cat').value.trim();
          s.name = document.getElementById('sp-name').value.trim();
          s.specValue = s.name;
          s.unit = document.getElementById('sp-unit').value.trim();
          s.qty100R2 = Number(document.getElementById('sp-qty1').value) || 0;
          s.qtyAdd = Number(document.getElementById('sp-qty2').value) || 0;
          s.minVal = Number(document.getElementById('sp-min').value) || 0;
          s.maxVal = Number(document.getElementById('sp-max').value) || 99999;
          s.measureUnit = document.getElementById('sp-munit').value.trim();
          s.checkTemplateId = document.getElementById('sp-sctpl').value.trim();
          s.acceptanceRule = document.getElementById('sp-rule').value.trim();
          if (!s.name) { toast('請填寫名稱', 'error'); return; }

          saveState((prev) => {
            const idx = prev.equipSpecs.findIndex((x) => x.id === s.id);
            const next = [...prev.equipSpecs];
            if (idx >= 0) next[idx] = s;
            else next.unshift(s);
            return { ...prev, equipSpecs: next };
          }, 'spec-save');
          closeModal();
          renderCoreResults();
          await postToGas({ action: 'adminSaveSpec', spec: s });
          toast('已儲存設備規格標準（含稽核備份）', 'success');
        });
      }
    });
  }

  function getDeliveryRecord(eq) {
    const logs = getState().deliveryLogs || {};
    const rec = logs[eq.id] || {};
    const costQty = Math.max(0, Number(eq.qty100R2 || 0) + Number(eq.qtyAdd || 0));
    const checked = Boolean(rec.checked);
    const deliveredQty = (rec.deliveredQty !== undefined && rec.deliveredQty !== null && rec.deliveredQty !== '')
      ? Math.max(0, Number(rec.deliveredQty || 0))
      : (checked ? costQty : 0);
    const pct = costQty > 0 ? Math.min(100, Number(((deliveredQty / costQty) * 100).toFixed(1))) : (checked ? 100 : 0);
    const status = rec.status || (checked || pct >= 100 ? '已到貨待裝' : (deliveredQty > 0 ? '部分到貨' : '未進貨'));
    const progressPct = getEquipItemProgressPct(eq, { ...rec, status, checked, deliveredQty });
    return {
      costQty,
      checked,
      deliveredQty,
      plannedDate: rec.plannedDate || '',
      deliveryDate: rec.deliveryDate || '',
      status,
      floorDone: rec.floorDone || {},
      updatedBy: rec.updatedBy || '',
      pct,
      progressPct,
      isDelivered: checked || deliveredQty > 0 || status !== '未進貨'
    };
  }

  function updateDeliveryLog(eqId, patch) {
    const eq = floorItems.find((x) => x.id === eqId);
    if (!eq) return;
    const costQty = Math.max(0, Number(eq.qty100R2 || 0) + Number(eq.qtyAdd || 0));
    const curUser = getState().settings?.userName || '現場工程師';
    saveState((prev) => {
      const prevLogs = (prev.deliveryLogs && typeof prev.deliveryLogs === 'object') ? prev.deliveryLogs : {};
      const oldRec = prevLogs[eqId] || {};
      const nextRec = {
        ...oldRec,
        ...patch,
        updatedBy: curUser,
        updatedAt: todayIso()
      };
      if (patch.checked === true) {
        if (nextRec.deliveredQty === undefined || nextRec.deliveredQty === '' || Number(nextRec.deliveredQty) === 0) {
          nextRec.deliveredQty = costQty;
        }
        if (!nextRec.deliveryDate) nextRec.deliveryDate = todayIso();
        if (!patch.status && (!nextRec.status || nextRec.status === '未進貨' || nextRec.status === '部分到貨')) {
          nextRec.status = '已到貨待裝';
        }
      }
      if (patch.checked === false && !patch.status) {
        nextRec.status = Number(nextRec.deliveredQty || 0) > 0 ? '部分到貨' : '未進貨';
      }
      if (patch.deliveredQty !== undefined) {
        const q = Math.max(0, Number(patch.deliveredQty || 0));
        nextRec.deliveredQty = q;
        nextRec.checked = costQty > 0 ? q >= costQty : q > 0;
        if (q > 0 && !nextRec.deliveryDate) nextRec.deliveryDate = todayIso();
        if (!patch.status) {
          nextRec.status = nextRec.checked ? '已到貨待裝' : (q > 0 ? '部分到貨' : '未進貨');
        }
      }
      const nextLogs = {
        ...prevLogs,
        [eqId]: nextRec
      };
      return {
        ...prev,
        deliveryLogs: nextLogs
      };
    }, 'delivery-log');
    const savedRec = (getState().deliveryLogs || {})[eqId] || {};
    const recPayload = {
      id: eqId,
      system: eq.system || '',
      subSystem: eq.subSystem || '',
      name: eq.spec || eq.name || '',
      costQty,
      ...savedRec
    };
    postToGas({ action: 'updateDeliveryLog', record: recPayload }, { queueOnFailure: false }).then((r) => {
      if (!r?.ok) {
        postToGas({ action: 'saveRecord', sheetName: '設備進貨CheckList', record: recPayload });
      }
    });
  }

  function getFilteredFloorItems() {
    const tokens = ui.kbSearch.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return floorItems
      .filter((eq) => {
        if (ui.kbFloor !== 'ALL') {
          if (!eq.floors || !(Number(eq.floors[ui.kbFloor] || 0) > 0)) return false;
        }
        if (ui.kbSystem !== 'ALL' && eq.system !== ui.kbSystem) return false;
        if (ui.kbCategory === 'EQUIP_ONLY') {
          if (eq.category === '管材／風管／電纜') return false;
          if (eq.system === '電力系統') {
            if (eq.category !== '主設備與配電盤') return false;
            if (String(eq.spec || eq.name || '').includes('｜')) return false;
          }
        } else if (ui.kbCategory !== 'ALL' && eq.category !== ui.kbCategory) {
          return false;
        }
        if (ui.kbDeliveryFilter !== 'ALL') {
          const dl = getDeliveryRecord(eq);
          if (ui.kbDeliveryFilter === 'DELIVERED' && !dl.isDelivered && !/部分到貨|已到貨待裝|施工安裝中|已安裝完成/.test(dl.status || '')) return false;
          if (ui.kbDeliveryFilter === 'UNDELIVERED' && (dl.isDelivered || /部分到貨|已到貨待裝|施工安裝中|已安裝完成|異常卡關/.test(dl.status || ''))) return false;
          if (ui.kbDeliveryFilter === 'ISSUE' && dl.status !== '異常卡關' && getEquipLight(dl.status, dl.progressPct) !== 'red') return false;
          if (ui.kbDeliveryFilter.startsWith('STATUS:') && dl.status !== ui.kbDeliveryFilter.slice(7)) return false;
        }
        if (tokens.length) {
          const hay = `${eq.system} ${eq.subSystem} ${eq.category} ${eq.name} ${eq.spec} ${eq.acceptanceRule}`.toLowerCase();
          if (!tokens.every((t) => hay.includes(t))) return false;
        }
        return true;
      })
      .sort((a, b) => (CAT_ORDER[a.category] ?? 9) - (CAT_ORDER[b.category] ?? 9));
  }

  function renderKbResults() {
    const pane = document.getElementById('kb-results-pane');
    if (!pane) return;

    const latestState = getState();
    const deliveryStats = computeSystemDeliveryStats(floorItems, latestState.deliveryLogs);
    const billingSum = computeBillingSummary(latestState.billing);
    const sysDeliveredContractPct = {};
    let totalDeliveredContractPct = 0;
    SYSTEM_ORDER.forEach((sys) => {
      const sysShare = Number(CONTRACT_SYSTEM_PCT[sys] || 0);
      const sysDelivRatio = (deliveryStats.bySystem.find((x) => x.system === sys)?.pct || 0) / 100;
      const val = Number((sysShare * sysDelivRatio).toFixed(2));
      sysDeliveredContractPct[sys] = val;
      totalDeliveredContractPct += val;
    });
    const billingCumPct = Number((Number(billingSum?.prevPct || 0) + Number(billingSum?.currentPct || 0)).toFixed(2));
    const gapPct = Number((totalDeliveredContractPct - billingCumPct).toFixed(2));
    const canLogDelivery = isAdmin || canEditFeature(latestState, 'diaryEdit') || canEditFeature(latestState, 'specsEdit');

    const statusCounts = {};
    EQUIP_STATUS_OPTIONS.forEach((s) => { statusCounts[s] = 0; });
    let issueCount = 0;
    let deliveredChipCount = 0;
    let undeliveredChipCount = 0;
    floorItems.forEach((eq) => {
      const dl = getDeliveryRecord(eq);
      statusCounts[dl.status] = (statusCounts[dl.status] || 0) + 1;
      const isIssue = dl.status === '異常卡關' || getEquipLight(dl.status, dl.progressPct) === 'red';
      if (isIssue) issueCount += 1;
      if (dl.isDelivered || /部分到貨|已到貨待裝|施工安裝中|已安裝完成/.test(dl.status || '')) {
        deliveredChipCount += 1;
      } else if (!isIssue) {
        undeliveredChipCount += 1;
      }
    });

    const currentFloorItems = floorItems.filter((eq) =>
      ui.kbFloor === 'ALL' ? true : (eq.floors && Number(eq.floors[ui.kbFloor] || 0) > 0)
    );
    const filtered = getFilteredFloorItems();
    const limit = ui.kbShowAll ? filtered.length : 80;
    const shown = filtered.slice(0, limit);

    const sysBreakdown = SYSTEM_ORDER.map((sys) => ({
      sys,
      count: currentFloorItems.filter((x) => x.system === sys).length
    }));

    pane.innerHTML = `
      <div class="card" style="margin-bottom:10px;border-left:4px solid var(--status-green);padding:12px 14px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <div style="font-weight:800;font-size:0.92rem;color:var(--brand-navy);">
              📦 實際進貨數量與進度總覽（整體進貨比：<span class="mono" style="color:var(--status-green);">${deliveryStats.overallPct.toFixed(1)}%</span> ｜ 已登記 ${deliveryStats.deliveredItemCount} / ${deliveryStats.totalItemCount} 項）
            </div>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:2px;">
              現場工程師可直接勾選已進貨、輸入實際進貨數量與進貨日期，系統自動彙算各系統進貨比例並連動「計價比例」進行差異比智能診斷。
            </div>
          </div>
          <div class="chips-row no-print" style="flex-wrap:wrap;gap:6px;align-items:center;">
            <button type="button" class="chip-btn ${ui.kbDeliveryFilter === 'ALL' ? 'active' : ''}" data-dl-filter="ALL">全部項目 (${deliveryStats.totalItemCount})</button>
            <button type="button" class="chip-btn ${ui.kbDeliveryFilter === 'DELIVERED' ? 'active' : ''}" data-dl-filter="DELIVERED">✅ 已進貨 (${deliveredChipCount})</button>
            <button type="button" class="chip-btn ${ui.kbDeliveryFilter === 'UNDELIVERED' ? 'active' : ''}" data-dl-filter="UNDELIVERED">⏳ 未進貨 (${undeliveredChipCount})</button>
            <button type="button" class="chip-btn ${ui.kbDeliveryFilter === 'ISSUE' ? 'active' : ''}" data-dl-filter="ISSUE" style="${ui.kbDeliveryFilter === 'ISSUE' ? 'background:#dc2626;color:#fff;border-color:#dc2626;' : 'color:#b91c1c;border-color:#fca5a5;'}">🔴 有問題/異常 (${issueCount})</button>
            <select id="kb-flt-status" class="select" aria-label="篩選細項狀態" style="min-width:155px;min-height:30px;padding:2px 8px;font-size:0.78rem;">
              <option value="ALL" ${ui.kbDeliveryFilter === 'ALL' ? 'selected' : ''}>細項狀態：不限</option>
              ${EQUIP_STATUS_OPTIONS.map((opt) => `
                <option value="STATUS:${escapeHtml(opt)}" ${ui.kbDeliveryFilter === `STATUS:${opt}` ? 'selected' : ''}>${opt === '異常卡關' ? '🔴 ' : ''}${escapeHtml(opt)} (${statusCounts[opt] || 0})</option>
              `).join('')}
            </select>
          </div>
        </div>
        <div class="chips-row scroll-strip" style="margin-top:8px;">
          ${deliveryStats.bySystem.map((s) => `
            <span class="pill ${s.pct > 0 ? 'pill-green' : 'pill-gray'} mono" style="font-size:0.74rem;">
              ${escapeHtml(s.system)}：${s.pct.toFixed(1)}% (合約${Number(CONTRACT_SYSTEM_PCT[s.system] || 0).toFixed(1)}%→已進${sysDeliveredContractPct[s.system].toFixed(2)}%)
            </span>
          `).join('')}
        </div>
        <div id="kb-contract-gap-card" style="margin-top:8px;padding:8px 10px;border-radius:8px;background:#f8fafc;border:1px solid #cbd5e1;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px;font-size:0.78rem;">
          <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
            <strong>📊 進貨 vs 業主計價差異（僅顯示比例，無金額）：</strong>
            <span class="pill pill-blue mono">已進貨換算合約：${totalDeliveredContractPct.toFixed(2)}%</span>
            <span class="pill pill-dark mono">業主累計計價：${billingCumPct.toFixed(2)}%</span>
            <span class="pill ${gapPct > 0.5 ? 'pill-amber' : 'pill-green'} mono">
              ${gapPct > 0 ? `＋可提報差異 ${gapPct.toFixed(2)}%（貨已到尚未計價）` : `差異 ${gapPct.toFixed(2)}%`}
            </span>
          </div>
          <a href="#/billing" class="btn btn-sm">💰 前往計價比例對照 →</a>
        </div>
      </div>

      <div class="chips-row scroll-strip" style="margin-bottom:10px;">
        <button type="button" class="chip-btn ${ui.kbSystem === 'ALL' ? 'active' : ''}" data-kb-sys="ALL">
          全部系統 (${currentFloorItems.length})
        </button>
        ${sysBreakdown.map((b) => `
          <button type="button" class="chip-btn ${ui.kbSystem === b.sys ? 'active' : ''}" data-kb-sys="${escapeHtml(b.sys)}">
            ${escapeHtml(b.sys)} (${b.count})
          </button>
        `).join('')}
      </div>

      <div class="card" style="margin-bottom:12px;border-left:4px solid var(--brand-ark);">
        <div class="card-header">
          <div>
            <h3 class="card-title">
              ${ui.kbFloor === 'ALL'
                ? `🏢 設備到貨數量 Excel 控管表（共 ${filtered.length} 項）`
                : `📍 ${escapeHtml(ui.kbFloor)} 設備到貨數量表（共 ${filtered.length} 項）`}
            </h3>
            <div style="font-size:0.75rem;color:var(--text-secondary);margin-top:2px;">
              輸入到貨數量與日期即自動儲存；需查看驗收標準請點「✅ 自檢」或「📍 明細」。
            </div>
          </div>
          <div class="chips-row no-print">
            <span class="pill pill-green" style="font-size:0.72rem;">✓ 異動自動儲存</span>
            <button type="button" class="btn btn-sm btn-navy" id="btn-kb-sync-sheet">☁️ 雲端同步</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-kb-xlsx">📊 匯出 Excel</button>
            ${isAdmin
              ? `<button type="button" class="btn btn-sm btn-primary" id="btn-kb-add">＋ 新增項目</button>`
              : `<span class="pill pill-gray">🔒 成本規格唯讀（進貨數量可登記）</span>`}
          </div>
        </div>

        <div class="desktop-only">
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table" style="font-size:0.76rem;">
              <thead style="position:sticky;top:0;z-index:2;background:#1e293b;color:#fff;">
                <tr>
                  <th style="min-width:92px;">系統／種類</th>
                  <th style="min-width:210px;">項目名稱</th>
                  <th style="min-width:90px;">${ui.kbFloor === 'ALL' ? '樓層／總量' : `${escapeHtml(ui.kbFloor)}／總量`}</th>
                  <th style="text-align:center;min-width:74px;">合約佔比</th>
                  <th style="min-width:130px;">已到數量 / 進度</th>
                  <th style="min-width:122px;">到貨日期</th>
                  <th style="min-width:118px;">狀態</th>
                  <th class="no-print" style="min-width:140px;">明細／自檢</th>
                </tr>
              </thead>
              <tbody>
                ${shown.length ? shown.map((eq) => {
                  const flQty = ui.kbFloor !== 'ALL' ? eq.floors?.[ui.kbFloor] : null;
                  const dl = getDeliveryRecord(eq);
                  const pillCls = dl.pct >= 100 ? 'pill-green' : (dl.pct > 0 ? 'pill-amber' : 'pill-gray');
                  const cPct = Number(CONTRACT_EQUIP_PCT[eq.id] || 0);
                  return `
                    <tr>
                      <td style="padding:5px 7px;">
                        <span class="pill pill-blue" style="font-size:0.68rem;">${escapeHtml(eq.system)}</span>
                        <div style="font-size:0.68rem;color:var(--text-muted);margin-top:2px;">${escapeHtml(eq.category)}</div>
                      </td>
                      <td style="padding:5px 7px;font-weight:700;color:var(--brand-navy);">
                        ${escapeHtml(eq.spec || eq.name)}
                      </td>
                      <td class="mono" style="padding:5px 7px;">
                        ${ui.kbFloor === 'ALL'
                          ? `<strong>${dl.costQty} ${escapeHtml(eq.unit)}</strong><div style="font-size:0.68rem;color:var(--text-muted);max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(eq.floorSummary)}">${escapeHtml(eq.floorSummary)}</div>`
                          : `<strong style="color:var(--status-green);">${flQty} ${escapeHtml(eq.unit)}</strong> <span style="font-size:0.68rem;color:var(--text-muted);">/ 全${dl.costQty}</span>`}
                      </td>
                      <td class="mono" style="padding:5px 7px;text-align:center;font-weight:700;color:#0369a1;">
                        ${cPct > 0 ? `${cPct.toFixed(3)}%` : '—'}
                      </td>
                      <td class="no-print" style="padding:5px 7px;">
                        <div style="display:flex;align-items:center;gap:4px;">
                          <input type="checkbox" data-dl-chk="${escapeHtml(eq.id)}" ${dl.checked ? 'checked' : ''} ${canLogDelivery ? '' : 'disabled'} title="全數到貨" />
                          <input type="number" min="0" step="any" class="form-control mono" style="width:62px;padding:2px 4px;font-size:0.75rem;" placeholder="數量" value="${dl.deliveredQty || ''}" data-dl-qty="${escapeHtml(eq.id)}" ${canLogDelivery ? '' : 'disabled'} />
                          <span class="pill ${getEquipLight(dl.status, dl.progressPct) === 'red' ? 'pill-red' : pillCls} mono" data-dl-pct="${escapeHtml(eq.id)}" style="font-size:0.68rem;padding:1px 5px;">${dl.status === '異常卡關' ? '🔴' : `${dl.progressPct}%`}</span>
                        </div>
                      </td>
                      <td class="no-print" style="padding:5px 7px;">
                        <input type="date" class="form-control mono" style="width:116px;padding:2px 4px;font-size:0.73rem;" title="到貨日期" value="${escapeHtml(dl.deliveryDate)}" data-dl-date="${escapeHtml(eq.id)}" ${canLogDelivery ? '' : 'disabled'} />
                      </td>
                      <td class="no-print" style="padding:5px 7px;">
                        <select class="select" data-dl-status="${escapeHtml(eq.id)}" style="padding:2px 4px;min-height:26px;font-size:0.72rem;" ${canLogDelivery ? '' : 'disabled'}>
                          ${EQUIP_STATUS_OPTIONS.map((opt) => `<option value="${escapeHtml(opt)}" ${dl.status === opt ? 'selected' : ''}>${opt === '異常卡關' ? '🔴 ' : ''}${escapeHtml(opt)}</option>`).join('')}
                        </select>
                      </td>
                      <td class="no-print" style="padding:5px 7px;">
                        <div class="chips-row" style="gap:3px;">
                          <button type="button" class="btn btn-sm btn-primary" style="min-height:26px;padding:2px 6px;font-size:0.7rem;" data-kb-check="${escapeHtml(eq.id)}">✅ 自檢</button>
                          <button type="button" class="btn btn-sm" style="min-height:26px;padding:2px 6px;font-size:0.7rem;" data-kb-detail="${escapeHtml(eq.id)}">📍 明細</button>
                          <button type="button" class="btn btn-sm ${dl.status === '異常卡關' ? 'btn-danger' : ''}" style="min-height:26px;padding:2px 6px;font-size:0.7rem;" data-dl-issue="${escapeHtml(eq.id)}">🚨</button>
                          ${isAdmin ? `<button type="button" class="btn btn-sm" style="min-height:26px;padding:2px 6px;font-size:0.7rem;" data-kb-edit="${escapeHtml(eq.id)}">✎</button>` : ''}
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('') : `<tr><td colspan="8" style="text-align:center;padding:24px;color:var(--text-muted);">此樓層與系統組合下尚無符合項目</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
          <div class="m-card-list">
            ${shown.length ? shown.map((eq) => {
              const flQty = ui.kbFloor !== 'ALL' ? eq.floors?.[ui.kbFloor] : null;
              const dl = getDeliveryRecord(eq);
              const pillCls = dl.pct >= 100 ? 'pill-green' : (dl.pct > 0 ? 'pill-amber' : 'pill-gray');
              return `
                <article class="m-card m-accent-ark">
                  <div class="m-card-head">
                    <div class="chips-row">
                      <span class="pill pill-blue">${escapeHtml(eq.system)}</span>
                      <span style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(eq.category)}</span>
                    </div>
                    ${ui.kbFloor !== 'ALL'
                      ? `<span class="pill pill-green mono" style="font-size:0.86rem;font-weight:800;">${escapeHtml(ui.kbFloor)}：${flQty} ${escapeHtml(eq.unit)}</span>`
                      : `<span class="pill pill-gray mono">成本 ${dl.costQty} ${escapeHtml(eq.unit)}</span>`}
                  </div>
                  <div class="m-card-title">${escapeHtml(eq.spec || eq.name)}</div>
                  <div class="m-card-meta" style="margin-top:4px;">
                    ${escapeHtml(eq.subSystem)} ｜ 100R2 總量：<strong class="mono">${eq.qty100R2} ${escapeHtml(eq.unit)}</strong>
                    ${eq.qtyAdd > 0 ? `<span style="color:var(--status-amber);">(+${eq.qtyAdd}衍生)</span>` : ''}
                  </div>
                  ${ui.kbFloor === 'ALL' ? `<div class="m-card-meta" style="margin-top:3px;color:var(--brand-ark-dark);"><strong>分布：</strong>${escapeHtml(eq.floorSummary)}</div>` : ''}
                  <div class="no-print" style="margin-top:8px;padding:8px;background:#F8FAFC;border:1px solid var(--border);border-radius:8px;">
                    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;gap:6px;flex-wrap:wrap;">
                      <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;font-weight:800;color:var(--brand-navy);">
                        <input type="checkbox" data-dl-chk="${escapeHtml(eq.id)}" ${dl.checked ? 'checked' : ''} ${canLogDelivery ? '' : 'disabled'} />
                        📦 全數到貨
                      </label>
                      <select class="select" data-dl-status="${escapeHtml(eq.id)}" style="padding:2px 6px;min-height:26px;font-size:0.75rem;max-width:124px;" ${canLogDelivery ? '' : 'disabled'}>
                        ${EQUIP_STATUS_OPTIONS.map((opt) => `<option value="${escapeHtml(opt)}" ${dl.status === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
                      </select>
                      <span class="pill ${pillCls} mono" data-dl-pct="${escapeHtml(eq.id)}" style="font-size:0.76rem;font-weight:800;">進度 ${dl.progressPct}%</span>
                    </div>
                    <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
                      <input type="number" min="0" step="any" class="form-control mono" placeholder="已到貨量" value="${dl.deliveredQty || ''}" data-dl-qty="${escapeHtml(eq.id)}" ${canLogDelivery ? '' : 'disabled'} />
                      <input type="date" class="form-control mono" title="進貨日期" value="${escapeHtml(dl.deliveryDate)}" data-dl-date="${escapeHtml(eq.id)}" ${canLogDelivery ? '' : 'disabled'} />
                    </div>
                  </div>
                  <div class="m-card-actions no-print">
                    <button type="button" class="btn btn-sm btn-primary" data-kb-check="${escapeHtml(eq.id)}">✅ 帶入自檢</button>
                    <button type="button" class="btn btn-sm" data-kb-detail="${escapeHtml(eq.id)}">📍 各層到貨</button>
                    ${isAdmin ? `<button type="button" class="btn btn-sm" data-kb-edit="${escapeHtml(eq.id)}">✎ 編輯</button>` : ''}
                  </div>
                </article>
              `;
            }).join('') : `<div class="m-card" style="text-align:center;color:var(--text-muted);padding:20px;">此樓層與系統組合下尚無符合項目</div>`}
          </div>
        </div>

        ${filtered.length > 80 && !ui.kbShowAll ? `
          <div style="padding:12px;text-align:center;border-top:1px solid var(--border);">
            <button type="button" class="btn btn-navy" id="btn-kb-show-all">顯示全部 ${filtered.length} 筆（目前顯示前 80 筆）</button>
          </div>
        ` : ''}
      </div>
    `;

    pane.querySelectorAll('[data-dl-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        ui.kbDeliveryFilter = b.dataset.dlFilter;
        ui.kbShowAll = false;
        renderKbResults();
      });
    });

    pane.querySelector('#kb-flt-status')?.addEventListener('change', (e) => {
      ui.kbDeliveryFilter = e.target.value || 'ALL';
      ui.kbShowAll = false;
      renderKbResults();
    });

    pane.querySelectorAll('[data-dl-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        updateDeliveryLog(chk.dataset.dlChk, { checked: chk.checked });
        toast(chk.checked ? '已登記全數進貨' : '已取消全數進貨勾選', 'success');
        renderKbResults();
      });
    });

    pane.querySelectorAll('[data-dl-status]').forEach((sel) => {
      sel.addEventListener('change', () => {
        const nextSt = sel.value;
        const patch = { status: nextSt };
        if (nextSt === '已安裝完成' || nextSt === '已到貨待裝') patch.checked = true;
        updateDeliveryLog(sel.dataset.dlStatus, patch);
        toast(`已更新狀態為「${nextSt}」`, 'success');
        renderKbResults();
      });
    });

    pane.querySelectorAll('[data-dl-qty]').forEach((inp) => {
      inp.addEventListener('change', () => {
        updateDeliveryLog(inp.dataset.dlQty, { deliveredQty: inp.value === '' ? 0 : Number(inp.value) });
        toast('已更新實際進貨數量', 'success');
        renderKbResults();
      });
    });

    pane.querySelectorAll('[data-dl-plan-date]').forEach((inp) => {
      inp.addEventListener('change', () => {
        updateDeliveryLog(inp.dataset.dlPlanDate, { plannedDate: inp.value });
        toast('已更新預計進場日期', 'success');
      });
    });

    pane.querySelectorAll('[data-dl-date]').forEach((inp) => {
      inp.addEventListener('change', () => {
        updateDeliveryLog(inp.dataset.dlDate, { deliveryDate: inp.value });
        toast('已更新實際到貨日期', 'success');
      });
    });

    pane.querySelectorAll('[data-dl-issue]').forEach((b) => {
      b.addEventListener('click', () => {
        const eq = floorItems.find((x) => x.id === b.dataset.dlIssue);
        if (eq) openEquipIssueModal(eq, () => renderKbResults());
      });
    });

    pane.querySelectorAll('[data-kb-sys]').forEach((b) => {
      b.addEventListener('click', () => {
        ui.kbSystem = b.dataset.kbSys;
        ui.kbShowAll = false;
        renderKbResults();
      });
    });

    pane.querySelectorAll('[data-kb-detail]').forEach((b) => {
      b.addEventListener('click', () => {
        const eq = floorItems.find((x) => x.id === b.dataset.kbDetail);
        if (eq) openFloorDetailModal(eq);
      });
    });

    pane.querySelectorAll('[data-kb-check]').forEach((b) => {
      b.addEventListener('click', () => {
        const eq = floorItems.find((x) => x.id === b.dataset.kbCheck);
        if (eq) {
          queueSpecForSelfCheck({ ...eq, floor: ui.kbFloor !== 'ALL' ? ui.kbFloor : '' });
          navigate('/self-check');
        }
      });
    });

    pane.querySelectorAll('[data-kb-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const eq = floorItems.find((x) => x.id === b.dataset.kbEdit);
        if (eq) openFloorEquipEditorModal(eq);
      });
    });

    document.getElementById('btn-kb-add')?.addEventListener('click', () => openFloorEquipEditorModal(null));
    document.getElementById('btn-kb-show-all')?.addEventListener('click', () => {
      ui.kbShowAll = true;
      renderKbResults();
    });

    document.getElementById('btn-kb-sync-sheet')?.addEventListener('click', async () => {
      toast('正在與雲端試算表雙向同步...', 'info', 2200);
      const localLogs = getState().deliveryLogs || {};
      let res = await postToGas({
        action: 'syncDeliveryAll',
        deliveryLogs: localLogs
      }, { queueOnFailure: false });
      if (!res.ok) {
        const entries = Object.entries(localLogs);
        let okCnt = 0;
        for (const [id, rec] of entries) {
          const r = await postToGas({
            action: 'saveRecord',
            sheetName: '設備進貨CheckList',
            record: { id, ...rec }
          }, { queueOnFailure: false });
          if (r.ok) okCnt += 1;
        }
        if (okCnt === entries.length && entries.length > 0) res = { ok: true };
      }
      const pull = await syncFromCloud({ nocache: true });
      renderKbResults();
      if (res.ok || pull.ok) {
        toast('✅ 雲端同步完成！', 'success', 2800);
      } else {
        toast('⚠️ 雲端連線異常，已保留本機儲存紀錄，可先匯出 Excel 備份。', 'warning', 3800);
      }
    });

    document.getElementById('btn-kb-xlsx')?.addEventListener('click', () => {
      const targetLabel = ui.kbFloor === 'ALL' ? '全棟' : ui.kbFloor;
      const rows = [
        ['ID', '系統', '分項工程', '分類', '設備管材規格', ui.kbFloor === 'ALL' ? '樓層分布' : `${ui.kbFloor}數量`, '全棟100R2數量', '新增衍生', '成本總量', '分項狀態', '進度%', '已進貨數量', '進貨比例%', '預計進場日期', '實際到貨日期', '單位', '定量驗收標準', 'Min', 'Max', '量測單位'],
        ...filtered.map((eq) => {
          const dl = getDeliveryRecord(eq);
          return [
            eq.id, eq.system, eq.subSystem, eq.category, eq.spec || eq.name,
            ui.kbFloor === 'ALL' ? eq.floorSummary : (eq.floors?.[ui.kbFloor] || 0),
            eq.qty100R2, eq.qtyAdd, dl.costQty, dl.status, dl.progressPct, dl.deliveredQty, dl.pct, dl.plannedDate, dl.deliveryDate, eq.unit, eq.acceptanceRule, eq.minVal, eq.maxVal, eq.measureUnit
          ];
        })
      ];
      exportWorkbook([{ name: `${targetLabel}設備知識庫`, rows }], `YKE_台北富邦Y2225701_${targetLabel}設備知識庫_${todayIso()}.xlsx`);
    });
  }

  function renderCoreResults() {
    const pane = document.getElementById('core-results-pane');
    if (!pane) return;
    const filtered = tplSpecs.filter((s) => {
      if (ui.coreSystem !== 'ALL' && s.system !== ui.coreSystem) return false;
      if (ui.coreCategory !== 'ALL' && s.category !== ui.coreCategory) return false;
      if (ui.coreSearch) {
        const q = ui.coreSearch.toLowerCase();
        if (!`${s.name} ${s.specValue} ${s.acceptanceRule} ${s.system}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    pane.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">🔩 核心定量驗收標準表（${escapeHtml(tplMeta.name)} · 共 ${filtered.length} 項）</h3>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm btn-success" id="btn-sp-xlsx">📊 匯出規格清單</button>
            ${isAdmin
              ? `<button type="button" class="btn btn-sm btn-primary" id="btn-sp-add">＋ 新增設備規格</button>`
              : `<span class="pill pill-gray">🔒 核定規格僅管理者可修改</span>`}
          </div>
        </div>
        <div class="desktop-only">
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead>
                <tr>
                  <th>系統 / 分類</th>
                  <th>設備／管材核定規格</th>
                  <th>100R2 數量</th>
                  <th>定量驗收基準（數值上下限）</th>
                  <th class="no-print">現場檢驗</th>
                </tr>
              </thead>
              <tbody>
                ${filtered.length ? filtered.map((s) => `
                  <tr>
                    <td>
                      <span class="pill pill-blue">${escapeHtml(s.system)}</span>
                      <div style="font-size:0.75rem;color:var(--text-muted);margin-top:3px;">${escapeHtml(s.category)}</div>
                    </td>
                    <td style="max-width:320px;"><strong>${escapeHtml(s.name)}</strong></td>
                    <td class="mono">
                      <strong>${s.qty100R2} ${escapeHtml(s.unit)}</strong>
                      ${s.qtyAdd > 0 ? `<div style="font-size:0.74rem;color:var(--status-amber);">+${s.qtyAdd} 衍生</div>` : ''}
                    </td>
                    <td style="max-width:340px;">
                      <div style="font-size:0.83rem;">${escapeHtml(s.acceptanceRule)}</div>
                      ${s.measureUnit ? `<div class="mono" style="font-size:0.74rem;color:var(--brand-ark-dark);margin-top:3px;">標準範圍：${s.minVal} ~ ${s.maxVal} ${escapeHtml(s.measureUnit)}</div>` : ''}
                    </td>
                    <td class="no-print">
                      <div class="chips-row">
                        <button type="button" class="btn btn-sm btn-primary" data-sp-check="${escapeHtml(s.id)}">✅ 帶入自檢</button>
                        ${isAdmin ? `<button type="button" class="btn btn-sm" data-sp-edit="${escapeHtml(s.id)}">✎ 編輯</button>` : ''}
                      </div>
                    </td>
                  </tr>
                `).join('') : `<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--text-muted);">查無符合條件的設備與管材規格</td></tr>`}
              </tbody>
            </table>
          </div>
        </div>

        <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
          <div class="m-card-list">
            ${filtered.length ? filtered.map((s) => `
              <article class="m-card m-accent-ark">
                <div class="m-card-head">
                  <div class="chips-row">
                    <span class="pill pill-blue">${escapeHtml(s.system)}</span>
                    <span style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(s.category)}</span>
                  </div>
                  <span class="pill pill-gray mono"><strong>${s.qty100R2} ${escapeHtml(s.unit)}</strong></span>
                </div>
                <div class="m-card-title">${escapeHtml(s.name)}</div>
                <div class="m-card-rule">
                  <strong>驗收基準：</strong>${escapeHtml(s.acceptanceRule)}
                  ${s.measureUnit ? `<div class="mono" style="margin-top:3px;color:var(--brand-ark-dark);font-weight:700;">標準範圍：${s.minVal} ~ ${s.maxVal} ${escapeHtml(s.measureUnit)}</div>` : ''}
                </div>
                <div class="m-card-actions no-print">
                  <button type="button" class="btn btn-sm btn-primary" data-sp-check="${escapeHtml(s.id)}">✅ 帶入自檢</button>
                  ${isAdmin ? `<button type="button" class="btn btn-sm" data-sp-edit="${escapeHtml(s.id)}">✎ 編輯</button>` : ''}
                </div>
              </article>
            `).join('') : `<div class="m-card" style="text-align:center;color:var(--text-muted);padding:20px;">查無符合條件的設備與管材規格</div>`}
          </div>
        </div>
      </div>
    `;

    document.getElementById('btn-sp-add')?.addEventListener('click', () => openCoreSpecEditorModal(null));
    pane.querySelectorAll('[data-sp-edit]').forEach((b) => {
      b.addEventListener('click', () => {
        const found = state.equipSpecs.find((x) => x.id === b.dataset.spEdit);
        if (found) openCoreSpecEditorModal(found);
      });
    });

    pane.querySelectorAll('[data-sp-check]').forEach((b) => {
      b.addEventListener('click', () => {
        const spec = state.equipSpecs.find((x) => x.id === b.dataset.spCheck);
        if (spec) {
          queueSpecForSelfCheck(spec);
          navigate('/self-check');
        }
      });
    });

    document.getElementById('btn-sp-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['ID', '模板', '系統', '分類', '設備管材規格', '100R2數量', '衍生數量', '單位', '定量驗收標準', 'Min', 'Max', '量測單位'],
        ...filtered.map((s) => [s.id, s.template, s.system, s.category, s.name, s.qty100R2, s.qtyAdd, s.unit, s.acceptanceRule, s.minVal, s.maxVal, s.measureUnit])
      ];
      exportWorkbook([{ name: '設備管材規格標準', rows }], `YKE_台北富邦Y2225701_設備管材規格標準_${todayIso()}.xlsx`);
    });
  }

  const coreSystems = Array.from(new Set(tplSpecs.map((s) => s.system).filter(Boolean)));
  const coreCategories = Array.from(new Set(tplSpecs.map((s) => s.category).filter(Boolean)));

  container.innerHTML = `
    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.tab === 'floor_kb' ? 'active' : ''}" data-sp-tab="floor_kb">
        📚 分樓層 × 分系統設備知識庫 (${floorItems.length}項 / 37層)
      </button>
      <button type="button" class="tab-btn ${ui.tab === 'core_specs' ? 'active' : ''}" data-sp-tab="core_specs">
        🔩 核心定量驗收標準庫 (${escapeHtml(tplMeta.name)} · ${tplSpecs.length}項)
      </button>
    </div>

    ${ui.tab === 'floor_kb' ? `
      ${!['office_mep', 'epc_all'].includes(activeTplId) ? `
        <div style="margin-bottom:10px;padding:10px 12px;border-radius:8px;background:#fef3c7;border:1px solid var(--status-amber);font-size:0.84rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <span>目前後台模板為 <strong>${escapeHtml(tplMeta.name)}</strong>；本頁為富邦 Y2225701 主體 100R2 全 37 層設備清冊，切換右方「核心定量驗收標準庫」可查看無塵室／土建專屬規格。</span>
          <button type="button" class="btn btn-sm btn-navy" id="btn-jump-core-tab">切換核心標準庫 →</button>
        </div>
      ` : ''}

      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
          <div class="chips-row" style="width:100%;">
            <select id="kb-flt-floor" class="select" aria-label="選擇樓層">
              <option value="ALL" ${ui.kbFloor === 'ALL' ? 'selected' : ''}>全部樓層彙總 (BF, B5F–R3F, 立管)</option>
              ${ALL_37_FLOORS.map((fl) => `<option value="${fl}" ${ui.kbFloor === fl ? 'selected' : ''}>${fl}</option>`).join('')}
            </select>
            <select id="kb-flt-cat" class="select" aria-label="設備管材分類">
              <option value="EQUIP_ONLY" ${ui.kbCategory === 'EQUIP_ONLY' ? 'selected' : ''}>設備／閥件等（預設・不含管線）</option>
              <option value="ALL" ${ui.kbCategory === 'ALL' ? 'selected' : ''}>全部設備／管材分類（含管線）</option>
              ${['主設備與配電盤', '閥件／末端／器具', '管材／風管／電纜', '防火填塞與配件'].map((c) => `
                <option value="${c}" ${ui.kbCategory === c ? 'selected' : ''}>${c}</option>
              `).join('')}
            </select>
            <input id="kb-search" class="input" style="min-width:240px;flex:1;" placeholder="搜尋主機、泵浦、配電盤、Busway、管徑、規格..." value="${escapeHtml(ui.kbSearch)}" />
          </div>
          <span class="pill pill-dark hide-mobile">${tplMeta.icon} ${escapeHtml(tplMeta.name)}</span>
        </div>

        <div class="chips-row scroll-strip" style="margin-top:6px;">
          <span style="font-size:0.75rem;color:var(--text-muted);font-weight:700;flex-shrink:0;">品項範圍：</span>
          <button type="button" class="chip-btn ${ui.kbCategory === 'EQUIP_ONLY' ? 'active' : ''}" data-kb-qcat="EQUIP_ONLY">📦 設備／閥件 (預設)</button>
          <button type="button" class="chip-btn ${ui.kbCategory === '管材／風管／電纜' ? 'active' : ''}" data-kb-qcat="管材／風管／電纜">🧵 只看管線／電纜</button>
          <button type="button" class="chip-btn ${ui.kbCategory === 'ALL' ? 'active' : ''}" data-kb-qcat="ALL">📋 全部含管線</button>
        </div>

        <div class="chips-row scroll-strip" style="margin-top:6px;">
          <span style="font-size:0.75rem;color:var(--text-muted);font-weight:700;flex-shrink:0;">樓層快選：</span>
          ${QUICK_FLOOR_PILLS.map((fl) => `
            <button type="button" class="chip-btn ${ui.kbFloor === fl ? 'active' : ''}" data-kb-qfloor="${fl}">
              ${fl === 'ALL' ? '全棟' : fl}
            </button>
          `).join('')}
        </div>
      </div>

      <div id="kb-results-pane"></div>
    ` : `
      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row" style="width:100%;">
            <select id="sp-flt-sys" class="select">
              <option value="ALL">全部工程系統</option>
              ${coreSystems.map((s) => `<option value="${escapeHtml(s)}" ${ui.coreSystem === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
            </select>
            <select id="sp-flt-cat" class="select">
              <option value="ALL">全部分類</option>
              ${coreCategories.map((c) => `<option value="${escapeHtml(c)}" ${ui.coreCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
            </select>
            <input id="sp-search" class="input" style="min-width:240px;flex:1;" placeholder="搜尋主機、泵浦、Busway、GIP、EMT、保溫..." value="${escapeHtml(ui.coreSearch)}" />
          </div>
          <span class="pill pill-dark hide-mobile">${tplMeta.icon} 目前模板：${escapeHtml(tplMeta.name)}</span>
        </div>
      </div>

      <div id="core-results-pane"></div>
    `}
  `;

  container.querySelectorAll('[data-sp-tab]').forEach((b) => {
    b.addEventListener('click', () => {
      ui.tab = b.dataset.spTab;
      renderSpecs(container, getState());
    });
  });

  document.getElementById('btn-jump-core-tab')?.addEventListener('click', () => {
    ui.tab = 'core_specs';
    renderSpecs(container, getState());
  });

  if (ui.tab === 'floor_kb') {
    document.getElementById('kb-flt-floor')?.addEventListener('change', (e) => {
      ui.kbFloor = e.target.value;
      ui.kbShowAll = false;
      container.querySelectorAll('[data-kb-qfloor]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.kbQfloor === ui.kbFloor);
      });
      renderKbResults();
    });

    container.querySelectorAll('[data-kb-qfloor]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.kbFloor = btn.dataset.kbQfloor;
        ui.kbShowAll = false;
        const sel = document.getElementById('kb-flt-floor');
        if (sel) sel.value = ui.kbFloor;
        container.querySelectorAll('[data-kb-qfloor]').forEach((b2) => {
          b2.classList.toggle('active', b2.dataset.kbQfloor === ui.kbFloor);
        });
        renderKbResults();
      });
    });

    document.getElementById('kb-flt-cat')?.addEventListener('change', (e) => {
      ui.kbCategory = e.target.value;
      ui.kbShowAll = false;
      container.querySelectorAll('[data-kb-qcat]').forEach((b2) => {
        b2.classList.toggle('active', b2.dataset.kbQcat === ui.kbCategory);
      });
      renderKbResults();
    });

    container.querySelectorAll('[data-kb-qcat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.kbCategory = btn.dataset.kbQcat;
        ui.kbShowAll = false;
        const sel = document.getElementById('kb-flt-cat');
        if (sel) sel.value = ui.kbCategory;
        container.querySelectorAll('[data-kb-qcat]').forEach((b2) => {
          b2.classList.toggle('active', b2.dataset.kbQcat === ui.kbCategory);
        });
        renderKbResults();
      });
    });

    document.getElementById('kb-search')?.addEventListener('input', (e) => {
      ui.kbSearch = e.target.value;
      ui.kbShowAll = false;
      renderKbResults();
    });

    renderKbResults();
  } else {
    document.getElementById('sp-flt-sys')?.addEventListener('change', (e) => { ui.coreSystem = e.target.value; renderCoreResults(); });
    document.getElementById('sp-flt-cat')?.addEventListener('change', (e) => { ui.coreCategory = e.target.value; renderCoreResults(); });
    document.getElementById('sp-search')?.addEventListener('input', (e) => { ui.coreSearch = e.target.value; renderCoreResults(); });
    renderCoreResults();
  }
}
