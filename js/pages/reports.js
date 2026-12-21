import { PROJECT, getStatusLight } from '../config.js';
import { getState, saveState } from '../storage.js';
import { postToGas } from '../api.js';
import {
  escapeHtml, toast, todayIso, nowTimestamp, openModal, closeModal,
  exportWorkbook, downloadEmlDraft, copyText
} from '../utils.js';

const ui = {
  reportType: 'weekly_exec', // weekly_exec | daily | board_issues | pressure | defects | self_check
  targetDate: ''
};

export function openEmailDispatchModal({ reportType = '工地綜合報表', subject = '', htmlBody = '', plainTextBody = '' }) {
  const state = getState();
  const recipients = state.recipients || [];
  const hasGas = Boolean(state.settings.gasApiUrl);
  const sheetTo = recipients.filter((r) => r['預設副本'] !== '是' && r.Email && !r.Email.includes('example.com')).map((r) => r.Email).join(', ');
  const sheetCc = recipients.filter((r) => r['預設副本'] === '是' && r.Email && !r.Email.includes('example.com')).map((r) => r.Email).join(', ');
  const defaultTo = (state.settings.defaultMailTo || '').trim() || sheetTo;
  const defaultCc = (state.settings.defaultMailCc || '').trim() || sheetCc;

  openModal({
    title: `📧 寄出報表 — ${reportType}`,
    maxWidth: '640px',
    bodyHtml: `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div style="padding:10px 12px;border-radius:8px;background:${hasGas ? '#dcfce7' : '#fef3c7'};color:${hasGas ? '#166534' : '#92400e'};font-size:0.84rem;">
          ${hasGas
            ? '🟢 <strong>支援雙模式寄送</strong>：可用 Google 雲端 MailApp 直接寄出（附 PDF），或點「✉️ 本機預設信箱寄出」以您的手機／電腦郵件 App（已設定帳戶）直接寄信！'
            : '🟡 <strong>離線／本機寄信模式</strong>：可使用本機預設郵件程式寄出或下載 <code>.eml</code> 草稿。'}
        </div>

        ${recipients.length ? `
          <div>
            <div style="font-size:0.8rem;font-weight:700;color:var(--text-secondary);margin-bottom:6px;">
              快速點選試算表「寄件名單」通訊錄（私人試算表讀取）：
            </div>
            <div class="chips-row" style="max-height:110px;overflow-y:auto;">
              ${recipients.map((r) => `
                <button type="button" class="chip-btn" data-pick-email="${escapeHtml(r.Email || '')}" data-pick-cc="${r['預設副本'] === '是' ? '1' : '0'}" title="${escapeHtml(r['單位/系統'] || '')}">
                  ＋ ${escapeHtml(r['姓名'] || r.Email)}${r.Email ? '' : ' (待填)'}
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <div class="field">
          <label for="mail-to">收件人 Email (To，多位請以逗號分隔)</label>
          <input id="mail-to" class="input" value="${escapeHtml(defaultTo)}" placeholder="未設定時可從試算表寄件名單帶入，或輸入預設收件信箱" />
        </div>
        <div class="field">
          <label for="mail-cc">副本 Email (Cc，選填)</label>
          <input id="mail-cc" class="input" value="${escapeHtml(defaultCc)}" placeholder="選填" />
        </div>
        ${getState().settings.isAdminUnlocked ? `
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.82rem;font-weight:600;cursor:pointer;color:var(--brand-navy);">
            <input type="checkbox" id="mail-save-default" checked />
            💾 記住上方收件人／副本為本裝置預設寄送名單（僅存於本機與私人試算表）
          </label>
        ` : ''}
        <div class="field">
          <label for="mail-subject">信件主旨</label>
          <input id="mail-subject" class="input" value="${escapeHtml(subject)}" />
        </div>
        <div class="field">
          <label for="mail-intro">附言說明（將置於報表本文上方）</label>
          <textarea id="mail-intro" class="textarea" rows="2" placeholder="各位同仁好，檢附最新富邦產險案機電現場追蹤報表，請查閱。">各位同仁好，檢附【台北富邦產險總部 Y2225701】最新機電工程追蹤報表，請查照。</textarea>
        </div>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.85rem;font-weight:600;cursor:pointer;">
          <input type="checkbox" id="mail-attach-pdf" checked />
          Google 雲端寄送時自動轉檔夾帶 A4 PDF 附件
        </label>
      </div>
    `,
    footerHtml: `
      <button type="button" class="btn btn-sm" id="btn-mail-eml">💾 下載 .eml 草稿</button>
      <button type="button" class="btn btn-sm btn-navy" id="btn-mail-mailto">✉️ 本機預設信箱寄出</button>
      <button type="button" class="btn btn-primary" id="btn-mail-send-gas">🚀 Google 雲端一鍵寄出</button>
    `,
    onMount: () => {
      const saveDefaultRecipients = (to, cc) => {
        if (getState().settings.isAdminUnlocked && document.getElementById('mail-save-default')?.checked && (to || cc)) {
          saveState((prev) => ({
            ...prev,
            settings: { ...prev.settings, defaultMailTo: to, defaultMailCc: cc }
          }), 'mail-defaults');
        }
      };

      document.querySelectorAll('[data-pick-email]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const email = btn.dataset.pickEmail;
          if (!email) {
            toast('此聯絡人尚未於私人試算表「寄件名單」填入 Email，可手動輸入或先至試算表填寫', 'info', 3000);
            return;
          }
          const targetId = btn.dataset.pickCc === '1' ? 'mail-cc' : 'mail-to';
          const inp = document.getElementById(targetId);
          const list = inp.value.split(',').map((s) => s.trim()).filter(Boolean);
          if (!list.includes(email)) list.push(email);
          inp.value = list.join(', ');
        });
      });

      const composeFullHtml = () => {
        const intro = escapeHtml(document.getElementById('mail-intro').value.trim()).replace(/\n/g, '<br/>');
        return `
          <div style="font-family:'Noto Sans TC',Arial,sans-serif;color:#0f172a;line-height:1.55;">
            <p>${intro}</p>
            <div style="border:1px solid #cbd5e1;border-radius:8px;padding:16px;background:#ffffff;">
              ${htmlBody}
            </div>
            <p style="font-size:12px;color:#64748b;margin-top:14px;">由「YKE 工程助理｜台北富邦 Y2225701」產出</p>
          </div>
        `;
      };

      document.getElementById('btn-mail-eml')?.addEventListener('click', () => {
        const to = document.getElementById('mail-to').value.trim();
        const cc = document.getElementById('mail-cc').value.trim();
        const subj = document.getElementById('mail-subject').value.trim();
        saveDefaultRecipients(to, cc);
        downloadEmlDraft({
          to, cc, subject: subj,
          htmlBody: composeFullHtml(),
          filename: `${reportType}_${todayIso()}.eml`
        });
        toast('已下載 .eml 郵件草稿（雙擊即可用 Outlook / Mail 寄出）', 'success');
      });

      document.getElementById('btn-mail-mailto')?.addEventListener('click', () => {
        const to = document.getElementById('mail-to').value.trim();
        const cc = document.getElementById('mail-cc').value.trim();
        const subj = document.getElementById('mail-subject').value.trim();
        const intro = document.getElementById('mail-intro').value.trim();
        saveDefaultRecipients(to, cc);
        const bodyContent = plainTextBody ? `${intro}\n\n${plainTextBody}` : `${intro}\n\n（詳細圖表可同步下載 PDF / Excel 附件或改由雲端一鍵寄出）`;
        const url = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subj)}&body=${encodeURIComponent(bodyContent)}${cc ? `&cc=${encodeURIComponent(cc)}` : ''}`;
        window.location.href = url;
      });

      document.getElementById('btn-mail-send-gas')?.addEventListener('click', async () => {
        if (!hasGas) {
          toast('目前處於離線狀態，請改用本機預設信箱寄出或下載 .eml 草稿。', 'warn', 4200);
          return;
        }
        const to = document.getElementById('mail-to').value.trim();
        const cc = document.getElementById('mail-cc').value.trim();
        const subj = document.getElementById('mail-subject').value.trim();
        const attachPdf = Boolean(document.getElementById('mail-attach-pdf')?.checked);
        if (!to) {
          toast('請至少填寫一位收件人 Email（或先點擊「後台設定」存入預設信箱）', 'error');
          return;
        }
        saveDefaultRecipients(to, cc);
        const btn = document.getElementById('btn-mail-send-gas');
        btn.disabled = true;
        btn.textContent = '⏳ 正在透過 Google 寄出...';
        const res = await postToGas({
          action: 'sendReport',
          reportType,
          to,
          cc,
          subject: subj,
          htmlBody: composeFullHtml(),
          attachPdf,
          senderName: state.settings.userName || '現場專案團隊'
        }, { queueOnFailure: false });
        btn.disabled = false;
        btn.textContent = '🚀 Google 雲端一鍵寄出';

        if (res.ok) {
          saveState((prev) => ({
            ...prev,
            mailLogs: [
              { 寄送時間: res.sentAt || nowTimestamp(), 報表類型: reportType, 主旨: subj, 收件人: to, 副本: cc, 寄件人: state.settings.userName, 狀態: '已寄出' },
              ...prev.mailLogs
            ]
          }), 'mail-sent');
          closeModal();
          toast(`報表已成功寄出！（今日剩餘配額：${res.remainingQuota ?? '-'} 封）`, 'success', 4000);
        } else {
          toast(`寄送失敗：${res.error}`, 'error', 4500);
        }
      });
    }
  });
}

function generateReportArtifact(type, state) {
  const redBoard = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'red');
  const greenBoard = state.boardRows.filter((r) => getStatusLight(r['目前現況'], r) === 'green');
  const openNcr = state.defects.filter((d) => d.status !== '已改善');
  const okPress = state.pressureMatrix.filter((p) => p.status === 'OK').length;
  const totalPress = state.pressureMatrix.length || 1;
  const latestDiary = [...state.diaries].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];

  if (type === 'daily' && latestDiary) {
    const men = (latestDiary.vendorEntries || []).length
      ? latestDiary.vendorEntries.reduce((a, v) => a + Number(v.actual || 0), 0)
      : Object.values(latestDiary.workforce || {}).reduce((a, b) => a + Number(b || 0), 0);
    const vHtml = (latestDiary.vendorEntries || []).length
      ? `<table><thead><tr><th>主辦</th><th>廠商</th><th>系統</th><th>施作工項</th><th>預計</th><th>實際</th></tr></thead><tbody>${latestDiary.vendorEntries.filter((v) => v.actual > 0 || v.planned > 0).map((v) => `<tr><td>${escapeHtml(v.owner)}</td><td><strong>${escapeHtml(v.vendor)}</strong></td><td>${escapeHtml(v.system)}</td><td>${escapeHtml(v.workItem)}</td><td>${v.planned || 0}</td><td><strong>${v.actual || 0}</strong></td></tr>`).join('')}</tbody></table>`
      : '';
    const vText = (latestDiary.vendorEntries || []).filter((v) => v.actual > 0 || v.planned > 0)
      .map((v) => `• ${v.vendor} (${v.system}/${v.workItem}): 預計${v.planned || 0}/實際${v.actual || 0}人`)
      .join('\n');
    return {
      title: `機電每日施工日報 (${latestDiary.date})`,
      subject: `【Y2225701 台北富邦機電】施工日報 (${latestDiary.date})`,
      lineText: `【台北富邦 Y2225701 機電日報 ${latestDiary.date}】\n天候：${latestDiary.weatherAM}/${latestDiary.weatherPM}｜出工：${men}人${vText ? `\n■ 廠商出工：\n${vText}` : ''}\n■ 今日施作：\n${latestDiary.workDone}\n■ 介面異常：\n${latestDiary.issues || '無'}\n■ 明日預定：\n${latestDiary.tomorrowPlan || '無'}`,
      excelSheets: [{
        name: '施工日報',
        rows: [
          ['日期', '上午天候', '下午天候', '工況', '總人數', '今日施作', '介面異常', '明日計畫', '填寫人'],
          [latestDiary.date, latestDiary.weatherAM, latestDiary.weatherPM, latestDiary.workStatus, men, latestDiary.workDone, latestDiary.issues, latestDiary.tomorrowPlan, latestDiary.reporter]
        ]
      }],
      htmlBody: `
        <p><strong>施工日期：</strong>${escapeHtml(latestDiary.date)} ｜ <strong>天候：</strong>上午 ${escapeHtml(latestDiary.weatherAM)} ／ 下午 ${escapeHtml(latestDiary.weatherPM)} ｜ <strong>總出工：</strong>${men} 人</p>
        <h4>一、分廠商與工項出工明細</h4>
        ${vHtml || '<p style="color:#64748b;">尚無分廠商明細（可於施工日報頁從 Gmail 自動匯入或手動登記）。</p>'}
        <h4>二、今日機電施作項目</h4>
        <p style="white-space:pre-wrap;">${escapeHtml(latestDiary.workDone || '-')}</p>
        <h4>三、介面異常與待土建配合事項</h4>
        <p style="white-space:pre-wrap;">${escapeHtml(latestDiary.issues || '無')}</p>
        <h4>四、明日預定進場與查驗</h4>
        <p style="white-space:pre-wrap;">${escapeHtml(latestDiary.tomorrowPlan || '無')}</p>
      `
    };
  }

  if (type === 'board_issues') {
    const issues = state.boardRows.filter((r) => ['red', 'amber'].includes(getStatusLight(r['目前現況'], r)));
    const basementIssues = state.basementRows.filter((b) => getStatusLight(b['目前現況'], b) !== 'green');
    return {
      title: '全棟紅黃燈介面卡關追蹤表 (27F–B5F)',
      subject: `【Y2225701 台北富邦機電】全棟紅黃燈與機房介面追蹤 (${todayIso()})`,
      lineText: `【台北富邦 Y2225701 現況看板摘要】\n🟢完工：${greenBoard.length} ｜ 🔴卡關：${redBoard.length}\n重點卡關：\n${redBoard.slice(0, 6).map((r) => `• ${r['樓層']} ${r['區域']}：${r['備註'] || r['目前現況']}`).join('\n')}`,
      excelSheets: [
        { name: '地上層異常', rows: [['樓層', '分區', '區域', '現況', '單面板', '機電配管', '雙面板', '備註'], ...issues.map((r) => [r['樓層'], r['分區'], r['區域'], r['目前現況'], r['達欣單面板'], r['洋基機電配管'], r['達欣雙面板'], r['備註']])] },
        { name: '地下室機房', rows: [['樓層', '機房', '土建移交', '現況', '備註'], ...basementIssues.map((b) => [b['樓層'], b['區域'], b['土建移交時間'], b['目前現況'], b['備註']])] }
      ],
      htmlBody: `
        <h4>一、地上層紅黃燈介面追蹤 (${issues.length} 項)</h4>
        <table><thead><tr><th>樓層</th><th>區域</th><th>目前現況</th><th>機電配管排程</th><th>備註事項</th></tr></thead>
        <tbody>${issues.slice(0, 45).map((r) => `<tr><td>${escapeHtml(r['樓層'])}</td><td>${escapeHtml(r['分區'])}-${escapeHtml(r['區域'])}</td><td><strong>${escapeHtml(r['目前現況'])}</strong></td><td>${escapeHtml(r['洋基機電配管'] || '-')}</td><td>${escapeHtml(r['備註'] || '-')}</td></tr>`).join('')}</tbody></table>
        <h4 style="margin-top:14px;">二、地下室與機房移交追蹤 (${basementIssues.length} 項)</h4>
        <table><thead><tr><th>樓層</th><th>機房區域</th><th>土建移交</th><th>現況</th><th>備註</th></tr></thead>
        <tbody>${basementIssues.map((b) => `<tr><td>${escapeHtml(b['樓層'])}</td><td>${escapeHtml(b['區域'])}</td><td>${escapeHtml(b['土建移交時間'])}</td><td><strong>${escapeHtml(b['目前現況'])}</strong></td><td>${escapeHtml(b['備註'] || '-')}</td></tr>`).join('')}</tbody></table>
      `
    };
  }

  if (type === 'pressure') {
    return {
      title: '全棟試水試壓與查驗進度報表',
      subject: `【Y2225701 試壓查驗】全棟試水試壓彙整表 (${todayIso()})`,
      lineText: `【Y2225701 試壓進度】總完成率 ${Math.round((okPress / totalPress) * 100)}% (${okPress}/${totalPress} 項OK)`,
      excelSheets: [{ name: '試水試壓', rows: [['樓層', '系統', '範圍', '預定日', '實際日', '狀態', 'WIR編號'], ...state.pressureMatrix.map((p) => [p.floor, p.system, p.scope, p.plannedDate, p.actualDate, p.status, p.wirNo])] }],
      htmlBody: `
        <p>全棟試壓總進度：<strong>${okPress} / ${totalPress} 項合格 (${Math.round((okPress / totalPress) * 100)}%)</strong></p>
        <table><thead><tr><th>樓層</th><th>系統</th><th>預定日期</th><th>實際完成</th><th>狀態</th><th>WIR 編號</th></tr></thead>
        <tbody>${state.pressureMatrix.filter((p) => p.status !== '未施作').slice(0, 60).map((p) => `<tr><td>${escapeHtml(p.floor)}</td><td>${escapeHtml(p.system)}</td><td>${escapeHtml(p.plannedDate)}</td><td>${escapeHtml(p.actualDate || '-')}</td><td><strong>${escapeHtml(p.status)}</strong></td><td>${escapeHtml(p.wirNo || '-')}</td></tr>`).join('')}</tbody></table>
      `
    };
  }

  if (type === 'defects') {
    return {
      title: '機電 NCR 缺失改善追蹤報告',
      subject: `【Y2225701 NCR】未結案機電缺失改善追蹤 (${todayIso()})`,
      lineText: `【Y2225701 NCR 追蹤】待改善 ${openNcr.length} 件：\n${openNcr.map((d) => `• ${d.ncrNo} (${d.floor} ${d.system})：${d.description}`).join('\n')}`,
      excelSheets: [{ name: 'NCR追蹤', rows: [['NCR編號', '系統', '樓層', '位置', '廠商', '缺失說明', '限期', '狀態', '對策'], ...state.defects.map((d) => [d.ncrNo, d.system, d.floor, d.location, d.vendor, d.description, d.dueDate, d.status, d.fixNote])] }],
      htmlBody: `
        <p>未結案缺失：<strong>${openNcr.length} 件</strong> ｜ 總建檔缺失：${state.defects.length} 件</p>
        <table><thead><tr><th>NCR 編號</th><th>系統／樓層</th><th>廠商</th><th>缺失說明</th><th>改善期限</th><th>狀態</th></tr></thead>
        <tbody>${state.defects.map((d) => `<tr><td>${escapeHtml(d.ncrNo)}</td><td>${escapeHtml(d.system)} · ${escapeHtml(d.floor)}</td><td>${escapeHtml(d.vendor)}</td><td>${escapeHtml(d.description)}</td><td>${escapeHtml(d.dueDate)}</td><td><strong>${escapeHtml(d.status)}</strong></td></tr>`).join('')}</tbody></table>
      `
    };
  }

  if (type === 'self_check') {
    return {
      title: '自主檢查與 WIR 查驗彙整表',
      subject: `【Y2225701 品管查驗】自主檢查暨 WIR 彙整 (${todayIso()})`,
      lineText: `【Y2225701 品管彙整】自主檢查 ${state.selfChecks.length} 份 ｜ WIR 查驗 ${state.inspections.length} 份`,
      excelSheets: [
        { name: '自主檢查', rows: [['日期', '編號', '樓層', '系統', '檢查表', '判定', '人員'], ...state.selfChecks.map((s) => [s.date, s.code, s.floor, s.system, s.title, s.status, s.inspector])] },
        { name: 'WIR查驗', rows: [['日期', 'WIR編號', '樓層', '系統', '項目', '判定'], ...state.inspections.map((i) => [i.date, i.wirNo, i.floor, i.system, i.title, i.result])] }
      ],
      htmlBody: `
        <h4>一、機電自主檢查紀錄 (${state.selfChecks.length} 份)</h4>
        <table><thead><tr><th>日期</th><th>樓層／位置</th><th>檢查表名稱</th><th>判定</th><th>檢查人</th></tr></thead>
        <tbody>${state.selfChecks.map((s) => `<tr><td>${escapeHtml(s.date)}</td><td>${escapeHtml(s.floor)} ${escapeHtml(s.location)}</td><td>${escapeHtml(s.title)}</td><td><strong>${escapeHtml(s.status)}</strong></td><td>${escapeHtml(s.inspector)}</td></tr>`).join('')}</tbody></table>
        <h4 style="margin-top:14px;">二、WIR 施工查驗紀錄 (${state.inspections.length} 份)</h4>
        <table><thead><tr><th>日期</th><th>WIR 編號</th><th>樓層</th><th>項目</th><th>判定</th></tr></thead>
        <tbody>${state.inspections.map((i) => `<tr><td>${escapeHtml(i.date)}</td><td>${escapeHtml(i.wirNo)}</td><td>${escapeHtml(i.floor)}</td><td>${escapeHtml(i.title)}</td><td><strong>${escapeHtml(i.result)}</strong></td></tr>`).join('')}</tbody></table>
      `
    };
  }

  // Default: weekly_exec
  return {
    title: '機電工程綜合週報彙整摘要',
    subject: `【Y2225701 台北富邦機電】工程現況與品管綜合週報 (${todayIso()})`,
    lineText: `【Y2225701 台北富邦機電綜合摘要 ${todayIso()}】\n• 看板：🟢完工 ${greenBoard.length} 區 / 🔴卡關 ${redBoard.length} 區\n• 試壓：OK ${okPress}/${totalPress} 項 (${Math.round((okPress / totalPress) * 100)}%)\n• 未結案 NCR：${openNcr.length} 件\n• 重點卡關：\n${redBoard.slice(0, 4).map((r) => `  - ${r['樓層']} ${r['區域']}：${r['備註'] || r['目前現況']}`).join('\n')}`,
    excelSheets: [
      { name: '紅燈卡關', rows: [['樓層', '區域', '現況', '備註'], ...redBoard.map((r) => [r['樓層'], `${r['分區']}-${r['區域']}`, r['目前現況'], r['備註']])] },
      { name: '未結案NCR', rows: [['NCR編號', '系統', '樓層', '說明', '期限', '狀態'], ...openNcr.map((d) => [d.ncrNo, d.system, d.floor, d.description, d.dueDate, d.status])] }
    ],
    htmlBody: `
      <h4>一、整體進度 KPI 總覽</h4>
      <p>地上層看板 <strong>${state.boardRows.length} 區</strong>（🟢 完工 ${greenBoard.length} ／ 🔴 介面卡關 ${redBoard.length}）｜ 試水試壓合格 <strong>${okPress}/${totalPress} 項 (${Math.round((okPress / totalPress) * 100)}%)</strong> ｜ 未結案 NCR <strong>${openNcr.length} 件</strong></p>
      <h4>二、重點介面卡關追蹤（紅燈項目）</h4>
      <table><thead><tr><th>樓層</th><th>區域</th><th>現況</th><th>問題與協調說明</th></tr></thead>
      <tbody>${redBoard.slice(0, 15).map((r) => `<tr><td>${escapeHtml(r['樓層'])}</td><td>${escapeHtml(r['分區'])}-${escapeHtml(r['區域'])}</td><td><strong>${escapeHtml(r['目前現況'])}</strong></td><td>${escapeHtml(r['備註'] || '-')}</td></tr>`).join('') || '<tr><td colspan="4">目前無紅燈卡關項</td></tr>'}</tbody></table>
      <h4 style="margin-top:14px;">三、未結案 NCR 缺失追蹤</h4>
      <table><thead><tr><th>NCR 編號</th><th>系統／樓層</th><th>缺失說明</th><th>改善期限</th><th>狀態</th></tr></thead>
      <tbody>${openNcr.map((d) => `<tr><td>${escapeHtml(d.ncrNo)}</td><td>${escapeHtml(d.system)} · ${escapeHtml(d.floor)}</td><td>${escapeHtml(d.description)}</td><td>${escapeHtml(d.dueDate)}</td><td><strong>${escapeHtml(d.status)}</strong></td></tr>`).join('') || '<tr><td colspan="5">無未結案 NCR</td></tr>'}</tbody></table>
    `
  };
}

export function renderReports(container, state) {
  const art = generateReportArtifact(ui.reportType, state);
  const reportTypes = [
    ['weekly_exec', '📑 機電綜合週報摘要'],
    ['board_issues', '🚦 紅黃燈＆機房追蹤'],
    ['daily', '📝 最新施工日報'],
    ['pressure', '💧 全棟試水試壓表'],
    ['defects', '⚠️ NCR 缺失改善表'],
    ['self_check', '✅ 自檢＆WIR 查驗彙整']
  ];

  container.innerHTML = `
    <div class="split-2col">
      <div style="display:flex;flex-direction:column;gap:12px;" class="no-print">
        <div class="card">
          <div class="card-header"><h3 class="card-title">1. 選擇報表範本</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
            ${reportTypes.map(([key, label]) => `
              <button type="button" class="btn ${ui.reportType === key ? 'btn-navy' : ''}" data-rep-type="${key}" style="justify-content:flex-start;">
                ${label}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-header"><h3 class="card-title">2. 輸出或寄出報表</h3></div>
          <div class="card-body" style="display:flex;flex-direction:column;gap:8px;">
            <button type="button" class="btn btn-primary" id="btn-rep-send-modal">🚀 選擇收件人並寄出報表</button>
            <button type="button" class="btn" id="btn-rep-print">🖨 列印／另存 A4 PDF</button>
            <button type="button" class="btn btn-success" id="btn-rep-xlsx">📊 匯出 Excel (.xlsx)</button>
            <button type="button" class="btn" id="btn-rep-line">📋 複製 LINE 群組摘要</button>
            <button type="button" class="btn" id="btn-rep-eml">💾 下載 .eml 郵件草稿</button>
          </div>
        </div>

        ${state.mailLogs.length ? `
          <div class="card">
            <div class="card-header"><h3 class="card-title">📨 最近寄送紀錄</h3></div>
            <div class="card-body" style="font-size:0.78rem;display:flex;flex-direction:column;gap:6px;">
              ${state.mailLogs.slice(0, 5).map((m) => `
                <div style="border-bottom:1px solid var(--border);padding-bottom:5px;">
                  <div class="mono" style="color:var(--text-muted);">${escapeHtml(m['寄送時間'])}</div>
                  <div><strong>${escapeHtml(m['報表類型'])}</strong> → ${escapeHtml(m['收件人'])}</div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>

      <div class="report-paper">
        <div class="report-paper-header">
          <div>
            <div class="mono" style="font-size:0.78rem;color:var(--brand-blue);">${PROJECT.code} • ${escapeHtml(PROJECT.name)}</div>
            <h2 style="margin:4px 0 0;font-size:1.25rem;color:var(--brand-navy);">${escapeHtml(art.title)}</h2>
          </div>
          <div style="text-align:right;font-size:0.78rem;color:var(--text-muted);">
            <div>製表時間：${nowTimestamp()}</div>
            <div>製表人：${escapeHtml(state.settings.userName || '現場人員')}</div>
          </div>
        </div>
        <div id="report-preview-body" style="font-size:0.88rem;">
          ${art.htmlBody}
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-rep-type]').forEach((b) => {
    b.addEventListener('click', () => { ui.reportType = b.dataset.repType; renderReports(container, getState()); });
  });
  document.getElementById('btn-rep-print')?.addEventListener('click', () => window.print());
  document.getElementById('btn-rep-xlsx')?.addEventListener('click', () => {
    exportWorkbook(art.excelSheets, `台北富邦Y2225701_${art.title}_${todayIso()}.xlsx`);
  });
  document.getElementById('btn-rep-line')?.addEventListener('click', async () => {
    const ok = await copyText(art.lineText);
    toast(ok ? '已複製 LINE 摘要文字，可直接貼上群組！' : '複製失敗', ok ? 'success' : 'error');
  });
  document.getElementById('btn-rep-eml')?.addEventListener('click', () => {
    downloadEmlDraft({ subject: art.subject, htmlBody: art.htmlBody, filename: `${art.title}_${todayIso()}.eml` });
    toast('已下載 .eml 郵件草稿檔', 'success');
  });
  document.getElementById('btn-rep-send-modal')?.addEventListener('click', () => {
    openEmailDispatchModal({
      reportType: art.title,
      subject: art.subject,
      htmlBody: art.htmlBody,
      plainTextBody: art.lineText
    });
  });
}
