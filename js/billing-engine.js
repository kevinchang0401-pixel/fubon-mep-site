export const BILLING_STATUSES = {
  none: {
    key: 'none',
    label: '未計價',
    short: '未計',
    icon: '⬜',
    bg: '#ffffff',
    fg: '#475569',
    border: '#cbd5e1'
  },
  current: {
    key: 'current',
    label: '本次模擬計價',
    short: '本期',
    icon: '🟧',
    bg: '#f59e0b',
    fg: '#ffffff',
    border: '#d97706'
  },
  plan_m1: {
    key: 'plan_m1',
    label: '第1個月預計目標',
    short: 'M1目標',
    icon: '🟢',
    bg: '#10b981',
    fg: '#ffffff',
    border: '#059669'
  },
  plan_m2: {
    key: 'plan_m2',
    label: '第2個月預計目標',
    short: 'M2目標',
    icon: '🌿',
    bg: '#0d9488',
    fg: '#ffffff',
    border: '#0f766e'
  },
  plan_m3: {
    key: 'plan_m3',
    label: '第3個月預計目標',
    short: 'M3目標',
    icon: '🟩',
    bg: '#65a30d',
    fg: '#ffffff',
    border: '#4d7c0f'
  },
  inspected: {
    key: 'inspected',
    label: '本期已查驗',
    short: '已查驗',
    icon: '🟦',
    bg: '#2563eb',
    fg: '#ffffff',
    border: '#1d4ed8'
  },
  built_uninspected: {
    key: 'built_uninspected',
    label: '已施作未查驗',
    short: '做未驗',
    icon: '🟨',
    bg: '#eab308',
    fg: '#1e293b',
    border: '#ca8a04'
  },
  disputed: {
    key: 'disputed',
    label: '已施作業主不同意計價',
    short: '不同意',
    icon: '🟥',
    bg: '#dc2626',
    fg: '#ffffff',
    border: '#b91c1c'
  },
  billed: {
    key: 'billed',
    label: '已計價 (前期灰格)',
    short: '已計價',
    icon: '⬛',
    bg: '#64748b',
    fg: '#ffffff',
    border: '#475569'
  }
};

export const BILLING_PALETTE_ORDER = [
  'none',
  'current',
  'plan_m1',
  'plan_m2',
  'plan_m3',
  'inspected',
  'built_uninspected',
  'disputed',
  'billed'
];

export function computeItemMetrics(item) {
  const totalP = Math.max(Number(item?.totalPeriods || 1), 0.0001);
  const subPct = Number(item?.subWeightPct || 0);
  const stagePct = Number(item?.stagePct ?? 100);
  const stageSharePct = subPct * (stagePct / 100);
  const unitPct = stageSharePct / totalP;

  const cells = Array.isArray(item?.cells) ? item.cells : [];
  const counts = {
    none: 0,
    billed: 0,
    current: 0,
    plan_m1: 0,
    plan_m2: 0,
    plan_m3: 0,
    inspected: 0,
    built_uninspected: 0,
    disputed: 0
  };
  cells.forEach((c) => {
    const st = counts[c?.status] !== undefined ? c.status : 'none';
    counts[st] += 1;
  });

  const baseGray = Number.isFinite(Number(item?.baseGrayCount)) ? Number(item.baseGrayCount) : counts.billed;
  const deltaGray = counts.billed - baseGray;
  const basePrev = Number(item?.prevPeriods || 0);
  const effPrev = Math.max(0, Math.min(totalP, basePrev + deltaGray));
  const prevPct = effPrev * unitPct;

  const currentCount = counts.current;
  const currentPct = currentCount * unitPct;
  const cumCount = Math.min(totalP, effPrev + currentCount);
  const cumPct = prevPct + currentPct;

  const m1Count = counts.plan_m1;
  const m2Count = counts.plan_m2;
  const m3Count = counts.plan_m3;
  const m1Pct = m1Count * unitPct;
  const m2Pct = m2Count * unitPct;
  const m3Pct = m3Count * unitPct;
  const plan3mPct = m1Pct + m2Pct + m3Pct;

  const inspectedCount = counts.inspected;
  const uninspectedCount = counts.built_uninspected;
  const disputedCount = counts.disputed;
  const inspectedPct = inspectedCount * unitPct;
  const uninspectedPct = uninspectedCount * unitPct;
  const disputedPct = disputedCount * unitPct;
  const remainingPct = Math.max(0, stageSharePct - cumPct);

  return {
    unitPct,
    stageSharePct,
    effPrev,
    prevPct,
    currentCount,
    currentPct,
    cumCount,
    cumPct,
    m1Count,
    m1Pct,
    m2Count,
    m2Pct,
    m3Count,
    m3Pct,
    plan3mPct,
    inspectedCount,
    inspectedPct,
    uninspectedCount,
    uninspectedPct,
    disputedCount,
    disputedPct,
    remainingPct,
    counts
  };
}

export function isFeeItem(it) {
  return Boolean(it && (it.id === 'BL-R284' || (it.part === '貳' && it.subNo === '二')));
}

export function computeBillingSummary(billing) {
  const items = Array.isArray(billing?.items) ? billing.items : [];
  const autoFeeByProgress = billing?.autoFeeByProgress !== false;

  let part1WeightPct = 0;
  let part1PrevPct = 0;
  let part1CurrentPct = 0;
  let part1M1Pct = 0;
  let part1M2Pct = 0;
  let part1M3Pct = 0;
  let part1InspectedPct = 0;
  let part1UninspectedPct = 0;
  let part1DisputedPct = 0;

  let feeItem = null;
  const itemMetricsCache = new Map();

  items.forEach((it) => {
    const m = computeItemMetrics(it);
    itemMetricsCache.set(it.id, m);
    if (isFeeItem(it)) {
      feeItem = it;
    } else if (it.part !== '貳') {
      part1WeightPct += m.stageSharePct;
      part1PrevPct += m.prevPct;
      part1CurrentPct += m.currentPct;
      part1M1Pct += m.m1Pct;
      part1M2Pct += m.m2Pct;
      part1M3Pct += m.m3Pct;
      part1InspectedPct += m.inspectedPct;
      part1UninspectedPct += m.uninspectedPct;
      part1DisputedPct += m.disputedPct;
    }
  });

  const p1Denom = Math.max(part1WeightPct, 0.0001);
  const feeWeight = feeItem ? Number(feeItem.subWeightPct || 10.5551) : 0;
  const feeBaseM = feeItem ? itemMetricsCache.get(feeItem.id) : null;
  const feeCur = (part1CurrentPct / p1Denom) * feeWeight;
  const feeM1 = (part1M1Pct / p1Denom) * feeWeight;
  const feeM2 = (part1M2Pct / p1Denom) * feeWeight;
  const feeM3 = (part1M3Pct / p1Denom) * feeWeight;
  const feeAutoMetrics = (feeItem && autoFeeByProgress) ? {
    currentPct: feeCur,
    cumPct: (feeBaseM ? feeBaseM.prevPct : 0) + feeCur,
    m1Pct: feeM1,
    m2Pct: feeM2,
    m3Pct: feeM3,
    plan3mPct: feeM1 + feeM2 + feeM3,
    inspectedPct: (part1InspectedPct / p1Denom) * feeWeight,
    uninspectedPct: (part1UninspectedPct / p1Denom) * feeWeight,
    disputedPct: (part1DisputedPct / p1Denom) * feeWeight,
    part1CurProgressPct: (part1CurrentPct / p1Denom) * 100
  } : null;

  let prevPct = 0;
  let part2PrevPct = 0;
  let currentPct = 0;
  let m1Pct = 0;
  let m2Pct = 0;
  let m3Pct = 0;
  let inspectedPct = 0;
  let uninspectedPct = 0;
  let disputedPct = 0;

  const majorMap = new Map();

  items.forEach((it) => {
    const baseM = itemMetricsCache.get(it.id);
    const useAuto = Boolean(feeAutoMetrics && isFeeItem(it));
    const m = useAuto ? {
      ...baseM,
      currentPct: feeAutoMetrics.currentPct,
      m1Pct: feeAutoMetrics.m1Pct,
      m2Pct: feeAutoMetrics.m2Pct,
      m3Pct: feeAutoMetrics.m3Pct,
      plan3mPct: feeAutoMetrics.m1Pct + feeAutoMetrics.m2Pct + feeAutoMetrics.m3Pct,
      inspectedPct: feeAutoMetrics.inspectedPct,
      uninspectedPct: feeAutoMetrics.uninspectedPct,
      disputedPct: feeAutoMetrics.disputedPct
    } : baseM;

    prevPct += m.prevPct;
    if (it.part === '貳') part2PrevPct += m.prevPct;

    currentPct += m.currentPct;
    m1Pct += m.m1Pct;
    m2Pct += m.m2Pct;
    m3Pct += m.m3Pct;
    inspectedPct += m.inspectedPct;
    uninspectedPct += m.uninspectedPct;
    disputedPct += m.disputedPct;

    const mKey = `${it.part || '壹'}|${it.majorNo || ''}|${it.majorName || ''}`;
    if (!majorMap.has(mKey)) {
      majorMap.set(mKey, {
        key: mKey,
        part: it.part || '壹',
        majorNo: it.majorNo || '',
        majorName: it.majorName || '',
        weightPct: Number(it.majorWeightPct || 0),
        prevPct: 0,
        currentPct: 0,
        plan3mPct: 0,
        inspectedPct: 0,
        uninspectedPct: 0,
        disputedPct: 0,
        itemCount: 0,
        stageSumPct: 0
      });
    }
    const mj = majorMap.get(mKey);
    mj.itemCount += 1;
    mj.stageSumPct += m.stageSharePct;
    mj.prevPct += m.prevPct;
    mj.currentPct += m.currentPct;
    mj.plan3mPct += m.plan3mPct;
    mj.inspectedPct += m.inspectedPct;
    mj.uninspectedPct += m.uninspectedPct;
    mj.disputedPct += m.disputedPct;
  });

  const majorBreakdown = Array.from(majorMap.values()).map((mj) => {
    const w = mj.weightPct > 0 ? mj.weightPct : mj.stageSumPct;
    return {
      ...mj,
      weightPct: w,
      cumPct: mj.prevPct + mj.currentPct,
      completionPct: w > 0 ? Math.min(100, ((mj.prevPct + mj.currentPct) / w) * 100) : 0
    };
  });

  const cumWithCurrentPct = prevPct + currentPct;
  const plan3mPct = m1Pct + m2Pct + m3Pct;
  const actualReadyPct = currentPct + inspectedPct;
  const planVsActualDiffPct = actualReadyPct - m1Pct;

  return {
    periodLabel: billing?.periodLabel || '第 31 期 (2026/12)',
    planMonths: Array.isArray(billing?.planMonths) && billing.planMonths.length === 3
      ? billing.planMonths
      : ['2027/01', '2027/02', '2027/03'],
    autoFeeByProgress,
    part1WeightPct,
    part1CurProgressPct: feeAutoMetrics ? feeAutoMetrics.part1CurProgressPct : (part1CurrentPct / p1Denom) * 100,
    feeAutoMetrics,
    itemCount: items.length,
    prevPct,
    part1PrevPct,
    part2PrevPct,
    currentPct,
    cumWithCurrentPct,
    m1Pct,
    m2Pct,
    m3Pct,
    plan3mPct,
    inspectedPct,
    uninspectedPct,
    disputedPct,
    actualReadyPct,
    planVsActualDiffPct,
    majorBreakdown
  };
}

// ============================================================
// Native Browser XLSX Parser (reads colors & formulas strictly in-memory without exposing money)
// ============================================================

function colToIdx(col) {
  let n = 0;
  for (let i = 0; i < col.length; i += 1) {
    n = n * 26 + (col.charCodeAt(i) - 64);
  }
  return n;
}

async function inflateRawBytes(compressed) {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(compressed);
  writer.close();
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

export async function unzipXmlMap(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  // Find End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('無效的 .xlsx ZIP 結構');

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const out = {};

  for (let idx = 0; idx < cdCount; idx += 1) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const compMethod = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localOffset = view.getUint32(cdOffset + 42, true);
    const fileName = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (!fileName.endsWith('.xml') && !fileName.endsWith('.rels')) continue;
    const lfNameLen = view.getUint16(localOffset + 26, true);
    const lfExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lfNameLen + lfExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    let plainBytes;
    if (compMethod === 0) {
      plainBytes = rawSlice;
    } else if (compMethod === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('瀏覽器不支援 DecompressionStream');
      }
      plainBytes = await inflateRawBytes(rawSlice);
    } else {
      continue;
    }
    out[fileName] = decoder.decode(plainBytes);
  }
  return out;
}

function classifyXmlFill(fi) {
  if (!fi) return 'none';
  const pt = String(fi.pattern || '');
  const rgb = String(fi.rgb || '').toUpperCase();
  if (pt === 'mediumGray' || pt === 'darkGray' || pt === 'lightGray' || pt === 'gray125' || pt === 'gray0625') {
    return 'billed';
  }
  if (pt === 'solid') {
    if (['FFBFBFBF', 'FF808080', 'FFD9D9D9', 'FFA6A6A6', 'FF595959', 'FF7F7F7F'].includes(rgb)) return 'billed';
    if (['FFFFC000', 'FFFF9900', 'FFED7D31', 'FFF4B084', 'FFFFA500', 'FFFFD966'].includes(rgb)) return 'current';
    if (['FF00B050', 'FF10B981', 'FF92D050', 'FF70AD47'].includes(rgb)) return 'plan_m1';
    if (['FF0D9488', 'FF14B8A6'].includes(rgb)) return 'plan_m2';
    if (['FF65A30D', 'FF84CC16'].includes(rgb)) return 'plan_m3';
    if (['FF00B0F0', 'FF4472C4', 'FF5B9BD5', 'FF2F5597', 'FF2563EB'].includes(rgb)) return 'inspected';
    if (['FFFFFF00', 'FFFFEB9C', 'FFEAB308'].includes(rgb)) return 'built_uninspected';
    if (['FFFF0000', 'FFC00000', 'FFFF5050', 'FFDC2626'].includes(rgb)) return 'disputed';
  }
  return 'none';
}

function toOptFloat(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function preservePlanningStatuses(newItems, existingBilling) {
  const oldItems = Array.isArray(existingBilling?.items) ? existingBilling.items : [];
  if (!oldItems.length) return newItems;

  const oldByRow = new Map();
  const oldByKey = new Map();
  oldItems.forEach((it) => {
    oldByRow.set(Number(it.rowNo), it);
    oldByKey.set(`${it.majorNo}|${it.subName}|${it.itemName}`, it);
  });

  const keepSet = new Set(['current', 'plan_m1', 'plan_m2', 'plan_m3', 'inspected', 'built_uninspected', 'disputed']);
  return newItems.map((it) => {
    const prev = oldByRow.get(Number(it.rowNo)) || oldByKey.get(`${it.majorNo}|${it.subName}|${it.itemName}`);
    if (!prev || !Array.isArray(prev.cells)) return it;
    const prevByLabel = new Map();
    prev.cells.forEach((c, idx) => {
      prevByLabel.set(`${c.zone}:${c.label}:${idx}`, c.status);
      if (!prevByLabel.has(`${c.zone}:${c.label}`)) prevByLabel.set(`${c.zone}:${c.label}`, c.status);
    });
    const nextCells = it.cells.map((c, idx) => {
      if (c.status !== 'none') return c;
      const oldSt = prevByLabel.get(`${c.zone}:${c.label}:${idx}`) || prevByLabel.get(`${c.zone}:${c.label}`);
      return oldSt && keepSet.has(oldSt) ? { ...c, status: oldSt } : c;
    });
    return {
      ...it,
      note: prev.note || it.note || '',
      cells: nextCells
    };
  });
}

export async function parseBillingXlsxFile(file, existingBilling = null) {
  const buf = await file.arrayBuffer();
  const xmlFiles = await unzipXmlMap(buf);
  const dom = new DOMParser();

  const sst = [];
  if (xmlFiles['xl/sharedStrings.xml']) {
    const sstDoc = dom.parseFromString(xmlFiles['xl/sharedStrings.xml'], 'application/xml');
    sstDoc.querySelectorAll('si').forEach((si) => {
      let txt = '';
      si.querySelectorAll('t').forEach((t) => { txt += t.textContent || ''; });
      sst.push(txt);
    });
  }

  const fills = [];
  const xfs = [];
  if (xmlFiles['xl/styles.xml']) {
    const stDoc = dom.parseFromString(xmlFiles['xl/styles.xml'], 'application/xml');
    stDoc.querySelectorAll('fills > fill').forEach((fillEl) => {
      const pf = fillEl.querySelector('patternFill');
      if (!pf) { fills.push(null); return; }
      const fg = pf.querySelector('fgColor');
      fills.push({
        pattern: pf.getAttribute('patternType') || '',
        rgb: fg ? (fg.getAttribute('rgb') || '') : ''
      });
    });
    stDoc.querySelectorAll('cellXfs > xf').forEach((xf) => {
      xfs.push(Number(xf.getAttribute('fillId') || 0));
    });
  }

  const wbDoc = dom.parseFromString(xmlFiles['xl/workbook.xml'], 'application/xml');
  const relDoc = dom.parseFromString(xmlFiles['xl/_rels/workbook.xml.rels'], 'application/xml');
  const relMap = {};
  relDoc.querySelectorAll('Relationship').forEach((r) => {
    relMap[r.getAttribute('Id')] = r.getAttribute('Target');
  });

  const sheets = [];
  wbDoc.querySelectorAll('sheets > sheet').forEach((s) => {
    const name = s.getAttribute('name') || '';
    const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const target = 'xl/' + String(relMap[rid] || '').replace(/^\/+/, '');
    sheets.push({ name, target });
  });

  let periodLabel = existingBilling?.periodLabel || '最新估驗期';
  const sumSheet = sheets.find((s) => s.name.includes('總表'));
  if (sumSheet && xmlFiles[sumSheet.target]) {
    const ws1 = dom.parseFromString(xmlFiles[sumSheet.target], 'application/xml');
    ws1.querySelectorAll('row c').forEach((c) => {
      const t = c.getAttribute('t') || '';
      const vEl = c.querySelector('v');
      if (!vEl) return;
      const val = t === 's' ? (sst[Number(vEl.textContent)] || '') : (vEl.textContent || '');
      const m = String(val).match(/第\s*(\d+)\s*期/);
      if (m) periodLabel = `第 ${m[1]} 期 (${new Date().getFullYear()}/${String(new Date().getMonth() + 1).padStart(2, '0')})`;
    });
  }

  const detailSheet = sheets.find((s) => s.name.includes('總成本') || s.name.includes('明細') || !s.name.includes('總表'));
  if (!detailSheet || !xmlFiles[detailSheet.target]) {
    throw new Error('找不到「工程估驗明細表 / 主體水電消防工程」分頁');
  }
  const wsDoc = dom.parseFromString(xmlFiles[detailSheet.target], 'application/xml');

  const rowMerges = {};
  wsDoc.querySelectorAll('mergeCells > mergeCell').forEach((mc) => {
    const ref = mc.getAttribute('ref') || '';
    const mo = ref.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (!mo) return;
    const c1 = colToIdx(mo[1]);
    const r1 = Number(mo[2]);
    const c2 = colToIdx(mo[3]);
    const r2 = Number(mo[4]);
    if (r1 === r2 && c1 >= 17 && c2 <= 52) {
      if (!rowMerges[r1]) rowMerges[r1] = [];
      rowMerges[r1].push([c1, c2]);
    }
  });

  const rowsMap = {};
  wsDoc.querySelectorAll('sheetData > row').forEach((rowEl) => {
    const rnum = Number(rowEl.getAttribute('r'));
    const rObj = {};
    rowEl.querySelectorAll('c').forEach((c) => {
      const ref = c.getAttribute('r') || '';
      const colMatch = ref.match(/^[A-Z]+/);
      if (!colMatch) return;
      const ci = colToIdx(colMatch[0]);
      const t = c.getAttribute('t') || '';
      const sIdx = Number(c.getAttribute('s') || 0);
      const fi = fills[xfs[sIdx]] || null;
      const vEl = c.querySelector('v');
      const val = vEl ? (t === 's' ? (sst[Number(vEl.textContent)] ?? '') : (vEl.textContent ?? '')) : null;
      rObj[ci] = { val, fi };
    });
    rowsMap[rnum] = rObj;
  });

  // Read denominator strictly inside local scope to convert values to pure percentages; NEVER retain any money amount
  const totalE = toOptFloat(rowsMap[5]?.[5]?.val);
  let curPart = '壹';
  let curMajorNo = '';
  let curMajorName = '';
  let curMajorPct = 0;
  let curSubNo = '';
  let curSubName = '';
  let curSubPct = 0;
  const parsedItems = [];

  const rowNums = Object.keys(rowsMap).map(Number).sort((a, b) => a - b);
  for (const r of rowNums) {
    if (r < 7 || r > 290) continue;
    const cols = rowsMap[r];
    const a = String(cols[1]?.val ?? '').trim();
    const b = String(cols[2]?.val ?? '').trim();
    if (a === '壹') { curPart = '壹'; continue; }
    if (a === '貳') {
      curPart = '貳';
      curMajorNo = '貳';
      curMajorName = b || '工程管理利潤費';
      const d286 = toOptFloat(rowsMap[286]?.[4]?.val);
      curMajorPct = d286 !== null ? Number((d286 * 100).toFixed(6)) : 11.895538;
      continue;
    }
    if (a === '參' || b === '小計' || b.startsWith('總計')) continue;
    if (!a && !b) continue;

    const cVal = toOptFloat(cols[3]?.val);
    const dVal = toOptFloat(cols[4]?.val);
    const eVal = toOptFloat(cols[5]?.val);
    const hVal = toOptFloat(cols[8]?.val);
    const kVal = toOptFloat(cols[11]?.val);
    const lVal = toOptFloat(cols[12]?.val);
    const mVal = toOptFloat(cols[13]?.val);

    const isMajor = /^[\(（][一二三四五六七八九十壹貳參肆伍陸柒捌玖拾]+[\)）]$/.test(a);
    const isSub = /^[一二三四五六七八九十壹貳參肆伍]+$/.test(a);

    let exactPct = null;
    if (totalE && totalE > 0 && eVal !== null && eVal > 0 && eVal < totalE) {
      exactPct = Number(((eVal / totalE) * 100).toFixed(6));
    } else if (dVal !== null) {
      exactPct = Number((dVal * 100).toFixed(6));
    }

    if (isMajor) {
      curMajorNo = a;
      curMajorName = b;
      curMajorPct = exactPct !== null ? exactPct : 0;
      curSubNo = a;
      curSubName = b;
      curSubPct = curMajorPct;
    } else if (isSub) {
      curSubNo = a;
      curSubName = b;
      if (exactPct !== null) curSubPct = exactPct;
    }

    if (!(cVal && cVal > 0 && hVal !== null)) continue;

    const stagePct = Number((hVal * 100).toFixed(4));
    let prevPeriods = Number(kVal || 0);
    const currentPeriods = Number(mVal || 0);
    if (curPart === '貳' && a === '二' && eVal && eVal > 0 && lVal !== null) {
      prevPeriods = Number(((lVal / eVal) * cVal).toFixed(6));
    }

    const rm = (rowMerges[r] || []).slice().sort((x, y) => x[0] - y[0]);
    const covered = new Set();
    const rawCells = [];
    for (const [c1, c2] of rm) {
      for (let cc = c1; cc <= c2; cc += 1) covered.add(cc);
      const cell = cols[c1];
      const lbl = String(cell?.val ?? '').trim();
      const zone = (c1 >= 18 && c1 <= 22) || lbl.startsWith('B')
        ? 'B'
        : ((c1 === 51 || lbl.includes('RF') || lbl === 'R1') ? 'R' : ((lbl === '全' || !lbl) ? 'ALL' : 'F'));
      rawCells.push([c1, lbl || (Math.round(cVal) === 1 ? '全案' : '1式'), zone, classifyXmlFill(cell?.fi)]);
    }
    for (let ci = 17; ci <= 51; ci += 1) {
      if (covered.has(ci)) continue;
      const cell = cols[ci];
      if (cell?.val !== null && cell?.val !== undefined && String(cell.val).trim()) {
        let lbl = String(cell.val).trim();
        let zone = 'ALL';
        if (ci >= 18 && ci <= 22) {
          zone = 'B';
          if (/^\d+$/.test(lbl)) lbl = `B${lbl}`;
        } else if (ci >= 24 && ci <= 50) {
          zone = 'F';
          if (/^\d+$/.test(lbl)) lbl = `${lbl}F`;
        } else if (ci === 51) {
          zone = 'R';
          if (lbl === '1') lbl = 'R1';
        }
        rawCells.push([ci, lbl, zone, classifyXmlFill(cell.fi)]);
      }
    }
    rawCells.sort((x, y) => x[0] - y[0]);
    let cells = rawCells.map((x) => ({ label: x[1], zone: x[2], status: x[3] }));

    const totalInt = Math.max(1, Math.round(cVal));
    if (curPart === '貳' && a === '二') {
      const filledN = Math.round(prevPeriods);
      cells = Array.from({ length: totalInt }, (_, i) => ({
        label: `第${i + 1}期`,
        zone: 'FEE',
        status: i < filledN ? 'billed' : 'none'
      }));
    } else if (!cells.length && totalInt > 0) {
      cells = Array.from({ length: totalInt }, (_, i) => ({
        label: totalInt === 1 ? '全案' : `#${i + 1}`,
        zone: 'ALL',
        status: i < prevPeriods ? 'billed' : 'none'
      }));
    }

    const baseGrayCount = cells.filter((c) => c.status === 'billed').length;
    parsedItems.push({
      id: `BL-R${String(r).padStart(3, '0')}`,
      rowNo: r,
      part: curPart,
      majorNo: curMajorNo,
      majorName: curMajorName,
      majorWeightPct: Number(curMajorPct.toFixed(6)),
      subNo: curSubNo,
      subName: curSubName,
      subWeightPct: Number(curSubPct.toFixed(6)),
      itemNo: (isMajor || isSub) ? '-' : a,
      itemName: b,
      totalPeriods: Number(cVal.toFixed(4)),
      stagePct,
      prevPeriods: Number(prevPeriods.toFixed(6)),
      currentPeriods: Number(currentPeriods.toFixed(6)),
      baseGrayCount,
      note: '',
      cells
    });
  }

  if (!parsedItems.length) {
    throw new Error('未能自 Excel 解析出可計價項目，請確認上傳檔案格式');
  }

  const finalItems = preservePlanningStatuses(parsedItems, existingBilling);
  const nowStr = new Date();
  const ts = `${nowStr.getFullYear()}/${String(nowStr.getMonth() + 1).padStart(2, '0')}/${String(nowStr.getDate()).padStart(2, '0')} ${String(nowStr.getHours()).padStart(2, '0')}:${String(nowStr.getMinutes()).padStart(2, '0')}`;

  return {
    periodLabel,
    snapshotDate: ts.slice(0, 10),
    planMonths: Array.isArray(existingBilling?.planMonths) && existingBilling.planMonths.length === 3
      ? existingBilling.planMonths
      : ['2027/01', '2027/02', '2027/03'],
    updatedAt: ts,
    updatedBy: '管理者上傳 Excel',
    items: finalItems
  };
}

const SYSTEM_TO_MAJOR_HINTS = {
  '電力系統': ['電力', '電氣', '發電機', '變電', '匯流排'],
  '弱電監控': ['弱電', '中央監控', '監控', '門禁', 'CCTV'],
  '給排水': ['給排水', '衛生', '泵浦', '配管'],
  '消防系統': ['消防', '火警', '灑水', '泡沫', '排煙', '廣播', '避難'],
  '空調排煙': ['空調', '風管', '冰水', '冷卻', '排煙', '換氣'],
  '防火填塞': ['防火填塞', '防火', '雜項']
};

export function computeSystemDeliveryStats(floorEquipment = [], deliveryLogs = {}) {
  const logs = (deliveryLogs && typeof deliveryLogs === 'object') ? deliveryLogs : {};
  const sysMap = new Map();
  let totalCostQty = 0;
  let totalDeliveredQty = 0;
  let deliveredItemCount = 0;

  (floorEquipment || []).forEach((eq) => {
    const sys = eq.system || '其他系統';
    const costQty = Math.max(0, Number(eq.qty100R2 || 0) + Number(eq.qtyAdd || 0));
    const rec = logs[eq.id] || null;
    let dQty = 0;
    if (rec) {
      if (rec.checked && (rec.deliveredQty === undefined || rec.deliveredQty === null || rec.deliveredQty === '')) {
        dQty = costQty;
      } else {
        dQty = Math.max(0, Number(rec.deliveredQty || 0));
      }
    }
    const clampedDelivered = costQty > 0 ? Math.min(costQty, dQty) : dQty;
    const isDelivered = Boolean(rec && (rec.checked || clampedDelivered > 0));

    totalCostQty += costQty;
    totalDeliveredQty += clampedDelivered;
    if (isDelivered) deliveredItemCount += 1;

    if (!sysMap.has(sys)) {
      sysMap.set(sys, {
        system: sys,
        majorHints: SYSTEM_TO_MAJOR_HINTS[sys] || [sys],
        itemCount: 0,
        deliveredItemCount: 0,
        costQty: 0,
        deliveredQty: 0,
        pct: 0
      });
    }
    const bucket = sysMap.get(sys);
    bucket.itemCount += 1;
    if (isDelivered) bucket.deliveredItemCount += 1;
    bucket.costQty += costQty;
    bucket.deliveredQty += clampedDelivered;
  });

  const bySystem = Array.from(sysMap.values()).map((b) => ({
    ...b,
    pct: b.costQty > 0 ? Number(((b.deliveredQty / b.costQty) * 100).toFixed(2)) : 0
  }));

  const overallPct = totalCostQty > 0 ? Number(((totalDeliveredQty / totalCostQty) * 100).toFixed(2)) : 0;
  return {
    overallPct,
    totalCostQty,
    totalDeliveredQty,
    deliveredItemCount,
    totalItemCount: (floorEquipment || []).length,
    bySystem
  };
}

