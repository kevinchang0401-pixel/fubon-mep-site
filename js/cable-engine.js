import { CABLE_LIST_SEED } from './cable-list-data.js';

export const CABLE_UNLOCK_PASSWORD = '30921756';

export const CABLE_SYSTEMS = [
  '高壓', '電力', '動力', '空調', '緊急電源', '緊急照明', '消防', '燈具', '插座', '控制', '電動車'
];

export const CABLE_STAGES = ['配管', '拉線', '高阻測試', '結線', '送電'];

export const CABLE_STATUS_OPTIONS = [
  '未施工', '配管中', '拉線完成', '高阻測試', '結線完成', '已送電', '異常待處理'
];

export const CABLE_FLOOR_ORDER = [
  'R3F', 'R2F', 'R1F',
  '27F', '26F', '25F', '24F', '23F', '22F', '21F', '20F', '19F', '18F',
  '17F', '16F', '15F', '14F', '13F', '12F', '11F', '10F', '9F', '8F',
  '7F', '6F', '5F', '4F', '3F', '2F', '1F',
  'B1F', 'B2F', 'B3F', 'B4F', 'B5F'
];

export function normalizeCableFloor(fl) {
  const s = String(fl || '').trim().replace(/\(推估\)/g, '').toUpperCase();
  if (s === 'RF') return 'R1F';
  return s;
}

export function deriveCableStatus(p) {
  const arr = Array.isArray(p) ? p : [0, 0, 0, 0, 0];
  if (arr[4]) return '已送電';
  if (arr[3]) return '結線完成';
  if (arr[2]) return '高阻測試';
  if (arr[1]) return '拉線完成';
  if (arr[0]) return '配管中';
  return '未施工';
}

export function getMergedCableItems(cableProgress = {}) {
  const prog = (cableProgress && typeof cableProgress === 'object') ? cableProgress : {};
  return CABLE_LIST_SEED.map((item) => {
    const ov = prog[item.id];
    if (!ov) return item;
    const p = Array.isArray(ov.p) && ov.p.length === 5 ? ov.p : item.p;
    return {
      ...item,
      p,
      st: ov.st || deriveCableStatus(p),
      updatedAt: ov.updatedAt || '',
      updatedBy: ov.updatedBy || ''
    };
  });
}

export function computeCableFloorMatrix(items) {
  const byFloorSys = new Map();
  const byFloorTotal = new Map();
  const bySysTotal = new Map();
  let grandCircuits = 0;
  let grandChecks = 0;

  (items || []).forEach((it) => {
    const fl = normalizeCableFloor(it.dstFl || it.srcFl);
    const sys = it.sys || '電力';
    if (!fl) return;
    const p = Array.isArray(it.p) ? it.p : [0, 0, 0, 0, 0];
    const done = p.reduce((acc, v) => acc + (v ? 1 : 0), 0);

    const k = `${fl}|${sys}`;
    const fs = byFloorSys.get(k) || { circuits: 0, done: 0 };
    fs.circuits += 1;
    fs.done += done;
    byFloorSys.set(k, fs);

    const ft = byFloorTotal.get(fl) || { circuits: 0, done: 0 };
    ft.circuits += 1;
    ft.done += done;
    byFloorTotal.set(fl, ft);

    const st = bySysTotal.get(sys) || { circuits: 0, done: 0 };
    st.circuits += 1;
    st.done += done;
    bySysTotal.set(sys, st);

    grandCircuits += 1;
    grandChecks += done;
  });

  const extraFloors = Array.from(byFloorTotal.keys()).filter((f) => !CABLE_FLOOR_ORDER.includes(f));
  const floors = [...CABLE_FLOOR_ORDER, ...extraFloors].filter((f) => byFloorTotal.has(f));
  const activeSystems = CABLE_SYSTEMS.filter((s) => bySysTotal.has(s));

  const pctOf = (bucket) => {
    if (!bucket || !bucket.circuits) return null;
    return Number(((bucket.done / (bucket.circuits * 5)) * 100).toFixed(1));
  };

  const rows = floors.map((fl) => {
    const cells = {};
    activeSystems.forEach((sys) => {
      const b = byFloorSys.get(`${fl}|${sys}`);
      cells[sys] = b ? { pct: pctOf(b), circuits: b.circuits, done: b.done } : null;
    });
    const tot = byFloorTotal.get(fl);
    return {
      floor: fl,
      cells,
      totalPct: pctOf(tot) ?? 0,
      circuits: tot?.circuits || 0
    };
  });

  const sysTotals = {};
  activeSystems.forEach((sys) => {
    const b = bySysTotal.get(sys);
    sysTotals[sys] = { pct: pctOf(b) ?? 0, circuits: b?.circuits || 0 };
  });

  const overallPct = grandCircuits > 0 ? Number(((grandChecks / (grandCircuits * 5)) * 100).toFixed(1)) : 0;

  return {
    systems: activeSystems,
    rows,
    sysTotals,
    overallPct,
    totalCircuits: grandCircuits
  };
}

export function computeCableStageStats(items) {
  const list = items || [];
  const total = list.length;
  let unstarted = 0;
  let abnormal = 0;
  const stageCounts = [0, 0, 0, 0, 0]; // 配管, 拉線, 高阻測試, 結線, 送電
  let totalChecks = 0;

  list.forEach((it) => {
    const p = Array.isArray(it.p) ? it.p : [0, 0, 0, 0, 0];
    const done = p.reduce((a, v) => a + (v ? 1 : 0), 0);
    totalChecks += done;
    if (it.st === '異常待處理') abnormal += 1;
    if (done === 0 && it.st !== '異常待處理') unstarted += 1;
    for (let i = 0; i < 5; i += 1) {
      if (p[i]) stageCounts[i] += 1;
    }
  });

  const pct = (n) => (total > 0 ? Number(((n / total) * 100).toFixed(1)) : 0);
  const overallPct = total > 0 ? Number(((totalChecks / (total * 5)) * 100).toFixed(1)) : 0;

  return {
    total,
    overallPct,
    unstarted,
    unstartedPct: pct(unstarted),
    abnormal,
    abnormalPct: pct(abnormal),
    stages: CABLE_STAGES.map((name, idx) => ({
      name,
      count: stageCounts[idx],
      remaining: Math.max(0, total - stageCounts[idx]),
      pct: pct(stageCounts[idx])
    }))
  };
}

export function computeCableFloorStageMatrix(items) {
  const byFloor = new Map();
  (items || []).forEach((it) => {
    const fl = normalizeCableFloor(it.dstFl || it.srcFl);
    if (!fl) return;
    if (!byFloor.has(fl)) byFloor.set(fl, []);
    byFloor.get(fl).push(it);
  });

  const extra = Array.from(byFloor.keys()).filter((f) => !CABLE_FLOOR_ORDER.includes(f));
  const floors = [...CABLE_FLOOR_ORDER, ...extra].filter((f) => byFloor.has(f));

  return floors.map((fl) => ({
    floor: fl,
    ...computeCableStageStats(byFloor.get(fl))
  }));
}

