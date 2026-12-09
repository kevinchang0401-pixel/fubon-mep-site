import { WIR_TEMPLATES } from '../seed-data.js';
import { getSystemMeta, BOARD_FLOORS } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, todayIso, nowTimestamp, openModal, closeModal, exportWorkbook, initSignaturePad
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';

const ui = {
  subTab: 'wir', // wir | pressure
  editingWir: null
};

let wirSigPad = null;

const PRESSURE_SYSTEMS = ['消防水平', '空調水水平', '空調排水', '給排水水平', '消防立管', '空調立管'];
const PRESSURE_FLOORS = ['B5F', 'B4F', 'B3F', 'B2F', 'B1F', ...[...BOARD_FLOORS].reverse()];
const PRESSURE_STATUSES = ['未施作', '試壓中', '修改中', 'OK'];

function getPressureClass(status) {
  if (status === 'OK') return 'p-ok';
  if (status === '試壓中') return 'p-testing';
  if (status === '修改中') return 'p-fixing';
  return 'p-pending';
}

function startWirForm(tpl, state) {
  const seq = String((state.inspections?.length || 0) + 1).padStart(3, '0');
  ui.editingWir = {
    id: `WIR-${Date.now()}`,
    wirNo: `${tpl.prefix}-${seq}`,
    title: tpl.title,
    system: tpl.system,
    floor: '13F',
    date: todayIso(),
    inspector: state.settings.userName || '監造／品管會驗',
    instrumentNo: 'TAF 校驗壓力錶 / 高阻計',
    result: 'OK 合格',
    items: (tpl.items || []).map((it) => ({ ...it, actualVal: it.designVal || '', pass: 'OK' })),
    notes: '',
    signature: '',
    updatedAt: nowTimestamp()
  };
}

export function renderInspect(container, state) {
  if (ui.subTab === 'wir' && ui.editingWir) {
    const rec = ui.editingWir;
    container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div class="mono" style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(rec.wirNo)}</div>
            <h3 class="card-title">${escapeHtml(rec.title)}</h3>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm" id="btn-wir-back">← 返回查驗清單</button>
            <button type="button" class="btn btn-sm" id="btn-wir-print">🖨 列印 A4</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-wir-email">📧 寄出查驗單</button>
          </div>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:14px;">
          <div class="form-grid">
            <div class="field"><label for="wir-no">查驗單號 (WIR No.)</label><input id="wir-no" class="input mono" value="${escapeHtml(rec.wirNo)}" /></div>
            <div class="field"><label for="wir-floor">查驗樓層／區段</label><input id="wir-floor" class="input" value="${escapeHtml(rec.floor)}" placeholder="例：13F~16F / B5F" /></div>
            <div class="field"><label for="wir-date">查驗日期</label><input id="wir-date" type="date" class="input mono" value="${escapeHtml(rec.date)}" /></div>
            <div class="field"><label for="wir-inst">量測儀器／TAF 校驗編號</label><input id="wir-inst" class="input" value="${escapeHtml(rec.instrumentNo)}" /></div>
            <div class="field"><label for="wir-inspector">會驗／查驗人員</label><input id="wir-inspector" class="input" value="${escapeHtml(rec.inspector)}" /></div>
            <div class="field">
              <label for="wir-result">綜合判定結果</label>
              <select id="wir-result" class="select">
                <option value="OK 合格" ${rec.result === 'OK 合格' ? 'selected' : ''}>OK 合格</option>
                <option value="複驗合格" ${rec.result === '複驗合格' ? 'selected' : ''}>複驗合格</option>
                <option value="待改善複驗" ${rec.result === '待改善複驗' ? 'selected' : ''}>待改善複驗</option>
              </select>
            </div>
          </div>

          <div class="table-scroll-wrap">
            <table class="data-table">
              <thead><tr><th>查驗項目</th><th>規範／設計值</th><th>實測值</th><th>單位</th><th>判定</th></tr></thead>
              <tbody>
                ${rec.items.map((it, idx) => `
                  <tr>
                    <td><strong>${escapeHtml(it.label)}</strong></td>
                    <td class="mono">${escapeHtml(it.designVal)}</td>
                    <td><input class="input" style="min-height:32px;font-size:0.84rem;" data-wir-val="${idx}" value="${escapeHtml(it.actualVal || '')}" /></td>
                    <td class="mono">${escapeHtml(it.unit || '-')}</td>
                    <td>
                      <select class="select" style="min-height:32px;min-width:92px;" data-wir-pass="${idx}">
                        <option value="OK" ${it.pass === 'OK' ? 'selected' : ''}>OK</option>
                        <option value="NG" ${it.pass === 'NG' ? 'selected' : ''}>NG</option>
                      </select>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>

          <div class="field">
            <label for="wir-notes">查驗會勘紀錄／備註</label>
            <textarea id="wir-notes" class="textarea" rows="3" placeholder="記錄起訖壓力、持壓時間、現場改善要求...">${escapeHtml(rec.notes || '')}</textarea>
          </div>

          <div class="field" style="max-width:400px;">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <label>會驗人員電子簽認</label>
              <button type="button" class="btn btn-sm btn-ghost no-print" id="btn-wir-clearsig">清除簽名</button>
            </div>
            <div class="sig-box"><canvas id="wir-sig-canvas" class="sig-canvas"></canvas></div>
          </div>

          <div class="no-print" style="display:flex;justify-content:flex-end;">
            <button type="button" class="btn btn-primary" id="btn-wir-save">💾 儲存 WIR 查驗紀錄</button>
          </div>
        </div>
      </div>
    `;

    wirSigPad = initSignaturePad(document.getElementById('wir-sig-canvas'), rec.signature);

    const syncWir = () => {
      rec.wirNo = document.getElementById('wir-no').value.trim();
      rec.floor = document.getElementById('wir-floor').value.trim();
      rec.date = document.getElementById('wir-date').value;
      rec.instrumentNo = document.getElementById('wir-inst').value.trim();
      rec.inspector = document.getElementById('wir-inspector').value.trim();
      rec.result = document.getElementById('wir-result').value;
      rec.notes = document.getElementById('wir-notes').value.trim();
      if (wirSigPad && !wirSigPad.isEmpty()) rec.signature = wirSigPad.getDataUrl();
    };

    document.getElementById('btn-wir-clearsig')?.addEventListener('click', () => { wirSigPad?.clear(); rec.signature = ''; });
    document.getElementById('btn-wir-back')?.addEventListener('click', () => { ui.editingWir = null; renderInspect(container, getState()); });
    document.getElementById('btn-wir-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-wir-email')?.addEventListener('click', () => {
      syncWir();
      const rowsHtml = rec.items.map((it) => `<tr><td>${escapeHtml(it.label)}</td><td>${escapeHtml(it.designVal)}</td><td>${escapeHtml(it.actualVal)} ${escapeHtml(it.unit)}</td><td><strong>${escapeHtml(it.pass)}</strong></td></tr>`).join('');
      openEmailDispatchModal({
        reportType: '施工查驗單 (WIR)',
        subject: `【Y2225701 查驗】${rec.wirNo} ${rec.floor} ${rec.title} (${rec.result})`,
        htmlBody: `<h2>${escapeHtml(rec.wirNo)} — ${escapeHtml(rec.title)}</h2><p>樓層：${escapeHtml(rec.floor)} ｜ 日期：${escapeHtml(rec.date)} ｜ 判定：<strong>${escapeHtml(rec.result)}</strong></p><table><thead><tr><th>項目</th><th>設計標準</th><th>實測值</th><th>判定</th></tr></thead><tbody>${rowsHtml}</tbody></table><p>備註：${escapeHtml(rec.notes || '無')}</p>`
      });
    });

    container.querySelectorAll('[data-wir-val]').forEach((inp) => inp.addEventListener('input', () => { rec.items[Number(inp.dataset.wirVal)].actualVal = inp.value; }));
    container.querySelectorAll('[data-wir-pass]').forEach((sel) => sel.addEventListener('change', () => { rec.items[Number(sel.dataset.wirPass)].pass = sel.value; }));

    document.getElementById('btn-wir-save')?.addEventListener('click', async () => {
      syncWir();
      rec.updatedAt = nowTimestamp();
      const saved = JSON.parse(JSON.stringify(rec));
      saveState((prev) => {
        const idx = prev.inspections.findIndex((i) => i.id === saved.id);
        const next = [...prev.inspections];
        if (idx >= 0) next[idx] = saved;
        else next.unshift(saved);
        return { ...prev, inspections: next };
      }, 'wir-save');

      await postToGas({
        action: 'saveRecord',
        sheetName: '查驗紀錄',
        record: {
          id: saved.id,
          wirNo: saved.wirNo,
          title: saved.title,
          system: saved.system,
          floor: saved.floor,
          date: saved.date,
          inspector: saved.inspector,
          instrumentNo: saved.instrumentNo,
          result: saved.result,
          itemsJson: JSON.stringify(saved.items),
          notes: saved.notes
        }
      });

      ui.editingWir = null;
      renderInspect(container, getState());
      toast(`已儲存 ${saved.wirNo} 查驗紀錄！`, 'success');
    });
    return;
  }

  let bodyHtml = '';

  if (ui.subTab === 'wir') {
    bodyHtml = `
      <div class="launcher-grid" style="margin-bottom:18px;">
        ${WIR_TEMPLATES.map((tpl) => {
          const meta = getSystemMeta(tpl.system);
          return `
            <div class="card">
              <div class="card-body">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <span class="sys-tag ${meta.tagClass}">${escapeHtml(tpl.system)}</span>
                  <span class="mono" style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(tpl.prefix)}</span>
                </div>
                <div style="font-weight:700;margin-bottom:6px;">${escapeHtml(tpl.title)}</div>
                <div style="font-size:0.78rem;color:var(--text-secondary);margin-bottom:10px;">${escapeHtml(tpl.specCriterion)}</div>
                <button type="button" class="btn btn-sm btn-primary" data-new-wir="${escapeHtml(tpl.id)}">＋ 開立 WIR 查驗單</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <div class="card">
        <div class="card-header">
          <h3 class="card-title">📋 已建立 WIR 查驗紀錄 (${state.inspections.length})</h3>
        </div>
        <div class="desktop-only">
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead><tr><th>WIR 編號</th><th>樓層</th><th>查驗項目</th><th>日期</th><th>判定</th><th>操作</th></tr></thead>
              <tbody>
                ${state.inspections.map((i) => `
                  <tr>
                    <td class="mono"><strong>${escapeHtml(i.wirNo)}</strong></td>
                    <td class="mono">${escapeHtml(i.floor)}</td>
                    <td>${escapeHtml(i.title)}</td>
                    <td class="mono">${escapeHtml(i.date)}</td>
                    <td><span class="pill ${/合格|OK/.test(i.result) ? 'pill-green' : 'pill-amber'}">${escapeHtml(i.result)}</span></td>
                    <td><button type="button" class="btn btn-sm" data-open-wir="${escapeHtml(i.id)}">檢視／編輯</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
        <div class="mobile-only" style="padding:10px;background:var(--bg-canvas);">
          <div class="m-card-list">
            ${state.inspections.map((i) => `
              <article class="m-card m-accent-ark">
                <div class="m-card-head">
                  <div class="chips-row">
                    <span class="pill pill-dark mono">${escapeHtml(i.floor)}</span>
                    <span class="mono" style="font-size:0.78rem;color:var(--text-muted);">${escapeHtml(i.date)}</span>
                  </div>
                  <span class="pill ${/合格|OK/.test(i.result) ? 'pill-green' : 'pill-amber'}">${escapeHtml(i.result)}</span>
                </div>
                <div class="m-card-title mono">${escapeHtml(i.wirNo)}</div>
                <div class="m-card-meta" style="margin-top:3px;">${escapeHtml(i.title)}</div>
                <div class="m-card-actions no-print">
                  <button type="button" class="btn btn-sm btn-primary" data-open-wir="${escapeHtml(i.id)}">📋 檢視／編輯查驗單</button>
                </div>
              </article>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  } else {
    const pMap = new Map();
    state.pressureMatrix.forEach((p) => pMap.set(`${p.floor}|${p.system}`, p));
    const okCnt = state.pressureMatrix.filter((p) => p.status === 'OK').length;
    const testingCnt = state.pressureMatrix.filter((p) => p.status === '試壓中').length;
    const fixCnt = state.pressureMatrix.filter((p) => p.status === '修改中').length;
    const totalCnt = state.pressureMatrix.length || 1;

    bodyHtml = `
      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row">
            <span class="pill pill-green">✓ 試壓合格 ${okCnt} (${Math.round((okCnt / totalCnt) * 100)}%)</span>
            <span class="pill pill-amber">⏳ 試壓中 ${testingCnt}</span>
            <span class="pill pill-red">🛠 修改中 ${fixCnt}</span>
            <span style="font-size:0.8rem;color:var(--text-muted);">點擊任一樓層試壓格可直接更新日期、WIR 單號與狀態</span>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm btn-success" id="btn-pm-xlsx">📊 匯出試壓表</button>
            <button type="button" class="btn btn-sm" id="btn-pm-print">🖨 列印矩陣</button>
          </div>
        </div>
      </div>

      <div class="table-scroll-wrap">
        <table class="matrix-table">
          <thead>
            <tr>
              <th class="sticky-col">樓層</th>
              ${PRESSURE_SYSTEMS.map((s) => `<th>${escapeHtml(s)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${PRESSURE_FLOORS.map((fl) => `
              <tr>
                <td class="sticky-col">${fl}</td>
                ${PRESSURE_SYSTEMS.map((sys) => {
                  const rec = pMap.get(`${fl}|${sys}`) || { id: `PM-${fl}-${sys}`, floor: fl, system: sys, status: '未施作', plannedDate: '', actualDate: '', wirNo: '' };
                  return `
                    <td style="text-align:center;">
                      <div class="p-cell ${getPressureClass(rec.status)}" data-pm-floor="${fl}" data-pm-sys="${escapeHtml(sys)}">
                        <div>${escapeHtml(rec.status)}</div>
                        ${rec.actualDate ? `<div style="font-size:0.66rem;opacity:0.85;">${escapeHtml(rec.actualDate.slice(5))}</div>` : ''}
                      </div>
                    </td>
                  `;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.subTab === 'wir' ? 'active' : ''}" data-ins-tab="wir">📋 施工查驗單 (WIR)</button>
      <button type="button" class="tab-btn ${ui.subTab === 'pressure' ? 'active' : ''}" data-ins-tab="pressure">💧 全棟試水試壓矩陣 (B5F–27F)</button>
    </div>
    ${bodyHtml}
  `;

  container.querySelectorAll('[data-ins-tab]').forEach((b) => {
    b.addEventListener('click', () => { ui.subTab = b.dataset.insTab; renderInspect(container, state); });
  });

  if (ui.subTab === 'wir') {
    container.querySelectorAll('[data-new-wir]').forEach((b) => {
      b.addEventListener('click', () => {
        const tpl = WIR_TEMPLATES.find((t) => t.id === b.dataset.newWir);
        if (tpl) { startWirForm(tpl, state); renderInspect(container, state); }
      });
    });
    container.querySelectorAll('[data-open-wir]').forEach((b) => {
      b.addEventListener('click', () => {
        const found = state.inspections.find((i) => i.id === b.dataset.openWir);
        if (found) { ui.editingWir = JSON.parse(JSON.stringify(found)); renderInspect(container, state); }
      });
    });
  } else {
    document.getElementById('btn-pm-print')?.addEventListener('click', () => window.print());
    document.getElementById('btn-pm-xlsx')?.addEventListener('click', () => {
      const rows = [
        ['樓層', '系統', '管路型態', '預定日期', '實際日期', '狀態', 'WIR編號', '備註'],
        ...state.pressureMatrix.map((p) => [p.floor, p.system, p.scope, p.plannedDate, p.actualDate, p.status, p.wirNo, p.note])
      ];
      exportWorkbook([{ name: '試水試壓進度', rows }], `台北富邦Y2225701_全棟試水試壓進度_${todayIso()}.xlsx`);
    });

    container.querySelectorAll('[data-pm-floor]').forEach((el) => {
      el.addEventListener('click', () => {
        const fl = el.dataset.pmFloor;
        const sys = el.dataset.pmSys;
        const cur = state.pressureMatrix.find((p) => p.floor === fl && p.system === sys) || {
          id: `PM-${fl}-${sys}`, floor: fl, scope: sys.includes('立管') ? '立管' : '水平管',
          system: sys, plannedDate: '', actualDate: '', status: '未施作', wirNo: '', note: ''
        };
        openModal({
          title: `💧 更新試水試壓進度 — ${fl} ${sys}`,
          maxWidth: '460px',
          bodyHtml: `
            <div class="form-grid" style="grid-template-columns:1fr 1fr;">
              <div class="field">
                <label for="pm-status">目前狀態</label>
                <select id="pm-status" class="select">
                  ${PRESSURE_STATUSES.map((st) => `<option value="${st}" ${cur.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                </select>
              </div>
              <div class="field"><label for="pm-wir">WIR 編號</label><input id="pm-wir" class="input mono" value="${escapeHtml(cur.wirNo || '')}" placeholder="例：WIR-YKE-F-015" /></div>
              <div class="field"><label for="pm-plan">預定日期</label><input id="pm-plan" class="input mono" value="${escapeHtml(cur.plannedDate || '')}" placeholder="2026/12/20" /></div>
              <div class="field"><label for="pm-actual">實際完成日</label><input id="pm-actual" class="input mono" value="${escapeHtml(cur.actualDate || '')}" placeholder="2026/12/15" /></div>
            </div>
            <div class="field" style="margin-top:10px;"><label for="pm-note">備註</label><input id="pm-note" class="input" value="${escapeHtml(cur.note || '')}" /></div>
          `,
          footerHtml: `<button type="button" class="btn" id="pm-cancel">取消</button><button type="button" class="btn btn-primary" id="pm-save">儲存更新</button>`,
          onMount: () => {
            document.getElementById('pm-cancel')?.addEventListener('click', closeModal);
            document.getElementById('pm-save')?.addEventListener('click', async () => {
              const updated = {
                ...cur,
                status: document.getElementById('pm-status').value,
                wirNo: document.getElementById('pm-wir').value.trim(),
                plannedDate: document.getElementById('pm-plan').value.trim(),
                actualDate: document.getElementById('pm-actual').value.trim(),
                note: document.getElementById('pm-note').value.trim(),
                updatedAt: nowTimestamp()
              };
              saveState((prev) => {
                const idx = prev.pressureMatrix.findIndex((p) => p.floor === fl && p.system === sys);
                const next = [...prev.pressureMatrix];
                if (idx >= 0) next[idx] = updated;
                else next.push(updated);
                return { ...prev, pressureMatrix: next };
              }, 'pressure-save');
              closeModal();
              renderInspect(container, getState());
              await postToGas({ action: 'saveRecord', sheetName: '試水試壓', record: updated });
              toast(`已更新 ${fl} ${sys}：${updated.status}`, 'success');
            });
          }
        });
      });
    });
  }
}
