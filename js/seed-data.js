import { BOARD_COLUMNS, BOARD_FLOORS } from './config.js';

export const SELF_CHECK_TEMPLATES = [
  {
    id: 'SC-EL-01',
    code: 'YKE-QC-EL-01',
    system: '電力系統',
    sysCode: 'EL',
    title: '電氣 EMT / RSG 導線管配管工程自主檢查表',
    specRef: '第16130章 導線管與線槽',
    items: [
      { id: 1, text: '管材廠牌、管徑、鍍鋅管厚及出廠證明核對送審資料', standard: '符合 SR 送審核定品牌，EMT/RSG 管壁無凹陷鏽蝕', hold: true },
      { id: 2, text: '管路固定吊架間距與膨脹螺絲鎖固狀況', standard: 'EMT 管水平固定間距 ≤ 1.5m；垂直 ≤ 2.0m；彎頭兩側 30cm 內加設吊夾', hold: false },
      { id: 3, text: 'EMT 管接頭止付螺絲扭斷確認與管口護套安裝', standard: '止付螺絲須鎖斷確認接地連續性；管端加裝護套防刮線', hold: true },
      { id: 4, text: '穿越結構伸縮縫或沉陷縫之可撓性金屬軟管預留', standard: '預留足夠伸縮餘裕並附獨立吊支撐', hold: false },
      { id: 5, text: '強電與弱電管路平行／交叉淨距及識別標示', standard: '平行淨距 ≥ 30cm，交叉採金屬隔離；管身依系統色帶標示', hold: false },
      { id: 6, text: '出線盒、八角盒高度放樣及防塵封蓋保護', standard: '依圖面高程放樣誤差 ≤ ±5mm，未穿線前封口防異物掉入', hold: false }
    ]
  },
  {
    id: 'SC-EL-02',
    code: 'YKE-QC-EL-02',
    system: '電力系統',
    sysCode: 'EL',
    title: '高低壓電纜拉設、壓接及絕緣阻抗檢查表',
    specRef: '第16120章 電線與電纜',
    items: [
      { id: 1, text: '線材廠牌、芯數、線徑及耐熱/耐燃認證標籤核對', standard: '符合 CNS / 消防認證（如 SR-16000-M-086 耐燃耐熱線材）', hold: true },
      { id: 2, text: '拉線前管內清掃與潤滑劑使用檢查', standard: '不得使用油性或腐蝕絕緣皮之潤滑劑', hold: false },
      { id: 3, text: '線徑彎曲半徑與纜架固定綁紮間距檢查', standard: '電纜最小彎曲半徑 ≥ 外徑 8~12 倍；垂直纜架每隔 1.0m 綁紮', hold: false },
      { id: 4, text: '端子油壓壓接模具號數與熱縮套管絕緣包覆', standard: '壓接模數符合端子規格，相色(R/S/T/N/G)標示完整', hold: true },
      { id: 5, text: '絕緣阻抗測試 (Megger 500V / 1000V DC)', standard: '低壓幹線 ≥ 100 MΩ（最低規範 ≥ 1~5 MΩ）；校驗儀器在有效期內', hold: true },
      { id: 6, text: '配線迴路編號牌掛設與相位測試', standard: '雙端掛設耐久編號牌，相序測試正確無短路/接地故障', hold: false }
    ]
  },
  {
    id: 'SC-EL-03',
    code: 'YKE-QC-EL-03',
    system: '電力系統',
    sysCode: 'EL',
    title: '高低壓配電盤及匯流排 (Busway) 安裝自主檢查表',
    specRef: '第16440章 配電盤 / SR-16000-M-048 匯流排',
    items: [
      { id: 1, text: '機房土建移交、基礎槽鋼水平度及防水門檻確認', standard: '無漏水積水、油漆完成、基礎水平誤差 ≤ ±2mm', hold: true },
      { id: 2, text: '配電盤防震固定螺栓鎖固與維修空間淨距核對', standard: '正面淨操作通道 ≥ 1.2m，固定螺栓加彈簧墊片及防鬆標記', hold: false },
      { id: 3, text: '匯流排 (Busway) 絕緣測試與接頭力矩扳手鎖固', standard: '螺栓鎖固扭力依原廠規格並畫線標記；絕緣阻抗 ≥ 100 MΩ', hold: true },
      { id: 4, text: '穿越樓板之匯流排防水墩與防火填塞預留確認', standard: '四周止水墩高度 ≥ 10cm 並保留防火阻火填塞空間', hold: true },
      { id: 5, text: '盤體接地銅排與建築接地網雙點連接確認', standard: '接地線徑符合圖說，接觸面無塗漆且壓接牢固', hold: false },
      { id: 6, text: '盤面儀表、斷路器額定容量及單線圖標示牌檢查', standard: '銘牌中英文對照清楚，迴路名稱與最新竣工圖一致', hold: false }
    ]
  },
  {
    id: 'SC-EL-04',
    code: 'YKE-QC-EL-04',
    system: '電力系統',
    sysCode: 'EL',
    title: '柴油發電機及日用油槽系統安裝自主檢查表',
    specRef: 'SR-16000-M-011 / M-034 地下儲油槽與發電機',
    items: [
      { id: 1, text: '混凝土基座尺寸、避震彈簧安裝及中心線定位確認', standard: '避震器壓縮量均勻，機組水平度誤差 ≤ 1mm/m', hold: true },
      { id: 2, text: '排煙管熱膨脹節、防震軟管及高溫矽酸鈣/岩棉保溫', standard: '表面防護鋁皮包覆完整，與可燃物淨距 ≥ 15cm', hold: true },
      { id: 3, text: '供油管／回油管焊接與氣密／油密試壓確認', standard: '無滲漏，閥門流向與洩油盤溢流警報接線完成', hold: true },
      { id: 4, text: '進排氣百葉、電動風門連動及降噪消音箱銜接檢查', standard: '起動時進排氣風門 100% 連動開啟，防漏風密封良好', hold: false },
      { id: 5, text: '起動電瓶電壓、冷卻水液位及機油量檢查', standard: '浮充電壓正常，ATS 自動切換時間 ≤ 10 秒', hold: false }
    ]
  },
  {
    id: 'SC-EL-05',
    code: 'YKE-QC-EL-05',
    system: '電力系統',
    sysCode: 'EL',
    title: '接地系統、接地電阻測試與避雷設施檢查表',
    specRef: '第16060章 接地系統',
    items: [
      { id: 1, text: '接地銅棒／結構主筋焊接（熱熔焊）外觀檢查', standard: '熱熔焊包覆飽滿無氣孔裂紋，敲除焊渣後塗防鏽漆', hold: true },
      { id: 2, text: '電氣室、弱電機房接地銅排 (EGB/TGB) 隔離絕緣安裝', standard: '絕緣礙子固定牢固，附測試斷開點端子', hold: false },
      { id: 3, text: '屋頂避雷針／導線與女兒牆接地測試箱連接確認', standard: '全棟導通測試良好，接點防水防鏽', hold: false },
      { id: 4, text: '三點式接地電阻量測紀錄', standard: '第三種/特種接地依規範 ≤ 10 Ω（弱電/資通 ≤ 1~5 Ω）', hold: true }
    ]
  },
  {
    id: 'SC-HV-01',
    code: 'YKE-QC-HV-01',
    system: '空調排煙',
    sysCode: 'HV',
    title: '空調冰水／冷卻水管配管及支吊架自主檢查表',
    specRef: '第15105A章 空調用管材 / 第15110章 閥件',
    items: [
      { id: 1, text: '管材材質 (GIP-B / 無縫鋼管 / 不鏽鋼管) 與機械接頭廠牌確認', standard: '符合第15105A章及送審廠牌（如 Shurjoint 機械接頭）', hold: true },
      { id: 2, text: '立管固定部／活動部配置與防震軟管安裝檢查', standard: '依 M3-39 立管施工圖及釋疑 #227 設置固定點與避震支撐', hold: true },
      { id: 3, text: '吊架間距、防鏽塗裝及管線與梁/風管淨距確認', standard: '不與電氣盤及風管衝突；焊接處除鏽後塗兩道防鏽漆', hold: false },
      { id: 4, text: '高點自動排氣閥及低點洩水閥設置位置檢查', standard: '可操作維護空間充足，閥柄方向便於檢修', hold: false },
      { id: 5, text: '端吸過濾器 (Y型過濾器)、多功能平衡閥及溫度壓力計預留座', standard: '過濾器網蓋預留拆卸空間，錶座朝向走道便於讀取', hold: false },
      { id: 6, text: '管路水壓試壓（封板／保溫前完成）', standard: '試驗壓力達設計工作壓力 1.5 倍（且 ≥ 10 kgf/cm²），持壓 2 小時壓降為 0', hold: true }
    ]
  },
  {
    id: 'SC-HV-02',
    code: 'YKE-QC-HV-02',
    system: '空調排煙',
    sysCode: 'HV',
    title: '空調水管與冰水保溫工程自主檢查表',
    specRef: '第15080章 空調用保溫（及 #221 釋疑確認）',
    items: [
      { id: 1, text: '保溫材材質、密度、防火阻燃等級及管徑對應厚度核對', standard: '符合第15080章與 #221 釋疑核定厚度（依管徑 19mm~50mm）', hold: true },
      { id: 2, text: '試壓查驗合格簽認後始得進場保溫確認', standard: '必須於水壓測試 WIR 合格後方可包覆保溫', hold: true },
      { id: 3, text: '管吊架處保溫木塊 (或高密度 PU 管托) 安裝', standard: '管托厚度與保溫層齊平，避免冷橋結露滴水', hold: true },
      { id: 4, text: '保溫縱向／環向接縫密合與專用膠水黏貼膠帶包覆', standard: '接縫錯開貼合緊密無縫隙；閥件以可拆式保溫盒包覆', hold: false },
      { id: 5, text: '機房／戶外露明段不鏽鋼或鋁皮保護層施工', standard: '搭接順水方向，鉚釘固定平整無銳角', hold: false }
    ]
  },
  {
    id: 'SC-HV-03',
    code: 'YKE-QC-HV-03',
    system: '空調排煙',
    sysCode: 'HV',
    title: '空調風管（鍍鋅鐵皮／酚醛／螺旋風管）施工檢查表',
    specRef: '第15810A章 / 第15810B章 風管工程',
    items: [
      { id: 1, text: '鍍鋅鋼板板厚、法蘭型式及酚醛板材進場材料查驗', standard: '先完成進場材料查驗後方得組裝（避免未驗先施作 NCR）', hold: true },
      { id: 2, text: '風管角鐵法蘭螺栓間距、墊片與角碼氣密填膠', standard: '法蘭四角完整鎖固，內緣矽利康密封不漏風', hold: false },
      { id: 3, text: '風管與大梁、消防撒水頭、照明燈具淨距及吊桿垂直度', standard: '不得撞梁或影響撒水頭防護半徑；吊桿垂直無歪斜', hold: true },
      { id: 4, text: '帆布防震軟接、風量調節風門 (VD) 及防火風門安裝', standard: 'VD 軸心標記開度方向，防火風門預留檢修門 (≥ 45×45cm)', hold: true },
      { id: 5, text: '風口位置放樣與天花板整合確認', standard: '避開梁側遮擋送回風（防撞梁回風短路）', hold: false }
    ]
  },
  {
    id: 'SC-HV-04',
    code: 'YKE-QC-HV-04',
    system: '空調排煙',
    sysCode: 'HV',
    title: '冰水主機、泵浦、冷卻水塔及空調箱安裝檢查表',
    specRef: '第15131 / 15620 / 15640 / 15720 章',
    items: [
      { id: 1, text: '設備廠牌、型號、容量 (RT/CMH/LPM) 核對送審資料', standard: '核對 SR-16000-M-015/029/032 通過型號與銘牌一致', hold: true },
      { id: 2, text: '混凝土基座養護完成及防震器／惰性塊安裝水平確認', standard: '水平度誤差 ≤ ±1.5mm/m，防震螺絲預留運作間隙', hold: true },
      { id: 3, text: '空調箱凝結水排水存水彎 (P-Trap) 水封深度檢查', standard: '負壓段水封高度 ≥ 機內靜壓 + 50mm，坡度順暢無積水', hold: true },
      { id: 4, text: '泵浦聯軸器雷射對心與管路防震軟管無應力承受', standard: '配管重量由獨立吊架承受，不可壓迫泵浦法蘭', hold: false },
      { id: 5, text: '水冷式設備物理水處理及自動加藥旁通管線接續', standard: '依第15187章配置採樣閥及流量開關', hold: false }
    ]
  },
  {
    id: 'SC-HV-05',
    code: 'YKE-QC-HV-05',
    system: '空調排煙',
    sysCode: 'HV',
    title: '緊急排煙風機、排煙風管及排煙閘門自主檢查表',
    specRef: '第15810B / 15820 / 15832 章',
    items: [
      { id: 1, text: '排煙風管鐵皮厚度（≥ 1.2~1.6mm）與耐火包覆檢查', standard: '依消防法規及圖說採用加厚鐵皮並做氣密滿焊/防火墊片', hold: true },
      { id: 2, text: '緊急排煙閘門尺寸調整確認及檢修孔預留', standard: '符合附件五排煙閘門尺寸調整說明；閘門動作無卡阻', hold: true },
      { id: 3, text: '手動啟動開關盒安裝高度及標示牌確認', standard: '距離樓地板 0.8m~1.5m，標示明確', hold: false },
      { id: 4, text: '排煙風機耐熱電源線及運轉電流／風量實測', standard: '依第15832章及消防查驗標準風量 ≥ 設計值且馬達不過載', hold: true }
    ]
  },
  {
    id: 'SC-FW-01',
    code: 'YKE-QC-FW-01',
    system: '消防水系統',
    sysCode: 'FW',
    title: '自動撒水系統水平／立管配管及試壓自主檢查表',
    specRef: 'SR-16000-M-039/049/054/061 & 消防設置標準',
    items: [
      { id: 1, text: '管材鍍鋅鋼管 (GIP) 及溝槽機械接頭進場核對', standard: '禁止違規使用馬鞍接頭（應採用正規三通/機械三通）', hold: true },
      { id: 2, text: '管路吊架、防晃支撐（橫向／縱向）設置位置', standard: '主管末端及每 12m 依 NFPA/台灣消防規範設防晃支撐', hold: false },
      { id: 3, text: '撒水軟管彎曲半徑與固定夾固定牢固檢查', standard: '符合 SR-16000-M-039 核定彎曲半徑與固定架鎖附力矩', hold: false },
      { id: 4, text: '末端查驗閥及減壓閥組配置與壓力錶讀值確認', standard: '減壓閥組設旁通與前後隔離閥，檢修操作便利', hold: true },
      { id: 5, text: '管網靜水壓強度試壓（封板前全棟分層執行）', standard: '試驗壓力 ≥ 14 kgf/cm²（或最高使用壓力 1.5 倍），持壓 2 小時壓降 = 0', hold: true }
    ]
  },
  {
    id: 'SC-FW-02',
    code: 'YKE-QC-FW-02',
    system: '消防水系統',
    sysCode: 'FW',
    title: '室內消防栓箱及連結送水管配管自主檢查表',
    specRef: '消防安全設備設置標準',
    items: [
      { id: 1, text: '消防栓箱箱體預埋深度、水平度及雙開門開啟角度', standard: '箱門與裝修完成面齊平，水帶轉盤拉出順暢無阻礙', hold: false },
      { id: 2, text: '放水壓力調整閥及送水口單向止回閥流向檢查', standard: '放水壓力控制於 1.7~7.0 kgf/cm² 之間；標示牌完整', hold: true },
      { id: 3, text: '立管焊接／機械接頭及塗裝（紅漆標示）完成度', standard: '噴漆均勻無流淚污損，貫穿樓板防火填塞確實', hold: false },
      { id: 4, text: '靜水壓試驗及屋頂／各層最遠點放水壓力測試', standard: '持壓 2 小時無滲漏；放水壓力與出水量符合消防局查驗基準', hold: true }
    ]
  },
  {
    id: 'SC-FW-03',
    code: 'YKE-QC-FW-03',
    system: '消防水系統',
    sysCode: 'FW',
    title: 'B5F 消防主泵浦、撒水泵浦及輔助泵浦檢查表',
    specRef: 'SR-16000-M-006 消防泵浦 / 竣工測試項目 T02',
    items: [
      { id: 1, text: '泵浦銘牌流量、揚程、馬力與消防認可書編號核對', standard: '取得內政部消防認可書，與送審 Rev.3 圖說相符', hold: true },
      { id: 2, text: '泵浦吸水側偏心大小頭（平頂安裝防氣鎖）及避震接頭', standard: '吸水端水平管採頂平偏心異徑管，設壓力複合錶', hold: true },
      { id: 3, text: '循環測試管路、流量計及洩壓閥安裝檢查', standard: '設有自動啟動壓力開關及手動／緊急電源切換盤', hold: false },
      { id: 4, text: '泵浦締切運轉、100% 額定及 150% 超載性能測試', standard: '締切揚程 ≤ 額定 140%；150% 流量時揚程 ≥ 額定 65%', hold: true }
    ]
  },
  {
    id: 'SC-FE-01',
    code: 'YKE-QC-FE-01',
    system: '消防電/弱電',
    sysCode: 'FE',
    title: '火警受信總機、探測器、緊急廣播與避難燈檢查表',
    specRef: '消防設置標準 / SR-16000-M-086 耐燃耐熱線材',
    items: [
      { id: 1, text: '耐燃／耐熱電線（伸泰等核可廠牌）線徑與認證標籤核對', standard: '標示與出廠證明、耐熱耐燃型式認可書完全一致', hold: true },
      { id: 2, text: '探測器底座配線分離接續（不可共線跨接）檢查', standard: '每顆探測器採輸入/輸出兩條端子壓接，確保斷線檢知機能', hold: true },
      { id: 3, text: '探測器與空調出風口（≥1.5m）及牆梁淨距（≥0.6m）檢查', standard: '符合各類場所消防設置標準距離規定', hold: false },
      { id: 4, text: '緊急照明燈、出口標示燈及甲乙梯避難指示燈安裝測試', standard: '切換緊急電源後照度符合法規且持續時間達標', hold: true },
      { id: 5, text: '防災中心五系統火警聯動模擬測試', standard: '火警訊號→停空調/開排煙/降防火鐵捲門/解門禁/迫降電梯 100% 動作', hold: true }
    ]
  },
  {
    id: 'SC-FE-02',
    code: 'YKE-QC-FE-02',
    system: '消防電/弱電',
    sysCode: 'LC',
    title: '弱電網路、門禁 CCTV、無線電通信輔助及 BA 監控檢查表',
    specRef: 'SR-16000-M-041 SCADA / M-088 消防無線電',
    items: [
      { id: 1, text: '各層弱電機房線槽 (Cable Tray) 接地跨接及防塵保護', standard: '線槽接續處加裝接地銅編織線；出入口封板防鼠防塵', hold: false },
      { id: 2, text: '弱電光纖及 Cat.6A 資訊線拉設張力與標籤系統', standard: '雙端標示機櫃/埠號，彎曲半徑 ≥ 4 倍線徑', hold: false },
      { id: 3, text: '地下室消防無線電通信輔助系統洩波電纜與中繼器測試', standard: '依消防查驗基準全區場強覆蓋測試合格', hold: true },
      { id: 4, text: 'BA 中央監控 DDC 控制箱電源及感測器點位接線確認', standard: 'DI/DO/AI/AO 點位迴路查線完成，通訊協定無誤', hold: false }
    ]
  },
  {
    id: 'SC-PL-01',
    code: 'YKE-QC-PL-01',
    system: '給排水/虹吸',
    sysCode: 'PL',
    title: '給水／排水／污廢水配管及試水試壓自主檢查表',
    specRef: '給排水工程施工規範 / 查驗試壓矩陣',
    items: [
      { id: 1, text: '給水不鏽鋼壓接管擴口／壓接深度畫線確認', standard: '插管前畫定位線，壓接後以專用測規檢測合格', hold: true },
      { id: 2, text: '排水／污廢水 PVC/鑄鐵管坡度（1/50 ~ 1/100）及清潔口配置', standard: '不得逆坡積水；轉彎處採用大曲率彎頭或 Y 型三通', hold: true },
      { id: 3, text: '衛生器具預留口高程與牆面垂直距放樣核對', standard: '配合室裝磁磚完成面放樣，誤差 ≤ ±3mm', hold: false },
      { id: 4, text: '排水通球試驗與滿水／靜水試壓檢查', standard: '給水試壓 ≥ 10 kgf/cm² 持壓 2hr 無壓降；排水滿水 24hr 無滲漏', hold: true }
    ]
  },
  {
    id: 'SC-PL-02',
    code: 'YKE-QC-PL-02',
    system: '給排水/虹吸',
    sysCode: 'PL',
    title: '屋頂及各層虹吸式雨水排水系統施工自主檢查表',
    specRef: '虹吸雨水工程規範（協力廠：愛得力）',
    items: [
      { id: 1, text: 'HDPE 管材規格 (PN4/PN6) 與電熱熔接管件核對', standard: '管口刮削氧化層並清潔後始可進行電熱熔接', hold: true },
      { id: 2, text: '虹吸雨水斗防水層緊密壓合與過濾整流罩安裝', standard: '雨水斗周邊無漏水，整流葉片水平穩固', hold: true },
      { id: 3, text: '專用剛性導軌方鋼支架及錨定夾安裝間距檢查', standard: '須使用專用方鋼導軌承受負壓振動，不得以普通圓吊桿替代', hold: true },
      { id: 4, text: '屋頂蓄水／灌水滿水試驗（或壓力試驗）紀錄', standard: '接頭無任何滲漏且排放無負壓異常抖動', hold: true }
    ]
  },
  {
    id: 'SC-QA-01',
    code: 'YKE-QC-QA-01',
    system: '品管/防火填塞',
    sysCode: 'FS',
    title: '樓板及防火區劃牆貫穿部防火填塞工程檢查表',
    specRef: '建築技術規則防火區劃 / UL / CNS 耐火認證材料',
    items: [
      { id: 1, text: '防火填塞材料廠牌、UL/CNS 系統編號與管材類別對照確認', standard: '金屬管、PVC 管、電纜束、匯流排分別對應核定系統工法', hold: true },
      { id: 2, text: '貫穿孔隙內雜物模板清除與基材乾燥潔淨檢查', standard: '孔洞內無殘留木屑模板或積水油污', hold: false },
      { id: 3, text: '岩棉背襯填塞密實度與防火泥／阻火膨脹膠塗佈厚度', standard: '填塞深度與表層塗抹厚度達 UL 工法要求（標示施工識別貼紙）', hold: true },
      { id: 4, text: '防火區劃貫穿點位編號建檔與完工前後照片比對', standard: '每處貫穿點位皆有施工前／中／後照片備查', hold: true }
    ]
  }
];

export const WIR_TEMPLATES = [
  {
    id: 'WIR-M-WATER',
    prefix: 'WIR-YKE-M',
    title: '空調水平／立管配管及靜水壓試驗查驗單',
    system: '空調排煙',
    sysCode: 'HV',
    specCriterion: '試驗壓力 ≥ 工作壓力 1.5 倍（標準 10~15 kgf/cm²），持壓 2 小時壓降 = 0 kgf/cm²',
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
    id: 'WIR-F-HYDRO',
    prefix: 'WIR-YKE-F',
    title: '消防撒水／消防栓管網水壓強度試驗查驗單',
    system: '消防水系統',
    sysCode: 'FW',
    specCriterion: '試驗壓力 ≥ 14.0 kgf/cm²（高壓區 ≥ 17.5 kgf/cm²），持壓 2 小時無壓降滲漏',
    items: [
      { label: '查驗樓層及管網系統別', designVal: '撒水 / 消防栓 / 連結送水', unit: '' },
      { label: '機械接頭與管件廠牌檢查', designVal: 'Shurjoint / 無違規馬鞍接頭', unit: '' },
      { label: '試驗加壓初壓值', designVal: '14.5', unit: 'kgf/cm²' },
      { label: '持壓時間', designVal: '120', unit: 'min' },
      { label: '終壓讀值與壓降差', designVal: '14.5 (ΔP=0)', unit: 'kgf/cm²' },
      { label: '防晃支撐與吊架間距查驗', designVal: '合格', unit: '' }
    ]
  },
  {
    id: 'WIR-P-DRAIN',
    prefix: 'WIR-YKE-P',
    title: '給排水配管試壓、排水滿水及通球試驗查驗單',
    system: '給排水/虹吸',
    sysCode: 'PL',
    specCriterion: '給水試壓 ≥ 10 kgf/cm² 持壓 2hr；排水滿水 24hr 無滲漏；通球直徑 ≥ 管徑 2/3',
    items: [
      { label: '給水管靜水試壓初壓 / 終壓', designVal: '10.0 / 10.0', unit: 'kgf/cm²' },
      { label: '排水管坡度實測 (1/50 ~ 1/100)', designVal: '≥ 1/100', unit: '坡度' },
      { label: '排水管滿水試驗持水時間', designVal: '24', unit: 'hr' },
      { label: '通球試驗球徑與通過率', designVal: '100% 順暢通過', unit: '%' },
      { label: '清潔口與存水彎預留高度', designVal: '符合圖說', unit: '' }
    ]
  },
  {
    id: 'WIR-E-MEGGER',
    prefix: 'WIR-YKE-E',
    title: '電力幹線／匯流排絕緣阻抗 (Megger) 查驗單',
    system: '電力系統',
    sysCode: 'EL',
    specCriterion: '500V/1000V DC 高阻計測試相間及對地絕緣阻抗 ≥ 100 MΩ（最低規範 ≥ 5 MΩ）',
    items: [
      { label: '儀器型號與 TAF 校驗有效期限', designVal: '有效期內', unit: '' },
      { label: '測試施加電壓', designVal: '1000', unit: 'VDC' },
      { label: 'L1-L2 / L2-L3 / L3-L1 相間絕緣阻抗', designVal: '≥ 100', unit: 'MΩ' },
      { label: 'L1/L2/L3/N 對地 (E) 絕緣阻抗', designVal: '≥ 100', unit: 'MΩ' },
      { label: '線材/匯流排接頭扭力與相色標記', designVal: '鎖固畫線完成', unit: '' }
    ]
  },
  {
    id: 'WIR-FS-STOP',
    prefix: 'WIR-YKE-FS',
    title: '排煙風門連動與貫穿部防火填塞查驗單',
    system: '品管/防火填塞',
    sysCode: 'QA',
    specCriterion: '防火填塞厚度符合 UL/CNS 核定工法；排煙閘門開啟角度 ≥ 90° 無漏煙卡阻',
    items: [
      { label: '防火區劃樓層與管道間位置', designVal: '全貫穿孔位', unit: '' },
      { label: 'UL/CNS 阻火材料廠牌批號', designVal: '符合送審', unit: '' },
      { label: '背襯岩棉與防火泥覆蓋厚度', designVal: '≥ 25', unit: 'mm' },
      { label: '防火風門／排煙閘門動作測試', designVal: '順暢定位', unit: '' }
    ]
  },
  {
    id: 'WIR-FAT',
    prefix: 'WIR-YKE-FAT',
    title: '主要機電設備出廠廠驗 (FAT) 會驗紀錄單',
    system: '品管/防火填塞',
    sysCode: 'QA',
    specCriterion: '外觀尺寸、保護電驛、絕緣耐壓、運轉電流/噪音振動均須符合合約章節規範',
    items: [
      { label: '設備廠牌、出廠序號與送審書一致', designVal: '100% 符合', unit: '' },
      { label: '耐壓測試 / 絕緣阻抗測試', designVal: '無閃絡擊穿', unit: '' },
      { label: '額定負載連續運轉三相電流平衡度', designVal: '偏差 ≤ 5%', unit: '%' },
      { label: '振動速度與噪音分貝值實測', designVal: '符合規範 dB(A)', unit: 'dB(A)' }
    ]
  },
  {
    id: 'WIR-FIRE-5SYS',
    prefix: 'WIR-YKE-FS5',
    title: '消防竣工五系統火警聯動模擬測試查驗單',
    system: '消防電/弱電',
    sysCode: 'FE',
    specCriterion: '依《消防機關辦理建築物消防安全設備審查及查驗作業基準》聯動通過率須達 100%',
    items: [
      { label: '測試區劃與火警探測器動作確認', designVal: '受信總機準確顯示位址', unit: '' },
      { label: '聯動 1：HVAC 空調箱與送風機自動切斷', designVal: '100% 停機', unit: '' },
      { label: '聯動 2：緊急排煙閘門開啟暨排煙風機啟動', designVal: '風速/風量達標', unit: '' },
      { label: '聯動 3：防火鐵捲門兩段式下降及安全防夾', designVal: '定位緊閉', unit: '' },
      { label: '聯動 4：電梯迫降避難層暨門禁自動釋放', designVal: '全部釋放/迫降', unit: '' }
    ]
  }
];

export const SPEC_REFERENCE = {
  chapters: [
    { chap: '第15068章', title: '板式熱交換器', sys: '空調', keyPoint: '設計壓力 10~16 kgf/cm²，不鏽鋼 316 波紋板片，進出口設溫度計、壓力錶及洩水閥' },
    { chap: '第15071章', title: '消音器／消音箱', sys: '空調', keyPoint: '鍍鋅鋼板外殼 + 玻璃棉穿孔護網吸音材，插入損失與氣流再生噪音須符合 NC 曲線' },
    { chap: '第15080章', title: '空調用保溫（水管保溫）', sys: '保溫', keyPoint: '封閉式彈性發泡保溫材（含 #221 釋疑確認厚度），防結露並以 PVC/鋁皮防護' },
    { chap: '第15105A章', title: '空調用管材（GIP-B / 不鏽鋼 / 機械接頭）', sys: '空調', keyPoint: '依管徑選用 SCH40 / GIP-B / 304不鏽鋼管，溝槽機械接頭須與送審廠牌一致' },
    { chap: '第15110章', title: '空調閥件、平衡閥、膨脹水箱、防震軟管', sys: '空調', keyPoint: '多功能平衡閥附壓差測試口；端吸過濾器附排污球閥；防震軟管耐壓 ≥ 16 kgf/cm²' },
    { chap: '第15131章', title: '冰水及冷卻水泵浦', sys: '空調', keyPoint: '高效能馬達 IE3/IE4，機械軸封耐壓，基座防震彈簧靜態變位 ≥ 25mm' },
    { chap: '第15620章', title: '磁浮離心式冰水主機', sys: '空調', keyPoint: '無油磁浮變頻壓縮機，IPLV 須符合綠建築與 LEED 能效基準，BACnet/Modbus 通訊整合' },
    { chap: '第15640章', title: '冷卻水塔（超低噪音白煙防止型）', sys: '空調', keyPoint: 'RF 屋頂設置，具備消霧白煙防止盤管及超低噪音風扇，耐候 FRP 結構' },
    { chap: '第15810A/B章', title: '空調風管 & 緊急排煙風管', sys: '空調/排煙', keyPoint: '一般空調採螺旋/金屬/酚醛保溫風管；排煙風管加厚鐵皮並做氣密與防火處理' },
    { chap: '第15820章', title: '防火風門、排煙閘門、逆止風門', sys: '排煙', keyPoint: '防火風門含 72°C/280°C 溫度熔絲及檢修門；排煙閘門配合 #5 附件調整開口尺寸' },
    { chap: '第15832章', title: '消防排煙軸流風機 & 發電機進排風機', sys: '排煙', keyPoint: '耐熱 250°C~300°C 連續運轉 30~60 分鐘，經東元/原廠測試室廠驗三相電流平衡合格' }
  ],
  pressureSpecs: [
    { sys: '消防撒水／消防栓系統', pipe: '鍍鋅鋼管 GIP / 滾溝機械接頭', testP: '≥ 14.0 kgf/cm²（工作壓力 1.5 倍）', hold: '2 小時壓降 = 0', insulation: '不需保溫（防凍或特殊段除外）' },
    { sys: '空調冰水管（15A ~ 50A）', pipe: 'GIP-B / 無縫鋼管', testP: '10.0 ~ 15.0 kgf/cm²（工作壓力 1.5 倍）', hold: '2 小時壓降 = 0', insulation: '橡膠發泡 25mm ~ 32mm（依 #221 釋疑）' },
    { sys: '空調冰水管（65A ~ 300A）', pipe: '碳鋼管 / 無縫鋼管', testP: '12.0 ~ 16.0 kgf/cm²（工作壓力 1.5 倍）', hold: '2 小時壓降 = 0', insulation: '橡膠發泡 38mm ~ 50mm（機房加鋁皮）' },
    { sys: '空調凝結水排水管', pipe: 'PVC-E / 鍍鋅鋼管', testP: '滿水試驗（水位不降）', hold: '24 小時無滲漏', insulation: '橡膠發泡 13mm ~ 19mm 防結露' },
    { sys: '自來水給水／熱水系統', pipe: '304 不鏽鋼壓接管 / 銅管', testP: '10.0 kgf/cm²（工作壓力 1.5 倍）', hold: '2 小時壓降 = 0', insulation: '熱水管保溫 25mm；露明給水防結露 13mm' },
    { sys: '污廢水／雨水排水系統', pipe: 'PVC / 鑄鐵管 / HDPE 虹吸管', testP: '滿水試驗 + 通球試驗（2/3 管徑）', hold: '24 小時無滲漏', insulation: '橫幹管採防結露或隔音包覆（依圖說）' }
  ],
  fireTests22: [
    { id: 'T01', sys: '消防水', item: '全棟 B5F~R3F 管網靜水壓強度試驗', criteria: '≥ 14 kgf/cm² 持壓 2hr 壓降 = 0' },
    { id: 'T02', sys: '消防水', item: 'B5F 消防主泵＆撒水泵性能曲線測試', criteria: '締切 ≤ 140% 揚程；150% 流量 ≥ 65% 揚程' },
    { id: 'T03', sys: '消防水', item: '屋頂／最遠點消防栓放水壓力與水量測試', criteria: '靜水/動水壓 1.7~7.0 kgf/cm²，出水量 ≥ 130~260 L/min' },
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
    { name: '上構／下構工程協調會', day: '每週二', time: '10:00 / 14:00', host: '總包 (達欣)' },
    { name: '產險案＿機電例行會議', day: '每週三', time: '10:00-11:00', host: '總包 (達欣)' },
    { name: '產險案＿專案督導會議', day: '每週三', time: '13:30-14:30', host: '總包 / PCM' },
    { name: '室內裝修施工例會', day: '每週四', time: '10:00-11:00', host: '平行包 (匯僑)' },
    { name: '施工管理週會', day: '每週五', time: '09:00-10:00', host: '總包 / 業主' }
  ]
};

function makeFloorSchedule(floorNum) {
  if (floorNum <= 7) {
    return { s1: '已完成', s2: '已完成', s3: '11/15~11/25', s4: '11/26~12/05' };
  }
  if (floorNum <= 14) {
    return { s1: '11/20~11/28', s2: '11/29~12/06', s3: '12/07~12/12', s4: '12/13~12/18' };
  }
  if (floorNum <= 21) {
    return { s1: '12/01~12/06', s2: '12/07~12/12', s3: '12/13~12/18', s4: '12/19~12/24' };
  }
  return { s1: '12/09~12/14', s2: '12/15~12/18', s3: '12/19~12/23', s4: '' };
}

function makeFloorStatus(floorNum, zone, area) {
  if (floorNum <= 6) {
    if (area === '廁所') return '單面板未完成';
    return '已完工';
  }
  if (floorNum <= 10) {
    if (area === '電氣室' || area === '弱電機房') return '待查驗';
    if (area === '廁所') return '介面卡關';
    return '已完工';
  }
  if (floorNum <= 16) {
    if (area === '空調機房') return '機電配管中';
    if (area === '辦公區') return '機電配管中';
    if (area === '電氣室') return '單面板未完成';
    return '機電配管未完成';
  }
  if (floorNum <= 22) {
    if (area === '空調機房') return '機電配管中';
    if (area === '電氣室') return '單面板未完成';
    return '排程待進場';
  }
  if (area === '空調機房') return '機電配管中';
  return '排程待進場';
}

export function buildSeedState() {
  const boardRows = [];
  BOARD_FLOORS.forEach((fl) => {
    const num = parseInt(fl, 10) || 1;
    const sched = makeFloorSchedule(num);
    BOARD_COLUMNS.forEach((col) => {
      const status = makeFloorStatus(num, col.zone, col.area);
      let note = '';
      if (status === '介面卡關') note = '12/08 現場人員：輕隔間單封待總包確認時程';
      else if (status === '單面板未完成') note = '12/08 現場人員：單面板待補封後機電進場放樣';
      else if (status === '待查驗') note = '12/08 品管：已排定 WIR 試壓暨配管查驗';
      boardRows.push({
        '樓層': fl,
        '分區': col.zone,
        '區域': col.area,
        '目前現況': status,
        '達欣單面板': sched.s1,
        '洋基機電配管': sched.s2,
        '達欣雙面板': sched.s3,
        '達欣油漆': sched.s4,
        '備註': note,
        '照片連結': '',
        '更新時間': '2026/12/09 09:30',
        '更新者': '範例資料'
      });
    });
  });

  const basementRooms = [
    ['B1F', '電錶室', '2026/10/30', '油漆未完成', '預計電盤進場定位前完成油漆修補'],
    ['B1F', '電盤', '2026/11/29', '介面卡關', '滲水檢修中，待止水完成後施作 Busway'],
    ['B1F', '電信室', '2026/11/30', '油漆未完成', '需放樣戶外引入管路套管位置'],
    ['B1F', '排氣機房', '2026/11/30', '未移交', '鷹架未拆，待總包拆除後移交'],
    ['B2F', '發電機室', '未定', '未移交', '待取土口結構回補完成後辦理機房移交'],
    ['B2F', '電盤(東北)', '未定', '未移交', '配合 B2F 取土口回補進度排定設備吊裝'],
    ['B2F', '電盤(西北)', '2026/11/25', '油漆完成', '具備電盤進場定位條件'],
    ['B2F', '排氣機房', '未定', '未移交', '鷹架尚待拆除'],
    ['B3F', '電盤(東北)', '排程中', '排程待移交', '預計本週安排電盤定位'],
    ['B3F', '電盤(西北)', '排程中', '排程待移交', '配合垂直幹線 Busway 對位放樣'],
    ['B3F', '排氣機房', '未定', '未移交', '鷹架尚待拆除'],
    ['B4F', '電盤(西北)', '排程中', '排程待移交', '機電前置吊架先行施工'],
    ['B4F', '排氣機房', '未定', '未移交', '排程待移交'],
    ['B5F', '消防機房', '排程中', '排程待移交', '消防主泵基座放樣核對（要徑項目）'],
    ['B5F', '冰水機房', '排程中', '排程待移交', '主機基礎預埋及吊裝動線檢核'],
    ['B5F', '雨水機房', '排程中', '排程待移交', '浮球液位計及揚水泵管路前置'],
    ['B5F', '自來水箱', '排程中', '排程待移交', '進出水管穿牆套管複測'],
    ['B5F', '排氣機房', '未定', '未移交', '未移交'],
    ['13F', '消防機房', '排程中', '排程待移交', '中繼消防減壓閥組規劃進場'],
    ['13F', '中繼空調機房', '排程中', '排程待移交', '板式熱交換器基座尺寸複核'],
    ['RF', '冷卻水塔', '2026/12/10', '機電配管中', '冷卻水塔吊裝前置與基礎螺栓檢查'],
    ['1F', '戶外油槽', '2026/11/15', '機電配管', '輸油管線保護套管與偵漏線施工中']
  ];

  const basementRows = basementRooms.map(([fl, area, handover, status, note]) => ({
    '樓層': fl,
    '區域': area,
    '土建移交時間': handover,
    '目前現況': status,
    '備註': note,
    '照片連結': '',
    '更新時間': '2026/12/09 09:30',
    '更新者': '範例資料'
  }));

  const historyRows = [
    { '更新時間': '2026/12/09 09:20', '樓層': '10F', '區域': 'MEP機房-空調機房', '目前現況': '機電配管中', '單面板排程': '已完成', '機電配管排程': '進行中', '雙面板/後續': '12/12 查驗', '備註': '10F 空調水管保溫進場施作', '照片連結': '', '更新者': '範例資料' },
    { '更新時間': '2026/12/08 17:40', '樓層': 'B2F', '區域': '電盤(西北)', '目前現況': '油漆完成', '單面板排程': '2026/11/25', '機電配管排程': '', '雙面板/後續': '', '備註': '油漆查驗合格，準備盤體定位', '照片連結': '', '更新者': '範例資料' },
    { '更新時間': '2026/12/08 15:10', '樓層': '8F', '區域': 'AB區-辦公區', '目前現況': '已完工', '單面板排程': '已完成', '機電配管排程': '已完成', '雙面板/後續': '已完成', '備註': '水平管試壓 WIR 查驗合格', '照片連結': '', '更新者': '範例資料' }
  ];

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
        updatedAt: '2026/12/09 09:30'
      });
    });
  });

  const diaries = [
    {
      id: 'DIARY-2026-12-09',
      date: '2026-12-09',
      weatherAM: '多雲',
      weatherPM: '晴',
      workStatus: '正常施工',
      workforce: {
        '電力配管配線工': 8,
        '空調冰水管工': 6,
        '風管組立工': 5,
        '保溫工': 4,
        '消防撒水/栓管工': 7,
        '給排水配管工': 5
      },
      machinery: ['電動高空作業車 (剪刀車)', '管道電動試壓泵', '滾溝機 / 套牙機'],
      workDone: '1. 10F 空調冰水管保溫進場包覆施工。\n2. 15F–18F 消防撒水支管與機械接頭安裝，同步查核禁止馬鞍接頭。\n3. B2F 電盤室(西北)定位放樣及槽鋼水平檢核。\n4. 9F–12F 給排水立管接續與試水前置檢查。',
      issues: '1. B1F 電盤室仍有滲水情形，影響 Busway 匯流排施作，已於例會提請總包優先處理止水。\n2. 3F/4F/11F 廁所輕隔間單面板未完成，待總包提供確切進場時程。\n3. 19F 帷幕百葉尚未安裝完成，排氣風管暫無法銜接。',
      tomorrowPlan: '1. 12/10 RF 屋頂冷卻水塔吊裝作業及安全管制。\n2. 13F–16F 消防水平管靜水壓試壓準備（14.5 kgf/cm²）。\n3. B1F 電錶室電盤進場前置清理。',
      reporter: '機電現場工程師',
      photos: [],
      updatedAt: '2026/12/09 17:30'
    }
  ];

  const selfChecks = [
    {
      id: 'SC-REC-SAMPLE-01',
      code: 'YKE-QC-HV-01',
      templateId: 'SC-HV-01',
      title: '空調冰水／冷卻水管配管及支吊架自主檢查表',
      system: '空調排煙',
      floor: '10F',
      location: '10F 空調機房及 AB 區主幹管',
      vendor: '空調水協力商',
      subVendor: '機電工程處',
      date: '2026-12-09',
      stage: ['施工中', '施工完成'],
      items: SELF_CHECK_TEMPLATES[5].items.map((it) => ({
        ...it,
        result: '○',
        actual: '管材核對 Shurjoint 接頭無誤，持壓 12 kgf/cm² 2 小時壓降為 0',
        photo: ''
      })),
      failCount: 0,
      status: '合格',
      inspector: '機電品管人員',
      reviewer: '施工主辦',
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

  const defects = [
    {
      id: 'NCR-1150331-01',
      ncrNo: '喻富缺字第 1150331-01 號',
      source: '業主/監造 NCR',
      system: '消防水系統',
      floor: '16F',
      location: '16F 消防水平配管',
      vendor: '消防協力商',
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
      system: '給排水/虹吸',
      floor: 'B2F',
      location: 'B2F 複壁排水管路',
      vendor: '給排水協力商',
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
      vendor: '空調水協力商',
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

  const recipients = [
    { '群組': '專案團隊', '單位/系統': '專案管理 / 機電總負責人', '姓名': '專案負責人（請至試算表填寫）', 'Email': 'pm-lead@example.com', '預設副本': '否' },
    { '群組': '設計/施工主辦', '單位/系統': '電力系統 / 弱電', '姓名': '電力主辦（請至試算表填寫）', 'Email': 'el-lead@example.com', '預設副本': '否' },
    { '群組': '設計/施工主辦', '單位/系統': '空調 / 給排水 / 排煙', '姓名': '空調水主辦（請至試算表填寫）', 'Email': 'hv-pl-lead@example.com', '預設副本': '否' },
    { '群組': '設計/施工主辦', '單位/系統': '消防水 / 消防電 / 品管', '姓名': '消防品管主辦（請至試算表填寫）', 'Email': 'fw-qa-lead@example.com', '預設副本': '是' }
  ];

  return {
    boardRows,
    basementRows,
    floorPlansMeta: [],
    historyRows,
    diaries,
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
