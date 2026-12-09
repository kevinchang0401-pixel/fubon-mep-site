import { MEP_TRADES, MEP_MACHINERY } from './config.js';

export const EPC_TEMPLATES = {
  office_mep: {
    id: 'office_mep',
    name: '機電（辦公大樓）',
    icon: '🏢',
    tagline: '商辦大樓機電全系統｜電力・空調排煙・消防水電・給排水・弱電監控・防火填塞',
    systems: ['電力系統', '空調排煙', '消防系統', '給排水', '弱電監控', '防火填塞'],
    trades: MEP_TRADES,
    machinery: MEP_MACHINERY
  },
  cleanroom_mep: {
    id: 'cleanroom_mep',
    name: '機電（無塵室）',
    icon: '🧪',
    tagline: '高科技廠房無塵室｜MAU/FFU・DCC・PCW・CDA/N2・UPW・Scrubber・微粒子壓差',
    systems: ['無塵空調(MAU/FFU)', '製程冷卻水(PCW)', '純水廢水(UPW)', '潔淨氣體(CDA/N2)', '電力系統', '氣體偵測(GMS)'],
    trades: [
      'Cleanroom FFU/天花板技師', 'SUS316L BA 自動氬焊工', 'PVDF/UPW 熱熔配管工',
      '二次配(Hook-up)技師', 'PCW/冰水管工', '無塵室電氣儀控工', '風管/排氣(PVC/FRP)工'
    ],
    machinery: [
      '軌道式自動氬焊機', 'PVDF紅外線熔接機', '雷射微粒子計數器', 'PAO 濾網檢漏儀',
      '微壓差計 (DP Gauge)', '露點分析儀', '無塵室專用高空剪刀車'
    ]
  },
  civil: {
    id: 'civil',
    name: '土建工程',
    icon: '🏗',
    tagline: '建築主體與裝修工程｜鋼構・模板鋼筋・混凝土・輕隔間・防水工程・EPOXY地坪',
    systems: ['結構工程', '輕隔間裝修', '機房地坪防水', '外牆帷幕', '土建移交管控'],
    trades: [
      '模板工', '鋼筋工', '混凝土澆置工', '鋼構組裝/電焊工', '輕隔間封板工',
      '泥作粉刷/止水墩工', '防水塗膜工', 'EPOXY 地坪工', '油漆塗裝工'
    ],
    machinery: [
      '塔式吊車 / 移動式吊車', '混凝土壓送車', '震動棒', '雷射水平儀 / 全站儀',
      '坍度試驗組', '牆面垂直度靠尺', '拉拔試驗器'
    ]
  },
  epc_all: {
    id: 'epc_all',
    name: 'EPC 統包全系統',
    icon: '🌐',
    tagline: '洋基工程全統包視野｜整合土建進度＋辦公大樓機電＋高科技無塵室全生命週期管控',
    systems: [
      '電力系統', '空調排煙', '消防系統', '給排水', '弱電監控', '防火填塞',
      '無塵空調(MAU/FFU)', '純水/氣體(UPW/CDA)', '結構工程', '輕隔間裝修', '機房地坪防水'
    ],
    trades: [...MEP_TRADES, '輕隔間封板工', '泥作/止水墩工', '防水/EPOXY工', 'SUS316L 自動焊工'],
    machinery: [...MEP_MACHINERY, '軌道式自動氬焊機', '微粒子計數器', '雷射水平儀']
  }
};

export const EXTRA_SELF_CHECK_TEMPLATES = [
  // Cleanroom MEP checklists (5)
  {
    id: 'SC-CR-01',
    code: 'YKE-CR-HV-01',
    template: 'cleanroom_mep',
    system: '無塵空調(MAU/FFU)',
    title: '外氣空調箱 (MAU) 安裝、漏風率與溫濕度控制自檢表',
    specRef: '高科技廠房潔淨室規範 / ASHRAE 111',
    items: [
      { id: 1, text: 'MAU 箱體氣密發泡面板與法蘭密封條密合度', standard: '機內正壓 1000 Pa 下漏風率 ≤ 0.5%', hold: true, hasMeasure: true, minVal: 0, maxVal: 0.5, measureUnit: '%' },
      { id: 2, text: '預冷／再熱盤管水壓強度與集水盤排水坡度', standard: '試壓 ≥ 10.0 kgf/cm² 持壓 2hr 壓降 = 0', hold: true, hasMeasure: true, minVal: 10, maxVal: 18, measureUnit: 'kgf/cm²' },
      { id: 3, text: '初／中／高效濾網 (G4/F9/H13) 壓差計與框體密合', standard: '濾網周邊無旁通洩漏，壓差切換設定準確', hold: false, hasMeasure: false },
      { id: 4, text: '出風露點溫度控制穩定度實測', standard: '露點控制誤差 ≤ ±0.5 °C', hold: true, hasMeasure: true, minVal: -0.5, maxVal: 0.5, measureUnit: '°C偏差' }
    ]
  },
  {
    id: 'SC-CR-02',
    code: 'YKE-CR-HV-02',
    template: 'cleanroom_mep',
    system: '無塵空調(MAU/FFU)',
    title: 'FFU 風機過濾機組與 ULPA 濾網 PAO 檢漏自檢表',
    specRef: 'ISO 14644-1 / IEST-RP-CC006',
    items: [
      { id: 1, text: 'T-Grid 天花板盲板／FFU 邊框氣密墊片壓實檢核', standard: '無漏光與縫隙', hold: false, hasMeasure: false },
      { id: 2, text: 'ULPA/HEPA 濾網表面掃描 PAO 氣膠洩漏率', standard: '任何點穿透率須 < 0.01 %', hold: true, hasMeasure: true, minVal: 0, maxVal: 0.01, measureUnit: '%' },
      { id: 3, text: 'FFU 均勻面風速實測值（標準 0.45 m/s ±20%）', standard: '實測面風速須介於 0.36 ~ 0.54 m/s', hold: true, hasMeasure: true, minVal: 0.36, maxVal: 0.54, measureUnit: 'm/s' },
      { id: 4, text: '潔淨室相鄰空間正壓壓差梯次確認', standard: '主潔淨區對緩衝區維持 +10 ~ +15 Pa', hold: true, hasMeasure: true, minVal: 10, maxVal: 25, measureUnit: 'Pa' }
    ]
  },
  {
    id: 'SC-CR-03',
    code: 'YKE-CR-UPW-01',
    template: 'cleanroom_mep',
    system: '純水廢水(UPW)',
    title: '超純水 (UPW) PVDF/Clean-PVC 與 SUS316L BA 管線檢驗表',
    specRef: 'SEMI F57 / ASME BPE 潔淨配管',
    items: [
      { id: 1, text: 'Clean-PVC / PVDF 管口去毛邊、脫脂清潔與 IR 熔接參數', standard: '熔接焊道均勻對稱，內壁無過熔突瘤', hold: true, hasMeasure: false },
      { id: 2, text: 'SUS316L BA 管內窺鏡 (Borescope) 抽檢焊道氧化色階', standard: '內焊道無變色燒焦（等級 1~2 級內）', hold: true, hasMeasure: false },
      { id: 3, text: 'UPW / CDA 管網氮氣保壓試壓測試', standard: '壓力 ≥ 6.0 kgf/cm² 持壓 2 小時壓降 ≤ 0.05', hold: true, hasMeasure: true, minVal: 6.0, maxVal: 12.0, measureUnit: 'kgf/cm²' },
      { id: 4, text: '高純水比電阻率與 TOC 迴路沖洗品質確認', standard: '比電阻 ≥ 18.0 MΩ·cm；TOC ≤ 5 ppb', hold: true, hasMeasure: true, minVal: 18.0, maxVal: 18.3, measureUnit: 'MΩ·cm' }
    ]
  },
  {
    id: 'SC-CR-04',
    code: 'YKE-CR-PCW-01',
    template: 'cleanroom_mep',
    system: '製程冷卻水(PCW)',
    title: '製程冷卻水 (PCW) 循環系統及熱交換器自檢表',
    specRef: '無塵室二次側溫控規範',
    items: [
      { id: 1, text: '不鏽鋼 304/316 主幹管與分支閥組 (Hook-up) 試壓', standard: '試壓 ≥ 10.0 kgf/cm² 持壓 2hr 壓降 = 0', hold: true, hasMeasure: true, minVal: 10.0, maxVal: 16.0, measureUnit: 'kgf/cm²' },
      { id: 2, text: '供水溫度控制穩定度與過濾器前後壓差', standard: '供水溫度偏差 ≤ ±0.5°C，濾網壓差 ≤ 0.5 kgf/cm²', hold: false, hasMeasure: true, minVal: 0, maxVal: 0.5, measureUnit: 'kgf/cm²' },
      { id: 3, text: '漏液偵測線 (Leak Sensor) 鋪設與警報連動測試', standard: '滴水觸發後 5 秒內傳送警報至 FMCS', hold: true, hasMeasure: true, minVal: 0, maxVal: 5, measureUnit: '秒' }
    ]
  },
  {
    id: 'SC-CR-05',
    code: 'YKE-CR-GMS-01',
    template: 'cleanroom_mep',
    system: '氣體偵測(GMS)',
    title: '特殊氣體偵測系統 (GMS) 與緊急排氣連動檢查表',
    specRef: 'SEMI S2 / 職安署氣體偵測規範',
    items: [
      { id: 1, text: '氣體偵測器探頭安裝高度（依氣體比重配置）', standard: '輕氣體距頂版 ≤ 30 cm；重氣體距地 ≤ 30 cm', hold: true, hasMeasure: true, minVal: 5, maxVal: 30, measureUnit: 'cm' },
      { id: 2, text: '標準氣體通氣校正與兩段警報 (L1/L2) 連動反應時間', standard: '反應時間 ≤ 15 秒，L2 自動切斷氣源電磁閥', hold: true, hasMeasure: true, minVal: 1, maxVal: 15, measureUnit: '秒' }
    ]
  },

  // Civil engineering checklists (5)
  {
    id: 'SC-CIV-01',
    code: 'YKE-CIV-CONC-01',
    template: 'civil',
    system: '結構工程',
    title: '結構體模板、鋼筋綁紮及混凝土澆置自檢表',
    specRef: '公共工程施工綱要規範第03050/03210/03310章',
    items: [
      { id: 1, text: '模板支撐垂直度、對拉螺栓間距及清底清洗檢查', standard: '垂直度偏差 ≤ 3 mm/m，樓板高程誤差 ≤ ±5 mm', hold: true, hasMeasure: true, minVal: 0, maxVal: 3, measureUnit: 'mm/m' },
      { id: 2, text: '鋼筋保護層墊塊厚度與搭接長度確認', standard: '梁柱保護層 ≥ 40 mm；搭接錯開率 ≥ 50%', hold: true, hasMeasure: true, minVal: 40, maxVal: 90, measureUnit: 'mm' },
      { id: 3, text: '預拌混凝土現場坍度試驗 (Slump Test)', standard: '實測坍度 12.5 ~ 17.5 cm（依配比設計）', hold: true, hasMeasure: true, minVal: 12.5, maxVal: 17.5, measureUnit: 'cm' },
      { id: 4, text: '混凝土氯離子含量檢測（進場每車抽驗）', standard: '水溶性氯離子含量 ≤ 0.15 kg/m³', hold: true, hasMeasure: true, minVal: 0, maxVal: 0.15, measureUnit: 'kg/m³' }
    ]
  },
  {
    id: 'SC-CIV-02',
    code: 'YKE-CIV-PART-01',
    template: 'civil',
    system: '輕隔間裝修',
    title: '輕隔間單封、雙封移交及機電預留會驗檢查表',
    specRef: 'Y2225701 輕隔間＋機電配管移交管制流程',
    items: [
      { id: 1, text: '輕隔間天地骨固定與立柱間距檢核', standard: '立柱間距 ≤ 406 mm（特殊牆面 ≤ 305 mm）', hold: false, hasMeasure: true, minVal: 250, maxVal: 406, measureUnit: 'mm' },
      { id: 2, text: '輕隔間牆面垂直度與平面度靠尺檢查', standard: '2m 直尺誤差 ≤ 3.0 mm', hold: false, hasMeasure: true, minVal: 0, maxVal: 3.0, measureUnit: 'mm' },
      { id: 3, text: '單封完成確認交由機電進場配管及開孔補強', standard: '門框與穿管開口依圖面加強立柱雙併', hold: true, hasMeasure: false },
      { id: 4, text: '雙封前機電試水試壓查驗暨隔音棉滿填確認', standard: '須確認機電水壓 WIR 合格並拍照存證後方可雙封', hold: true, hasMeasure: false }
    ]
  },
  {
    id: 'SC-CIV-03',
    code: 'YKE-CIV-WP-01',
    template: 'civil',
    system: '機房地坪防水',
    title: '廁所／屋頂／機房防水層施工及蓄水試水自檢表',
    specRef: '第07100章 防水工程',
    items: [
      { id: 1, text: '止水墩高度與素地清潔倒角 (R角) 修整', standard: '管道間／機房止水墩高度 ≥ 100 mm', hold: true, hasMeasure: true, minVal: 100, maxVal: 300, measureUnit: 'mm' },
      { id: 2, text: '防水塗膜總塗佈厚度測厚檢核', standard: '乾膜厚度 ≥ 1.5 mm（分二至三道塗刷）', hold: true, hasMeasure: true, minVal: 1.5, maxVal: 5.0, measureUnit: 'mm' },
      { id: 3, text: '滿水蓄水試驗（樓板底及下層天花板目視檢漏）', standard: '蓄水深度 ≥ 5 cm，持續 ≥ 48 小時無任何滲漏', hold: true, hasMeasure: true, minVal: 48, maxVal: 168, measureUnit: '小時' }
    ]
  },
  {
    id: 'SC-CIV-04',
    code: 'YKE-CIV-EPX-01',
    template: 'civil',
    system: '機房地坪防水',
    title: 'MEP 機房 EPOXY 環氧樹脂地坪及油漆移交檢查表',
    specRef: '機房移交機電進場基準',
    items: [
      { id: 1, text: '機房地坪含水率檢測（施作 EPOXY 前）', standard: '水泥素地含水率 ≤ 8 %', hold: true, hasMeasure: true, minVal: 0, maxVal: 8, measureUnit: '%' },
      { id: 2, text: 'EPOXY 地坪平整度及設備基礎槽鋼周邊收邊', standard: '地坪平整度誤差 ≤ 2 mm/2m，無起泡脫層', hold: false, hasMeasure: true, minVal: 0, maxVal: 2, measureUnit: 'mm' },
      { id: 3, text: '機房牆面天花板油漆完工與鷹架淨空移交確認', standard: '無漏水壁癌、無鷹架阻擋設備吊裝定位動線', hold: true, hasMeasure: false }
    ]
  },
  {
    id: 'SC-CIV-05',
    code: 'YKE-CIV-CURT-01',
    template: 'civil',
    system: '外牆帷幕',
    title: '外牆帷幕百葉、預留套管及風雨氣密銜接自檢表',
    specRef: '帷幕與機電排氣百葉介面',
    items: [
      { id: 1, text: '外牆百葉有效通風面積率與防水導水槽確認', standard: '百葉開孔率 ≥ 50%，符合空調／排煙風量壓降需求', hold: true, hasMeasure: true, minVal: 50, maxVal: 95, measureUnit: '%' },
      { id: 2, text: '機電排氣風管與帷幕百葉內框氣密收邊及打膠', standard: '室外端防鳥網完整，內外打膠密封無滲雨', hold: true, hasMeasure: false }
    ]
  }
];

export function getTemplateMeta(templateId) {
  return EPC_TEMPLATES[templateId] || EPC_TEMPLATES.office_mep;
}

export function templateIncludes(activeTemplateId, itemTemplateId) {
  if (!activeTemplateId || activeTemplateId === 'epc_all') return true;
  if (!itemTemplateId) return true;
  return activeTemplateId === itemTemplateId;
}
