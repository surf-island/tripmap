import './style.css';
import { $, clone, uid, closeSheet, sheetOpen, toast } from './util.js';
import { normalizeTrip } from './model.js';
import { getTrip, putTrip, onChange } from './db.js';
import { decodeTrip } from './share.js';
import * as Home from './home.js';
import * as Editor from './editor.js';

let view = null;   // Home or Editor

async function route() {
  closeSheet();
  Editor.unmountEditor();
  const h = location.hash || '#/';
  if (h.startsWith('#/t/')) {
    const id = decodeURIComponent(h.slice(4));
    const t = await getTrip(id);
    if (!t) { toast('找不到這個行程，可能已經刪除了'); location.replace('#/'); return; }
    view = Editor; Editor.mountEditor(normalizeTrip(t));
  } else if (h.startsWith('#/s/')) {
    try {
      const t = await decodeTrip(h.slice(4));
      view = Editor; Editor.mountEditor(t, { readOnly: true, onSaveCopy: saveCopy });
    } catch (e) {
      view = Home; await Home.mountHome();
      toast('這個分享連結打不開，可能被聊天軟體截斷了。請對方改傳備份檔', 5000);
    }
  } else { view = Home; await Home.mountHome(); }
}
async function saveCopy(trip) {
  const t = normalizeTrip(clone(trip));
  t.id = uid(); t.createdAt = t.updatedAt = Date.now();
  await putTrip(t);
  location.hash = '#/t/' + t.id;
  toast('已存到你的行程，現在可以修改了');
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el || el.tagName === 'A') return;
  const act = el.dataset.act;
  if (act === 'sheet-close') { closeSheet(); return; }
  if (act === 'sheet-bg') { if (e.target === el) closeSheet(); return; }
  const fn = view && view.actions[act];
  if (fn) fn(el, e);
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); return; }
  if (view === Editor && Editor.onKey(e)) return;
  if (e.key === 'Escape' && sheetOpen()) closeSheet();
});
document.addEventListener('input', e => { if (view && view.onInput) view.onInput(e); });
document.addEventListener('change', e => { if (view && view.onChange) view.onChange(e); });
document.addEventListener('submit', e => { if (view && view.onSubmit) view.onSubmit(e); });
window.addEventListener('hashchange', route);
onChange(async msg => {
  if (msg.type === 'put' && Editor.editorActive() && Editor.currentTripId() === msg.id) {
    const t = await getTrip(msg.id); if (t) { Editor.reloadTrip(normalizeTrip(t)); toast('這份行程在另一個分頁改過了，已更新'); }
  }
});
if (!$('#app').children.length) route();
