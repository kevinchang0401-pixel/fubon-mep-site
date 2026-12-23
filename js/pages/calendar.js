import { BOARD_FLOORS } from '../config.js';
import { getState, saveState, canEditFeature } from '../storage.js';
import { postToGas } from '../api.js';
import { escapeHtml, toast, openModal, closeModal, todayIso, exportWorkbook } from '../utils.js';

const ui = {
  month: '2026-12', // YYYY-MM
  selectedDate: '2026-12-15',
  view: 'calendar', // calendar | list
  catFilter: 'HANDOVER',
  floorFilter: 'ALL',
  statusFilter: 'ALL', // ALL | CONFLICT | NORMAL
  search: ''
};

function isHandoverEvent(e) {
  if (!e) return false;
  return e.category === '封板/交場窗口' || /移交|交場|封板/.test(`${e.title || ''} ${e.note || ''}`);
}

const CAT_COLORS = {
  '進料/進設備': { bg: '#dbeafe', fg: '#1e40af', border: '#93c5fd', icon: '🚚' },
  '吊掛作業':   { bg: '#fef3c7', fg: '#92400e', border: '#fcd34d', icon: '🏗️' },
  '查驗/試水':  { bg: '#dcfce7', fg: '#166534', border: '#86efac', icon: '📋' },
  '封板/交場窗口': { bg: '#ede9fe', fg: '#5b21b6', border: '#c4b5fd', icon: '🧱' },
  '會議':       { bg: '#f1f5f9', fg: '#334155', border: '#cbd5e1', icon: '🗓' }
};

function getCatStyle(cat) {
  return CAT_COLORS[cat] || CAT_COLORS['進料/進設備'];
}

export function detectCalendarConflicts(events, candidate = null) {
  const list = events || [];
  const overlapsDate = (a, b) => a.startDate && b.startDate && a.startDate <= (b.endDate || b.startDate) && (a.endDate || a.startDate) >= b.startDate;
  const isDeliveryOrHoist = (ev) => /進料|進設備|吊掛/.test(ev.category || '');
  const normFloor = (f) => String(f || '').replace(/全區|\/.*/g, '').trim();

  const checkPair = (a, b) => {
    if (!overlapsDate(a, b) || a.id === b.id) return '';
    // Rule 1: Both are deliveries/hoisting sharing critical transport resource (貨梯/吊掛區/車道)
    if (isDeliveryOrHoist(a) && isDeliveryOrHoist(b)) {
      if (a.resource && b.resource && a.resource === b.resource && a.resource !== '一般區域') {
        if (!a.timeSlot || !b.timeSlot || a.timeSlot === '全天' || b.timeSlot === '全天' || a.timeSlot === b.timeSlot) {
          return `搬運／吊掛動線資源重疊（${a.resource} · ${a.timeSlot || '全天'}）`;
        }
      }
      if (a.startDate === b.startDate && normFloor(a.floor) && normFloor(a.floor) === normFloor(b.floor)) {
        return `同日同樓層（${a.floor}）多項設備進料／吊掛重疊`;
      }
    }
    // Rule 2: Explicit conflict note from Weekly Report (#23分電盤 vs #30消防泵浦 12/15)
    if (a.startDate === b.startDate && a.startDate === '2026-12-15' && isDeliveryOrHoist(a) && isDeliveryOrHoist(b)) {
      return '12/15 17F~27F 分電盤進料與 13F 泵浦進料同時段撞期需錯峰';
    }
    return '';
  };

  if (candidate) {
    const hits = [];
    list.forEach((other) => {
      const reason = checkPair(candidate, other);
      if (reason) hits.push({ other, reason });
    });
    return hits;
  }

  // Pairwise conflicts across all events
  const pairs = [];
  const conflictIds = new Set();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const reason = checkPair(list[i], list[j]);
      if (reason) {
        pairs.push({ a: list[i], b: list[j], reason });
        conflictIds.add(list[i].id);
        conflictIds.add(list[j].id);
      }
    }
  }
  return { pairs, conflictIds };
}

function openAddCalendarModal(container, state, presetDate = '') {
  const newEv = {
    id: `CAL-USR-${Date.now()}`,
    startDate: presetDate || ui.selectedDate || todayIso(),
    endDate: presetDate || ui.selectedDate || todayIso(),
    timeSlot: '09:00',
    category: '進料/進設備',
    floor: '13F',
    resource: '貨梯／施工梯搬運',
    system: '空調排煙',
    vendor: '',
    owner: state.settings.userName || '現場工程師',
    title: '',
    status: '已登記排程',
    note: '',
    createdBy: state.settings.userName || '現場人員'
  };

  openModal({
    title: '📅 登記進料／進設備與現場時程（自動衝突檢核）',
    maxWidth: '580px',
    bodyHtml: `
      <div id="cal-conflict-preview" class="hidden" style="margin-bottom:12px;padding:10px 12px;border-radius:8px;background:#fef2f2;border:1px solid #fca5a5;color:#991b1b;font-size:0.84rem;"></div>
      <div class="form-grid" style="grid-template-columns:1fr 1fr;gap:10px;">
        <div class="field"><label for="cal-start">開始日期</label><input id="cal-start" type="date" class="input mono" value="${escapeHtml(newEv.startDate)}" /></div>
        <div class="field"><label for="cal-end">結束日期</label><input id="cal-end" type="date" class="input mono" value="${escapeHtml(newEv.endDate)}" /></div>
        <div class="field">
          <label for="cal-time">時段</label>
          <select id="cal-time" class="select">
            <option value="09:00">上午 09:00</option>
            <option value="13:30">下午 13:30</option>
            <option value="全天">全天</option>
          </select>
        </div>
        <div class="field">
          <label for="cal-cat">作業類別</label>
          <select id="cal-cat" class="select">
            ${Object.keys(CAT_COLORS).map((c) => `<option>${escapeHtml(c)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="cal-floor">樓層／區域</label>
          <select id="cal-floor" class="select">
            ${['全區', 'BF', 'B5F', 'B4F', 'B3F', 'B2F', 'B1F', 'RF', ...BOARD_FLOORS].map((f) => `<option ${f === newEv.floor ? 'selected' : ''}>${f}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="cal-resource">動線／吊運資源（衝突檢核依據）</label>
          <select id="cal-resource" class="select">
            <option>貨梯／施工梯搬運</option>
            <option>吊車／一號門吊掛區</option>
            <option>地下室車道／貨梯搬運</option>
            <option>1F卸貨區／貨梯搬運</option>
            <option>一般區域</option>
          </select>
        </div>
        <div class="field"><label for="cal-sys">系統別</label><input id="cal-sys" class="input" value="${escapeHtml(newEv.system)}" /></div>
        <div class="field"><label for="cal-vendor">協力廠商</label><input id="cal-vendor" class="input" placeholder="例：至盛 / 樺憶 / 海達" /></div>
      </div>
      <div class="field" style="margin-top:10px;"><label for="cal-title">進料設備／施工項目名稱 *</label><input id="cal-title" class="input" placeholder="例：13F 中繼空調冰水泵浦第 2 批進料搬運" /></div>
      <div class="form-grid" style="grid-template-columns:1fr 1fr;margin-top:10px;">
        <div class="field"><label for="cal-owner">主辦人</label><input id="cal-owner" class="input" value="${escapeHtml(newEv.owner)}" /></div>
        <div class="field"><label for="cal-note">錯峰協調／吊運備註</label><input id="cal-note" class="input" placeholder="選填" /></div>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn" id="cal-m-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="cal-m-save">💾 確認登記並同步試算表</button>
    `,
    onMount: () => {
      const checkLiveConflicts = () => {
        const cand = {
          id: newEv.id,
          startDate: document.getElementById('cal-start').value,
          endDate: document.getElementById('cal-end').value || document.getElementById('cal-start').value,
          timeSlot: document.getElementById('cal-time').value,
          category: document.getElementById('cal-cat').value,
          floor: document.getElementById('cal-floor').value,
          resource: document.getElementById('cal-resource').value
        };
        const hits = detectCalendarConflicts(getState().calendarEvents || [], cand);
        const box = document.getElementById('cal-conflict-preview');
        if (!box) return;
        if (hits.length) {
          box.classList.remove('hidden');
          box.innerHTML = `
            <strong>⚠️ 偵測到 ${hits.length} 項進料／吊運時程衝突！建議改期或錯開時段：</strong>
            <ul style="margin:4px 0 0;padding-left:18px;">
              ${hits.slice(0, 4).map((h) => `<li><strong>${escapeHtml(h.other.floor)} ${escapeHtml(h.other.title)}</strong>（${escapeHtml(h.reason)}）</li>`).join('')}
            </ul>
          `;
        } else {
          box.classList.add('hidden');
          box.innerHTML = '';
        }
      };

      ['cal-start', 'cal-end', 'cal-time', 'cal-cat', 'cal-floor', 'cal-resource'].forEach((id) => {
        document.getElementById(id)?.addEventListener('change', checkLiveConflicts);
      });
      checkLiveConflicts();

      document.getElementById('cal-m-cancel')?.addEventListener('click', closeModal);
      document.getElementById('cal-m-save')?.addEventListener('click', async () => {
        const title = document.getElementById('cal-title').value.trim();
        if (!title) { toast('請輸入進料或施工項目名稱', 'error'); return; }
        newEv.startDate = document.getElementById('cal-start').value;
        newEv.endDate = document.getElementById('cal-end').value || newEv.startDate;
        newEv.timeSlot = document.getElementById('cal-time').value;
        newEv.category = document.getElementById('cal-cat').value;
        newEv.floor = document.getElementById('cal-floor').value;
        newEv.resource = document.getElementById('cal-resource').value;
        newEv.system = document.getElementById('cal-sys').value.trim() || '綜合';
        newEv.vendor = document.getElementById('cal-vendor').value.trim();
        newEv.owner = document.getElementById('cal-owner').value.trim();
        newEv.note = document.getElementById('cal-note').value.trim();
        newEv.title = title;

        const hits = detectCalendarConflicts(getState().calendarEvents || [], newEv);
        if (hits.length) {
          newEv.status = '⚠️ 時程重疊需協調';
        }

        saveState((prev) => ({
          ...prev,
          calendarEvents: [newEv, ...(prev.calendarEvents || [])]
        }), 'cal-add');
        ui.selectedDate = newEv.startDate;
        ui.month = newEv.startDate.slice(0, 7);
        closeModal();
        renderCalendar(container, getState());
        await postToGas({ action: 'saveRecord', sheetName: '進料與設備月曆', record: newEv });
        toast(hits.length ? `已登記（注意：共有 ${hits.length} 項衝突提醒）` : '已登記進料與設備時程！', hits.length ? 'warn' : 'success', 3800);
      });
    }
  });
}

function openEditCalendarModal(container, state, ev) {
  if (!ev) return;
  const floorOpts = Array.from(new Set([...BOARD_FLOORS, 'BF', 'R1F', '全棟', ev.floor || '1F']));
  const catOpts = Object.keys(CAT_COLORS);
  const slotOpts = ['上午', '下午', '全天', '夜間'];
  const resOpts = ['塔吊/施工梯', '卸貨區', '冰水機房', '管道間', '一般'];
  const statusOpts = ['已排程', '已通知進料', '進行中', '已完成', '改期協調中', '暫緩'];

  const body = `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div style="grid-column:1 / -1;">
        <label style="font-size:0.78rem;font-weight:700;">進料設備／施工項目名稱 *</label>
        <input id="cal-e-title" class="input" value="${escapeHtml(ev.title || '')}" />
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">開始日期（改期請選新日期）</label>
        <input id="cal-e-start" type="date" class="input mono" value="${escapeHtml(ev.startDate || todayIso())}" />
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">結束日期</label>
        <input id="cal-e-end" type="date" class="input mono" value="${escapeHtml(ev.endDate || ev.startDate || todayIso())}" />
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">時段</label>
        <select id="cal-e-time" class="select">
          ${slotOpts.map((s) => `<option value="${escapeHtml(s)}" ${ev.timeSlot === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">類別</label>
        <select id="cal-e-cat" class="select">
          ${catOpts.map((c) => `<option value="${escapeHtml(c)}" ${ev.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">樓層</label>
        <select id="cal-e-floor" class="select">
          ${floorOpts.map((f) => `<option value="${escapeHtml(f)}" ${ev.floor === f ? 'selected' : ''}>${escapeHtml(f)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">動線／資源</label>
        <select id="cal-e-resource" class="select">
          ${resOpts.map((r) => `<option value="${escapeHtml(r)}" ${ev.resource === r ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('')}
        </select>
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">系統</label>
        <input id="cal-e-sys" class="input" value="${escapeHtml(ev.system || '')}" />
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">進料廠商</label>
        <input id="cal-e-vendor" class="input" value="${escapeHtml(ev.vendor || '')}" />
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">主辦工程師</label>
        <input id="cal-e-owner" class="input" value="${escapeHtml(ev.owner || '')}" />
      </div>
      <div>
        <label style="font-size:0.78rem;font-weight:700;">目前狀態</label>
        <select id="cal-e-status" class="select">
          ${statusOpts.map((s) => `<option value="${escapeHtml(s)}" ${ev.status === s ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          ${ev.status && !statusOpts.includes(ev.status) ? `<option value="${escapeHtml(ev.status)}" selected>${escapeHtml(ev.status)}</option>` : ''}
        </select>
      </div>
      <div style="grid-column:1 / -1;">
        <label style="font-size:0.78rem;font-weight:700;">備註／協調說明</label>
        <textarea id="cal-e-note" class="textarea" rows="2">${escapeHtml(ev.note || '')}</textarea>
      </div>
    </div>
    <div id="cal-edit-conflict-preview" style="margin-top:10px;"></div>
  `;

  openModal({
    title: `✏️ 編輯／改期排程（${ev.id}）`,
    bodyHtml: body,
    footerHtml: `
      <button type="button" class="btn btn-ghost" style="color:var(--status-red);margin-right:auto;" id="cal-e-delete">🗑️ 刪除此項</button>
      <button type="button" class="btn" id="cal-e-cancel">取消</button>
      <button type="button" class="btn btn-primary" id="cal-e-save">💾 儲存變更／改期</button>
    `,
    onMount: () => {
      const checkLiveConflict = () => {
        const probe = {
          ...ev,
          startDate: document.getElementById('cal-e-start').value,
          endDate: document.getElementById('cal-e-end').value || document.getElementById('cal-e-start').value,
          timeSlot: document.getElementById('cal-e-time').value,
          floor: document.getElementById('cal-e-floor').value,
          resource: document.getElementById('cal-e-resource').value,
          title: document.getElementById('cal-e-title').value
        };
        const others = (getState().calendarEvents || []).filter((x) => x.id !== ev.id);
        const hits = detectCalendarConflicts(others, probe);
        const box = document.getElementById('cal-edit-conflict-preview');
        if (!box) return;
        box.innerHTML = hits.length
          ? `<div style="padding:8px 10px;border-radius:8px;background:#fef2f2;border:1px solid #fca5a5;color:#991b1b;font-size:0.8rem;">⚠️ 改期後仍有 ${hits.length} 項衝突：${hits.map((h) => `${escapeHtml(h.other.title)} (${escapeHtml(h.reason)})`).join('；')}</div>`
          : `<div style="padding:8px 10px;border-radius:8px;background:#ecfdf5;border:1px solid #86efac;color:#166534;font-size:0.8rem;">✅ 此日期與動線時段無衝突</div>`;
      };
      ['cal-e-start', 'cal-e-end', 'cal-e-time', 'cal-e-floor', 'cal-e-resource'].forEach((id) => {
        document.getElementById(id)?.addEventListener('change', checkLiveConflict);
      });
      checkLiveConflict();

      document.getElementById('cal-e-cancel')?.addEventListener('click', closeModal);
      document.getElementById('cal-e-delete')?.addEventListener('click', async () => {
        saveState((prev) => ({
          ...prev,
          calendarEvents: (prev.calendarEvents || []).filter((x) => x.id !== ev.id),
          settings: {
            ...prev.settings,
            deletedCalendarIds: Array.from(new Set([...(prev.settings?.deletedCalendarIds || []), ev.id]))
          }
        }), 'cal-delete');
        closeModal();
        renderCalendar(container, getState());
        if (getState().settings?.isAdminUnlocked) {
          await postToGas({ action: 'deleteRecord', sheetName: '進料與設備月曆', id: ev.id }, { queueOnFailure: false });
        }
        toast(`已刪除排程「${ev.title}」`, 'info');
      });

      document.getElementById('cal-e-save')?.addEventListener('click', async () => {
        const title = document.getElementById('cal-e-title').value.trim();
        if (!title) { toast('請輸入項目名稱', 'error'); return; }
        const startDate = document.getElementById('cal-e-start').value;
        const endDate = document.getElementById('cal-e-end').value || startDate;
        const updatedEv = {
          ...ev,
          title,
          startDate,
          endDate: endDate < startDate ? startDate : endDate,
          timeSlot: document.getElementById('cal-e-time').value,
          category: document.getElementById('cal-e-cat').value,
          floor: document.getElementById('cal-e-floor').value,
          resource: document.getElementById('cal-e-resource').value,
          system: document.getElementById('cal-e-sys').value.trim() || '綜合',
          vendor: document.getElementById('cal-e-vendor').value.trim(),
          owner: document.getElementById('cal-e-owner').value.trim(),
          status: document.getElementById('cal-e-status').value,
          note: document.getElementById('cal-e-note').value.trim()
        };
        const others = (getState().calendarEvents || []).filter((x) => x.id !== ev.id);
        const hits = detectCalendarConflicts(others, updatedEv);
        if (hits.length) updatedEv.status = '⚠️ 時程重疊需協調';
        else if (updatedEv.status.includes('重疊')) updatedEv.status = '已排程';

        saveState((prev) => ({
          ...prev,
          calendarEvents: (prev.calendarEvents || []).map((x) => (x.id === ev.id ? updatedEv : x))
        }), 'cal-edit');
        ui.selectedDate = updatedEv.startDate;
        ui.month = updatedEv.startDate.slice(0, 7);
        closeModal();
        renderCalendar(container, getState());
        await postToGas({ action: 'saveRecord', sheetName: '進料與設備月曆', record: updatedEv });
        toast(hits.length ? `已更新／改期（仍有 ${hits.length} 項衝突）` : `已更新／改期至 ${updatedEv.startDate}！`, hits.length ? 'warn' : 'success');
      });
    }
  });
}

export function renderCalendar(container, state) {
  const allEvents = state.calendarEvents || [];
  const { pairs: conflictPairs, conflictIds } = detectCalendarConflicts(allEvents);
  const floors = ['ALL', ...Array.from(new Set(allEvents.map((e) => e.floor).filter(Boolean)))];

  const handoverCount = allEvents.filter(isHandoverEvent).length;

  const filtered = allEvents.filter((e) => {
    if (ui.catFilter === 'HANDOVER') {
      if (!isHandoverEvent(e)) return false;
    } else if (ui.catFilter !== 'ALL' && e.category !== ui.catFilter) {
      return false;
    }
    if (ui.floorFilter !== 'ALL' && e.floor !== ui.floorFilter) return false;
    if (ui.statusFilter === 'CONFLICT' && !conflictIds.has(e.id)) return false;
    if (ui.statusFilter === 'NORMAL' && conflictIds.has(e.id)) return false;
    if (ui.search) {
      const q = ui.search.toLowerCase();
      if (!`${e.title} ${e.floor} ${e.system} ${e.vendor} ${e.owner} ${e.note}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const [yStr, mStr] = ui.month.split('-');
  const year = Number(yStr) || 2026;
  const monthIdx = (Number(mStr) || 12) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const startDow = firstDay.getDay(); // 0=Sun
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();

  const shiftMonth = (delta) => {
    const dt = new Date(year, monthIdx + delta, 1);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
  };

  const monthCells = [];
  for (let i = 0; i < startDow; i++) monthCells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dayEvs = filtered.filter((ev) => ev.startDate <= iso && (ev.endDate || ev.startDate) >= iso);
    monthCells.push({ day: d, iso, events: dayEvs });
  }
  while (monthCells.length % 7 !== 0) monthCells.push(null);

  const selectedDayEvents = filtered.filter((ev) => ev.startDate <= ui.selectedDate && (ev.endDate || ev.startDate) >= ui.selectedDate);

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px;">
      ${conflictPairs.length ? `
        <div class="card" style="border:2px solid var(--status-red);background:#fff5f5;">
          <div class="card-header" style="background:#fee2e2;">
            <h3 class="card-title" style="color:#991b1b;">⚠️ 進料與施工時程衝突自動預警（${conflictPairs.length} 組重疊風險）</h3>
          </div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:8px;padding:12px 16px;">
            ${conflictPairs.slice(0, 5).map((p) => `
              <div style="padding:8px 10px;background:#fff;border:1px solid #fca5a5;border-radius:8px;font-size:0.84rem;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div>
                  <span class="pill pill-red mono">${escapeHtml(p.a.startDate)}</span>
                  <strong style="margin-left:6px;">${escapeHtml(p.a.title)}</strong> ⇄ <strong>${escapeHtml(p.b.title)}</strong>
                  <div style="color:#991b1b;font-size:0.78rem;margin-top:2px;">原因：${escapeHtml(p.reason)}</div>
                </div>
                <div class="chips-row">
                  <button type="button" class="btn btn-sm btn-primary" data-cal-edit="${escapeHtml(p.a.id)}">✏️ 改期協調</button>
                  <button type="button" class="btn btn-sm" data-cal-jump="${escapeHtml(p.a.startDate)}">跳轉查看</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}

      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row">
            <button type="button" class="btn btn-sm" id="btn-cal-prev">◀ 上個月</button>
            <strong class="mono" style="font-size:1.02rem;padding:0 8px;color:var(--brand-navy);">${year} 年 ${monthIdx + 1} 月</strong>
            <button type="button" class="btn btn-sm" id="btn-cal-next">下個月 ▶</button>
            <input type="date" id="cal-jump-date" class="input mono" value="${escapeHtml(ui.selectedDate)}" style="width:142px;min-height:32px;padding:3px 8px;" title="快速跳轉至指定日期" />
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm ${ui.view === 'calendar' ? 'btn-navy' : ''}" data-cal-view="calendar">📅 月曆視圖</button>
            <button type="button" class="btn btn-sm ${ui.view === 'list' ? 'btn-navy' : ''}" data-cal-view="list">📋 時間軸清單</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-cal-xlsx">📊 匯出 Excel</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-cal-add">＋ 登記進料／進設備</button>
          </div>
        </div>

        <div class="filter-row">
          <div class="chips-row scroll-strip">
            <button type="button" class="chip-btn ${ui.catFilter === 'HANDOVER' ? 'active' : ''}" data-cal-cat="HANDOVER">🧱 僅看移交／交場 (${handoverCount})</button>
            <button type="button" class="chip-btn ${ui.catFilter === 'ALL' ? 'active' : ''}" data-cal-cat="ALL">全部 (${allEvents.length})</button>
            ${Object.entries(CAT_COLORS).map(([c, st]) => `
              <button type="button" class="chip-btn ${ui.catFilter === c ? 'active' : ''}" data-cal-cat="${escapeHtml(c)}">${st.icon} ${escapeHtml(c)} (${allEvents.filter((x) => x.category === c).length})</button>
            `).join('')}
          </div>
          <div class="chips-row">
            <button type="button" class="chip-btn ${ui.statusFilter === 'ALL' ? 'active' : ''}" data-cal-stflt="ALL">不限狀態</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'CONFLICT' ? 'active' : ''}" data-cal-stflt="CONFLICT">⚠️ 僅看衝突 (${conflictIds.size})</button>
            <button type="button" class="chip-btn ${ui.statusFilter === 'NORMAL' ? 'active' : ''}" data-cal-stflt="NORMAL">✅ 正常排程</button>
          </div>
          <select id="cal-flt-floor" class="select" style="max-width:150px;">
            ${floors.map((f) => `<option value="${escapeHtml(f)}" ${ui.floorFilter === f ? 'selected' : ''}>${f === 'ALL' ? '全部樓層' : f}</option>`).join('')}
          </select>
          <input id="cal-search" class="input" style="min-width:180px;flex:1;max-width:260px;" placeholder="搜尋設備、廠商、泵浦..." value="${escapeHtml(ui.search)}" />
        </div>
      </div>

      ${ui.view === 'calendar' ? `
        <div class="split-2col" style="grid-template-columns:minmax(0,1.65fr) minmax(290px,1fr);">
          <div class="card">
            <div class="card-body" style="padding:12px;">
              <div class="cal-weekdays">
                <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
              </div>
              <div class="cal-grid">
                ${monthCells.map((c) => {
                  if (!c) return `<div class="cal-day cal-day-empty"></div>`;
                  const isSel = c.iso === ui.selectedDate;
                  const hasConf = c.events.some((ev) => conflictIds.has(ev.id));
                  return `
                    <button type="button" class="cal-day ${isSel ? 'selected' : ''} ${hasConf ? 'cal-conflict' : ''}" data-cal-day="${c.iso}">
                      <div class="cal-day-num">
                        <span class="mono">${c.day}</span>
                        ${hasConf ? '<span title="此時段有衝突">⚠️</span>' : (c.events.length ? `<span class="cal-dot-count">${c.events.length}</span>` : '')}
                      </div>
                      <div class="cal-day-pills">
                        ${c.events.slice(0, 3).map((ev) => {
                          const st = getCatStyle(ev.category);
                          return `<div class="cal-mini-pill" style="background:${st.bg};color:${st.fg};border-left:2px solid ${conflictIds.has(ev.id) ? '#dc2626' : st.border};">${escapeHtml(ev.floor)} ${escapeHtml(ev.title.slice(0, 10))}</div>`;
                        }).join('')}
                        ${c.events.length > 3 ? `<div style="font-size:0.65rem;color:var(--text-muted);text-align:right;">+${c.events.length - 3} 項</div>` : ''}
                      </div>
                    </button>
                  `;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="card sticky-panel">
            <div class="card-header">
              <h3 class="card-title mono">📌 ${escapeHtml(ui.selectedDate)} 排程與進料 (${selectedDayEvents.length})</h3>
              <button type="button" class="btn btn-sm btn-primary" id="btn-cal-add-day">＋ 此日登記</button>
            </div>
            <div class="card-body" style="display:flex;flex-direction:column;gap:10px;max-height:68vh;overflow-y:auto;">
              ${selectedDayEvents.length ? selectedDayEvents.map((ev) => {
                const st = getCatStyle(ev.category);
                const isConf = conflictIds.has(ev.id);
                return `
                  <div style="border:1px solid ${isConf ? '#fca5a5' : 'var(--border)'};border-left:4px solid ${isConf ? '#dc2626' : st.fg};border-radius:10px;padding:10px 12px;background:${isConf ? '#fff5f5' : '#fff'};">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                      <span class="pill" style="background:${st.bg};color:${st.fg};">${st.icon} ${escapeHtml(ev.category)}</span>
                      <span class="pill ${isConf ? 'pill-red' : 'pill-gray'}">${escapeHtml(isConf ? '⚠️ 衝突警示' : ev.status)}</span>
                    </div>
                    <div style="font-weight:800;font-size:0.9rem;color:var(--brand-navy);">${escapeHtml(ev.floor)} · ${escapeHtml(ev.title)}</div>
                    <div style="font-size:0.78rem;color:var(--text-secondary);margin-top:4px;">
                      期間：<span class="mono">${escapeHtml(ev.startDate)}${ev.endDate && ev.endDate !== ev.startDate ? ' ~ ' + escapeHtml(ev.endDate) : ''} (${escapeHtml(ev.timeSlot || '全天')})</span><br>
                      資源：${escapeHtml(ev.resource || '一般')} ｜ 系統：${escapeHtml(ev.system)} ${ev.vendor ? `｜ 廠商：${escapeHtml(ev.vendor)}` : ''}
                      ${ev.owner ? `<br>主辦：${escapeHtml(ev.owner)}` : ''}
                      ${ev.note ? `<br>備註：${escapeHtml(ev.note)}` : ''}
                    </div>
                    <div class="chips-row no-print" style="margin-top:8px;justify-content:flex-end;">
                      <button type="button" class="btn btn-sm" data-cal-edit="${escapeHtml(ev.id)}">✏️ 編輯/改期</button>
                      <button type="button" class="btn btn-sm btn-ghost" data-cal-del="${escapeHtml(ev.id)}" style="color:var(--status-red);">🗑️ 刪除</button>
                    </div>
                  </div>
                `;
              }).join('') : `<p style="color:var(--text-muted);text-align:center;margin:20px 0;">此日尚無已登記之進料或排程項目，可點「＋ 此日登記」新增。</p>`}
            </div>
          </div>
        </div>
      ` : `
        <div class="card">
          <div class="card-header"><h3 class="card-title">📋 工程週報進料與排程全清單 (${filtered.length} 項)</h3></div>
          <div class="table-scroll-wrap" style="border:none;">
            <table class="data-table">
              <thead><tr><th>起訖日期／時段</th><th>類別</th><th>樓層／動線資源</th><th>進料設備／施工項目</th><th>主辦／廠商</th><th>狀態／衝突</th><th class="no-print" style="width:130px;">操作</th></tr></thead>
              <tbody>
                ${filtered.slice().sort((a, b) => a.startDate.localeCompare(b.startDate)).map((ev) => {
                  const st = getCatStyle(ev.category);
                  const isConf = conflictIds.has(ev.id);
                  return `
                    <tr style="${isConf ? 'background:#fff5f5;' : ''}">
                      <td class="mono">${escapeHtml(ev.startDate)}${ev.endDate && ev.endDate !== ev.startDate ? `<br>~ ${escapeHtml(ev.endDate)}` : ''} <small>${escapeHtml(ev.timeSlot || '')}</small></td>
                      <td><span class="pill" style="background:${st.bg};color:${st.fg};">${st.icon} ${escapeHtml(ev.category)}</span></td>
                      <td><strong>${escapeHtml(ev.floor)}</strong><div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(ev.resource || '')}</div></td>
                      <td><strong>${escapeHtml(ev.title)}</strong>${ev.note ? `<div style="font-size:0.76rem;color:var(--text-secondary);">${escapeHtml(ev.note)}</div>` : ''}</td>
                      <td>${escapeHtml(ev.owner || '-')} <div style="font-size:0.74rem;color:var(--text-muted);">${escapeHtml(ev.vendor || '')}</div></td>
                      <td><span class="pill ${isConf ? 'pill-red' : 'pill-blue'}">${isConf ? '⚠️ 衝突警示' : escapeHtml(ev.status)}</span></td>
                      <td class="no-print">
                        <div class="chips-row" style="gap:4px;">
                          <button type="button" class="btn btn-sm" data-cal-edit="${escapeHtml(ev.id)}" title="編輯或改期">✏️</button>
                          <button type="button" class="btn btn-sm btn-ghost" data-cal-del="${escapeHtml(ev.id)}" style="color:var(--status-red);" title="刪除">🗑️</button>
                        </div>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    </div>
  `;

  document.getElementById('btn-cal-prev')?.addEventListener('click', () => { ui.month = shiftMonth(-1); renderCalendar(container, state); });
  document.getElementById('btn-cal-next')?.addEventListener('click', () => { ui.month = shiftMonth(1); renderCalendar(container, state); });
  document.getElementById('cal-jump-date')?.addEventListener('change', (e) => {
    if (!e.target.value) return;
    ui.selectedDate = e.target.value;
    ui.month = e.target.value.slice(0, 7);
    renderCalendar(container, getState());
  });
  const guardCalEdit = () => {
    if (canEditFeature(getState(), 'calendarEdit')) return true;
    toast('🔒 「進料與設備月曆編輯」目前設定為僅管理者可操作，請先解鎖或由管理者於主系統設置開放', 'warn', 3400);
    return false;
  };
  document.getElementById('btn-cal-add')?.addEventListener('click', () => { if (guardCalEdit()) openAddCalendarModal(container, state); });
  document.getElementById('btn-cal-add-day')?.addEventListener('click', () => { if (guardCalEdit()) openAddCalendarModal(container, state, ui.selectedDate); });
  container.querySelectorAll('[data-cal-view]').forEach((b) => b.addEventListener('click', () => { ui.view = b.dataset.calView; renderCalendar(container, state); }));
  container.querySelectorAll('[data-cal-cat]').forEach((b) => b.addEventListener('click', () => { ui.catFilter = b.dataset.calCat; renderCalendar(container, state); }));
  container.querySelectorAll('[data-cal-stflt]').forEach((b) => b.addEventListener('click', () => { ui.statusFilter = b.dataset.calStflt; renderCalendar(container, state); }));
  document.getElementById('cal-flt-floor')?.addEventListener('change', (e) => { ui.floorFilter = e.target.value; renderCalendar(container, state); });
  document.getElementById('cal-search')?.addEventListener('input', (e) => { ui.search = e.target.value; renderCalendar(container, state); });
  container.querySelectorAll('[data-cal-day]').forEach((b) => b.addEventListener('click', () => { ui.selectedDate = b.dataset.calDay; renderCalendar(container, state); }));
  container.querySelectorAll('[data-cal-jump]').forEach((b) => b.addEventListener('click', () => { ui.selectedDate = b.dataset.calJump; ui.month = ui.selectedDate.slice(0, 7); ui.view = 'calendar'; renderCalendar(container, state); }));
  container.querySelectorAll('[data-cal-edit]').forEach((b) => {
    b.addEventListener('click', () => {
      if (!guardCalEdit()) return;
      const ev = (getState().calendarEvents || []).find((x) => x.id === b.dataset.calEdit);
      if (ev) openEditCalendarModal(container, getState(), ev);
    });
  });
  container.querySelectorAll('[data-cal-del]').forEach((b) => {
    b.addEventListener('click', async () => {
      if (!guardCalEdit()) return;
      const evId = b.dataset.calDel;
      const ev = (getState().calendarEvents || []).find((x) => x.id === evId);
      if (!ev) return;
      saveState((prev) => ({
        ...prev,
        calendarEvents: (prev.calendarEvents || []).filter((x) => x.id !== evId),
        settings: {
          ...prev.settings,
          deletedCalendarIds: Array.from(new Set([...(prev.settings?.deletedCalendarIds || []), evId]))
        }
      }), 'cal-delete');
      renderCalendar(container, getState());
      if (getState().settings?.isAdminUnlocked) {
        await postToGas({ action: 'deleteRecord', sheetName: '進料與設備月曆', id: evId }, { queueOnFailure: false });
      }
      toast(`已刪除排程「${ev.title}」`, 'info');
    });
  });
  document.getElementById('btn-cal-xlsx')?.addEventListener('click', () => {
    const rows = [
      ['開始日', '結束日', '時段', '類別', '樓層', '資源動線', '系統', '廠商', '主辦', '項目內容', '狀態'],
      ...filtered.map((e) => [e.startDate, e.endDate, e.timeSlot, e.category, e.floor, e.resource, e.system, e.vendor, e.owner, e.title, conflictIds.has(e.id) ? '⚠️ 衝突警示' : e.status])
    ];
    exportWorkbook([{ name: '進料與施工月曆', rows }], `YKE_台北富邦Y2225701_進料與施工月曆_${ui.month}.xlsx`);
  });
}
