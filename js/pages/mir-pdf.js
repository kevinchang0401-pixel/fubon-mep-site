import { escapeHtml, toast, openModal, closeModal } from '../utils.js';

export const MIR_ATTACHMENTS = [
  '自主檢查表',
  '自主檢查照片',
  '查驗照片',
  '材料/設備送審核可文件',
  '出貨單／銷貨單',
  '自主檢查缺失改善紀錄',
  '本項材料/設備證明文件',
  '其他'
];

export const MIR_RESULTS = [
  '同意，工作可進行。',
  '部分改善後複驗，其餘同意，工作可進行。',
  '免查驗，工作可進行。'
];

function fmtRocDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso || '';
  return `${m[1]}.${m[2]}.${m[3]}`;
}

export async function convertPdfOrImagesToEntries(files, defaultCaption = '附件') {
  const out = [];
  for (const file of Array.from(files || [])) {
    if (!file) continue;
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
    if (isPdf) {
      if (!window.pdfjsLib) {
        toast('PDF 解析元件尚未載入，請確認網路連線後重試（或改上傳圖片）', 'warn', 3500);
        continue;
      }
      if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      }
      const buf = await file.arrayBuffer();
      const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
      const limit = Math.min(pdf.numPages, 12);
      let detectedText = '';
      for (let p = 1; p <= limit; p += 1) {
        const page = await pdf.getPage(p);
        if (p === 1) {
          try {
            const tc = await page.getTextContent();
            detectedText = tc.items.map((it) => it.str).join(' ');
          } catch {}
        }
        const vp = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        const src = canvas.toDataURL('image/jpeg', 0.82);
        out.push({
          src,
          caption: `${file.name.replace(/\.pdf$/i, '')} (第 ${p}/${pdf.numPages} 頁)`,
          detectedText: p === 1 ? detectedText : ''
        });
      }
    } else if (file.type.startsWith('image/')) {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      out.push({
        src: dataUrl,
        caption: file.name.replace(/\.[^.]+$/, '') || defaultCaption,
        detectedText: ''
      });
    }
  }
  return out;
}

export function buildMirLineSummary(rec) {
  const items = rec.items || [];
  const fails = items.filter((i) => i.result === '✗');
  const passes = items.filter((i) => i.result === '✓');
  const subCnt = (rec.submittalDocs || []).length;
  const delCnt = (rec.deliveryDocs || []).length;
  const inspCnt = (rec.inspectPhotos || []).length;
  const lines = [
    `【YKE 材料/設備查驗及自主檢查表】`,
    `文件編號：${rec.mirDocNo || rec.code || '-'}`,
    `申請項目：${rec.title}（${rec.floor} ${rec.location || ''}）`,
    `系統別：${rec.system}｜依據：${rec.specRefBasis || '-'}`,
    `檢查日期：${rec.date}｜廠商：${rec.vendor || '洋基工程'}`,
    `檢查時機：${(rec.stage || []).join('、')}`,
    `進場數量：${rec.entryQty || '詳附件'}`,
    `判定結果：${fails.length ? `有缺失 (${fails.length}項)` : '合格'}（✓ ${passes.length} / ✗ ${fails.length}）`,
    `檢附檔案：送審核可 ${subCnt} 頁｜出貨單 ${delCnt} 頁｜查驗照 ${inspCnt} 張`,
    `線上簽名：檢查員 ${rec.inspector || '-'} ${rec.inspectorSig ? '(已簽)' : '(未簽)'}｜主任 ${rec.reviewer || '-'} ${rec.reviewerSig ? '(已簽)' : '(未簽)'}`
  ];
  if (fails.length) {
    lines.push('--- 不合格項目 ---');
    fails.forEach((f, i) => {
      lines.push(`${i + 1}. ${f.text}（${f.actual || '待改善'}）`);
    });
  }
  if (rec.defectNote) {
    lines.push(`缺失說明：${rec.defectNote}`);
  }
  return lines.join('\n');
}

export function buildMirPrintableHtml(rec) {
  const attSet = new Set(Array.isArray(rec.attachments) && rec.attachments.length ? rec.attachments : ['自主檢查表', '材料/設備送審核可文件']);
  if ((rec.extraPhotos || []).length) attSet.add('自主檢查照片');
  if ((rec.inspectPhotos || []).length) attSet.add('查驗照片');
  if ((rec.submittalDocs || []).length) attSet.add('材料/設備送審核可文件');
  if ((rec.deliveryDocs || []).length) attSet.add('出貨單／銷貨單');
  if ((rec.otherDocs || []).length) attSet.add('其他');

  const resText = rec.mirResult || MIR_RESULTS[0];
  const items = rec.items || [];
  const allSelfPhotos = [];
  items.forEach((it, idx) => {
    if (it.photo) allSelfPhotos.push({ src: it.photo, caption: `${idx + 1}. ${it.text}` });
  });
  (rec.extraPhotos || []).forEach((p) => {
    if (p && p.src) allSelfPhotos.push({ src: p.src, caption: p.caption || '自主檢查照片' });
  });

  const chunk6 = (arr) => {
    const pages = [];
    for (let i = 0; i < arr.length; i += 6) pages.push(arr.slice(i, i + 6));
    return pages;
  };
  const selfPhotoPages = chunk6(allSelfPhotos);
  const inspectPhotoPages = chunk6(rec.inspectPhotos || []);
  const fullDocPages = [
    ...(rec.submittalDocs || []).map((d) => ({ ...d, section: '送審核可文件' })),
    ...(rec.deliveryDocs || []).map((d) => ({ ...d, section: '出貨單／銷貨單／證明文件' })),
    ...(rec.otherDocs || []).map((d) => ({ ...d, section: '其他檢附文件' }))
  ];

  const pageCss = `
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Serif TC", "Microsoft JhengHei", serif; color: #000; background: #fff; font-size: 12px; }
    .toolbar { position: sticky; top: 0; z-index: 99; background: #0f172a; color: #fff; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; gap: 10px; font-family: sans-serif; }
    .toolbar button { background: #00876b; color: #fff; border: none; padding: 8px 14px; border-radius: 6px; font-weight: 700; cursor: pointer; font-size: 13px; }
    .a4-page { width: 210mm; min-height: 280mm; margin: 0 auto; padding: 12mm 14mm; page-break-after: always; }
    .a4-page:last-child { page-break-after: auto; }
    h1 { text-align: center; font-size: 20px; margin: 0 0 4px; letter-spacing: 2px; }
    h2 { text-align: center; font-size: 16px; margin: 0 0 10px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; }
    th, td { border: 1px solid #000; padding: 5px 6px; vertical-align: middle; font-size: 12px; line-height: 1.4; }
    .hdr-line { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 18px; margin-bottom: 10px; font-size: 12.5px; }
    .hdr-item { border-bottom: 1px solid #000; padding: 3px 2px; }
    .sig-img { max-height: 54px; max-width: 170px; display: block; margin: 2px auto 0; }
    .photo-grid { width: 100%; border-collapse: collapse; }
    .photo-grid td { width: 50%; height: 68mm; text-align: center; vertical-align: top; padding: 4px; }
    .photo-box { width: 100%; height: 55mm; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #fafafa; }
    .photo-box img { max-width: 100%; max-height: 100%; object-fit: contain; }
    .photo-cap { font-size: 11px; margin-top: 3px; border-top: 1px solid #ccc; padding-top: 2px; text-align: left; }
    .doc-full-img { width: 100%; max-height: 245mm; object-fit: contain; border: 1px solid #cbd5e1; display: block; margin: 0 auto; }
    @media print {
      .toolbar { display: none !important; }
      .a4-page { margin: 0; padding: 10mm 12mm; width: auto; min-height: auto; }
      @page { size: A4 portrait; margin: 6mm; }
    }
  `;

  const page1Html = `
    <section class="a4-page">
      <h1>達欣工程股份有限公司</h1>
      <h2>材料/設備查驗申請單<br/><span style="font-size:13px;font-weight:400;">Material Inspection Request</span></h2>
      <table>
        <tr>
          <td style="width:16%;font-weight:700;">工程名稱</td>
          <td style="width:38%;">富邦產險總部大樓新建總包工程</td>
          <td style="width:16%;font-weight:700;">文件編號</td>
          <td style="width:30%;">${escapeHtml(rec.mirDocNo || rec.code || '')}</td>
        </tr>
        <tr>
          <td style="font-weight:700;">申請項目</td>
          <td>${escapeHtml(rec.title)} (${escapeHtml(rec.floor)} ${escapeHtml(rec.system)})</td>
          <td style="font-weight:700;">申請日期</td>
          <td>${escapeHtml(fmtRocDate(rec.date))}</td>
        </tr>
        <tr>
          <td style="font-weight:700;">進場日期</td>
          <td>${escapeHtml(fmtRocDate(rec.entryDate || rec.date))}</td>
          <td style="font-weight:700;">進場數量</td>
          <td>${escapeHtml(rec.entryQty || '詳附件')}</td>
        </tr>
        <tr>
          <td colspan="4" style="vertical-align:top;height:52px;">
            <strong>依據：</strong><br/>${escapeHtml(rec.specRefBasis || rec.boundSpecName || '詳核定送審文件')}
          </td>
        </tr>
        <tr>
          <td colspan="4" style="vertical-align:top;padding:8px;">
            <div style="font-weight:700;margin-bottom:4px;">檢附資料：</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 12px;">
              ${MIR_ATTACHMENTS.map((a) => `<div>${attSet.has(a) ? '■' : '□'} ${escapeHtml(a)}</div>`).join('')}
            </div>
          </td>
        </tr>
      </table>
      <table style="margin-top:-1px;">
        <tr>
          <th style="width:14%;">預定<br/>取樣時間</th>
          <th style="width:20%;">位置</th>
          <th style="width:42%;">試驗結果</th>
          <th style="width:24%;">備註</th>
        </tr>
        <tr>
          <td style="height:110px;text-align:center;">${escapeHtml(fmtRocDate(rec.date))}</td>
          <td style="text-align:center;">${escapeHtml(rec.floor)}<br/>${escapeHtml(rec.location || '')}</td>
          <td style="vertical-align:middle;padding:10px 14px;line-height:2;">
            ${MIR_RESULTS.map((r) => `<div>${resText === r ? '☑' : '□'} ${escapeHtml(r)}</div>`).join('')}
          </td>
          <td>${escapeHtml(rec.defectNote || '')}</td>
        </tr>
        <tr>
          <td colspan="4" style="padding:8px 10px;line-height:1.7;">
            說明：一、本申請單由總包承包商填具一式一份提送專案管理單位，查驗後專案管理單位留存影本一份。<br/>
            &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;二、本申請單於預定查驗前一日提出。
          </td>
        </tr>
      </table>
      <table style="margin-top:-1px;">
        <tr>
          <td style="width:50%;height:96px;vertical-align:top;">
            <div><strong>專案管理單位：</strong></div>
          </td>
          <td style="width:50%;height:96px;vertical-align:top;">
            <div><strong>總包承包商：</strong>達欣工程股份有限公司 / 洋基工程</div>
            ${rec.reviewerSig ? `<img class="sig-img" src="${rec.reviewerSig}" alt="總包簽名" />` : ''}
          </td>
        </tr>
      </table>
    </section>
  `;

  const page2Html = `
    <section class="a4-page">
      <h1>達欣工程股份有限公司</h1>
      <h2>${escapeHtml(rec.title)}（自主檢查表）</h2>
      <div class="hdr-line">
        <div class="hdr-item"><strong>工程名稱：</strong>富邦產險總部大樓總包工程</div>
        <div class="hdr-item"><strong>編　　號：</strong>${escapeHtml(rec.mirDocNo || rec.code || '')}</div>
        <div class="hdr-item"><strong>項目名稱：</strong>${escapeHtml(rec.title)}</div>
        <div class="hdr-item"><strong>系　　統：</strong>${escapeHtml(rec.system)}（${escapeHtml((rec.stage || []).join('、'))}）</div>
        <div class="hdr-item"><strong>位　　置：</strong>${escapeHtml(rec.floor)} ${escapeHtml(rec.location || '')}</div>
        <div class="hdr-item"><strong>施工廠商：</strong>${escapeHtml(rec.vendor || '洋基工程')}</div>
      </div>
      <table>
        <thead>
          <tr>
            <th rowspan="2" style="width:6%;">項目</th>
            <th colspan="2" style="width:66%;">檢驗項目（檢查日期：${escapeHtml(fmtRocDate(rec.date))}）</th>
            <th colspan="4" style="width:28%;">檢查結果</th>
          </tr>
          <tr>
            <th style="width:33%;">檢查標準</th>
            <th style="width:33%;">實際情形</th>
            <th style="width:6%;">合格</th>
            <th style="width:6%;">不合格</th>
            <th style="width:6%;">無此項</th>
            <th style="width:10%;">備註</th>
          </tr>
        </thead>
        <tbody>
          ${items.map((it, idx) => {
            const actualTxt = [
              it.hasMeasure && it.measuredValue !== '' ? `實測 ${it.measuredValue} ${it.measureUnit || ''}` : '',
              it.actual || ''
            ].filter(Boolean).join('｜') || '符合圖說規範';
            return `
              <tr>
                <td style="text-align:center;">${idx + 1}</td>
                <td>${escapeHtml(it.text)}<br/><span style="color:#444;font-size:11px;">(${escapeHtml(it.standard)})</span></td>
                <td>${escapeHtml(actualTxt)}</td>
                <td style="text-align:center;font-weight:700;">${it.result === '✓' ? '✓' : ''}</td>
                <td style="text-align:center;font-weight:700;color:#b91c1c;">${it.result === '✗' ? '✗' : ''}</td>
                <td style="text-align:center;">${it.result === 'N/A' ? 'NA' : ''}</td>
                <td>${it.hold ? '★停留點' : ''}</td>
              </tr>
            `;
          }).join('')}
          <tr>
            <td style="text-align:center;">${items.length + 1}</td>
            <td colspan="6" style="height:26px;">以下空白</td>
          </tr>
        </tbody>
      </table>
      <table style="margin-top:-1px;">
        <tr>
          <td colspan="2" style="height:54px;vertical-align:top;">
            <strong>缺失說明：</strong>${escapeHtml(rec.defectNote || (items.some((i) => i.result === '✗') ? '詳上述不合格項目' : '無'))}
          </td>
        </tr>
        <tr>
          <td style="width:45%;height:78px;vertical-align:top;">
            <strong>工地主任：</strong>${escapeHtml(rec.reviewer || '')}
            ${rec.reviewerSig ? `<img class="sig-img" src="${rec.reviewerSig}" alt="工地主任簽名" />` : ''}
          </td>
          <td style="width:55%;height:78px;vertical-align:top;">
            <strong>檢查員 (YKE)：</strong>${escapeHtml(rec.inspector || '')}
            ${rec.inspectorSig ? `<img class="sig-img" src="${rec.inspectorSig}" alt="檢查員簽名" />` : ''}
          </td>
        </tr>
      </table>
      <div style="font-size:11px;margin-top:4px;">說明：✓：OK，✗：NG，NA：無此項</div>
    </section>
  `;

  const renderPhotoPages = (pages, headingTitle) => pages.map((group, pIdx) => {
    const padded = [...group];
    while (padded.length < 6) padded.push(null);
    const rowsHtml = [0, 2, 4].map((start) => `
      <tr>
        ${[0, 1].map((offset) => {
          const ph = padded[start + offset];
          return ph ? `
            <td>
              <div class="photo-box"><img src="${ph.src}" alt="${escapeHtml(ph.caption)}" /></div>
              <div class="photo-cap">${escapeHtml(ph.caption)}</div>
            </td>
          ` : `<td></td>`;
        }).join('')}
      </tr>
    `).join('');
    return `
      <section class="a4-page">
        <h1>達欣工程股份有限公司</h1>
        <h2>${escapeHtml(headingTitle)}（第 ${pIdx + 1} 頁）</h2>
        <div class="hdr-line">
          <div class="hdr-item"><strong>工程名稱：</strong>富邦產險總部大樓總包工程</div>
          <div class="hdr-item"><strong>編　　號：</strong>${escapeHtml(rec.mirDocNo || rec.code || '')}</div>
          <div class="hdr-item"><strong>項目名稱：</strong>${escapeHtml(rec.title)}</div>
          <div class="hdr-item"><strong>系　　統：</strong>${escapeHtml(rec.system)}</div>
          <div class="hdr-item"><strong>位　　置：</strong>${escapeHtml(rec.floor)} ${escapeHtml(rec.location || '')}</div>
          <div class="hdr-item"><strong>施工廠商：</strong>${escapeHtml(rec.vendor || '洋基工程')}</div>
        </div>
        <table class="photo-grid">${rowsHtml}</table>
      </section>
    `;
  }).join('');

  const fullDocsHtml = fullDocPages.map((d, idx) => `
    <section class="a4-page">
      <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:6px;border-bottom:1px solid #000;padding-bottom:3px;">
        <strong>${escapeHtml(d.section)} — ${escapeHtml(d.caption || `附件 ${idx + 1}`)}</strong>
        <span>${escapeHtml(rec.mirDocNo || rec.code || '')}</span>
      </div>
      <img class="doc-full-img" src="${d.src}" alt="${escapeHtml(d.caption)}" />
    </section>
  `).join('');

  const totalPages = 2 + selfPhotoPages.length + inspectPhotoPages.length + fullDocPages.length;

  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="utf-8"><title>${escapeHtml(rec.mirDocNo || rec.code)}_${escapeHtml(rec.title)}</title><style>${pageCss}</style></head><body>
    <div class="toolbar">
      <span>📄 ${escapeHtml(rec.mirDocNo || rec.code)} — ${escapeHtml(rec.title)}（共 ${totalPages} 頁）</span>
      <button onclick="window.print()">🖨 儲存 PDF / 列印 A4</button>
    </div>
    ${page1Html}
    ${page2Html}
    ${renderPhotoPages(selfPhotoPages, '自主檢查照片')}
    ${renderPhotoPages(inspectPhotoPages, '查驗照片')}
    ${fullDocsHtml}
  </body></html>`;
}

export function openMirPdfPreview(rec) {
  const html = buildMirPrintableHtml(rec);
  const w = window.open('', '_blank');
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    toast('已開啟「MIR + 自主檢查表 + 照片與附件」A4 列印／另存 PDF 視窗', 'success');
    return;
  }
  openModal({
    title: '📄 MIR + 自主檢查表預覽（另存 PDF）',
    maxWidth: '900px',
    bodyHtml: `<iframe id="mir-pdf-frame" style="width:100%;height:70vh;border:1px solid var(--border);border-radius:8px;background:#fff;"></iframe>`,
    footerHtml: `
      <button type="button" class="btn btn-primary" id="btn-mir-frame-print">🖨 另存 PDF / 列印</button>
      <button type="button" class="btn" id="btn-mir-frame-close">關閉</button>
    `,
    onMount: () => {
      const fr = document.getElementById('mir-pdf-frame');
      if (fr) fr.srcdoc = html;
      document.getElementById('btn-mir-frame-close')?.addEventListener('click', closeModal);
      document.getElementById('btn-mir-frame-print')?.addEventListener('click', () => {
        fr?.contentWindow?.focus();
        fr?.contentWindow?.print();
      });
    }
  });
}
