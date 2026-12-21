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
  version: 'v4.6.6'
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

export const BOARD_STATUS_OPTIONS = [
  '排程待進場',
  '未進場',
  '單面板未完成',
  '機電配管',
  '機電配管中',
  '機電配管未完成',
  '待查驗',
  '油漆未完成',
  '介面卡關',
  '待釐清',
  '已完工'
];

export const BASEMENT_STATUS_OPTIONS = [
  '未移交',
  '排程待移交',
  '油漆未完成',
  '油漆完成',
  '機電配管',
  '機電配管中',
  '介面卡關',
  '待查驗',
  '已完工'
];

export function getStatusLight(status) {
  const s = String(status || '').trim();
  if (!s) return 'gray';
  if (/(已完工|油漆完成|配管已完成|合格|OK|結案)/.test(s)) return 'green';
  if (/(卡關|待釐清|漏水|阻塞|缺失|Delay|異常|修改中)/.test(s)) return 'red';
  if (/(配管|待查驗|單面板未完成|油漆未完成|試壓中|施作中)/.test(s)) return 'amber';
  return 'gray';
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
