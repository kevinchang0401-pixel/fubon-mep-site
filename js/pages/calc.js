import { SPEC_REFERENCE } from '../seed-data.js';
import { escapeHtml } from '../utils.js';

const ui = {
  tab: 'cable', // pressure | cable | duct | chilled | specs
  cableKw: 30,
  cableVolt: 380,
  cablePhase: '3',
  cablePf: 0.85,
  cableLen: 45,
  ductCmh: 4500,
  ductW: 600,
  ductH: 350,
  chillRt: 80,
  chillDt: 5,
  specSearch: ''
};

// XLPE 600V 銅導體導線管內標準容許安培參考值 (約略 3 條載流導線)
const WIRE_TABLE = [
  { mm2: 2.0, amp: 19, emt: 'E19 (3/4")', r: 9.24 },
  { mm2: 3.5, amp: 25, emt: 'E19 (3/4")', r: 5.20 },
  { mm2: 5.5, amp: 34, emt: 'E19 (3/4")', r: 3.33 },
  { mm2: 8.0, amp: 44, emt: 'E25 (1")',   r: 2.31 },
  { mm2: 14,  amp: 61, emt: 'E25 (1")',   r: 1.32 },
  { mm2: 22,  amp: 80, emt: 'E31 (1-1/4")', r: 0.84 },
  { mm2: 38,  amp: 112, emt: 'E39 (1-1/2")', r: 0.49 },
  { mm2: 60,  amp: 148, emt: 'E51 (2")',   r: 0.31 },
  { mm2: 100, amp: 205, emt: 'E63 (2-1/2")', r: 0.186 },
  { mm2: 150, amp: 265, emt: 'E75 (3")',   r: 0.124 },
  { mm2: 200, amp: 315, emt: 'E75 (3")',   r: 0.094 },
  { mm2: 250, amp: 365, emt: 'E92 (3-1/2")', r: 0.075 }
];

const PIPE_SIZES = [
  { label: '25A (1")',   idMm: 27.2 },
  { label: '32A (1-1/4")', idMm: 35.5 },
  { label: '40A (1-1/2")', idMm: 41.2 },
  { label: '50A (2")',   idMm: 52.9 },
  { label: '65A (2-1/2")', idMm: 67.9 },
  { label: '80A (3")',   idMm: 80.7 },
  { label: '100A (4")',  idMm: 105.3 },
  { label: '125A (5")',  idMm: 130.0 },
  { label: '150A (6")',  idMm: 155.2 },
  { label: '200A (8")',  idMm: 204.7 },
  { label: '250A (10")', idMm: 254.4 },
  { label: '300A (12")', idMm: 304.7 }
];

function buildCableResultHtml() {
  const kw = Math.max(0.1, Number(ui.cableKw) || 0);
  const v = Math.max(110, Number(ui.cableVolt) || 380);
  const pf = Math.min(1, Math.max(0.5, Number(ui.cablePf) || 0.85));
  const len = Math.max(1, Number(ui.cableLen) || 1);
  const is3Ph = ui.cablePhase === '3';
  const current = is3Ph ? (kw * 1000) / (Math.sqrt(3) * v * pf) : (kw * 1000) / (v * pf);
  const designAmp = current * 1.25;
  const recWire = WIRE_TABLE.find((w) => w.amp >= designAmp) || WIRE_TABLE[WIRE_TABLE.length - 1];
  const vdFactor = is3Ph ? Math.sqrt(3) : 2;
  const deltaV = (vdFactor * len * current * (recWire.r / 1000));
  const vdPct = (deltaV / v) * 100;
  const vdOk = vdPct <= 3.0;

  return `
    <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));margin-bottom:0;">
      <div class="kpi-card" style="border-left:4px solid var(--sys-el);">
        <span class="kpi-label">計算負載電流 I</span>
        <span class="kpi-value mono">${current.toFixed(1)} A</span>
        <span class="kpi-foot">1.25倍安全電流：${designAmp.toFixed(1)} A</span>
      </div>
      <div class="kpi-card" style="border-left:4px solid var(--brand-blue);">
        <span class="kpi-label">建議 XLPE 線徑</span>
        <span class="kpi-value mono">${recWire.mm2} mm²</span>
        <span class="kpi-foot">容許安培 ${recWire.amp} A · 管徑 ${recWire.emt}</span>
      </div>
      <div class="kpi-card" style="border-left:4px solid ${vdOk ? 'var(--status-green)' : 'var(--status-red)'};">
        <span class="kpi-label">壓降百分比 ΔV%</span>
        <span class="kpi-value mono" style="color:${vdOk ? 'var(--status-green)' : 'var(--status-red)'};">${vdPct.toFixed(2)}%</span>
        <span class="kpi-foot">${vdOk ? '✓ 符合幹線/分路 ≤ 3% 規範' : '⚠ 建議加大一級線徑降壓降'}</span>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3 class="card-title">📊 各級線徑壓降比較表 (長度 ${len} m)</h3></div>
      <div class="table-scroll-wrap" style="border:none;">
        <table class="data-table">
          <thead><tr><th>線徑 (mm²)</th><th>容許電流</th><th>建議 EMT 管徑</th><th>預估壓降 ΔV%</th><th>適用性</th></tr></thead>
          <tbody>
            ${WIRE_TABLE.filter((w) => w.amp >= current * 0.85).slice(0, 7).map((w) => {
              const dv = ((vdFactor * len * current * (w.r / 1000)) / v) * 100;
              const ok = w.amp >= designAmp && dv <= 3.0;
              return `
                <tr style="${w.mm2 === recWire.mm2 ? 'background:#fef3c7;' : ''}">
                  <td class="mono"><strong>${w.mm2} mm²</strong></td>
                  <td class="mono">${w.amp} A</td>
                  <td class="mono">${w.emt}</td>
                  <td class="mono">${dv.toFixed(2)}%</td>
                  <td><span class="pill ${ok ? 'pill-green' : 'pill-amber'}">${ok ? '✓ 推薦選用' : '僅供參考'}</span></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function buildDuctResultHtml() {
  const cmh = Math.max(50, Number(ui.ductCmh) || 0);
  const w = Math.max(100, Number(ui.ductW) || 100);
  const h = Math.max(100, Number(ui.ductH) || 100);
  const areaM2 = (w / 1000) * (h / 1000);
  const flowM3s = cmh / 3600;
  const vel = flowM3s / areaM2;
  const deq = (1.3 * Math.pow((w / 1000) * (h / 1000), 0.625)) / Math.pow((w / 1000) + (h / 1000), 0.25);
  const paPerM = (0.02 * (1.2 / 2) * vel * vel) / Math.max(deq, 0.05);
  const noiseBadge = vel <= 6 ? ['pill-green', '安靜（支管/辦公區建議 ≤ 6 m/s）'] : vel <= 10 ? ['pill-amber', '標準主管風速（6~10 m/s）'] : ['pill-red', '偏高（可能產生風切噪音，建議擴管）'];

  return `
    <div class="card">
      <div class="card-header">
        <h3 class="card-title">計算結果與規範比對</h3>
        <span class="pill ${noiseBadge[0]}">${noiseBadge[1]}</span>
      </div>
      <div class="card-body">
        <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr));">
          <div class="kpi-card"><span class="kpi-label">管內平均風速</span><span class="kpi-value mono">${vel.toFixed(2)} m/s</span></div>
          <div class="kpi-card"><span class="kpi-label">等效圓管徑 Deq</span><span class="kpi-value mono">${Math.round(deq * 1000)} mm</span></div>
          <div class="kpi-card"><span class="kpi-label">估算單位壓損</span><span class="kpi-value mono">${paPerM.toFixed(2)} Pa/m</span></div>
          <div class="kpi-card"><span class="kpi-label">寬高比 (Aspect)</span><span class="kpi-value mono">${(Math.max(w, h) / Math.min(w, h)).toFixed(2)} : 1</span></div>
        </div>
        <p style="font-size:0.84rem;color:var(--text-secondary);margin:0;">
          💡 實務提示：依第15810A章及 ASHRAE 建議，矩形風管寬高比宜控制於 <strong>≤ 4 : 1</strong>，單位壓損建議維持 <strong>0.8 ~ 1.2 Pa/m</strong> 以下以降低空調機房與天花內噪音。
        </p>
      </div>
    </div>
  `;
}

function buildChilledResultHtml() {
  const rt = Math.max(1, Number(ui.chillRt) || 1);
  const dt = Math.max(2, Number(ui.chillDt) || 5);
  const lpm = (rt * 3.517 * 60) / (4.186 * dt);
  const gpm = lpm / 3.785;
  const flowM3s = lpm / 60000;

  return {
    lpm,
    gpm,
    tableHtml: `
      <div class="card">
        <div class="card-header"><h3 class="card-title">📐 各標準管徑流速對照表 (建議流速 1.0 ~ 2.4 m/s)</h3></div>
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead><tr><th>標稱管徑</th><th>管內徑 (mm)</th><th>管內流速 (m/s)</th><th>建議評估</th></tr></thead>
            <tbody>
              ${PIPE_SIZES.map((p) => {
                const area = Math.PI * Math.pow(p.idMm / 2000, 2);
                const vel = flowM3s / area;
                const optimal = vel >= 0.9 && vel <= 2.4;
                const badge = vel > 2.8 ? ['pill-red', '流速過高（易生噪音沖蝕）'] : optimal ? ['pill-green', '✓ 最佳經濟管徑'] : ['pill-gray', '流速偏低（管徑較大）'];
                return `
                  <tr style="${optimal ? 'background:#f0fdf4;' : ''}">
                    <td class="mono"><strong>${p.label}</strong></td>
                    <td class="mono">${p.idMm}</td>
                    <td class="mono"><strong>${vel.toFixed(2)} m/s</strong></td>
                    <td><span class="pill ${badge[0]}">${badge[1]}</span></td>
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

function buildSpecsBodyHtml() {
  const q = ui.specSearch.toLowerCase();
  const chapters = SPEC_REFERENCE.chapters.filter((c) => !q || `${c.chap} ${c.title} ${c.sys} ${c.keyPoint}`.toLowerCase().includes(q));
  const tests = SPEC_REFERENCE.fireTests22.filter((t) => !q || `${t.id} ${t.sys} ${t.item} ${t.criteria}`.toLowerCase().includes(q));

  return `
    <div class="card">
      <div class="card-header"><h3 class="card-title">📘 合約施工規範重點章節速查 (${chapters.length})</h3></div>
      <div class="table-scroll-wrap" style="border:none;">
        <table class="data-table">
          <thead><tr><th>章節</th><th>系統</th><th>設備／規範名稱</th><th>施工查驗重點</th></tr></thead>
          <tbody>
            ${chapters.map((c) => `
              <tr>
                <td class="mono"><strong>${escapeHtml(c.chap)}</strong></td>
                <td><span class="pill pill-blue">${escapeHtml(c.sys)}</span></td>
                <td><strong>${escapeHtml(c.title)}</strong></td>
                <td>${escapeHtml(c.keyPoint)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <div class="card-header"><h3 class="card-title">🚒 消防竣工查驗現場核心測試標準 (${tests.length})</h3></div>
      <div class="table-scroll-wrap" style="border:none;">
        <table class="data-table">
          <thead><tr><th>編號</th><th>系統</th><th>現場測試項目</th><th>定量合格標準</th></tr></thead>
          <tbody>
            ${tests.map((t) => `
              <tr>
                <td class="mono"><strong>${escapeHtml(t.id)}</strong></td>
                <td><span class="pill pill-red">${escapeHtml(t.sys)}</span></td>
                <td><strong>${escapeHtml(t.item)}</strong></td>
                <td class="mono">${escapeHtml(t.criteria)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function renderCalc(container) {
  let contentHtml = '';

  if (ui.tab === 'cable') {
    contentHtml = `
      <div class="split-2col">
        <div class="card sticky-panel">
          <div class="card-header"><h3 class="card-title">⚡ 電力負載參數輸入</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
            <div class="field">
              <label for="calc-phase">供電相別</label>
              <select id="calc-phase" class="select">
                <option value="3" ${ui.cablePhase === '3' ? 'selected' : ''}>三相 (3Φ 380V / 220V / 480V)</option>
                <option value="1" ${ui.cablePhase === '1' ? 'selected' : ''}>單相 (1Φ 220V / 110V)</option>
              </select>
            </div>
            <div class="field"><label for="calc-volt">額定電壓 (V)</label><input id="calc-volt" type="number" class="input mono" value="${escapeHtml(ui.cableVolt)}" /></div>
            <div class="field"><label for="calc-kw">負載功率 (kW)</label><input id="calc-kw" type="number" step="0.5" class="input mono" value="${escapeHtml(ui.cableKw)}" /></div>
            <div class="field"><label for="calc-pf">功率因數 (PF)</label><input id="calc-pf" type="number" step="0.01" min="0.5" max="1" class="input mono" value="${escapeHtml(ui.cablePf)}" /></div>
            <div class="field"><label for="calc-len">迴路單程長度 (m)</label><input id="calc-len" type="number" class="input mono" value="${escapeHtml(ui.cableLen)}" /></div>
          </div>
        </div>
        <div id="calc-result-pane" style="display:flex;flex-direction:column;gap:12px;">
          ${buildCableResultHtml()}
        </div>
      </div>
    `;
  } else if (ui.tab === 'duct') {
    contentHtml = `
      <div class="split-2col">
        <div class="card sticky-panel">
          <div class="card-header"><h3 class="card-title">🌀 空調風管尺寸與風量</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
            <div class="field"><label for="d-cmh">設計風量 (CMH, m³/h)</label><input id="d-cmh" type="number" step="100" class="input mono" value="${escapeHtml(ui.ductCmh)}" /></div>
            <div class="field"><label for="d-w">矩形風管寬度 W (mm)</label><input id="d-w" type="number" step="50" class="input mono" value="${escapeHtml(ui.ductW)}" /></div>
            <div class="field"><label for="d-h">矩形風管高度 H (mm)</label><input id="d-h" type="number" step="50" class="input mono" value="${escapeHtml(ui.ductH)}" /></div>
          </div>
        </div>
        <div id="calc-result-pane">${buildDuctResultHtml()}</div>
      </div>
    `;
  } else if (ui.tab === 'chilled') {
    const ch = buildChilledResultHtml();
    contentHtml = `
      <div class="split-2col">
        <div class="card sticky-panel">
          <div class="card-header"><h3 class="card-title">❄️ 冰水負荷參數</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:10px;">
            <div class="field"><label for="c-rt">冷凍噸容量 (USRT)</label><input id="c-rt" type="number" step="5" class="input mono" value="${escapeHtml(ui.chillRt)}" /></div>
            <div class="field"><label for="c-dt">進出水溫差 ΔT (°C，標準 5°C)</label><input id="c-dt" type="number" step="0.5" class="input mono" value="${escapeHtml(ui.chillDt)}" /></div>
            <div class="kpi-card" style="background:var(--bg-muted);margin-top:6px;">
              <span class="kpi-label">需求冰水流量</span>
              <span id="c-flow-lpm" class="kpi-value mono" style="font-size:1.3rem;">${ch.lpm.toFixed(1)} LPM</span>
              <span id="c-flow-gpm" class="kpi-foot">${ch.gpm.toFixed(1)} GPM</span>
            </div>
          </div>
        </div>
        <div id="calc-result-pane">${ch.tableHtml}</div>
      </div>
    `;
  } else if (ui.tab === 'pressure') {
    contentHtml = `
      <div class="card">
        <div class="card-header"><h3 class="card-title">💧 台北富邦 Y2225701 各系統管路試壓與保溫規範基準</h3></div>
        <div class="table-scroll-wrap" style="border:none;">
          <table class="data-table">
            <thead><tr><th>工程系統別</th><th>核定管材類型</th><th>試壓試驗壓力</th><th>持壓時間標準</th><th>保溫規範要求</th></tr></thead>
            <tbody>
              ${SPEC_REFERENCE.pressureSpecs.map((p) => `
                <tr>
                  <td><strong>${escapeHtml(p.sys)}</strong></td>
                  <td>${escapeHtml(p.pipe)}</td>
                  <td class="mono"><strong>${escapeHtml(p.testP)}</strong></td>
                  <td>${escapeHtml(p.hold)}</td>
                  <td>${escapeHtml(p.insulation)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else {
    contentHtml = `
      <div class="filter-toolbar">
        <input id="spec-search-inp" class="input" placeholder="搜尋規範章節（如 15080 保溫、15820 排煙閘門、泵浦性能）..." value="${escapeHtml(ui.specSearch)}" />
      </div>
      <div id="spec-result-pane" style="display:flex;flex-direction:column;gap:14px;">
        ${buildSpecsBodyHtml()}
      </div>
    `;
  }

  container.innerHTML = `
    <div class="tabs-bar">
      <button type="button" class="tab-btn ${ui.tab === 'cable' ? 'active' : ''}" data-calc-tab="cable">⚡ 電力線徑與壓降</button>
      <button type="button" class="tab-btn ${ui.tab === 'duct' ? 'active' : ''}" data-calc-tab="duct">🌀 風管風速壓損</button>
      <button type="button" class="tab-btn ${ui.tab === 'chilled' ? 'active' : ''}" data-calc-tab="chilled">❄️ 冰水管徑選用</button>
      <button type="button" class="tab-btn ${ui.tab === 'pressure' ? 'active' : ''}" data-calc-tab="pressure">💧 試壓保溫基準</button>
      <button type="button" class="tab-btn ${ui.tab === 'specs' ? 'active' : ''}" data-calc-tab="specs">📘 合約規範＆消防測試</button>
    </div>
    ${contentHtml}
  `;

  container.querySelectorAll('[data-calc-tab]').forEach((b) => {
    b.addEventListener('click', () => { ui.tab = b.dataset.calcTab; renderCalc(container); });
  });

  if (ui.tab === 'cable') {
    const updateCable = () => {
      const pane = document.getElementById('calc-result-pane');
      if (pane) pane.innerHTML = buildCableResultHtml();
    };
    document.getElementById('calc-phase')?.addEventListener('change', (e) => { ui.cablePhase = e.target.value; updateCable(); });
    document.getElementById('calc-volt')?.addEventListener('input', (e) => { ui.cableVolt = e.target.value; updateCable(); });
    document.getElementById('calc-kw')?.addEventListener('input', (e) => { ui.cableKw = e.target.value; updateCable(); });
    document.getElementById('calc-pf')?.addEventListener('input', (e) => { ui.cablePf = e.target.value; updateCable(); });
    document.getElementById('calc-len')?.addEventListener('input', (e) => { ui.cableLen = e.target.value; updateCable(); });
  } else if (ui.tab === 'duct') {
    const updateDuct = () => {
      const pane = document.getElementById('calc-result-pane');
      if (pane) pane.innerHTML = buildDuctResultHtml();
    };
    document.getElementById('d-cmh')?.addEventListener('input', (e) => { ui.ductCmh = e.target.value; updateDuct(); });
    document.getElementById('d-w')?.addEventListener('input', (e) => { ui.ductW = e.target.value; updateDuct(); });
    document.getElementById('d-h')?.addEventListener('input', (e) => { ui.ductH = e.target.value; updateDuct(); });
  } else if (ui.tab === 'chilled') {
    const updateChilled = () => {
      const ch = buildChilledResultHtml();
      const lpmEl = document.getElementById('c-flow-lpm');
      const gpmEl = document.getElementById('c-flow-gpm');
      const pane = document.getElementById('calc-result-pane');
      if (lpmEl) lpmEl.textContent = `${ch.lpm.toFixed(1)} LPM`;
      if (gpmEl) gpmEl.textContent = `${ch.gpm.toFixed(1)} GPM`;
      if (pane) pane.innerHTML = ch.tableHtml;
    };
    document.getElementById('c-rt')?.addEventListener('input', (e) => { ui.chillRt = e.target.value; updateChilled(); });
    document.getElementById('c-dt')?.addEventListener('input', (e) => { ui.chillDt = e.target.value; updateChilled(); });
  } else if (ui.tab === 'specs') {
    document.getElementById('spec-search-inp')?.addEventListener('input', (e) => {
      ui.specSearch = e.target.value;
      const pane = document.getElementById('spec-result-pane');
      if (pane) pane.innerHTML = buildSpecsBodyHtml();
    });
  }
}
