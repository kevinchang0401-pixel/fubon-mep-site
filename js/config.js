export const DEFAULT_GAS_API_URL = 'https://script.google.com/macros/s/AKfycby8f98tn17Yrz3FkGHnDe3rJHzt7-6_xPItM3R_8A6rosDBrHnUI73VSwAeg_nG35Zcow/exec';

export const PROJECT = {
  code: 'Y2225701',
  brandName: 'YKE 工程助理',
  companyName: '洋基工程股份有限公司 (6691) × YKE ARK',
  name: '台北富邦產險總部大樓危老新建工程',
  shortName: 'YKE 工程助理｜富邦 Y2225701',
  sheetId: '15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI',
  sheetUrl: 'https://docs.google.com/spreadsheets/d/15HZ9bPyN8ldgclACH91QGB0ybikzBB-WhqegMDRvaYI/edit?gid=0#gid=0',
  driveRootUrl: 'https://drive.google.com/drive/folders/1UEqRvCdRs1-8jJjjqk1N3CD0vpAU4zYM',
  version: 'v4.7.19'
};

export function isPublicBoardOnly() {
  return typeof window !== 'undefined' && Boolean(window.__YKE_PUBLIC_BOARD_ONLY__ || window.__YKE_PUBLIC_READONLY__);
}

export const BOARD_COLUMNS = [
  { key: 'AB區|辦公區', zone: 'AB區', area: '辦公區', groupClass: 'th-group-ab' },
  { key: 'AB區|茶水間', zone: 'AB區', area: '茶水間', groupClass: 'th-group-ab' },
  { key: 'MEP機房|電氣室', zone: 'MEP機房', area: '電氣室', groupClass: 'th-group-mep' },
  { key: 'MEP機房|弱電機房', zone: 'MEP機房', area: '弱電機房', groupClass: 'th-group-mep' },
  { key: 'MEP機房|空調機房', zone: 'MEP機房', area: '空調機房', groupClass: 'th-group-mep' },
  { key: 'C區|廁所', zone: 'C區', area: '廁所', groupClass: 'th-group-c' }
];

export const BOARD_FLOORS = [
  '27F', '26F', '25F', '24F', '23F', '22F', '21F', '20F', '19F',
  '18F', '17F', '16F', '15F', '14F', '13F', '12F', '11F', '10F',
  '9F', '8F', '7F', '6F', '5F', '4F', '3F', '2F', '1F'
];

export const CEILING_AREAS = ['辦公區', '茶水間', '廁所'];

export const BOARD_STATUS_OPTIONS = [
  '單面板-未完成',
  '單面板-進行中',
  '單面板-缺失改善',
  '單面板-查驗完成',
  '機電配管-未完成',
  '機電配管-進行中',
  '機電配管-缺失改善',
  '機電配管-查驗完成',
  '雙面板-未完成',
  '雙面板-進行中',
  '雙面板-缺失改善',
  '雙面板-查驗完成',
  '批土-未完成',
  '批土-進行中',
  '批土-缺失改善',
  '批土-查驗完成',
  '移交匯僑-未完成',
  '移交匯僑-進行中',
  '移交匯僑-查驗完成',
  '天花板骨架-未完成',
  '天花板骨架-進行中',
  '天花板骨架-缺失改善',
  '天花板骨架-查驗完成',
  '天花板器具安裝-未完成',
  '天花板器具安裝-進行中',
  '天花板器具安裝-缺失改善',
  '天花板器具安裝-查驗完成',
  '天花板蓋板-未完成',
  '天花板蓋板-進行中',
  '天花板蓋板-缺失改善',
  '天花板蓋板-查驗完成',
  '全區已完工'
];

export function getAreaStatusOptions(area = '') {
  const hasCeiling = !area || CEILING_AREAS.includes(area);
  return hasCeiling
    ? BOARD_STATUS_OPTIONS
    : BOARD_STATUS_OPTIONS.filter((s) => !s.startsWith('天花板'));
}

export const BASEMENT_STATUS_OPTIONS = [
  '未移交',
  ...BOARD_STATUS_OPTIONS.filter((s) => !s.startsWith('天花板'))
];

export function getBoardStepIndex(status, area = '') {
  const list = getAreaStatusOptions(area);
  const s = String(status || '').trim();
  const exact = list.indexOf(s);
  if (exact >= 0) return exact;
  // Legacy & alias mapping
  const norm = s
    .replace('輕隔間(單面板)', '單面板')
    .replace('油漆-', '批土-')
    .replace('-已完成', '-查驗完成')
    .replace('-查驗', '-查驗完成');
  const normIdx = list.indexOf(norm);
  if (normIdx >= 0) return normIdx;
  if (!s || /^(未移交|排程待進場|排程待移交|未進場)$/.test(s)) return -1;
  if (/單面板未完成/.test(s)) return list.indexOf('單面板-未完成');
  if (/機電配管未完成/.test(s)) return list.indexOf('機電配管-未完成');
  if (/^機電配管$|機電配管中/.test(s)) return list.indexOf('機電配管-進行中');
  if (/油漆未完成/.test(s)) return list.indexOf('批土-未完成');
  if (/油漆完成/.test(s)) return list.indexOf('批土-查驗完成');
  if (/待查驗/.test(s)) return list.indexOf('機電配管-缺失改善');
  if (/已完工/.test(s)) return list.length - 1;
  return -1;
}

export function canTransitionBoardStatus(fromStatus, toStatus, isAdminUnlocked = false, area = '') {
  if (isAdminUnlocked) return { ok: true, reason: '管理者可跨步修正' };
  const list = getAreaStatusOptions(area);
  const fromStr = String(fromStatus || '').trim();
  const toStr = String(toStatus || '').trim();
  if (!toStr || toStr === fromStr) return { ok: true, reason: '' };
  if (toStr === '未移交') return { ok: true, reason: '' };
  const fromIdx = getBoardStepIndex(fromStr, area);
  const toIdx = getBoardStepIndex(toStr, area);
  if (toIdx < 0) return { ok: true, reason: '' };
  if (toIdx > fromIdx + 1) {
    const nextRequired = list[Math.max(0, fromIdx + 1)] || '';
    return {
      ok: false,
      reason: `⛔ 防呆鎖定：施工 Check List 必須依序完成，不可跳過「${nextRequired}」`
    };
  }
  return { ok: true, reason: '' };
}

function parseSingleDateToken(token, refYear, refMonth) {
  const full = token.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (full) {
    return new Date(Number(full[1]), Number(full[2]) - 1, Number(full[3]));
  }
  const md = token.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
  if (md) {
    const m = Number(md[1]);
    const d = Number(md[2]);
    let y = refYear;
    if (refMonth >= 11 && m <= 2) y = refYear + 1;
    else if (refMonth <= 2 && m >= 11) y = refYear - 1;
    return new Date(y, m - 1, d);
  }
  return null;
}

export function parseScheduleDateRange(dateStr, refDate = new Date()) {
  const raw = String(dateStr || '').trim();
  if (!raw) return null;
  const tokens = raw.match(/\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}[\/\-]\d{1,2}/g);
  if (!tokens || !tokens.length) return null;
  const refYear = refDate.getFullYear();
  const refMonth = refDate.getMonth() + 1;
  const start = parseSingleDateToken(tokens[0], refYear, refMonth);
  const end = tokens.length > 1 ? parseSingleDateToken(tokens[tokens.length - 1], refYear, refMonth) : start;
  if (!start || !end) return null;
  if (end < start && !/\d{4}/.test(tokens[tokens.length - 1])) {
    end.setFullYear(end.getFullYear() + 1);
  }
  return { start, end, raw };
}

function getRelevantScheduleForStatus(status, row) {
  if (!row || typeof row !== 'object') return '';
  const s = String(status || '').trim();
  if (/輕隔間|單面板/.test(s)) return row['達欣單面板'] || '';
  if (/機電配管|配管/.test(s)) return row['洋基機電配管'] || '';
  if (/雙面板/.test(s)) return row['達欣雙面板'] || '';
  if (/批土|油漆/.test(s)) return row['達欣批土'] || row['達欣油漆'] || '';
  if (/移交|匯僑|點交|天花板|全區已完工/.test(s)) return row['移交匯僑時間'] || row['達欣批土'] || '';
  return row['土建移交時間'] || row['移交匯僑時間'] || row['達欣批土'] || row['達欣油漆'] || row['達欣雙面板'] || row['洋基機電配管'] || row['達欣單面板'] || '';
}

export function getStatusLightDetail(status, row = null, refDate = new Date()) {
  const s = String(status || '').trim();
  if (!s) return { light: 'gray', reason: '未設定' };

  if (/(卡關|待釐清|漏水|阻塞|Delay|異常|修改中)/.test(s)) {
    return { light: 'red', reason: '異常卡關' };
  }
  if (/(全區已完工|已完工|油漆完成|配管已完成|合格|OK|結案|查驗完成|-已完成)/.test(s)) {
    return { light: 'green', reason: '查驗完成' };
  }

  const today = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate());
  const schedStr = getRelevantScheduleForStatus(s, row);
  const range = parseScheduleDateRange(schedStr, today);

  if (/-缺失改善/.test(s)) {
    if (range && today > range.end) {
      return { light: 'red', reason: `逾期缺失改善 (${range.raw})` };
    }
    return { light: 'amber', reason: range ? `缺失改善中 (${range.raw})` : '缺失改善中' };
  }

  if (/-查驗|待查驗/.test(s)) {
    if (range && today > range.end) {
      return { light: 'red', reason: `逾期未完成查驗 (${range.raw})` };
    }
    return { light: 'amber', reason: range ? `查驗中 (${range.raw})` : '查驗中' };
  }

  if (/(-進行中|試壓中|施作中|單面板未完成|油漆未完成|機電配管中|機電配管未完成|^機電配管$)/.test(s)) {
    if (range && today > range.end) {
      return { light: 'red', reason: `逾期未完工 (${range.raw})` };
    }
    return { light: 'amber', reason: range ? `進行中 (${range.raw})` : '進行中' };
  }

  if (/(-未完成|排程待進場|未進場|未移交|排程待移交)/.test(s)) {
    if (range && today > range.end) {
      return { light: 'red', reason: `已逾排程未完成 (${range.raw})` };
    }
    if (range && today >= range.start) {
      return { light: 'amber', reason: `已屆排程期間 (${range.raw})` };
    }
    return { light: 'gray', reason: range ? `排程未到期 (${range.raw})` : '未開始' };
  }

  if (/(配管|查驗|進行中|未完成)/.test(s)) {
    if (range && today > range.end) {
      return { light: 'red', reason: `逾期 (${range.raw})` };
    }
    return { light: 'amber', reason: '進行中' };
  }

  return { light: 'gray', reason: '排程待進場' };
}

export function getStatusLight(status, row = null) {
  return getStatusLightDetail(status, row).light;
}

export function getLightBadgeClass(light) {
  switch (light) {
    case 'green': return 'pill-green';
    case 'amber': return 'pill-amber';
    case 'red':   return 'pill-red';
    default:      return 'pill-gray';
  }
}

export const MEP_SYSTEMS = [
  { code: 'EL', name: '電力系統', short: '電力', color: '#d97706', tagClass: 'sys-EL' },
  { code: 'HV', name: '空調排煙', short: '空調', color: '#00876b', tagClass: 'sys-HV' },
  { code: 'FW', name: '消防水系統', short: '消防水', color: '#dc2626', tagClass: 'sys-FW' },
  { code: 'FE', name: '消防電/弱電', short: '弱電/消防電', color: '#334155', tagClass: 'sys-FE' },
  { code: 'PL', name: '給排水/虹吸', short: '給排水', color: '#0284c7', tagClass: 'sys-PL' },
  { code: 'QA', name: '品管/防火填塞', short: '品管/防火', color: '#64748b', tagClass: 'sys-QA' }
];

export function getSystemMeta(codeOrName) {
  const s = String(codeOrName || '');
  return MEP_SYSTEMS.find((m) => m.code === s || m.name === s || m.short === s) || MEP_SYSTEMS[5];
}

export const MEP_TRADES = [
  '電力配管配線工',
  '高壓/Busway技師',
  '空調冰水管工',
  '風管組立工',
  '保溫工',
  '消防撒水/栓管工',
  '火警弱電技師',
  '給排水配管工',
  '虹吸雨水技師',
  '防火填塞工',
  '焊接/吊裝工'
];

export const MEP_MACHINERY = [
  '電動高空作業車 (剪刀車)',
  '管道電動試壓泵',
  '電焊機 / 氬焊機',
  '滾溝機 / 套牙機',
  '油壓壓接機',
  '吊車 / 鏈條吊車',
  '高阻計 (Megger)',
  '超音波流量計 / 風速計',
  '移動式工作架 / 鋁梯'
];

export const NAV_ROUTES = [
  { path: '/',           label: '戰術總覽首頁', short: '首頁',     icon: '🏠', section: 'YKE 指揮中心' },
  { path: '/assistant',  label: 'YKE 專案助理', short: '問助理',   icon: '🤖', section: 'YKE 指揮中心' },
  { path: '/blockers',   label: '阻礙與時程提醒', short: '阻礙提醒', icon: '🚨', section: 'YKE 指揮中心' },
  { path: '/board',      label: '工地現況看板', short: '現況看板', icon: '📊', section: '工地現場同步' },
  { path: '/tracker',    label: '會議與待辦追蹤', short: '會議待辦', icon: '📌', section: '工地現場同步' },
  { path: '/calendar',   label: '進料與施工月曆', short: '進料月曆', icon: '📅', section: '工地現場同步' },
  { path: '/diary',      label: '每日施工與出工', short: '每日出工', icon: '📝', section: '工地現場同步' },
  { path: '/billing',    label: '工程計價與請款比例', short: '計價比例', icon: '💰', section: '工地現場同步' },
  { path: '/vendor-billing', label: '廠商計價百分比', short: '廠商計價', icon: '🏭', section: '工地現場同步' },
  { path: '/docs',       label: '圖面・規範・週報', short: '圖面週報', icon: '📁', section: '工程標準與送審' },
  { path: '/specs',      label: '樓層設備知識庫', short: '設備知識庫', icon: '📚', section: '工程標準與送審' },
  { path: '/submittals', label: '送審追蹤與歷程', short: '送審追蹤', icon: '📑', section: '工程標準與送審' },
  { path: '/self-check', label: '自主檢查 (✓/✗)', short: '自主檢查', icon: '✅', section: '工程標準與送審' },
  { path: '/qa',         label: '品管管制中心', short: '品管中心', icon: '🛡️', section: '品管與缺失' },
  { path: '/inspect',    label: 'WIR 查驗與試壓', short: '查驗試壓', icon: '📋', section: '品管與缺失' },
  { path: '/defects',    label: '缺失改善 NCR', short: '缺失NCR', icon: '⚠️', section: '品管與缺失' },
  { path: '/plans',      label: '平面圖巡查疊圖', short: '平面圖',   icon: '📐', section: '專業工具' },
  { path: '/calc',        label: '規範計算與測試', short: '工程計算', icon: '🧮', section: '專業工具' },
  { path: '/command-hub', label: '戰情中心擴充框架', short: '戰情架構', icon: '🏛️', section: '擴充框架（預備）' },
  { path: '/reports',     label: '報表產出與寄送', short: '報表寄送', icon: '📧', section: '報告與後台' },
  { path: '/settings',    label: '主系統設置', short: '主系統設置', icon: '⚙️', section: '報告與後台' }
];
