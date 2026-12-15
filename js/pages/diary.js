import { getTemplateMeta } from '../templates.js';
import { getState, saveState } from '../storage.js';
import { postToGas, syncFromCloud, fetchTaipeiWeather } from '../api.js';
import {
  escapeHtml, toast, todayIso, nowTimestamp, compressImageFile, exportWorkbook
} from '../utils.js';
import { openEmailDispatchModal } from './reports.js';

const WEATHERS = ['晴', '多雲', '陰', '雨', '大雨', '颱風'];
const WORK_STATES = ['正常施工', '上午停工', '下午停工', '全天停工'];

const ui = {
  tab: 'daily', // daily | cumulative
  cumRange: 'ALL', // ALL | 2026-12 | LAST7
  cumOwnerFilter: 'ALL',
  showLegacyTrades: false
};

let draft = null;
let selectedId = '';

function getDiaryTotalMen(d) {
  if (Array.isArray(d.vendorEntries) && d.vendorEntries.length) {
    return d.vendorEntries.reduce((acc, v) => acc + Number(v.actual || 0), 0);
  }
  const wt = Number(d.workerTotal);
  if (Number.isFinite(wt) && wt > 0) return wt;
  return Object.values(d.workforce || {}).reduce((acc, v) => acc + Number(v || 0), 0);
}

function getDiaryMgmtBreakdown(d) {
  const toOptNum = (v) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? null : Number(v));
  const eng = toOptNum(d?.mgmtEng);
  const qa = toOptNum(d?.mgmtQa);
  const hse = toOptNum(d?.mgmtHse);
  const explicitTot = toOptNum(d?.mgmtTotal);
  const hasParts = eng !== null || qa !== null || hse !== null;
  const total = hasParts ? ((eng || 0) + (qa || 0) + (hse || 0)) : explicitTot;
  return { eng, qa, hse, total };
}

function formatRatioValue(workers, mgmtTotal) {
  if (!mgmtTotal || mgmtTotal <= 0 || !Number.isFinite(workers)) return '—';
  return String(Number((workers / mgmtTotal).toFixed(2)));
}

function syncVendorMapToWorkforce(d) {
  if (Array.isArray(d.vendorEntries) && d.vendorEntries.length) {
    const wf = {};
    d.vendorEntries.forEach((v) => {
      const k = `${v.vendor || '廠商'}(${v.system || '綜合'})`;
      wf[k] = Number(wf[k] || 0) + Number(v.actual || 0);
    });
    d.workforce = wf;
  }
}

function makeEmptyDiary(dateStr, userName) {
  return {
    id: `DIARY-${dateStr}`,
    date: dateStr,
    weatherAM: '晴',
    weatherPM: '多雲',
    weatherTemp: '',
    workStatus: '正常施工',
    workforce: {},
    mgmtEng: 0,
    mgmtQa: 0,
    mgmtHse: 0,
    mgmtTotal: 0,
    vendorEntries: [
      { owner: '張之謙', vendor: '樺憶', system: '空調', workItem: '平面配管', planned: 0, actual: 0 },
      { owner: '張之謙', vendor: '旭恩', system: '給排水', workItem: '排水／廁所配管', planned: 0, actual: 0 },
      { owner: '陳威翰', vendor: '森築', system: '消防水', workItem: '撒水／立管配管', planned: 0, actual: 0 },
      { owner: '陳威翰', vendor: '森築', system: '消防電', workItem: '模組箱配管拉線', planned: 0, actual: 0 },
      { owner: '劉宏凱', vendor: '宏旺', system: '電力', workItem: '隔間配管／查線接地', planned: 0, actual: 0 },
      { owner: '劉宏凱', vendor: '西門子', system: '監控', workItem: '弱電控制佈線', planned: 0, actual: 0 }
    ],
    machinery: [],
    workDone: '',
    issues: '',
    tomorrowPlan: '',
    reporter: userName || '現場工程師',
    photos: [],
    updatedAt: nowTimestamp()
  };
}

function buildDiaryEmailHtml(d) {
  const totalMen = getDiaryTotalMen(d);
  const mgmt = getDiaryMgmtBreakdown(d);
  const ratioStr = formatRatioValue(totalMen, mgmt.total);
  const vendorTable = (Array.isArray(d.vendorEntries) && d.vendorEntries.length)
    ? `
      <table>
        <thead><tr><th>主辦</th><th>協力廠商</th><th>系統</th><th>施作樓層與工項</th><th>預計</th><th>實際</th></tr></thead>
        <tbody>
          ${d.vendorEntries.filter((v) => Number(v.actual || 0) > 0 || Number(v.planned || 0) > 0).map((v) => `
            <tr>
              <td>${escapeHtml(v.owner)}</td>
              <td><strong>${escapeHtml(v.vendor)}</strong></td>
              <td>${escapeHtml(v.system)}</td>
              <td>${escapeHtml(v.workItem)}</td>
              <td>${Number(v.planned || 0)}</td>
              <td><strong>${Number(v.actual || 0)}</strong></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `
    : `<p>${Object.entries(d.workforce || {}).filter(([, n]) => Number(n) > 0).map(([k, n]) => `${escapeHtml(k)}：${n} 人`).join('、') || '無出工紀錄'}</p>`;

  return `
    <h2>洋基工程 YKE｜台北富邦產險總部 (Y2225701) — 每日施工日報與出工明細</h2>
    <p><strong>施工日期：</strong>${escapeHtml(d.date)} ｜ <strong>天候：</strong>上午 ${escapeHtml(d.weatherAM)} ／ 下午 ${escapeHtml(d.weatherPM)}${d.weatherTemp ? `（${escapeHtml(d.weatherTemp)}）` : ''} ｜ <strong>工況：</strong>${escapeHtml(d.workStatus)}</p>
    <p><strong>本日工班出工：</strong>${totalMen} 人 ｜ <strong>洋基管理職：</strong>${mgmt.total !== null ? `${mgmt.total} 人（工程 ${mgmt.eng ?? 0}／品管 ${mgmt.qa ?? 0}／工安 ${mgmt.hse ?? 0}）` : '未紀錄'} ｜ <strong>工班／管理職比值：</strong>${ratioStr}</p>
    ${vendorTable}
    <p><strong>使用機具：</strong>${escapeHtml((d.machinery || []).join('、') || '無')}</p>
    <hr/>
    <h3>一、今日施作項目</h3>
    <pre style="font-family:inherit;white-space:pre-wrap;">${escapeHtml(d.workDone || '尚無填寫')}</pre>
    <h3>二、界面異常與待配合事項</h3>
    <pre style="font-family:inherit;white-space:pre-wrap;">${escapeHtml(d.issues || '無')}</pre>
    <h3>三、明日預定進場與查驗項目</h3>
    <pre style="font-family:inherit;white-space:pre-wrap;">${escapeHtml(d.tomorrowPlan || '無')}</pre>
    <p style="color:#64748b;font-size:12px;">填寫人：${escapeHtml(d.reporter)} ｜ 更新時間：${escapeHtml(d.updatedAt)}</p>
  `;
}

function buildDiaryPlainText(d) {
  const totalMen = getDiaryTotalMen(d);
  const mgmt = getDiaryMgmtBreakdown(d);
  const ratioStr = formatRatioValue(totalMen, mgmt.total);
  const vLines = (d.vendorEntries || [])
    .filter((v) => Number(v.actual || 0) > 0 || Number(v.planned || 0) > 0)
    .map((v) => `・${v.vendor} (${v.system})｜${v.workItem}｜預計 ${v.planned || 0} / 實際 ${v.actual || 0} 人`)
    .join('\n');
  return [
    `【台北富邦 Y2225701 每日施工日報 (${d.date})】`,
    `天候：上午${d.weatherAM}／下午${d.weatherPM}${d.weatherTemp ? `（${d.weatherTemp}）` : ''}｜工況：${d.workStatus}`,
    `工班實出：${totalMen} 人｜管理職：${mgmt.total !== null ? `${mgmt.total} 人（工程${mgmt.eng ?? 0}/品管${mgmt.qa ?? 0}/工安${mgmt.hse ?? 0}）` : '未紀錄'}｜工班/管理職比值：${ratioStr}`,
    '',
    '【分廠商實際出工明細】',
    vLines || '（無）',
    '',
    '【今日施作項目】',
    d.workDone || '—',
    '',
    '【異常與配合事項】',
    d.issues || '無',
    '',
    '【明日計畫】',
    d.tomorrowPlan || '—'
  ].join('\n');
}

function renderCumulativeStatsHtml(state) {
  // Combine Gmail vendorLaborLogs with any user-edited diary vendorEntries
  const byDateVendor = new Map();
  (state.vendorLaborLogs || []).forEach((l) => {
    byDateVendor.set(`${l.date}|${l.vendor}|${l.system}`, l);
  });
  (state.diaries || []).forEach((d) => {
    (d.vendorEntries || []).forEach((v) => {
      const k = `${d.date}|${v.vendor}|${v.system}`;
      if (!byDateVendor.has(k) || !String(d.reporter || '').includes('Gmail')) {
        byDateVendor.set(k, {
          date: d.date,
          owner: v.owner || '',
          vendor: v.vendor,
          system: v.system,
          workItem: v.workItem,
          planned: Number(v.planned || 0),
          actual: Number(v.actual || 0),
          diff: Number(v.actual || 0) - Number(v.planned || 0)
        });
      }
    });
  });

  const allEntries = Array.from(byDateVendor.values());
  const allDates = Array.from(new Set(allEntries.map((x) => x.date))).sort((a, b) => b.localeCompare(a));
  const last7Set = new Set(allDates.slice(0, 7));

  const scoped = allEntries.filter((x) => {
    if (ui.cumRange === '2026-12' && !String(x.date).startsWith('2026-12')) return false;
    if (ui.cumRange === 'LAST7' && !last7Set.has(x.date)) return false;
    if (ui.cumOwnerFilter !== 'ALL' && x.owner !== ui.cumOwnerFilter) return false;
    return true;
  });

  const vendorAgg = new Map();
  const dailyTotals = new Map();
  scoped.forEach((x) => {
    const vk = `${x.vendor || '其他'}|${x.system || ''}`;
    if (!vendorAgg.has(vk)) {
      vendorAgg.set(vk, { vendor: x.vendor || '其他', system: x.system || '綜合', owner: x.owner || '-', days: new Set(), planned: 0, actual: 0, latestWork: '' });
    }
    const va = vendorAgg.get(vk);
    if (Number(x.actual || 0) > 0) va.days.add(x.date);
    va.planned += Number(x.planned || 0);
    va.actual += Number(x.actual || 0);
    if (!va.latestWork && x.workItem) va.latestWork = x.workItem;

    if (!dailyTotals.has(x.date)) dailyTotals.set(x.date, { date: x.date, planned: 0, actual: 0, vendors: [] });
    const dt = dailyTotals.get(x.date);
    dt.planned += Number(x.planned || 0);
    dt.actual += Number(x.actual || 0);
    if (Number(x.actual || 0) > 0) dt.vendors.push(`${x.vendor}:${x.actual}`);
  });

  const diaryMetaByDate = new Map();
  (state.diaries || []).forEach((d) => {
    if (!d?.date) return;
    diaryMetaByDate.set(d.date, {
      weatherAM: d.weatherAM || '',
      weatherPM: d.weatherPM || '',
      weatherTemp: d.weatherTemp || '',
      mgmt: getDiaryMgmtBreakdown(d)
    });
  });

  const vendorRows = Array.from(vendorAgg.values())
    .map((v) => ({ ...v, dayCount: v.days.size, avg: v.days.size ? (v.actual / v.days.size).toFixed(1) : '0.0' }))
    .sort((a, b) => b.actual - a.actual);
  const grandActual = vendorRows.reduce((acc, r) => acc + r.actual, 0);
  const grandPlanned = vendorRows.reduce((acc, r) => acc + r.planned, 0);
  const owners = Array.from(new Set(allEntries.map((e) => e.owner).filter(Boolean)));
  const dailyList = Array.from(dailyTotals.values()).sort((a, b) => b.date.localeCompare(a.date)).map((dl) => {
    const meta = diaryMetaByDate.get(dl.date) || {};
    const mgmt = meta.mgmt || { eng: null, qa: null, hse: null, total: null };
    return {
      ...dl,
      weatherAM: meta.weatherAM || '',
      weatherPM: meta.weatherPM || '',
      weatherTemp: meta.weatherTemp || '',
      mgmt,
      ratioStr: formatRatioValue(dl.actual, mgmt.total)
    };
  });
  const ratioDays = dailyList.filter((d) => d.mgmt?.total > 0);
  const avgRatio = ratioDays.length
    ? String(Number((ratioDays.reduce((a, d) => a + d.actual / d.mgmt.total, 0) / ratioDays.length).toFixed(2)))
    : '—';
  const avgMgmt = ratioDays.length
    ? String(Number((ratioDays.reduce((a, d) => a + d.mgmt.total, 0) / ratioDays.length).toFixed(1)))
    : '—';

  return {
    scoped,
    vendorRows,
    dailyList,
    html: `
      <div class="filter-toolbar">
        <div class="filter-row" style="justify-content:space-between;">
          <div class="chips-row scroll-strip">
            <button type="button" class="chip-btn ${ui.cumRange === 'ALL' ? 'active' : ''}" data-cum-range="ALL">全部紀錄 (${allDates.length} 天)</button>
            <button type="button" class="chip-btn ${ui.cumRange === '2026-12' ? 'active' : ''}" data-cum-range="2026-12">本月 (2026/12)</button>
            <button type="button" class="chip-btn ${ui.cumRange === 'LAST7' ? 'active' : ''}" data-cum-range="LAST7">近 7 個工作日</button>
          </div>
          <div class="chips-row">
            <select id="cum-owner-flt" class="select" style="max-width:170px;">
              <option value="ALL">全部主辦 (${owners.length})</option>
              ${owners.map((o) => `<option value="${escapeHtml(o)}" ${ui.cumOwnerFilter === o ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-sm btn-success" id="btn-cum-xlsx">📊 匯出廠商累計 Excel</button>
          </div>
        </div>
      </div>

      <section class="kpi-grid">
        <div class="kpi-card" style="border-top:3px solid var(--brand-ark);">
          <span class="kpi-label">👷 區間累計實際出工</span>
          <span class="kpi-value" style="color:var(--brand-ark-dark);">${grandActual} 人日</span>
          <span class="kpi-foot">累計預計 ${grandPlanned} 人日（差異 ${grandActual - grandPlanned >= 0 ? '+' : ''}${grandActual - grandPlanned}）</span>
        </div>
        <div class="kpi-card" style="border-top:3px solid #0284c7;">
          <span class="kpi-label">📅 統計工作日數</span>
          <span class="kpi-value" style="color:#0284c7;">${dailyList.length} 天</span>
          <span class="kpi-foot">優先同步正式「出工人數」信件＋即時天氣</span>
        </div>
        <div class="kpi-card" style="border-top:3px solid var(--brand-navy);">
          <span class="kpi-label">⚖️ 平均工班／管理職比值</span>
          <span class="kpi-value" style="color:var(--brand-navy);">${avgRatio}</span>
          <span class="kpi-foot">${ratioDays.length} 天含管理職（平均 ${avgMgmt} 人/日）</span>
        </div>
        <div class="kpi-card" style="border-top:3px solid var(--status-amber);">
          <span class="kpi-label">📊 日均現場總人數</span>
          <span class="kpi-value" style="color:var(--status-amber);">${dailyList.length ? Math.round(grandActual / dailyList.length) : 0} 人/日</span>
          <span class="kpi-foot">最新 ${dailyList[0]?.date || '-'} 工班 ${dailyList[0]?.actual || 0} 人 · 比值 ${dailyList[0]?.ratioStr || '—'}</span>
        </div>
      </section>

      <div class="card" style="margin-bottom:14px;">
        <div class="card-header"><h3 class="card-title">📊 各協力廠商累計出工人數統計總表</h3></div>
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead><tr><th>協力廠商</th><th>系統別</th><th>主辦</th><th>出工天數</th><th>累計預計</th><th>累計實際人日</th><th>日均人數</th><th>總人力佔比</th></tr></thead>
            <tbody>
              ${vendorRows.map((v) => {
                const sharePct = grandActual ? Math.round((v.actual / grandActual) * 100) : 0;
                return `
                  <tr>
                    <td><strong>${escapeHtml(v.vendor)}</strong></td>
                    <td><span class="pill pill-blue">${escapeHtml(v.system)}</span></td>
                    <td>${escapeHtml(v.owner)}</td>
                    <td class="mono">${v.dayCount} 天</td>
                    <td class="mono">${v.planned}</td>
                    <td class="mono"><strong style="font-size:0.96rem;color:var(--brand-ark-dark);">${v.actual}</strong> 人日</td>
                    <td class="mono">${v.avg}</td>
                    <td style="min-width:120px;">
                      <div style="display:flex;align-items:center;gap:6px;">
                        <div style="flex:1;height:7px;background:#e2e8f0;border-radius:99px;overflow:hidden;">
                          <div style="width:${sharePct}%;height:100%;background:var(--brand-ark-dark);"></div>
                        </div>
                        <span class="mono" style="font-size:0.75rem;">${sharePct}%</span>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h3 class="card-title">📅 每日出工・管理職（工程/品管/工安）・比值明細 (${dailyList.length} 天)</h3></div>
        <div class="table-scroll-wrap" style="max-height:380px;border:none;">
          <table class="data-table">
            <thead><tr><th>施工日期</th><th>天候(早/晚)</th><th>預計</th><th>工班實出</th><th>管理職(工/品/安)</th><th>工班÷管理職</th><th>各廠商出工分佈</th></tr></thead>
            <tbody>
              ${dailyList.map((dl) => {
                const diff = dl.actual - dl.planned;
                const mg = dl.mgmt;
                const mgText = mg && mg.total !== null
                  ? `${mg.total}人 (${mg.eng ?? 0}/${mg.qa ?? 0}/${mg.hse ?? 0})`
                  : '—';
                const wText = dl.weatherAM ? `${dl.weatherAM}/${dl.weatherPM}${dl.weatherTemp ? ` ${dl.weatherTemp}` : ''}` : '—';
                return `
                  <tr>
                    <td class="mono"><strong>${escapeHtml(dl.date)}</strong></td>
                    <td style="font-size:0.78rem;white-space:nowrap;">${escapeHtml(wText)}</td>
                    <td class="mono">${dl.planned || '—'}</td>
                    <td class="mono"><strong>${dl.actual} 人</strong>${dl.planned ? ` <span style="font-size:0.72rem;color:${diff >= 0 ? 'var(--status-green)' : 'var(--status-red)'};">(${diff >= 0 ? '+' : ''}${diff})</span>` : ''}</td>
                    <td class="mono" style="font-size:0.8rem;">${escapeHtml(mgText)}</td>
                    <td class="mono">${dl.ratioStr !== '—' ? `<span class="pill pill-blue">${escapeHtml(dl.ratioStr)}</span>` : '—'}</td>
                    <td style="font-size:0.8rem;">${escapeHtml(dl.vendors.join('、') || '—')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
  };
}

export function renderDiary(container, state) {
  const tplMeta = getTemplateMeta(state.settings.activeTemplate);
  const trades = tplMeta.trades || [];
  const machineryList = tplMeta.machinery || [];

  const sorted = [...state.diaries].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!draft || !sorted.some((x) => x.id === draft.id)) {
    const initial = sorted[0] || makeEmptyDiary(todayIso(), state.settings.userName);
    draft = JSON.parse(JSON.stringify(initial));
    selectedId = draft.id;
  }

  let bodyHtml = '';
  if (ui.tab === 'cumulative') {
    const cumData = renderCumulativeStatsHtml(state);
    bodyHtml = cumData.html;

    container.innerHTML = `
      <div class="tabs-bar">
        <button type="button" class="tab-btn ${ui.tab === 'daily' ? 'active' : ''}" data-dl-tab="daily">📝 每日施工日報與分廠商出工</button>
        <button type="button" class="tab-btn ${ui.tab === 'cumulative' ? 'active' : ''}" data-dl-tab="cumulative">📊 廠商累計・管理職比值總表 (${sorted.length}天)</button>
      </div>
      ${bodyHtml}
    `;

    container.querySelectorAll('[data-dl-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.dlTab; renderDiary(container, getState()); }));
    container.querySelectorAll('[data-cum-range]').forEach((b) => b.addEventListener('click', () => { ui.cumRange = b.dataset.cumRange; renderDiary(container, getState()); }));
    document.getElementById('cum-owner-flt')?.addEventListener('change', (e) => { ui.cumOwnerFilter = e.target.value; renderDiary(container, getState()); });
    document.getElementById('btn-cum-xlsx')?.addEventListener('click', () => {
      exportWorkbook([
        { name: '每日出工與管理比值', rows: [['日期', '上午天候', '下午天候', '氣溫', '工班預計', '工班實出', '管理職工程', '管理職品管', '管理職工安', '管理職合計', '工班÷管理職比值', '各廠商分佈'], ...cumData.dailyList.map((dl) => [dl.date, dl.weatherAM, dl.weatherPM, dl.weatherTemp, dl.planned, dl.actual, dl.mgmt?.eng ?? '', dl.mgmt?.qa ?? '', dl.mgmt?.hse ?? '', dl.mgmt?.total ?? '', dl.ratioStr, dl.vendors.join('、')])] },
        { name: '廠商累計統計', rows: [['廠商', '系統', '主辦', '出工天數', '累計預計', '累計實際', '日均人數'], ...cumData.vendorRows.map((v) => [v.vendor, v.system, v.owner, v.dayCount, v.planned, v.actual, v.avg])] },
        { name: '每日廠商明細', rows: [['日期', '主辦', '廠商', '系統', '施作工項', '預計', '實際', '差異'], ...cumData.scoped.map((x) => [x.date, x.owner, x.vendor, x.system, x.workItem, x.planned, x.actual, x.diff])] }
      ], `YKE_台北富邦Y2225701_出工與管理比值統計_${todayIso()}.xlsx`);
    });
    return;
  }

  const vendorEntries = Array.isArray(draft.vendorEntries) ? draft.vendorEntries : [];
  const totalMen = getDiaryTotalMen(draft);
  const totalPlanned = vendorEntries.reduce((a, v) => a + Number(v.planned || 0), 0);
  const mgmtInfo = getDiaryMgmtBreakdown(draft);
  const ratioStr = formatRatioValue(totalMen, mgmtInfo.total);

  container.innerHTML = `
    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.tab === 'daily' ? 'active' : ''}" data-dl-tab="daily">📝 每日施工日報與分廠商出工</button>
      <button type="button" class="tab-btn ${ui.tab === 'cumulative' ? 'active' : ''}" data-dl-tab="cumulative">📊 廠商累計・管理職比值總表 (${sorted.length}天)</button>
    </div>

    <div class="split-2col">
      <div class="card sticky-panel no-print">
        <div class="card-header">
          <h3 class="card-title">📅 每日出工與日報 (${sorted.length})</h3>
          <button type="button" class="btn btn-sm btn-primary" id="btn-new-diary">＋ 今日</button>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:8px;max-height:72vh;overflow-y:auto;">
          <div class="field" style="margin-bottom:6px;">
            <label for="diary-jump-date">切換／建立指定日期紀錄</label>
            <input type="date" id="diary-jump-date" class="input mono" value="${escapeHtml(draft.date)}" />
          </div>
          ${sorted.map((item) => {
            const men = getDiaryTotalMen(item);
            const itemMgmt = getDiaryMgmtBreakdown(item);
            const itemRatio = formatRatioValue(men, itemMgmt.total);
            const active = item.id === selectedId;
            return `
              <button type="button" class="btn" data-diary-id="${escapeHtml(item.id)}"
                style="justify-content:space-between;width:100%;text-align:left;${active ? 'border-color:var(--brand-ark-dark);background:var(--brand-ark-soft);' : ''}">
                <span><strong class="mono">${escapeHtml(item.date)}</strong> · ${String(item.reporter || '').includes('正式') ? '📩 正式出工' : (String(item.reporter || '').includes('Gmail') ? '📧 比對匯入' : escapeHtml(item.workStatus))}</span>
                <span style="display:flex;align-items:center;gap:4px;">
                  ${itemRatio !== '—' ? `<span class="pill pill-blue mono" style="font-size:0.72rem;" title="工班÷管理職比值">比 ${escapeHtml(itemRatio)}</span>` : ''}
                  <span class="pill pill-dark">${men} 人</span>
                </span>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">📝 ${tplMeta.icon} 施工日報與出工明細 — <span class="mono">${escapeHtml(draft.date)}</span></h3>
            <div style="font-size:0.78rem;color:var(--text-muted);">
              來源：${escapeHtml(draft.reporter || '現場填報')} ｜ 優先同步正式「出工人數」信件＋自動抓取台北天氣
            </div>
          </div>
          <div class="chips-row no-print">
            <button type="button" class="btn btn-sm" id="btn-diary-sync">↻ 同步Gmail</button>
            <button type="button" class="btn btn-sm" id="btn-diary-print">🖨 列印</button>
            <button type="button" class="btn btn-sm btn-success" id="btn-diary-xlsx">📊 Excel</button>
            <button type="button" class="btn btn-sm btn-primary" id="btn-diary-email">📧 預設信箱寄出</button>
          </div>
        </div>

        <div class="card-body" style="display:flex;flex-direction:column;gap:16px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;background:#f8fafc;border:1px solid var(--border);border-radius:10px;padding:8px 12px;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:0.82rem;">
              <strong>🌤️ 台北工地天候</strong>
              ${draft.weatherTemp ? `<span class="pill pill-blue mono">🌡️ ${escapeHtml(draft.weatherTemp)}</span>` : '<span style="color:var(--text-muted);">點右側自動抓取該日台北即時氣象</span>'}
            </div>
            <button type="button" class="btn btn-sm btn-navy no-print" id="btn-fetch-weather">🌤️ 抓取當天天氣</button>
          </div>

          <div class="form-grid">
            <div class="field">
              <label>上午天候</label>
              <div class="chips-row">${WEATHERS.map((w) => `<button type="button" class="chip-btn ${draft.weatherAM === w ? 'active' : ''}" data-wam="${w}">${w}</button>`).join('')}</div>
            </div>
            <div class="field">
              <label>下午天候</label>
              <div class="chips-row">${WEATHERS.map((w) => `<button type="button" class="chip-btn ${draft.weatherPM === w ? 'active' : ''}" data-wpm="${w}">${w}</button>`).join('')}</div>
            </div>
            <div class="field">
              <label>工況狀態</label>
              <div class="chips-row">${WORK_STATES.map((ws) => `<button type="button" class="chip-btn ${draft.workStatus === ws ? 'active' : ''}" data-ws="${ws}">${ws}</button>`).join('')}</div>
            </div>
          </div>

          <div style="border:1px solid #bfdbfe;border-radius:10px;padding:12px;background:#eff6ff;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
              <strong style="color:var(--brand-navy);">👔 洋基管理職出工 ＆ 工班／管理職比值（工班 ÷ 管理職）</strong>
              <div class="chips-row">
                <span class="pill pill-dark mono">管理職合計：${mgmtInfo.total !== null ? `${mgmtInfo.total} 人` : '未填'}</span>
                <span class="pill pill-blue mono">工班實出：${totalMen} 人</span>
                <span class="pill ${ratioStr !== '—' ? 'pill-green' : 'pill-gray'} mono" style="font-weight:800;">
                  ⚖️ 工班／管理職比值：${ratioStr}${ratioStr !== '—' ? `（${totalMen}÷${mgmtInfo.total}）` : ''}
                </span>
              </div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px;">
              ${[
                { key: 'mgmtEng', label: '工程（工務）' },
                { key: 'mgmtQa', label: '品管' },
                { key: 'mgmtHse', label: '工安' }
              ].map((m) => `
                <div style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:8px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <span style="font-size:0.84rem;font-weight:700;color:var(--brand-navy);">${m.label}</span>
                  <div class="chips-row" style="align-items:center;gap:4px;">
                    <button type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;" data-mgmt-dec="${m.key}">−</button>
                    <span class="mono" style="min-width:26px;text-align:center;font-weight:800;">${mgmtInfo[m.key === 'mgmtEng' ? 'eng' : (m.key === 'mgmtQa' ? 'qa' : 'hse')] ?? '—'}</span>
                    <button type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;" data-mgmt-inc="${m.key}">＋</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <div style="border:1px solid var(--border);border-radius:10px;padding:12px;background:var(--bg-muted);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px;">
              <strong>🏭 本日各廠商實際出工與回報工項明細</strong>
              <div class="chips-row">
                ${totalPlanned ? `<span class="pill pill-gray mono">預計 ${totalPlanned} 人</span>` : ''}
                <span class="pill pill-blue mono">實際總出工：${totalMen} 人</span>
                ${totalPlanned ? `<span class="pill ${totalMen - totalPlanned >= 0 ? 'pill-green' : 'pill-red'} mono">差異 ${totalMen - totalPlanned >= 0 ? '+' : ''}${totalMen - totalPlanned}</span>` : ''}
                <button type="button" class="btn btn-sm no-print" id="btn-add-vendor-entry">＋ 新增廠商工項</button>
              </div>
            </div>

            ${vendorEntries.length ? `
              <div style="display:flex;flex-direction:column;gap:8px;">
                ${vendorEntries.map((ve, vIdx) => `
                  <div style="background:#fff;border:1px solid var(--border);border-radius:8px;padding:9px 11px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                    <div style="flex:1;min-width:210px;">
                      <div class="chips-row" style="margin-bottom:4px;">
                        <span class="pill pill-dark">${escapeHtml(ve.vendor)}</span>
                        <span class="pill pill-blue">${escapeHtml(ve.system)}</span>
                        ${ve.owner ? `<span style="font-size:0.75rem;color:var(--text-muted);">主辦：${escapeHtml(ve.owner)}</span>` : ''}
                      </div>
                      <input class="input" style="min-height:32px;font-size:0.83rem;padding:4px 8px;" data-ve-work="${vIdx}" value="${escapeHtml(ve.workItem || '')}" placeholder="輸入今日施作樓層與工項..." />
                    </div>
                    <div class="chips-row" style="align-items:center;">
                      ${ve.planned ? `<span class="mono" style="font-size:0.76rem;color:var(--text-muted);">預計 ${ve.planned}</span>` : ''}
                      <button type="button" class="btn btn-sm" style="min-height:30px;padding:0 9px;" data-ve-dec="${vIdx}">−</button>
                      <span class="mono" style="min-width:34px;text-align:center;font-weight:800;font-size:0.95rem;">${Number(ve.actual || 0)}</span>
                      <button type="button" class="btn btn-sm" style="min-height:30px;padding:0 9px;" data-ve-inc="${vIdx}">＋</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            ` : `<p style="font-size:0.84rem;color:var(--text-muted);margin:0;">尚未有分廠商出工明細，請點「＋ 新增廠商工項」。</p>`}

            <div style="margin-top:10px;">
              <button type="button" class="btn btn-sm btn-ghost no-print" id="btn-toggle-legacy-trades" style="font-size:0.76rem;">
                ${ui.showLegacyTrades ? '▼ 收合工種明細備用區' : '▶ 展開工種人力明細（自訂工種計數）'}
              </button>
              ${ui.showLegacyTrades ? `
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;margin-top:8px;">
                  ${trades.map((trade) => {
                    const cnt = Number(draft.workforce?.[trade] || 0);
                    return `
                      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;background:#fff;border:1px solid var(--border);border-radius:8px;padding:6px 10px;">
                        <span style="font-size:0.82rem;font-weight:600;">${escapeHtml(trade)}</span>
                        <div style="display:flex;align-items:center;gap:4px;">
                          <button type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;" data-trade-dec="${escapeHtml(trade)}">−</button>
                          <span class="mono" style="min-width:22px;text-align:center;font-weight:700;">${cnt}</span>
                          <button type="button" class="btn btn-sm" style="min-height:28px;padding:0 8px;" data-trade-inc="${escapeHtml(trade)}">＋</button>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              ` : ''}
            </div>
          </div>

          <div class="field">
            <label>🛠 今日進場機具與檢測儀器</label>
            <div class="chips-row">
              ${machineryList.map((m) => `<button type="button" class="chip-btn ${(draft.machinery || []).includes(m) ? 'active' : ''}" data-mach="${escapeHtml(m)}">${escapeHtml(m)}</button>`).join('')}
            </div>
          </div>

          <div class="field"><label for="d-workdone">一、今日施作項目（由 Gmail 出工工項自動整理，可補充）</label><textarea id="d-workdone" class="textarea" rows="5">${escapeHtml(draft.workDone || '')}</textarea></div>
          <div class="field"><label for="d-issues">二、界面異常與待協調事項</label><textarea id="d-issues" class="textarea" rows="3">${escapeHtml(draft.issues || '')}</textarea></div>
          <div class="field"><label for="d-tomorrow">三、明日預定進場與查驗／吊裝計畫</label><textarea id="d-tomorrow" class="textarea" rows="3">${escapeHtml(draft.tomorrowPlan || '')}</textarea></div>

          <div class="form-grid" style="grid-template-columns:1fr 1fr;">
            <div class="field"><label for="d-reporter">填寫／同步來源</label><input id="d-reporter" class="input" value="${escapeHtml(draft.reporter || '')}" /></div>
            <div class="field">
              <label>📷 現場施工照片</label>
              <label class="btn" style="cursor:pointer;">
                📷 新增現場照片 (${(draft.photos || []).length})
                <input type="file" id="d-photo-input" accept="image/*" multiple class="hidden" />
              </label>
            </div>
          </div>

          ${(draft.photos || []).length ? `
            <div class="photo-grid">
              ${draft.photos.map((src, idx) => `
                <div class="photo-thumb-card">
                  <img src="${escapeHtml(src)}" alt="日誌照片 ${idx + 1}" />
                  <div class="photo-thumb-caption" style="display:flex;justify-content:space-between;align-items:center;">
                    <span>照片 #${idx + 1}</span>
                    <button type="button" class="btn btn-sm btn-ghost no-print" style="min-height:24px;padding:0 6px;color:var(--status-red);" data-del-dphoto="${idx}">刪除</button>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}

          <div class="no-print" style="display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border);">
            <button type="button" class="btn btn-primary" id="btn-save-diary">💾 儲存今日出工並同步累計總表</button>
          </div>
        </div>
      </div>
    </div>
  `;

  function syncDraftInputs() {
    draft.workDone = document.getElementById('d-workdone')?.value || '';
    draft.issues = document.getElementById('d-issues')?.value || '';
    draft.tomorrowPlan = document.getElementById('d-tomorrow')?.value || '';
    draft.reporter = document.getElementById('d-reporter')?.value || '現場人員';
    container.querySelectorAll('[data-ve-work]').forEach((inp) => {
      const idx = Number(inp.dataset.veWork);
      if (draft.vendorEntries?.[idx]) draft.vendorEntries[idx].workItem = inp.value;
    });
    syncVendorMapToWorkforce(draft);
  }

  container.querySelectorAll('[data-dl-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.dlTab; renderDiary(container, getState()); }));
  document.getElementById('btn-toggle-legacy-trades')?.addEventListener('click', () => { syncDraftInputs(); ui.showLegacyTrades = !ui.showLegacyTrades; renderDiary(container, getState()); });

  const applyLiveWeather = async (targetDate, { quiet = false } = {}) => {
    if (!quiet) toast(`正在抓取 ${targetDate} 台北即時氣象...`, 'info', 1800);
    const w = await fetchTaipeiWeather(targetDate);
    if (w.ok) {
      if (draft && draft.date === targetDate) {
        syncDraftInputs();
        draft.weatherAM = w.weatherAM;
        draft.weatherPM = w.weatherPM;
        draft.weatherTemp = w.weatherTemp;
        renderDiary(container, getState());
      }
      if (!quiet) toast(`已帶入 ${targetDate} 台北天候：上午${w.weatherAM}／下午${w.weatherPM}${w.weatherTemp ? `（${w.weatherTemp}）` : ''}`, 'success', 3200);
    } else if (!quiet) {
      toast(`抓取天氣失敗：${w.error || '請稍後再試'}`, 'warn', 3200);
    }
  };

  document.getElementById('btn-fetch-weather')?.addEventListener('click', () => applyLiveWeather(draft.date));

  document.getElementById('btn-diary-sync')?.addEventListener('click', async () => {
    toast('正在從 Gmail（正式出工人數＆比對）與試算表同步...', 'info', 2400);
    await postToGas({ action: 'syncLaborFromGmail' }, { queueOnFailure: false }).catch(() => null);
    const res = await syncFromCloud({ nocache: true });
    if (res.ok) {
      draft = null;
      renderDiary(container, getState());
      const latestD = [...(getState().diaries || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
      const latestMen = latestD ? getDiaryTotalMen(latestD) : 0;
      const latestMgmt = latestD ? getDiaryMgmtBreakdown(latestD) : { total: null };
      const latestRatio = formatRatioValue(latestMen, latestMgmt.total);
      toast(`已同步最新出工！${latestD?.date || ''} 工班 ${latestMen} 人${latestRatio !== '—' ? ` · 比值 ${latestRatio}` : ''}`, 'success', 3600);
    } else {
      const latestD = [...(getState().diaries || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
      const dLabel = latestD?.date ? latestD.date.slice(5).replace('-', '/') : '12/15';
      const dMen = latestD ? getDiaryTotalMen(latestD) : 50;
      toast(`已使用內建 ${dLabel} 實出 ${dMen} 人（${(getState().diaries || []).length} 日完整出工）最新快照`, 'info');
    }
  });

  document.getElementById('btn-new-diary')?.addEventListener('click', () => {
    const today = todayIso();
    const existing = getState().diaries.find((d) => d.date === today);
    draft = existing ? JSON.parse(JSON.stringify(existing)) : makeEmptyDiary(today, state.settings.userName);
    selectedId = draft.id;
    renderDiary(container, getState());
    if (!draft.weatherTemp) applyLiveWeather(today, { quiet: true });
  });
  document.getElementById('diary-jump-date')?.addEventListener('change', (e) => {
    const dt = e.target.value;
    if (!dt) return;
    const existing = getState().diaries.find((d) => d.date === dt);
    draft = existing ? JSON.parse(JSON.stringify(existing)) : makeEmptyDiary(dt, state.settings.userName);
    selectedId = draft.id;
    renderDiary(container, getState());
    if (!draft.weatherTemp) applyLiveWeather(dt, { quiet: true });
  });
  container.querySelectorAll('[data-diary-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = getState().diaries.find((d) => d.id === btn.dataset.diaryId);
      if (found) { draft = JSON.parse(JSON.stringify(found)); selectedId = draft.id; renderDiary(container, getState()); }
    });
  });

  container.querySelectorAll('[data-mgmt-inc]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const k = b.dataset.mgmtInc;
    const cur = getDiaryMgmtBreakdown(draft);
    draft.mgmtEng = cur.eng ?? 0;
    draft.mgmtQa = cur.qa ?? 0;
    draft.mgmtHse = cur.hse ?? 0;
    draft[k] = Number(draft[k] || 0) + 1;
    draft.mgmtTotal = (draft.mgmtEng || 0) + (draft.mgmtQa || 0) + (draft.mgmtHse || 0);
    renderDiary(container, getState());
  }));
  container.querySelectorAll('[data-mgmt-dec]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const k = b.dataset.mgmtDec;
    const cur = getDiaryMgmtBreakdown(draft);
    draft.mgmtEng = cur.eng ?? 0;
    draft.mgmtQa = cur.qa ?? 0;
    draft.mgmtHse = cur.hse ?? 0;
    draft[k] = Math.max(0, Number(draft[k] || 0) - 1);
    draft.mgmtTotal = (draft.mgmtEng || 0) + (draft.mgmtQa || 0) + (draft.mgmtHse || 0);
    renderDiary(container, getState());
  }));

  container.querySelectorAll('[data-wam]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); draft.weatherAM = b.dataset.wam; renderDiary(container, getState()); }));
  container.querySelectorAll('[data-wpm]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); draft.weatherPM = b.dataset.wpm; renderDiary(container, getState()); }));
  container.querySelectorAll('[data-ws]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); draft.workStatus = b.dataset.ws; renderDiary(container, getState()); }));
  container.querySelectorAll('[data-ve-inc]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const i = Number(b.dataset.veInc);
    draft.vendorEntries[i].actual = Number(draft.vendorEntries[i].actual || 0) + 1;
    renderDiary(container, getState());
  }));
  container.querySelectorAll('[data-ve-dec]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const i = Number(b.dataset.veDec);
    draft.vendorEntries[i].actual = Math.max(0, Number(draft.vendorEntries[i].actual || 0) - 1);
    renderDiary(container, getState());
  }));
  document.getElementById('btn-add-vendor-entry')?.addEventListener('click', () => {
    syncDraftInputs();
    draft.vendorEntries = draft.vendorEntries || [];
    draft.vendorEntries.push({ owner: state.settings.userName || '張之謙', vendor: '台信', system: '風管', workItem: '補充施工工項', planned: 0, actual: 1 });
    renderDiary(container, getState());
  });

  container.querySelectorAll('[data-trade-inc]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); const k = b.dataset.tradeInc; draft.workforce[k] = Number(draft.workforce[k] || 0) + 1; renderDiary(container, getState()); }));
  container.querySelectorAll('[data-trade-dec]').forEach((b) => b.addEventListener('click', () => { syncDraftInputs(); const k = b.dataset.tradeDec; draft.workforce[k] = Math.max(0, Number(draft.workforce[k] || 0) - 1); renderDiary(container, getState()); }));
  container.querySelectorAll('[data-mach]').forEach((b) => b.addEventListener('click', () => {
    syncDraftInputs();
    const m = b.dataset.mach;
    const set = new Set(draft.machinery || []);
    if (set.has(m)) set.delete(m); else set.add(m);
    draft.machinery = Array.from(set);
    renderDiary(container, getState());
  }));

  document.getElementById('d-photo-input')?.addEventListener('change', async (e) => {
    syncDraftInputs();
    for (const f of Array.from(e.target.files || []).slice(0, 6)) {
      try { draft.photos = [...(draft.photos || []), await compressImageFile(f, 1200, 0.75)]; } catch (err) {}
    }
    renderDiary(container, getState());
  });
  container.querySelectorAll('[data-del-dphoto]').forEach((b) => {
    b.addEventListener('click', () => { syncDraftInputs(); draft.photos = (draft.photos || []).filter((_, i) => i !== Number(b.dataset.delDphoto)); renderDiary(container, getState()); });
  });

  document.getElementById('btn-diary-print')?.addEventListener('click', () => window.print());
  document.getElementById('btn-diary-xlsx')?.addEventListener('click', () => {
    syncDraftInputs();
    const rows = [
      ['日期', '上午天候', '下午天候', '氣溫', '工況', '工班實出', '管理職工程', '管理職品管', '管理職工安', '管理職合計', '工班÷管理職比值', '廠商明細', '今日施作', '異常待辦', '明日計畫', '填寫人'],
      ...getState().diaries.map((d) => {
        const wMen = getDiaryTotalMen(d);
        const mg = getDiaryMgmtBreakdown(d);
        return [
          d.date, d.weatherAM, d.weatherPM, d.weatherTemp || '', d.workStatus, wMen,
          mg.eng ?? '', mg.qa ?? '', mg.hse ?? '', mg.total ?? '', formatRatioValue(wMen, mg.total),
          (d.vendorEntries || []).filter((v) => v.actual > 0).map((v) => `${v.vendor}(${v.system}):${v.actual}`).join('、') || Object.entries(d.workforce || {}).filter(([, n]) => n > 0).map(([k, n]) => `${k}:${n}`).join('、'),
          d.workDone, d.issues, d.tomorrowPlan, d.reporter
        ];
      })
    ];
    exportWorkbook([{ name: '每日施工日誌', rows }], `YKE_台北富邦Y2225701_每日施工日誌_${draft.date}.xlsx`);
  });
  document.getElementById('btn-diary-email')?.addEventListener('click', () => {
    syncDraftInputs();
    openEmailDispatchModal({
      reportType: '每日施工日報',
      subject: `【YKE 台北富邦】施工日報 (${draft.date})｜實出 ${getDiaryTotalMen(draft)} 人`,
      htmlBody: buildDiaryEmailHtml(draft),
      plainTextBody: buildDiaryPlainText(draft)
    });
  });

  document.getElementById('btn-save-diary')?.addEventListener('click', async () => {
    syncDraftInputs();
    draft.updatedAt = nowTimestamp();
    const wTotal = getDiaryTotalMen(draft);
    const mg = getDiaryMgmtBreakdown(draft);
    const ratioNum = (mg.total && mg.total > 0) ? Number((wTotal / mg.total).toFixed(2)) : null;
    draft.workerTotal = wTotal;
    draft.mgmtTotal = mg.total;
    draft.workerMgmtRatio = ratioNum;
    const toSave = JSON.parse(JSON.stringify(draft));
    saveState((prev) => {
      const idx = prev.diaries.findIndex((d) => d.id === toSave.id);
      const nextDiaries = [...prev.diaries];
      if (idx >= 0) nextDiaries[idx] = toSave;
      else nextDiaries.unshift(toSave);

      const keptLogs = (prev.vendorLaborLogs || []).filter((l) => l.date !== toSave.date);
      const addedLogs = (toSave.vendorEntries || []).map((v, i) => ({
        id: `LAB-${toSave.date}-${String(i + 1).padStart(2, '0')}`,
        date: toSave.date,
        owner: v.owner || toSave.reporter || '',
        vendor: v.vendor,
        system: v.system,
        workItem: v.workItem,
        planned: Number(v.planned || 0),
        actual: Number(v.actual || 0),
        diff: Number(v.actual || 0) - Number(v.planned || 0),
        source: '現場日報儲存'
      }));
      return { ...prev, diaries: nextDiaries, vendorLaborLogs: [...addedLogs, ...keptLogs] };
    }, 'diary-save');

    const res = await postToGas({
      action: 'saveRecord',
      sheetName: '每日紀錄',
      record: {
        id: toSave.id, date: toSave.date, weatherAM: toSave.weatherAM, weatherPM: toSave.weatherPM,
        weatherTemp: toSave.weatherTemp || '',
        workStatus: toSave.workStatus, workforceJson: JSON.stringify(toSave.workforce || {}),
        machineryJson: JSON.stringify(toSave.machinery || []), workDone: toSave.workDone,
        issues: toSave.issues, tomorrowPlan: toSave.tomorrowPlan, reporter: toSave.reporter,
        photosJson: JSON.stringify((toSave.photos || []).slice(0, 3)),
        mgmtEng: mg.eng === null ? '' : String(mg.eng),
        mgmtQa: mg.qa === null ? '' : String(mg.qa),
        mgmtHse: mg.hse === null ? '' : String(mg.hse),
        mgmtTotal: mg.total === null ? '' : String(mg.total),
        workerTotal: String(wTotal),
        workerMgmtRatio: ratioNum === null ? '' : String(ratioNum)
      }
    });
    toast(res.localOnly ? '已儲存今日出工、管理職與比值（本機）' : (res.queued ? '已離線暫存日誌，連網自動同步' : '已儲存並同步至 Google 試算表！'), res.queued ? 'warn' : 'success');
  });
}
