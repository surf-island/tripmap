export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
export const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clone = o => JSON.parse(JSON.stringify(o));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const mq = q => { try { return matchMedia(q).matches; } catch (e) { return false; } };
export const reduceMotion = () => mq('(prefers-reduced-motion: reduce)');
export const isNarrow = () => mq('(max-width: 860px)');
export const isTouch = () => mq('(pointer: coarse)');

export const prefs = {
  get(k, d = null) { try { const v = localStorage.getItem('tripmap:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('tripmap:' + k, JSON.stringify(v)); } catch (e) {} }
};

const WD = '日一二三四五六';
export function parseDate(s) { const [y, m, d] = String(s || '').split('-').map(Number); return new Date(y || 2026, (m || 1) - 1, d || 1); }
export function fmtDate(s) { const t = parseDate(s); return `${t.getMonth() + 1}/${t.getDate()}（${WD[t.getDay()]}）`; }
export function shortDate(s) { const t = parseDate(s); return `${t.getMonth() + 1}/${t.getDate()}`; }
export function isoDate(t) { return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; }
export function addDays(s, n) { const t = parseDate(s); t.setDate(t.getDate() + n); return isoDate(t); }
export function addMin(t, m) {
  if (!t) return '';
  const [h, mm] = t.split(':').map(Number); const v = clamp(h * 60 + mm + m, 0, 23 * 60 + 59);
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
}
export function uid(n = 10) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789'; let s = '';
  const r = (crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(n)) : Array.from({ length: n }, () => Math.random() * 256);
  for (let i = 0; i < n; i++) s += a[r[i] % a.length];
  return s;
}

/* ---------- sheet / toast ---------- */
let onSheetClose = null;
export function openSheet(html, { onClose } = {}) {
  $('#layer').innerHTML = `<div class="overlay" data-act="sheet-bg"><div class="sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  onSheetClose = onClose || null;
  const f = $('#layer [autofocus]'); if (f && !isNarrow()) f.focus();
}
export function closeSheet() {
  if (!$('#layer .overlay')) return;
  $('#layer').innerHTML = ''; $('#layer').classList.remove('away');
  const cb = onSheetClose; onSheetClose = null; if (cb) cb();
}
export const sheetOpen = () => !!$('#layer .overlay');
let toastT = 0;
export function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export async function copyText(text, okMsg) {
  let ok = false;
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); ok = true; } } catch (e) {}
  if (!ok) {
    try {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;top:0;opacity:0'; document.body.appendChild(ta); ta.select();
      ok = document.execCommand('copy'); ta.remove();
    } catch (e) {}
  }
  if (ok) { toast(okMsg || '已複製'); return true; }
  openSheet(`<h2 class="sh-title">複製</h2><p class="np-loc">這裡沒辦法直接寫入剪貼簿。長按下面的文字全選後複製。</p>
    <textarea class="copybox" readonly>${esc(text)}</textarea>
    <div class="sh-actions"><span class="sp"></span><button class="btn primary" data-act="sheet-close">完成</button></div>`);
  const ta = $('.copybox'); if (ta) { ta.focus(); ta.select(); }
  return false;
}
