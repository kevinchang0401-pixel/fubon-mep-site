export function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function todayIso() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayShortMD() {
  const d = new Date();
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

export function nowTimestamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm}`;
}

export function toast(message, type = 'info', duration = 3200) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const icon = type === 'success' ? '✓' : type === 'error' ? '✕' : type === 'warn' ? '!' : 'ℹ';
  el.innerHTML = `<span>${icon}</span><span>${escapeHtml(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

export function openModal({ title, bodyHtml, footerHtml = '', maxWidth = '720px', onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-panel" style="max-width:${maxWidth}" role="dialog" aria-modal="true">
        <div class="modal-header">
          <h3 style="margin:0;font-size:1.02rem;font-weight:700;">${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-sm btn-ghost" id="modal-close-x" aria-label="關閉">✕</button>
        </div>
        <div class="modal-body" id="modal-body-slot">${bodyHtml}</div>
        ${footerHtml ? `<div class="modal-footer" id="modal-footer-slot">${footerHtml}</div>` : ''}
      </div>
    </div>
  `;
  const backdrop = document.getElementById('active-modal-backdrop');
  const closeX = document.getElementById('modal-close-x');
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  closeX.addEventListener('click', () => closeModal());
  if (typeof onMount === 'function') onMount(root);
}

let activeModalCleanup = null;

export function closeModal() {
  if (typeof activeModalCleanup === 'function') {
    try { activeModalCleanup(); } catch (_) {}
    activeModalCleanup = null;
  }
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

export function extractDriveId(url) {
  const s = String(url || '').trim();
  const fileM = s.match(/\/file\/d\/([A-Za-z0-9_-]+)/);
  if (fileM) return { kind: 'file', id: fileM[1] };
  const folderM = s.match(/\/folders\/([A-Za-z0-9_-]+)/);
  if (folderM) return { kind: 'folder', id: folderM[1] };
  const qM = s.match(/[?&]id=([A-Za-z0-9_-]+)/);
  if (qM) return { kind: s.includes('folder') ? 'folder' : 'file', id: qM[1] };
  return { kind: '', id: '' };
}

export function openReadOnlyDocViewer({
  title = '線上唯讀文件',
  url = '',
  category = '',
  isFolder = false,
  childDocs = []
} = {}) {
  const info = extractDriveId(url);
  const folderMode = Boolean(isFolder || info.kind === 'folder');
  const usableChildren = (childDocs || []).filter((c) => !c.isFolder && extractDriveId(c.url).id);

  let viewerHtml = '';
  if (folderMode && usableChildren.length) {
    viewerHtml = `
      <div class="ro-viewer-banner">📁 資料夾內含 ${usableChildren.length} 份文件 — 點選任一項目於線上唯讀查閱（禁止下載）</div>
      <div style="max-height:66vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;padding:12px;background:#f8fafc;border:1px solid var(--border);border-radius:10px;">
        ${usableChildren.slice(0, 120).map((c, idx) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 12px;background:#ffffff;border:1px solid var(--border);border-radius:8px;flex-wrap:wrap;">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:700;font-size:0.88rem;color:var(--brand-navy);">📄 ${escapeHtml(c.title)}</div>
              <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(c.system || '')}${c.floor ? ` · ${escapeHtml(c.floor)}` : ''}</div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-ro-child="${idx}">👁️ 線上唯讀檢視</button>
          </div>
        `).join('')}
      </div>
    `;
  } else if (folderMode && info.id) {
    viewerHtml = `
      <div class="ro-viewer-banner">📁 僅供檢視資料夾清單（已封鎖下載與外連權限）</div>
      <div class="ro-viewer-wrap" oncontextmenu="return false">
        <iframe src="https://drive.google.com/embeddedfolderview?id=${escapeHtml(info.id)}#list"
          sandbox="allow-scripts allow-same-origin"
          referrerpolicy="no-referrer"
          style="width:100%;height:70vh;border:0;background:#ffffff;"
          title="${escapeHtml(title)}"></iframe>
      </div>
    `;
  } else if (info.id) {
    viewerHtml = `
      <div class="ro-viewer-banner">🔒 唯讀查閱模式 — 本文件僅供線上檢視，禁止下載、列印或另存</div>
      <div class="ro-viewer-wrap" oncontextmenu="return false">
        <div class="ro-viewer-shield" title="禁止另開視窗或下載">🔒 唯讀</div>
        <iframe src="https://drive.google.com/file/d/${escapeHtml(info.id)}/preview"
          sandbox="allow-scripts allow-same-origin"
          referrerpolicy="no-referrer"
          style="width:100%;height:74vh;border:0;background:#111827;"
          title="${escapeHtml(title)}"></iframe>
      </div>
    `;
  } else {
    viewerHtml = `
      <div class="ro-viewer-banner">🔒 唯讀查閱模式 — 未提供可預覽之雲端檔案（禁止下載）</div>
      <div style="padding:28px;text-align:center;color:var(--text-muted);">目前無可預覽文件內容。</div>
    `;
  }

  openModal({
    title: `${category ? `[${category}] ` : ''}${title}`,
    maxWidth: '1080px',
    bodyHtml: viewerHtml,
    footerHtml: `<span style="font-size:0.78rem;color:var(--text-muted);margin-right:auto;">已停用右鍵、另存與外連下載（若單檔逾 100MB 無法於瀏覽器預覽請洽管理者）</span><button type="button" class="btn btn-navy" id="btn-ro-close">關閉檢視</button>`,
    onMount: () => {
      const keyGuard = (e) => {
        if ((e.ctrlKey || e.metaKey) && ['s', 'p'].includes(String(e.key || '').toLowerCase())) {
          e.preventDefault();
          toast('唯讀文件禁止儲存或列印', 'warn', 2200);
        }
      };
      window.addEventListener('keydown', keyGuard);
      activeModalCleanup = () => window.removeEventListener('keydown', keyGuard);

      document.getElementById('btn-ro-close')?.addEventListener('click', closeModal);
      document.querySelectorAll('[data-ro-child]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const picked = usableChildren[Number(btn.dataset.roChild)];
          if (picked) {
            openReadOnlyDocViewer({
              title: picked.title,
              url: picked.url,
              category: picked.category || category,
              isFolder: false
            });
          }
        });
      });
    }
  });
}

export function compressImageFile(file, maxEdge = 1280, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('無法讀取圖片'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('圖片格式不支援'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (Math.max(w, h) > maxEdge) {
          const ratio = maxEdge / Math.max(w, h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 500);
}

export function exportWorkbook(sheetsSpec, filename) {
  // sheetsSpec: [{ name: 'Sheet1', rows: [['col1','col2'], ['a','b']], cols?: [{wch:12}], merges?: [] }]
  if (window.XLSX) {
    const wb = window.XLSX.utils.book_new();
    sheetsSpec.forEach((s) => {
      const ws = window.XLSX.utils.aoa_to_sheet(s.rows);
      if (Array.isArray(s.cols) && s.cols.length) {
        ws['!cols'] = s.cols;
      } else if (Array.isArray(s.rows) && s.rows.length) {
        const maxCols = Math.max(...s.rows.map((r) => (r ? r.length : 0)));
        ws['!cols'] = Array.from({ length: maxCols }, (_, ci) => {
          let w = 10;
          s.rows.forEach((r) => {
            const val = String((r && r[ci]) ?? '');
            const len = Array.from(val).reduce((acc, ch) => acc + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
            if (len + 3 > w) w = Math.min(46, len + 3);
          });
          return { wch: w };
        });
      }
      if (Array.isArray(s.merges) && s.merges.length) {
        ws['!merges'] = s.merges;
      }
      window.XLSX.utils.book_append_sheet(wb, ws, (s.name || 'Sheet1').slice(0, 31));
    });
    window.XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
    toast(`已匯出 Excel：${filename}`, 'success');
    return;
  }

  // Fallback: UTF-8 BOM CSV of first sheet when offline without CDN
  const first = sheetsSpec[0] || { rows: [] };
  const csv = first.rows
    .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(blob, filename.replace(/\.xlsx$/i, '') + '.csv');
  toast('離線模式已匯出 UTF-8 CSV 報表（Excel 可直接開啟）', 'info');
}

export function downloadEmlDraft({ to = '', cc = '', subject = '', htmlBody = '', filename = 'MEP_Report.eml' }) {
  const encodedSubject = `=?UTF-8?B?${btoa(unescape(encodeURIComponent(subject)))}?=`;
  const eml = [
    `To: ${to}`,
    cc ? `Cc: ${cc}` : '',
    `Subject: ${encodedSubject}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    btoa(unescape(encodeURIComponent(`<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body>${htmlBody}</body></html>`)))
  ].filter((line) => line !== '').join('\r\n');

  const blob = new Blob([eml], { type: 'message/rfc822;charset=utf-8' });
  downloadBlob(blob, filename.endsWith('.eml') ? filename : `${filename}.eml`);
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    return true;
  } catch (e) {
    return false;
  }
}

export function initSignaturePad(canvas, initialDataUrl = '', { onChange = null } = {}) {
  if (!canvas) {
    return {
      getDataUrl: () => '',
      clear: () => {},
      undo: () => false,
      canUndo: () => false,
      isEmpty: () => true
    };
  }
  const ctx = canvas.getContext('2d');
  const ratio = Math.max(window.devicePixelRatio || 1, 1);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(rect.width || 300, 260);
  const h = Math.max(rect.height || 130, 120);
  canvas.width = w * ratio;
  canvas.height = h * ratio;
  ctx.scale(ratio, ratio);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  let drawing = false;
  let dirty = false;
  const undoStack = [];

  const pushSnapshot = () => {
    try {
      undoStack.push({ dataUrl: canvas.toDataURL('image/png'), dirty });
      if (undoStack.length > 25) undoStack.shift();
    } catch (_) {}
  };

  const restoreDataUrl = (url, targetDirty) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    dirty = Boolean(targetDirty);
    if (url && url.startsWith('data:image')) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        if (typeof onChange === 'function') onChange();
      };
      img.src = url;
    } else if (typeof onChange === 'function') {
      onChange();
    }
  };

  if (initialDataUrl && initialDataUrl.startsWith('data:image')) {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, 0, 0, w, h);
      dirty = true;
      if (typeof onChange === 'function') onChange();
    };
    img.src = initialDataUrl;
  }

  const getPos = (e) => {
    const r = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const start = (e) => {
    e.preventDefault();
    pushSnapshot();
    try { canvas.setPointerCapture?.(e.pointerId); } catch (_) {}
    drawing = true;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  };
  const move = (e) => {
    if (!drawing) return;
    e.preventDefault();
    dirty = true;
    const p = getPos(e);
    ctx.lineWidth = e.pointerType === 'pen' && e.pressure > 0
      ? Math.max(1.4, Math.min(4.2, e.pressure * 4))
      : 2.2;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const stop = (e) => {
    if (drawing && typeof onChange === 'function') onChange();
    drawing = false;
    try {
      if (e && e.pointerId !== undefined && canvas.hasPointerCapture?.(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    } catch (_) {}
  };

  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  window.addEventListener('pointerup', stop);

  return {
    isEmpty: () => !dirty,
    canUndo: () => undoStack.length > 0,
    undo: () => {
      if (!undoStack.length) return false;
      const snap = undoStack.pop();
      restoreDataUrl(snap.dataUrl, snap.dirty);
      return true;
    },
    clear: () => {
      if (dirty) pushSnapshot();
      dirty = false;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      if (typeof onChange === 'function') onChange();
    },
    getDataUrl: () => (dirty ? canvas.toDataURL('image/png') : '')
  };
}
