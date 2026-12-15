import { BOARD_FLOORS } from './config.js';
import { LIVE_SNAPSHOT } from './live-snapshot.js';
import { EXTRA_SELF_CHECK_TEMPLATES } from './templates.js';
import { INITIAL_BILLING_DATA } from './billing-data.js';

export const SELF_CHECK_TEMPLATES = [
  {
    id: 'SC-EL-01', code: 'YKE-QC-EL-01', template: 'office_mep', system: '電力系統', sysCode: 'EL',
    title: '電氣 EMT / RSG 導線管配管工程自主檢查表',
    specRef: '第16130章 導線管與線槽',
    items: [
      { id: 1, text: '管材廠牌、管徑、鍍鋅管厚及出廠證明核對送審資料', standard: '符合 SR 送審核定品牌，EMT/RSG 管壁無凹陷鏽蝕', hold: true },
      { id: 2, text: 'EMT 管路水平吊架固定間距實測', standard: 'EMT 水平固定間距 ≤ 1.5 m；彎頭兩側 30cm 內加設吊夾', hold: false, hasMeasure: true, minVal: 0.3, maxVal: 1.5, measureUnit: 'm' },
      { id: 3, text: 'EMT 管接頭止付螺絲扭斷確認與管口護套安裝', standard: '止付螺絲須鎖斷確認接地連續性；管端加裝護套', hold: true },
      { id: 4, text: '強電與弱電管路平行淨距檢查', standard: '平行淨距 ≥ 30 cm，交叉採金屬隔離', hold: false, hasMeasure: true, minVal: 30, maxVal: 500, measureUnit: 'cm' },
      { id: 5, text: '出線盒、八角盒高度放樣及防塵封蓋保護', standard: '高程誤差 ≤ ±5 mm，未穿線前封口防異物掉入', hold: false, hasMeasure: true, minVal: -5, maxVal: 5, measureUnit: 'mm誤差' }
    ]
  },
  {
    id: 'SC-EL-02', code: 'YKE-QC-EL-02', template: 'office_mep', system: '電力系統', sysCode: 'EL',
    title: '高低壓電纜拉設、壓接及絕緣阻抗檢查表',
    specRef: '第16120章 電線與電纜 / SR-16000-M-086',
    items: [
      { id: 1, text: '線材廠牌、芯數、線徑及耐熱/耐燃認證標籤核對', standard: '符合 CNS / 消防認證（耐燃耐熱線材）', hold: true },
      { id: 2, text: '電纜最小彎曲半徑與纜架固定綁紮間距', standard: '垂直纜架綁紮間距 ≤ 1.0 m', hold: false, hasMeasure: true, minVal: 0.2, maxVal: 1.0, measureUnit: 'm' },
      { id: 3, text: '端子油壓壓接模具號數與熱縮套管相色標示', standard: '相色 (R/S/T/N/G) 標示完整', hold: true },
      { id: 4, text: '絕緣阻抗測試 (Megger 500V / 1000V DC)', standard: '低壓幹線 ≥ 100 MΩ（校驗儀器有效期內）', hold: true, hasMeasure: true, minVal: 100, maxVal: 99999, measureUnit: 'MΩ' },
      { id: 5, text: '配線迴路編號牌掛設與相位測試', standard: '雙端掛設耐久編號牌，相序測試正確', hold: false }
    ]
  },
  {
    id: 'SC-EL-03', code: 'YKE-QC-EL-03', template: 'office_mep', system: '電力系統', sysCode: 'EL',
    title: '高低壓配電盤及匯流排 (Busway) 安裝自主檢查表',
    specRef: '第16440章 配電盤 / SR-16000-M-048 匯流排',
    items: [
      { id: 1, text: '機房土建移交、基礎槽鋼水平度誤差檢核', standard: '無漏水積水、基礎水平誤差 ≤ 2.0 mm', hold: true, hasMeasure: true, minVal: 0, maxVal: 2.0, measureUnit: 'mm' },
      { id: 2, text: '配電盤正面操作維修淨通道寬度實測', standard: '正面淨操作通道 ≥ 1.2 m', hold: false, hasMeasure: true, minVal: 1.2, maxVal: 10, measureUnit: 'm' },
      { id: 3, text: '匯流排 (Busway) 絕緣阻抗測試', standard: '相間與對地絕緣阻抗 ≥ 100 MΩ；螺栓扭力鎖固畫線', hold: true, hasMeasure: true, minVal: 100, maxVal: 99999, measureUnit: 'MΩ' },
      { id: 4, text: '穿越樓板之匯流排止水墩高度確認', standard: '四周止水墩高度 ≥ 100 mm 並預留防火阻火空間', hold: true, hasMeasure: true, minVal: 100, maxVal: 300, measureUnit: 'mm' },
      { id: 5, text: '盤體接地銅排與建築接地網雙點連接確認', standard: '接觸面無塗漆且壓接牢固', hold: false }
    ]
  },
  {
    id: 'SC-EL-04', code: 'YKE-QC-EL-04', template: 'office_mep', system: '電力系統', sysCode: 'EL',
    title: '柴油發電機及日用油槽系統安裝自主檢查表',
    specRef: 'SR-16000-M-011 / M-034 地下儲油槽與發電機',
    items: [
      { id: 1, text: '混凝土基座尺寸、避震彈簧安裝及機組水平度', standard: '機組水平度誤差 ≤ 1.0 mm/m', hold: true, hasMeasure: true, minVal: 0, maxVal: 1.0, measureUnit: 'mm/m' },
      { id: 2, text: '排煙管熱膨脹節與高溫矽酸鈣/岩棉保溫厚度', standard: '高溫岩棉保溫厚度 ≥ 50 mm，外覆鋁皮保護', hold: true, hasMeasure: true, minVal: 50, maxVal: 150, measureUnit: 'mm' },
      { id: 3, text: '供油／回油管焊接與氣密壓力試驗', standard: '油管試壓無滲漏（持壓 ≥ 5 kgf/cm²）', hold: true, hasMeasure: true, minVal: 5, maxVal: 15, measureUnit: 'kgf/cm²' },
      { id: 4, text: 'ATS 自動切換起動時間測試', standard: '市電斷電至發電機併聯供電 ≤ 10 秒', hold: true, hasMeasure: true, minVal: 1, maxVal: 10, measureUnit: '秒' }
    ]
  },
  {
    id: 'SC-EL-05', code: 'YKE-QC-EL-05', template: 'office_mep', system: '電力系統', sysCode: 'EL',
    title: '接地系統、接地電阻測試與避雷設施檢查表',
    specRef: '第16060章 接地系統',
    items: [
      { id: 1, text: '接地銅棒／結構主筋熱熔焊外觀與防鏽塗裝', standard: '包覆飽滿無氣孔裂紋，塗防鏽漆', hold: true },
      { id: 2, text: '電氣室、弱電機房接地銅排 (EGB/TGB) 隔離絕緣安裝', standard: '絕緣礙子固定牢固，附測試斷開點', hold: false },
      { id: 3, text: '三點式接地電阻實測值', standard: '一般電力/避雷 ≤ 10 Ω（弱電/資通 ≤ 5 Ω）', hold: true, hasMeasure: true, minVal: 0.1, maxVal: 10.0, measureUnit: 'Ω' }
    ]
  },
  {
    id: 'SC-HV-01', code: 'YKE-QC-HV-01', template: 'office_mep', system: '空調排煙', sysCode: 'HV',
    title: '空調冰水／冷卻水管配管及試壓自主檢查表',
    specRef: '第15105A章 空調用管材 / 第15110章 閥件',
    items: [
      { id: 1, text: '管材材質 (GIP-B / 無縫鋼管 / 不鏽鋼管) 與機械接頭廠牌確認', standard: '符合第15105A章及送審廠牌（Shurjoint）', hold: true },
      { id: 2, text: '立管固定部／活動部配置與防震軟管安裝檢查', standard: '依 M3-39 立管圖及釋疑 #227 設置固定點與避震支撐', hold: true },
      { id: 3, text: '端吸過濾器、多功能平衡閥與壓力錶座方向確認', standard: '過濾網拆洗空間足夠，閥門開關順暢', hold: false },
      { id: 4, text: '封板前靜水壓試驗加壓壓力實測', standard: '試驗壓力 ≥ 12.0 kgf/cm²（工作壓力 1.5 倍）', hold: true, hasMeasure: true, minVal: 12.0, maxVal: 22.0, measureUnit: 'kgf/cm²' },
      { id: 5, text: '水壓試驗持壓時間與終壓壓降確認', standard: '持壓 ≥ 120 分鐘且壓降 = 0 kgf/cm²', hold: true, hasMeasure: true, minVal: 120, maxVal: 1440, measureUnit: '分鐘' }
    ]
  },
  {
    id: 'SC-HV-02', code: 'YKE-QC-HV-02', template: 'office_mep', system: '空調排煙', sysCode: 'HV',
    title: '空調水管與冰水保溫工程自主檢查表',
    specRef: '第15080章 空調用保溫（及 #221 釋疑確認）',
    items: [
      { id: 1, text: '保溫材材質、阻燃等級核對及保溫厚度實測', standard: '封閉式彈性發泡保溫厚度 25 ~ 50 mm（依管徑）', hold: true, hasMeasure: true, minVal: 25, maxVal: 60, measureUnit: 'mm' },
      { id: 2, text: '試壓 WIR 合格簽認後方得進場包覆確認', standard: '須確認已完成試壓查驗後方可保溫', hold: true },
      { id: 3, text: '管吊架處高密度 PU 保溫管托與接縫膠合檢查', standard: '接縫錯開貼合緊密無冷橋結露', hold: true },
      { id: 4, text: '機房／戶外露明段不鏽鋼或鋁皮保護層施工', standard: '搭接順水方向，固定平整無銳角', hold: false }
    ]
  },
  {
    id: 'SC-HV-03', code: 'YKE-QC-HV-03', template: 'office_mep', system: '空調排煙', sysCode: 'HV',
    title: '空調風管（鍍鋅鐵皮／酚醛／螺旋風管）施工檢查表',
    specRef: '第15810A章 / 第15810B章 風管工程',
    items: [
      { id: 1, text: '風管板材厚度與進場材料查驗（嚴禁未驗先施作）', standard: '先完成進場材料查驗後方得組裝', hold: true },
      { id: 2, text: '矩形風管寬高比檢核與法蘭角碼氣密填膠', standard: '寬高比 ≤ 4.0（內緣矽利康密封）', hold: false, hasMeasure: true, minVal: 1.0, maxVal: 4.0, measureUnit: '寬高比' },
      { id: 3, text: '風管與大梁／消防撒水頭淨距及吊桿垂直度', standard: '不得撞梁或影響撒水頭防護半徑', hold: true },
      { id: 4, text: '防火風門溫度熔絲及檢修門尺寸確認', standard: '防火風門預留檢修門淨寬 ≥ 45 cm', hold: true, hasMeasure: true, minVal: 45, maxVal: 120, measureUnit: 'cm' }
    ]
  },
  {
    id: 'SC-HV-04', code: 'YKE-QC-HV-04', template: 'office_mep', system: '空調排煙', sysCode: 'HV',
    title: '冰水主機、泵浦、冷卻水塔及空調箱安裝檢查表',
    specRef: '第15131 / 15620 / 15640 / 15720 章',
    items: [
      { id: 1, text: '設備廠牌、型號、容量 (RT/CMH/LPM) 核對 100R2 規格及送審資料', standard: '與 SR-16000-M-015/029/032 通過型號一致', hold: true },
      { id: 2, text: '設備基座水平度與防震彈簧安裝檢核', standard: '水平度誤差 ≤ 1.5 mm/m', hold: true, hasMeasure: true, minVal: 0, maxVal: 1.5, measureUnit: 'mm/m' },
      { id: 3, text: '空調箱凝結水 P-Trap 水封高度實測', standard: '水封高度 ≥ 機內靜壓 + 50 mm（通常 ≥ 75 mm）', hold: true, hasMeasure: true, minVal: 75, maxVal: 300, measureUnit: 'mm' },
      { id: 4, text: '泵浦聯軸器雷射對心軸向／徑向偏差實測', standard: '聯軸器對心偏差 ≤ 0.05 mm', hold: true, hasMeasure: true, minVal: 0, maxVal: 0.05, measureUnit: 'mm' }
    ]
  },
  {
    id: 'SC-HV-05', code: 'YKE-QC-HV-05', template: 'office_mep', system: '空調排煙', sysCode: 'HV',
    title: '緊急排煙風機、排煙風管及排煙閘門自主檢查表',
    specRef: '第15810B / 15820 / 15832 章',
    items: [
      { id: 1, text: '排煙風管鐵皮厚度實測（≥ 1.2 ~ 1.6 mm）與耐火處理', standard: '加厚鐵皮 ≥ 1.2 mm 氣密接縫', hold: true, hasMeasure: true, minVal: 1.2, maxVal: 3.0, measureUnit: 'mm' },
      { id: 2, text: '緊急排煙閘門尺寸調整確認及動作無卡阻', standard: '開啟角度 ≥ 90°，符合附件五說明', hold: true, hasMeasure: true, minVal: 88, maxVal: 95, measureUnit: '度' },
      { id: 3, text: '手動啟動開關盒安裝高度實測', standard: '距離樓地板 0.8 ~ 1.5 m', hold: false, hasMeasure: true, minVal: 0.8, maxVal: 1.5, measureUnit: 'm' },
      { id: 4, text: '安全梯／特別安全梯正壓防煙差壓測試', standard: '梯間與居室壓差維持 25 ~ 50 Pa', hold: true, hasMeasure: true, minVal: 25, maxVal: 50, measureUnit: 'Pa' }
    ]
  },
  {
    id: 'SC-FW-01', code: 'YKE-QC-FW-01', template: 'office_mep', system: '消防系統', sysCode: 'FW',
    title: '自動撒水系統水平／立管配管及試壓自主檢查表',
    specRef: 'SR-16000-M-039/049/054 & 消防設置標準',
    items: [
      { id: 1, text: '管材鍍鋅鋼管 (GIP) 及機械接頭核對（嚴禁違規馬鞍接頭）', standard: '全區採用正規三通 / Shurjoint 機械三通', hold: true },
      { id: 2, text: '防晃支撐（橫向／縱向）最大間距檢核', standard: '主管每 ≤ 12 m 依消防規範設置防晃支撐', hold: false, hasMeasure: true, minVal: 1, maxVal: 12, measureUnit: 'm' },
      { id: 3, text: '撒水軟管彎曲半徑與固定夾鎖固確認', standard: '符合 SR-16000-M-039 核定彎曲半徑', hold: false },
      { id: 4, text: '封板前靜水壓強度試驗初壓實測', standard: '試驗壓力 ≥ 14.0 kgf/cm²（高壓區 ≥ 17.5）', hold: true, hasMeasure: true, minVal: 14.0, maxVal: 25.0, measureUnit: 'kgf/cm²' },
      { id: 5, text: '持壓 2 小時後壓降檢核', standard: '持壓 120 分鐘壓降 = 0 kgf/cm²', hold: true, hasMeasure: true, minVal: 0, maxVal: 0.1, measureUnit: 'kgf/cm²壓降' }
    ]
  },
  {
    id: 'SC-FW-02', code: 'YKE-QC-FW-02', template: 'office_mep', system: '消防系統', sysCode: 'FW',
    title: '室內消防栓箱及連結送水管配管自主檢查表',
    specRef: '消防安全設備設置標準',
    items: [
      { id: 1, text: '消防栓箱箱體預埋深度、水平度及水帶拉出順暢度', standard: '箱門與裝修完成面齊平', hold: false },
      { id: 2, text: '消防栓放水動水壓實測（減壓閥調整後）', standard: '放水壓力須控制於 1.7 ~ 7.0 kgf/cm²', hold: true, hasMeasure: true, minVal: 1.7, maxVal: 7.0, measureUnit: 'kgf/cm²' },
      { id: 3, text: '管網靜水壓試驗壓力檢核', standard: '試驗壓力 ≥ 14.0 kgf/cm² 持壓 2hr 無滲漏', hold: true, hasMeasure: true, minVal: 14.0, maxVal: 25.0, measureUnit: 'kgf/cm²' }
    ]
  },
  {
    id: 'SC-FW-03', code: 'YKE-QC-FW-03', template: 'office_mep', system: '消防系統', sysCode: 'FW',
    title: 'B5F 消防主泵浦、撒水泵浦及輔助泵浦檢查表',
    specRef: 'SR-16000-M-006 消防泵浦 / 竣工測試 T02',
    items: [
      { id: 1, text: '泵浦銘牌流量、揚程、馬力與消防認可書編號核對', standard: '取得內政部消防認可書，與送審 Rev.3 一致', hold: true },
      { id: 2, text: '吸水側頂平偏心異徑管及防震接頭安裝', standard: '防止氣鎖，設連成錶與隔離閥', hold: true },
      { id: 3, text: '締切運轉揚程比對（須 ≤ 額定揚程 140%）', standard: '締切揚程比 ≤ 140%', hold: true, hasMeasure: true, minVal: 100, maxVal: 140, measureUnit: '%' },
      { id: 4, text: '150% 超載出水量時揚程比例實測', standard: '150% 流量時揚程 ≥ 額定 65%', hold: true, hasMeasure: true, minVal: 65, maxVal: 100, measureUnit: '%' }
    ]
  },
  {
    id: 'SC-FE-01', code: 'YKE-QC-FE-01', template: 'office_mep', system: '消防系統', sysCode: 'FE',
    title: '火警受信總機、探測器、緊急廣播與避難燈檢查表',
    specRef: '消防設置標準 / SR-16000-M-086 耐燃耐熱線材',
    items: [
      { id: 1, text: '耐燃／耐熱電線（伸泰等核可廠牌）線徑與型式認可標籤', standard: '標示與出廠證明完全一致', hold: true },
      { id: 2, text: '探測器底座配線分離接續（不可共線跨接）', standard: '雙端子分離壓接確保斷線檢知機能', hold: true },
      { id: 3, text: '探測器與空調出風口水平淨距實測', standard: '距離空調出風口 ≥ 1.5 m', hold: false, hasMeasure: true, minVal: 1.5, maxVal: 20, measureUnit: 'm' },
      { id: 4, text: '緊急廣播音壓實測值', standard: '距離揚聲器 1m 處音壓 ≥ 75 dB（高於噪音 +15dB）', hold: true, hasMeasure: true, minVal: 75, maxVal: 120, measureUnit: 'dB' },
      { id: 5, text: '緊急照明／避難燈斷電蓄電池持續點燈時間', standard: '自動切換 ≤ 1 秒，持續點燈 ≥ 60 分鐘', hold: true, hasMeasure: true, minVal: 60, maxVal: 240, measureUnit: '分鐘' }
    ]
  },
  {
    id: 'SC-FE-02', code: 'YKE-QC-FE-02', template: 'office_mep', system: '弱電監控', sysCode: 'LC',
    title: '弱電網路、門禁 CCTV、無線電通信輔助及 BA 監控檢查表',
    specRef: 'SR-16000-M-041 SCADA / M-088 消防無線電',
    items: [
      { id: 1, text: '弱電機房線槽接地跨接銅編織線及防鼠封板', standard: '線槽接續處雙向跨接接地', hold: false },
      { id: 2, text: '光纖／Cat.6A 資訊線彎曲半徑與認證測試', standard: '彎曲半徑 ≥ 4 倍線徑，通過 Fluke 測試', hold: false },
      { id: 3, text: '地下室消防無線電通信輔助場強測試', standard: 'B1F~B5F 與 1F 防災中心對講清晰無盲區', hold: true }
    ]
  },
  {
    id: 'SC-PL-01', code: 'YKE-QC-PL-01', template: 'office_mep', system: '給排水', sysCode: 'PL',
    title: '給水／排水／污廢水配管及試水試壓自主檢查表',
    specRef: '給排水工程施工規範 / 查驗試壓矩陣',
    items: [
      { id: 1, text: '給水不鏽鋼壓接管插管畫線與專用測規檢測', standard: '壓接深度符合廠規畫線標記', hold: true },
      { id: 2, text: '給水系統靜水壓試驗壓力實測', standard: '給水試壓 ≥ 10.0 kgf/cm² 持壓 2hr 無壓降', hold: true, hasMeasure: true, minVal: 10.0, maxVal: 18.0, measureUnit: 'kgf/cm²' },
      { id: 3, text: '排水／污廢水水平管洩水坡度實測 (%)', standard: '洩水坡度須達 1.0% ~ 2.0%（1/100 ~ 1/50）', hold: true, hasMeasure: true, minVal: 1.0, maxVal: 5.0, measureUnit: '%' },
      { id: 4, text: '排水滿水試驗測試水頭高度（含立管塞氣球確認）', standard: '由最高排水點往上至少 3.3 m，持水無滲漏', hold: true, hasMeasure: true, minVal: 3.3, maxVal: 10.0, measureUnit: 'm' }
    ]
  },
  {
    id: 'SC-PL-02', code: 'YKE-QC-PL-02', template: 'office_mep', system: '給排水', sysCode: 'PL',
    title: '屋頂及各層虹吸式雨水排水系統施工自主檢查表',
    specRef: '虹吸雨水工程規範（協力廠：愛得力）',
    items: [
      { id: 1, text: 'HDPE 管材規格 (PN4/PN6) 與電熱熔接管件核對', standard: '管口刮削氧化層並清潔後電熱熔接', hold: true },
      { id: 2, text: '專用剛性導軌方鋼支架及錨定夾安裝確認', standard: '須使用專用方鋼導軌承受負壓振動', hold: true },
      { id: 3, text: '屋頂蓄水／滿水試驗持水時間檢核', standard: '滿水試驗無滲漏，排空負壓運作正常', hold: true, hasMeasure: true, minVal: 24, maxVal: 96, measureUnit: '小時' }
    ]
  },
  {
    id: 'SC-QA-01', code: 'YKE-QC-QA-01', template: 'office_mep', system: '防火填塞', sysCode: 'FS',
    title: '樓板及防火區劃牆貫穿部防火填塞工程檢查表',
    specRef: '建築技術規則防火區劃 / UL / CNS 耐火認證材料',
    items: [
      { id: 1, text: '防火填塞材料廠牌與 UL/CNS 系統編號對照管材類別', standard: '金屬管、PVC 管、電纜束、Busway 各依核定工法', hold: true },
      { id: 2, text: '貫穿孔隙清除木屑模板與基材乾燥潔淨確認', standard: '孔洞內無殘留雜物積水', hold: false },
      { id: 3, text: '防火泥／阻火發泡材填塞深度實測', standard: '填塞深度 ≥ 25 mm 並張貼施工識別貼紙', hold: true, hasMeasure: true, minVal: 25, maxVal: 200, measureUnit: 'mm' },
      { id: 4, text: '防火區劃貫穿點位編號造冊與完工前後照片比對', standard: '每處點位皆有施工前後照片備查', hold: true }
    ]
  }
];

export const ALL_SELF_CHECK_TEMPLATES = [
  ...SELF_CHECK_TEMPLATES,
  ...EXTRA_SELF_CHECK_TEMPLATES
];

export const WIR_TEMPLATES = [
  {
    id: 'WIR-M-WATER', prefix: 'WIR-YKE-M', title: '空調水平／立管配管及靜水壓試驗查驗單', system: '空調排煙', sysCode: 'HV',
    specCriterion: '試驗壓力 ≥ 工作壓力 1.5 倍（12.0 kgf/cm²），持壓 2 小時壓降 = 0',
    items: [
      { label: '試壓區段及管徑範圍確認', designVal: '依核定 M3 施工圖', unit: '' },
      { label: '設計工作壓力', designVal: '8.0', unit: 'kgf/cm²' },
      { label: '加壓試驗設定壓力', designVal: '12.0', unit: 'kgf/cm²' },
      { label: '持壓時間（至少 120 分鐘）', designVal: '120', unit: 'min' },
      { label: '2 小時後壓降容許值', designVal: '0.0', unit: 'kgf/cm²' },
      { label: '機械接頭/焊道目視滲漏檢查', designVal: '無滲水/滴漏', unit: '' }
    ]
  },
  {
    id: 'WIR-F-HYDRO', prefix: 'WIR-YKE-F', title: '消防撒水／消防栓管網水壓強度試驗查驗單', system: '消防系統', sysCode: 'FW',
    specCriterion: '試驗壓力 ≥ 14.0 kgf/cm²（高壓區 ≥ 17.5），持壓 2 小時無壓降滲漏',
    items: [
      { label: '查驗樓層及管網系統別', designVal: '撒水 / 消防栓 / 連結送水', unit: '' },
      { label: '機械接頭與管件廠牌檢查', designVal: 'Shurjoint / 無違規馬鞍接頭', unit: '' },
      { label: '試驗加壓初壓值', designVal: '14.5', unit: 'kgf/cm²' },
      { label: '持壓時間', designVal: '120', unit: 'min' },
      { label: '終壓讀值與壓降差', designVal: '14.5 (ΔP=0)', unit: 'kgf/cm²' }
    ]
  },
  {
    id: 'WIR-P-DRAIN', prefix: 'WIR-YKE-P', title: '給排水配管試壓、排水滿水(3.3m)及通球試驗查驗單', system: '給排水', sysCode: 'PL',
    specCriterion: '給水試壓 ≥ 10 kgf/cm²；排水滿水 ≥ 3.3m 持水無滲漏；通球直徑 ≥ 管徑 2/3',
    items: [
      { label: '給水管靜水試壓初壓 / 終壓', designVal: '10.0 / 10.0', unit: 'kgf/cm²' },
      { label: '排水管坡度實測 (1/50 ~ 1/100)', designVal: '≥ 1/100', unit: '坡度' },
      { label: '排水滿水測試水頭高度（最高點起算）', designVal: '3.3', unit: 'm' },
      { label: '通球試驗球徑與通過率', designVal: '100% 順暢通過', unit: '%' }
    ]
  },
  {
    id: 'WIR-E-MEGGER', prefix: 'WIR-YKE-E', title: '電力幹線／匯流排絕緣阻抗 (Megger) 查驗單', system: '電力系統', sysCode: 'EL',
    specCriterion: '1000V DC 高阻計測試相間及對地絕緣阻抗 ≥ 100 MΩ',
    items: [
      { label: '儀器型號與 TAF 校驗有效期限', designVal: '有效期內', unit: '' },
      { label: '測試施加電壓', designVal: '1000', unit: 'VDC' },
      { label: 'L1-L2 / L2-L3 / L3-L1 相間絕緣阻抗', designVal: '≥ 100', unit: 'MΩ' },
      { label: 'L1/L2/L3/N 對地 (E) 絕緣阻抗', designVal: '≥ 100', unit: 'MΩ' }
    ]
  },
  {
    id: 'WIR-FS-STOP', prefix: 'WIR-YKE-FS', title: '排煙風門連動與貫穿部防火填塞查驗單', system: '防火填塞', sysCode: 'QA',
    specCriterion: '防火填塞深度 ≥ 25 mm 符合 UL/CNS 工法；排煙閘門動作順暢',
    items: [
      { label: '防火區劃樓層與管道間位置', designVal: '全貫穿孔位', unit: '' },
      { label: 'UL/CNS 阻火材料廠牌批號', designVal: '符合送審', unit: '' },
      { label: '背襯岩棉與防火泥覆蓋深度', designVal: '≥ 25', unit: 'mm' },
      { label: '防火風門／排煙閘門動作測試', designVal: '順暢定位', unit: '' }
    ]
  },
  {
    id: 'WIR-FAT', prefix: 'WIR-YKE-FAT', title: '主要機電設備出廠廠驗 (FAT) 會驗紀錄單', system: '電力系統', sysCode: 'QA',
    specCriterion: '外觀尺寸、保護電驛、絕緣耐壓、運轉電流/噪音振動符合合約規範',
    items: [
      { label: '設備廠牌、出廠序號與送審書一致', designVal: '100% 符合', unit: '' },
      { label: '耐壓測試 / 絕緣阻抗測試', designVal: '無閃絡擊穿', unit: '' },
      { label: '額定負載三相電流平衡度', designVal: '偏差 ≤ 5%', unit: '%' },
      { label: '振動速度與噪音分貝值實測', designVal: '符合規範 dB(A)', unit: 'dB(A)' }
    ]
  },
  {
    id: 'WIR-FIRE-5SYS', prefix: 'WIR-YKE-FS5', title: '消防竣工五系統火警聯動模擬測試查驗單', system: '消防系統', sysCode: 'FE',
    specCriterion: '五系統聯動（停空調/開排煙/降捲門/解門禁/迫降電梯）通過率須達 100%',
    items: [
      { label: '火警探測器動作與受信總機位址顯示', designVal: '100% 準確', unit: '' },
      { label: '聯動 1：HVAC 空調箱與送風機自動切斷', designVal: '100% 停機', unit: '' },
      { label: '聯動 2：緊急排煙閘門開啟暨排煙風機啟動', designVal: '風速/風量達標', unit: '' },
      { label: '聯動 3：防火鐵捲門下降／門禁釋放／電梯迫降', designVal: '全部動作', unit: '' }
    ]
  }
];

export const SPEC_REFERENCE = {
  chapters: [
    { chap: '第15068章', title: '板式熱交換器', sys: '空調排煙', keyPoint: '設計壓力 10~16 kgf/cm²，SUS316 波紋板片，進出口設溫度計、壓力錶及洩水閥' },
    { chap: '第15071章', title: '消音器／消音箱', sys: '空調排煙', keyPoint: '鍍鋅鋼板外殼 + 玻璃棉穿孔護網吸音材，發電機排煙消音箱需核重吊裝' },
    { chap: '第15080章', title: '空調用保溫（水管保溫）', sys: '空調排煙', keyPoint: '封閉式彈性發泡保溫材（25~50 mm 依管徑及 #221 釋疑確認），防結露包覆' },
    { chap: '第15105A章', title: '空調用管材（GIP-B / 不鏽鋼 / 機械接頭）', sys: '空調排煙', keyPoint: '依管徑選用 SCH40 / GIP-B / SUS304，機械接頭與送審廠牌一致' },
    { chap: '第15110章', title: '空調閥件、平衡閥、膨脹水箱、防震軟管', sys: '空調排煙', keyPoint: '多功能平衡閥附壓差測試口；端吸過濾器附排污球閥；防震軟管耐壓 ≥ 16 kgf/cm²' },
    { chap: '第15131章', title: '冰水及冷卻水泵浦', sys: '空調排煙', keyPoint: 'IE3/IE4 高效馬達，CWP 耐壓 25 bar / CHP 耐壓 16 bar，彈簧變位 ≥ 25 mm' },
    { chap: '第15620章', title: '磁浮離心式冰水主機', sys: '空調排煙', keyPoint: '無油磁浮變頻壓縮機，IPLV 符合綠建築與 LEED 能效基準，BACnet/Modbus 整合' },
    { chap: '第15640章', title: '冷卻水塔（超低噪音白煙防止型）', sys: '空調排煙', keyPoint: 'RF 屋頂設置，具備消霧白煙防止盤管及超低噪音風扇，耐候 FRP 結構' },
    { chap: '第15810A/B章', title: '空調風管 & 緊急排煙風管', sys: '空調排煙', keyPoint: '空調採螺旋/金屬/酚醛保溫風管；排煙風管加厚鐵皮 ≥ 1.2mm 氣密處理' },
    { chap: '第15820章', title: '防火風門、排煙閘門、逆止風門', sys: '空調排煙', keyPoint: '防火風門含 72°C/280°C 溫度熔絲及檢修門；排煙閘門依附件五調整開口尺寸' },
    { chap: '第15832章', title: '消防排煙軸流風機 & 發電機進排風機', sys: '空調排煙', keyPoint: '20HP/40HP 軸流直結式，耐熱 250~300°C 運轉，東元測試室三相電流平衡合格' },
    { chap: '第07840章', title: '防火區劃貫穿部阻火填塞材料', sys: '防火填塞', keyPoint: '雙液型發泡材／預埋截火套管／Hilti 系統工法，填塞深度 ≥ 25 mm' }
  ],
  pressureSpecs: [
    { sys: '消防撒水／消防栓系統', pipe: '鍍鋅鋼管 GIP / 滾溝機械接頭', testP: '≥ 14.0 kgf/cm²（工作壓力 1.5 倍）', hold: '2 小時壓降 = 0', insulation: '不需保溫' },
    { sys: '空調冰水管（15A ~ 50A）', pipe: 'GIP-B / 無縫鋼管', testP: '12.0 ~ 15.0 kgf/cm²', hold: '2 小時壓降 = 0', insulation: '橡膠發泡 25mm ~ 32mm' },
    { sys: '空調冰水管（65A ~ 300A）', pipe: '碳鋼管 / 無縫鋼管', testP: '12.0 ~ 16.0 kgf/cm²', hold: '2 小時壓降 = 0', insulation: '橡膠發泡 38mm ~ 50mm（機房加鋁皮）' },
    { sys: '空調凝結水排水管', pipe: 'PVC-E / 鍍鋅鋼管', testP: '滿水試驗（水位不降）', hold: '24 小時無滲漏', insulation: '橡膠發泡 13mm ~ 19mm 防結露' },
    { sys: '自來水給水／熱水系統', pipe: '304 不鏽鋼壓接管 / 銅管', testP: '≥ 10.0 kgf/cm²', hold: '2 小時壓降 = 0', insulation: '熱水管 25mm；露明給水 13mm' },
    { sys: '污廢水／雨水排水系統', pipe: 'PVC / 鑄鐵管 / HDPE 虹吸管', testP: '滿水 3.3m + 通球試驗（2/3 管徑）', hold: '24 小時無滲漏', insulation: '依圖說防結露或隔音包覆' }
  ],
  fireTests22: [
    { id: 'T01', sys: '消防水', item: '全棟 B5F~R3F 管網靜水壓強度試驗', criteria: '≥ 14 kgf/cm² 持壓 2hr 壓降 = 0' },
    { id: 'T02', sys: '消防水', item: 'B5F 消防主泵＆撒水泵性能曲線測試', criteria: '締切 ≤ 140% 揚程；150% 流量 ≥ 65% 揚程' },
    { id: 'T03', sys: '消防水', item: '屋頂／最遠點消防栓放水壓力與水量測試', criteria: '放水壓力 1.7~7.0 kgf/cm²，出水量 ≥ 130~260 L/min' },
    { id: 'T04', sys: '消防水', item: '撒水系統末端查驗閥放水暨流水檢知警報', criteria: '開啟後 90 秒內警報響起且壓力降觸發穩壓/主泵' },
    { id: 'T05', sys: '排煙', item: '機械排煙風量暨排煙閘門啟動測試', criteria: '實測排煙風量 ≥ 設計風量（100% 以上）' },
    { id: 'T06', sys: '排煙', item: '安全梯間／特別安全梯正壓防煙差壓測試', criteria: '梯間與居室壓差維持 25~50 Pa（開門風速 ≥ 0.75 m/s）' },
    { id: 'T07', sys: '消防電', item: '火警探測器（加煙／定溫／光電分離）感度測試', criteria: '各迴路區分鳴動與受信總機準確定位' },
    { id: 'T08', sys: '消防電', item: '緊急廣播音壓與分層優先廣播功能測試', criteria: '音壓 ≥ 75 dB（樓層雜音 + 15 dB 以上）' },
    { id: 'T09', sys: '消防電', item: '避難方向指示燈暨緊急照明蓄電池切換時間', criteria: '斷電自動切換 ≤ 1 秒，點燈持續 ≥ 60 分鐘' },
    { id: 'T10', sys: '緊急電源', item: 'B2F 發電機自動起動及 ATS 切換測試', criteria: '市電斷電後 10 秒內完成併聯供電至消防負載' },
    { id: 'T11', sys: '防火聯動', item: '五系統火警聯動整合功能測試', criteria: '停空調／開排煙／降捲門／解門禁／電梯迫降 100% 通過' },
    { id: 'T12', sys: '輔助通信', item: '地下樓層消防無線電通信輔助系統測試', criteria: 'B1F~B5F 與 1F 防災中心對講清晰無盲區' }
  ],
  meetings: [
    { name: '上構／下構工程協調會', day: '每週二', time: '10:00 / 14:00', host: '達欣工程' },
    { name: '產險案＿機電例行會議', day: '每週三', time: '10:00-11:00', host: '達欣工程' },
    { name: '產險案＿專案督導會議', day: '每週三', time: '13:30-14:30', host: '達欣 / PCM' },
    { name: '室內裝修施工例會', day: '每週四', time: '10:00-11:00', host: '匯僑設計' },
    { name: '施工管理週會', day: '每週五', time: '09:00-10:00', host: '達欣 / 富邦' }
  ]
};

export function buildSeedState() {
  const pressureFloors = ['B5F', 'B4F', 'B3F', 'B2F', 'B1F', ...[...BOARD_FLOORS].reverse()];
  const pressureSystems = ['消防水平', '空調水水平', '空調排水', '給排水水平', '消防立管', '空調立管'];
  const pressureMatrix = [];
  pressureFloors.forEach((fl) => {
    const isB = fl.startsWith('B');
    const n = isB ? 0 : parseInt(fl, 10);
    pressureSystems.forEach((sys) => {
      let status = '未施作';
      let actualDate = '';
      let plannedDate = '2026/12/20';
      let wirNo = '';
      if (!isB && n >= 3 && n <= 8) {
        status = 'OK';
        actualDate = '2026/11/25';
        plannedDate = '2026/11/20';
        wirNo = `WIR-YKE-${sys === '消防水平' ? 'F' : 'M'}-00${n}`;
      } else if (!isB && n >= 9 && n <= 12) {
        status = (sys === '空調水水平' || sys === '消防水平') ? 'OK' : '試壓中';
        plannedDate = '2026/12/05';
        actualDate = status === 'OK' ? '2026/12/03' : '';
      } else if (!isB && n >= 13 && n <= 16) {
        status = sys === '消防水平' ? '試壓中' : '未施作';
        plannedDate = '2026/12/15';
      }
      pressureMatrix.push({
        id: `PM-${fl}-${sys}`,
        floor: fl,
        scope: sys.includes('立管') ? '立管' : '水平管',
        system: sys,
        plannedDate,
        actualDate,
        status,
        wirNo,
        note: '',
        updatedAt: '2026/12/09 20:30'
      });
    });
  });

  const diaries = (Array.isArray(LIVE_SNAPSHOT.diariesFromGmail) && LIVE_SNAPSHOT.diariesFromGmail.length)
    ? LIVE_SNAPSHOT.diariesFromGmail
    : [
      {
        id: 'DIARY-2026-12-10',
        date: '2026-12-10',
        weatherAM: '多雲',
        weatherPM: '晴',
        workStatus: '正常施工',
        workforce: {},
        machinery: ['電動高空作業車 (剪刀車)', '管道電動試壓泵'],
        workDone: '由 Gmail YKE出工比對匯入每日廠商出工明細。',
        issues: '',
        tomorrowPlan: '',
        reporter: 'Gmail YKE出工比對 自動匯入',
        photos: [],
        updatedAt: '2026/12/15 09:45'
      }
    ];

  const selfChecks = [
    {
      id: 'SC-REC-SAMPLE-01',
      code: 'YKE-QC-HV-01',
      templateId: 'SC-HV-01',
      title: '空調冰水／冷卻水管配管及試壓自主檢查表',
      system: '空調排煙',
      floor: '10F',
      location: '10F 空調機房及 AB 區主幹管',
      vendor: '樺憶空調',
      subVendor: '洋基工程',
      date: '2026-12-09',
      stage: ['施工完成'],
      createdBy: '孫開明',
      items: SELF_CHECK_TEMPLATES[5].items.map((it) => ({
        ...it,
        result: '✓',
        measuredValue: it.hasMeasure ? (it.measureUnit === 'kgf/cm²' ? '12.5' : '120') : '',
        actual: '管材核對 Shurjoint 接頭無誤，持壓 12.5 kgf/cm² 2 小時壓降為 0',
        photo: ''
      })),
      failCount: 0,
      status: '合格',
      inspector: '孫開明',
      reviewer: '張之謙',
      inspectorSig: '',
      reviewerSig: '',
      updatedAt: '2026/12/09 11:20'
    }
  ];

  const inspections = [
    {
      id: 'WIR-SAMPLE-01',
      wirNo: 'WIR-YKE-M-011',
      title: '空調水平／立管配管及靜水壓試驗查驗單',
      system: '空調排煙',
      floor: '9F-12F',
      date: '2026-12-03',
      inspector: '機電監造／品管會驗',
      instrumentNo: 'TAF-PG-018（校驗有效至 2027/06）',
      result: 'OK 合格',
      items: WIR_TEMPLATES[0].items.map((it) => ({ ...it, actualVal: it.designVal, pass: 'OK' })),
      notes: '9F-12F 冰水管靜水壓 12.0 kgf/cm² 持壓 2 小時無壓降滲漏，核准進入保溫作業。',
      signature: '',
      updatedAt: '2026/12/03 16:40'
    }
  ];

  const demoDefects = [
    {
      id: 'NCR-1150331-01',
      ncrNo: '喻富缺字第 1150331-01 號',
      source: '業主/監造 NCR',
      system: '消防系統',
      floor: '16F',
      location: '16F 消防水平配管',
      vendor: '森築工程',
      description: '16F 消防水平配管發現部分分歧採用馬鞍接頭，與核定規範圖說（機械三通）不符，須拆除更換。',
      dueDate: '2026-12-18',
      status: '改善中',
      fixNote: '17F 以上與立管均已改用正規機械三通；16F 排定本週五切換改正並拍照銷案。',
      closedDate: '',
      beforePhoto: '',
      afterPhoto: '',
      updatedAt: '2026/12/08 14:20'
    },
    {
      id: 'NCR-1150514-01',
      ncrNo: '喻富缺字第 1150514-01 號',
      source: '現場介面追蹤',
      system: '給排水',
      floor: 'B2F',
      location: 'B2F 複壁排水管路',
      vendor: '旭恩工程',
      description: 'B2F 複壁排水管路局部阻塞，須以高壓水刀疏通並重新通球測試確認暢通。',
      dueDate: '2026-12-12',
      status: '未改善',
      fixNote: '已備妥高壓清洗機，待區域淨空後排定疏通並會驗。',
      closedDate: '',
      beforePhoto: '',
      afterPhoto: '',
      updatedAt: '2026/12/07 10:00'
    },
    {
      id: 'NCR-1150521-01',
      ncrNo: '喻富缺字第 1150521-01 號',
      source: '現場查驗紀錄',
      system: '空調排煙',
      floor: '7F-8F',
      location: '7F-8F 空調排水坡度',
      vendor: '樺憶空調',
      description: '7F-8F 空調凝結水排水橫管局部洩水坡度不足 1/100，已調整吊架高程並完成滿水複驗。',
      dueDate: '2026-12-05',
      status: '已改善',
      fixNote: '現場已依規範調整坡度至 1/80 並滿水測試無積水，監造複驗銷案。',
      closedDate: '2026-12-04',
      beforePhoto: '',
      afterPhoto: '',
      updatedAt: '2026/12/04 17:10'
    }
  ];

  const defects = [
    ...(LIVE_SNAPSHOT.realNcrDefects || []),
    ...demoDefects
  ];

  const recipients = [
    { '群組': '專案負責', '單位/系統': '專案總負責人', '姓名': '張瑋哲', 'Email': '', '預設副本': '否' },
    { '群組': '施工主辦', '單位/系統': '空調/給排水/虹吸/排煙/保溫', '姓名': '張之謙', 'Email': '', '預設副本': '否' },
    { '群組': '施工主辦', '單位/系統': '電力/弱電/Busway', '姓名': '劉宏凱', 'Email': '', '預設副本': '否' },
    { '群組': '施工主辦', '單位/系統': '消防水/消防電/防火填塞', '姓名': '陳威翰', 'Email': '', '預設副本': '否' },
    { '群組': '品管安衛', '單位/系統': '品管/查驗/NCR', '姓名': '孫開明', 'Email': '', '預設副本': '是' },
    { '群組': '設計主辦', '單位/系統': '空調/排煙/保溫設計', '姓名': '邱子容', 'Email': '', '預設副本': '是' },
    { '群組': '設計主辦', '單位/系統': '給排水/虹吸設計', '姓名': '彭鈺欣', 'Email': '', '預設副本': '是' },
    { '群組': '設計主辦', '單位/系統': '消防水/消防電/防火填塞設計', '姓名': '洪珮瑄', 'Email': '', '預設副本': '是' },
    { '群組': '設計主辦', '單位/系統': '電力設計', '姓名': '蕭政毅', 'Email': '', '預設副本': '是' },
    { '群組': '設計主辦', '單位/系統': '弱電設計', '姓名': '鄭亦盛', 'Email': '', '預設副本': '是' }
  ];

  return {
    boardRows: LIVE_SNAPSHOT.boardRows,
    basementRows: LIVE_SNAPSHOT.basementRows,
    floorPlansMeta: [],
    historyRows: LIVE_SNAPSHOT.historyRows,
    meetings: LIVE_SNAPSHOT.meetings,
    todos: LIVE_SNAPSHOT.todos,
    groupUpdates: LIVE_SNAPSHOT.groupUpdates,
    todayHighlights: LIVE_SNAPSHOT.todayHighlights,
    calendarEvents: LIVE_SNAPSHOT.calendarEvents || [],
    vendorLaborLogs: LIVE_SNAPSHOT.vendorLaborLogs || [],
    submittals: LIVE_SNAPSHOT.submittals || [],
    qaItems: LIVE_SNAPSHOT.qaItems || [],
    blockers: LIVE_SNAPSHOT.blockers || [],
    docsCatalog: LIVE_SNAPSHOT.docsCatalog,
    equipSpecs: LIVE_SNAPSHOT.equipSpecs,
    floorEquipment: LIVE_SNAPSHOT.floorEquipment || [],
    adminAuditItems: LIVE_SNAPSHOT.adminAuditItems,
    auditLogs: [
      {
        備份時間: '2026/12/15 18:30',
        工作表: '系統初始化',
        鍵值: 'Y2225701-v4.4',
        動作: '全面整合 12/15 正式出工人數與廠商日期矩陣、工程計價百分比與三個月預測、阻礙批次銷案與平面巡查缺失定位照片',
        操作角色: '管理者',
        操作者: '系統建置',
        變更前舊值: 'v4.3.0 快照',
        變更後新值: 'v4.4.0 計價模擬・出工矩陣・圖面筆跡銷案就緒'
      }
    ],
    diaries,
    billing: JSON.parse(JSON.stringify(INITIAL_BILLING_DATA)),
    selfChecks,
    inspections,
    defects,
    pressureMatrix,
    planNotes: [],
    overlayProjects: [],
    recipients,
    mailLogs: [],
    offlineQueue: []
  };
}
