import Sortable from 'sortablejs';
import { $, $$, esc, clone, isNarrow, isTouch, reduceMotion, fmtDate, shortDate, isoDate, parseDate, prefs, openSheet, closeSheet, sheetOpen, toast, copyText } from './util.js';
import { icon } from './icons.js';
import {
  CATS, INFO_FIELDS, PALETTE, THEMES, dayById, findItem, nid, placeOf, itemCat, itemName, itemSub, dayRange, prevTime, guessTime,
  insertByTime, placeUsage, links, tagChip, coordsFromText, nameFromUrl, isShortMapLink
} from './model.js';
import { putTrip, deleteTrip } from './db.js';
import { createMap } from './map.js';
import { searchPlaces } from './search.js';
import { shareUrl, exportJSON } from './share.js';
import { exportXlsx, tripText } from './export.js';

let T = null;            // the trip being edited
let RO = false;          // read-only (opened from someone's share link)
let onSaveCopy = null;
let UI = null, hist = null, M = null, sortables = [], saveT = 0, saving = false, NP = null, pick = null, spyMute = 0, spyRaf = 0, spyFit = 0;

/* ---------- mount ---------- */
export function mountEditor(trip, opts = {}) {
  T = trip; RO = !!opts.readOnly; onSaveCopy = opts.onSaveCopy || null;
  const saved = RO ? {} : (prefs.get('ui:' + T.id) || {});
  UI = Object.assign({ tab: 'plan', day: null, detail: false, sel: null, open: null, q: '', cat: 'all', mapBig: false }, saved);
  UI.open = null; UI.q = ''; UI.cat = 'all';
  if (!T.days.some(d => d.id === UI.day)) UI.day = T.days[0] ? T.days[0].id : null;
  hist = { past: [], future: [] };
  const app = $('#app'); app.className = 'editor';
  app.innerHTML = `
  <aside class="panel" id="panel">
    <header class="head" id="head"></header>
    <div id="banner"></div>
    <div class="scroll" id="scroll"></div>
    <footer class="bar" id="bar"></footer>
  </aside>
  <section class="map" id="map" aria-label="地圖">
    <div class="map-canvas" id="mapc"></div>
    <div class="map-top"><div class="daychips" id="daychips"></div></div>
    <div class="map-left"><button class="mbtn" data-act="fit">顯示所有地點</button></div>
    <div class="map-ctl">
      <button class="mbtn sq only-m" data-act="mapsize" aria-label="放大或縮小地圖區">⤢</button>
      <button class="mbtn sq" data-act="zin" aria-label="放大地圖">＋</button>
      <button class="mbtn sq" data-act="zout" aria-label="縮小地圖">−</button>
    </div>
    <div class="pickbar" id="pickbar" hidden><span class="txt">點地圖選位置</span><button class="btn sm" data-act="pick-cancel">取消</button></div>
  </section>`;
  M = createMap($('#mapc'), { onPin, onReady: () => fitForTab(false) });
  $('#scroll').addEventListener('scroll', onScrollSpy, { passive: true });
  render();
  if (UI.tab === 'plan' && UI.day && UI.day !== (T.days[0] && T.days[0].id)) requestAnimationFrame(() => { const s = $('#day-' + UI.day); if (s) { spyMute = Date.now() + 900; s.scrollIntoView({ block: 'start' }); } });
  if (!RO && !prefs.get('guide-seen')) setTimeout(() => { if (!sheetOpen()) openGuide(); }, 900);
  if (RO) setTimeout(() => { if (!sheetOpen()) toast('這是別人分享給你的行程。想改的話，先按「存一份到我的行程」', 4200); }, 900);
}
export function unmountEditor() {
  if (!T) return;
  flushSave();
  destroySortable();
  if (M) { try { M.map.remove(); } catch (e) {} M = null; }
  T = null;
}
export const editorActive = () => !!T;
export const currentTripId = () => T && T.id;
export function reloadTrip(trip) { if (!T || trip.id !== T.id) return; T = trip; hist = { past: [], future: [] }; render(); }

function saveUI() { if (!RO) prefs.set('ui:' + T.id, { tab: UI.tab, day: UI.day, detail: UI.detail, mapBig: UI.mapBig }); }

/* ---------- edits, history, autosave ---------- */
function commit(fn, opts = {}) {
  if (RO) { toast('先按「存一份到我的行程」才能修改'); return false; }
  const before = JSON.stringify(T);
  fn(T);
  if (JSON.stringify(T) === before) return false;
  hist.past.push(before); if (hist.past.length > 80) hist.past.shift(); hist.future.length = 0;
  scheduleSave(); scheduleRender(opts); return true;
}
function undo() { if (!hist.past.length) return; hist.future.push(JSON.stringify(T)); T = JSON.parse(hist.past.pop()); scheduleSave(); render(); toast('已復原'); }
function redo() { if (!hist.future.length) return; hist.past.push(JSON.stringify(T)); T = JSON.parse(hist.future.pop()); scheduleSave(); render(); toast('已重做'); }
function scheduleSave() { saving = true; renderStatus(); clearTimeout(saveT); saveT = setTimeout(flushSave, 400); }
async function flushSave() {
  if (!saving || !T || RO) return;
  clearTimeout(saveT); T.updatedAt = Date.now();
  try { await putTrip(T); saving = false; renderStatus(); }
  catch (e) { saving = false; renderStatus(); toast('存檔失敗：瀏覽器的儲存空間可能滿了。試著移除幾張照片'); }
}
window.addEventListener('pagehide', () => { if (T) flushSave(); });

/* ---------- render ---------- */
let renderQueued = false;
function scheduleRender(opts = {}) {
  if (opts.defer) { if (!renderQueued) { renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); } }
  else render();
}
const keyOf = el => !el ? null : el.id ? '#' + el.id : el.dataset && (el.dataset.f || el.dataset.pf || el.dataset.df || el.dataset.tf) ?
  [el.dataset.f, el.dataset.pf, el.dataset.df, el.dataset.tf, el.dataset.id, el.dataset.pid, el.dataset.day].join('|') : null;
function render() {
  if (!T) return;
  const ae = document.activeElement;
  const fk = ae && ae !== document.body && ae.closest && ae.closest('#panel') ? keyOf(ae) : null;
  document.documentElement.style.setProperty('--accent', T.accent || '#E9792B');
  document.title = `${T.title}｜旅圖`;
  $('#panel').classList.toggle('hide-moves', !UI.detail);
  $('#panel').classList.toggle('ro', RO);
  $('#app').classList.toggle('map-big', !!UI.mapBig);
  renderHead(); renderBanner(); renderScroll(); renderBar(); renderDayChips(); renderMapData();
  if (fk) { const el = $$('#panel input, #panel select, #panel textarea').find(e => keyOf(e) === fk); if (el && el !== document.activeElement) try { el.focus({ preventScroll: true }); } catch (e) {} }
}
function renderHead() {
  const tabs = [['plan', '行程'], ['places', '地點'], ['all', '全覽']];
  $('#head').innerHTML = `
    <a class="back" href="#/" aria-label="回到我的行程">${icon('back')}<span>我的行程</span></a>
    <h1 class="trip-title">${esc(T.title)}</h1>
    ${T.route ? `<p class="trip-route">${esc(T.route)}</p>` : ''}
    <div class="tabs" role="tablist">${tabs.map(([v, l]) => `<button class="tab" role="tab" aria-selected="${UI.tab === v}" data-act="tab" data-v="${v}">${l}</button>`).join('')}</div>
    ${UI.tab === 'places' ? `
      <input class="search" id="pq" type="search" placeholder="搜尋店名、當地名稱或點什麼" value="${esc(UI.q)}" autocomplete="off">
      <div class="catchips">${[['all', '全部']].concat(Object.entries(CATS)).map(([k, l]) => `<button class="cchip" aria-pressed="${UI.cat === k}" data-act="cat" data-v="${k}">${l}</button>`).join('')}</div>`
    : `<label class="detail"><input type="checkbox" id="detail" ${UI.detail ? 'checked' : ''}>顯示交通與住宿細節</label>`}`;
}
function renderBanner() {
  $('#banner').innerHTML = RO ? `<div class="banner ro-banner"><span>這是別人分享給你的行程，你看到的是一份唯讀的副本。存一份到你的行程之後就能自己改，不會影響原本那份。</span>
    <div class="row"><button class="btn sm primary" data-act="save-copy">存一份到我的行程</button></div></div>` : '';
}
function renderScroll() {
  const sc = $('#scroll');
  sc.innerHTML = UI.tab === 'plan' ? renderPlan() : UI.tab === 'places' ? renderPlaces() : renderAll();
  if (UI.tab === 'plan' && !RO) initSortable(); else destroySortable();
}
function renderPlan() {
  return T.days.map(dayHTML).join('') + (RO ? '' : `<button class="add-day" data-act="add-day">＋ 新增一天</button>`);
}
function dayHTML(d) {
  const info = d.info || {};
  const infoRows = UI.detail ? INFO_FIELDS.filter(([k]) => info[k]).map(([k, l]) => `<p><b>${l}</b>${esc(info[k])}</p>`).join('') : '';
  const empty = !d.items.length;
  return `<section class="day ${d.id === UI.day ? 'is-cur' : ''}" id="day-${d.id}" data-day="${d.id}" style="--dc:${esc(d.color)}">
    <div class="day-head" data-act="day-focus" data-day="${d.id}">
      <span class="day-dot"></span>
      <div><h2 class="day-line"><span class="day-date">${fmtDate(d.date)}</span><span class="day-title">${esc(d.title)}</span></h2>
      ${d.sub ? `<p class="day-sub">${esc(d.sub)}</p>` : ''}</div>
      <span class="day-range">${dayRange(d)}</span>
      ${RO ? '<span></span>' : `<button class="ibtn" data-act="day-edit" data-day="${d.id}" aria-label="編輯 ${shortDate(d.date)}">${icon('edit')}</button>`}
    </div>
    ${infoRows ? `<div class="day-info">${infoRows}</div>` : ''}
    <ol class="items" data-day="${d.id}" data-list="items">${d.items.map((it, i) => itemHTML(it, d, 'items', i)).join('')}</ol>
    ${empty && !RO ? '<p class="day-empty">這天還沒有行程。</p>' : ''}
    ${RO ? '' : `<button class="add-item" data-act="add" data-day="${d.id}">＋ 新增地點或行程</button>`}
    ${(d.alts.length || !RO) ? `<div class="alts"><p class="alts-head">備案<span>${RO ? '' : d.alts.length ? '拖進上面就排進行程' : '把行程拖到這裡就變備案'}</span></p>
      <ol class="items" data-day="${d.id}" data-list="alts">${d.alts.map((it, i) => itemHTML(it, d, 'alts', i)).join('')}</ol></div>` : ''}
  </section>`;
}
function itemHTML(it, d, list, idx) {
  const p = placeOf(T, it);
  const isAlt = list === 'alts';
  const pt = !isAlt ? prevTime(d.items, idx) : '';
  const warn = !isAlt && it.t && pt && it.t < pt;
  const sub = itemSub(T, it);
  const open = UI.open === it.id;
  const chips = (it.opt ? '<span class="chip chip-opt">選配</span>' : '') + (it.k !== 'move' ? tagChip(p) : '');
  return `<li class="item k-${it.k}${it.opt ? ' is-opt' : ''}${isAlt ? ' is-alt' : ''}${UI.sel === it.id ? ' is-sel' : ''}${open ? ' is-open' : ''}" data-id="${it.id}">
    <div class="it-row" data-act="item" data-id="${it.id}" role="button" tabindex="0" aria-expanded="${open}">
      <span class="it-time${warn ? ' warn' : ''}"${warn ? ' title="時間比上一項早"' : ''}>${esc(it.t || '')}</span>
      <span class="it-ic">${icon(itemCat(T, it))}</span>
      <div class="it-body"><div class="it-name">${esc(itemName(T, it))}${chips}</div>${sub ? `<div class="it-note">${esc(sub)}</div>` : ''}</div>
      ${p && p.photo && it.k !== 'move' ? `<img class="it-thumb" src="${p.photo}" alt="">` : '<span></span>'}
    </div>
    ${open ? (RO ? viewerHTML(it) : editorHTML(it, d, list)) : ''}
  </li>`;
}
function linksHTML(pid) {
  const L = links(T, pid), p = T.places[pid];
  return `<div class="links">
    <a class="lnk gm" href="${esc(L.gm)}" target="_blank" rel="noopener">Google 地圖</a>
    <a class="lnk" href="${esc(L.nv)}" target="_blank" rel="noopener">Naver 地圖</a>
    <a class="lnk" href="${esc(L.gs)}" target="_blank" rel="noopener">搜尋</a>
    <a class="lnk" href="${esc(L.img)}" target="_blank" rel="noopener">看照片</a>
    ${p.photo || RO ? '' : `<button class="lnk" data-act="photo-add" data-pid="${pid}">${icon('photo')}加照片</button>`}
  </div>`;
}
function photoHTML(pid) {
  const p = T.places[pid]; if (!p.photo) return '';
  return `<figure class="photo"><img src="${p.photo}" alt="${esc(p.name)}">${RO ? '' : `<button class="btn sm" data-act="photo-del" data-pid="${pid}">移除照片</button>`}</figure>`;
}
function viewerHTML(it) {
  const p = placeOf(T, it);
  return `<div class="it-edit">${p ? linksHTML(it.p) : ''}${p && p.order ? `<p class="order"><b>點什麼</b>${esc(p.order)}</p>` : ''}${p ? photoHTML(it.p) : ''}${!p ? '<p class="np-loc">這一項沒有地點。</p>' : ''}</div>`;
}
const catOptions = cur => Object.entries(CATS).map(([k, l]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${l}</option>`).join('');
function placeFormHTML(pid, canDelete) {
  const p = T.places[pid];
  return `<div class="pl-form">
    <div class="ed-grid two">
      <label class="fld"><span>名稱</span><input value="${esc(p.name)}" data-pf="name" data-pid="${pid}"></label>
      <label class="fld"><span>當地名稱（Naver 搜尋用）</span><input value="${esc(p.ko || '')}" data-pf="ko" data-pid="${pid}"></label></div>
    <div class="ed-grid two">
      <label class="fld"><span>類型</span><select data-pf="cat" data-pid="${pid}">${catOptions(p.cat)}</select></label>
      <label class="fld"><span>標記</span><select data-pf="tag" data-pid="${pid}"><option value="">無</option><option value="chain" ${p.tag === 'chain' ? 'selected' : ''}>連鎖</option><option value="multi" ${p.tag === 'multi' ? 'selected' : ''}>多分店</option></select></label></div>
    <label class="fld"><span>點什麼</span><textarea rows="2" data-pf="order" data-pid="${pid}">${esc(p.order || '')}</textarea></label>
    <div class="loc-row"><span class="coords">${p.lat != null ? `${(+p.lat).toFixed(5)}, ${(+p.lng).toFixed(5)}` : '還沒有位置'}</span>
      <button class="btn sm" data-act="pick-place" data-pid="${pid}">在地圖上調整位置</button></div>
    <label class="fld"><span>或貼上 Google／Naver 地圖網址</span><input data-pf="url" data-pid="${pid}" placeholder="https://www.google.com/maps/place/…" inputmode="url" autocomplete="off"></label>
    ${canDelete ? `<div><button class="btn sm danger" data-act="place-del" data-pid="${pid}">刪除這個地點</button></div>` : ''}
  </div>`;
}
function editorHTML(it, d, list) {
  const p = placeOf(T, it);
  const opts = T.days.map(x => `<option value="${x.id}|items" ${list === 'items' && x.id === d.id ? 'selected' : ''}>${fmtDate(x.date)} ${esc(x.title)}</option>`).join('') +
    T.days.map(x => `<option value="${x.id}|alts" ${list === 'alts' && x.id === d.id ? 'selected' : ''}>${shortDate(x.date)} 的備案</option>`).join('');
  return `<div class="it-edit">
    <div class="ed-grid">
      <label class="fld"><span>時間</span><input type="time" value="${esc(it.t || '')}" data-f="t" data-id="${it.id}"></label>
      <label class="fld"><span>${p ? '要做什麼' : '名稱'}</span><input value="${esc(it.x || '')}" data-f="x" data-id="${it.id}" placeholder="${p ? '例如：午餐、看日落' : '例如：回飯店休息'}"></label>
    </div>
    <label class="fld"><span>備註</span><textarea rows="2" data-f="n" data-id="${it.id}" placeholder="預約、營業時間、提醒">${esc(it.n || '')}</textarea></label>
    ${p ? linksHTML(it.p) : ''}
    ${p && p.order ? `<p class="order"><b>點什麼</b>${esc(p.order)}</p>` : ''}
    ${p ? photoHTML(it.p) : ''}
    <label class="fld fld-inline"><span>放到</span><select data-f="move" data-id="${it.id}">${opts}</select></label>
    <div class="ed-row">
      <button class="btn sm${it.opt ? ' on' : ''}" data-act="opt" data-id="${it.id}" aria-pressed="${!!it.opt}">選配</button>
      <button class="btn sm" data-act="up" data-id="${it.id}" aria-label="往上移">↑ 上移</button>
      <button class="btn sm" data-act="down" data-id="${it.id}" aria-label="往下移">↓ 下移</button>
      <button class="btn sm danger" data-act="del" data-id="${it.id}">刪除</button>
    </div>
    ${p ? `<details class="pl-more"><summary>編輯地點資料（改了會套用到每一天）</summary>${placeFormHTML(it.p, false)}</details>` : ''}
  </div>`;
}
function renderPlaces() {
  const usage = placeUsage(T);
  const q = UI.q.trim().toLowerCase();
  const all = Object.keys(T.places);
  const ids = all.filter(id => {
    const p = T.places[id];
    if (UI.cat !== 'all' && p.cat !== UI.cat) return false;
    return !q || [p.name, p.ko, p.order].join(' ').toLowerCase().includes(q);
  });
  const uns = all.filter(id => !usage[id]).length;
  const groups = Object.keys(CATS).map(c => [c, ids.filter(id => T.places[id].cat === c)]).filter(g => g[1].length);
  const sortFn = (a, b) => (usage[a] ? 1 : 0) - (usage[b] ? 1 : 0) || T.places[a].name.localeCompare(T.places[b].name, 'zh-Hant');
  if (!all.length) return `<div class="empty"><p>還沒有任何地點。</p><p>想去但還沒決定哪天的店，可以先存在這裡。</p>${RO ? '' : '<button class="btn primary" data-act="new-place">＋ 新增地點</button>'}</div>`;
  return `<p class="pl-sum">${all.length} 個地點，${uns} 個還沒排進行程${q || UI.cat !== 'all' ? `，符合條件 ${ids.length} 個` : ''}</p>
    ${groups.map(([c, list]) => `<section class="pgroup"><h2 class="pg-head">${CATS[c]}<span>${list.length}</span></h2>
      <ul class="plist">${list.sort(sortFn).map(id => placeRowHTML(id, usage[id])).join('')}</ul></section>`).join('')}
    ${ids.length ? '' : '<p class="pl-sum">沒有符合的地點。換個關鍵字，或新增一個。</p>'}
    ${RO ? '' : '<button class="add-day" data-act="new-place">＋ 新增地點</button>'}`;
}
function placeRowHTML(id, uses) {
  const p = T.places[id]; const open = UI.open === 'p:' + id;
  const color = uses ? uses[0].d.color : '#647075';
  const whens = uses ? uses.map(u => `<span class="when" style="--dc:${esc(u.d.color)}">${shortDate(u.d.date)}${u.alt ? ' 備案' : (u.it.t ? ' ' + u.it.t : '')}</span>`).join('') : '<span class="when none">還沒排</span>';
  return `<li class="prow${uses ? '' : ' unsched'}${UI.sel === 'p:' + id ? ' is-sel' : ''}${open ? ' is-open' : ''}" data-pid="${id}" style="--dc:${esc(color)}">
    <div class="pr-main" data-act="place" data-pid="${id}" role="button" tabindex="0" aria-expanded="${open}">
      <span class="it-ic">${icon(p.cat)}</span>
      <div class="it-body"><div class="it-name">${esc(p.name)}${tagChip(p)}</div>
        ${p.ko ? `<div class="it-note ko">${esc(p.ko)}</div>` : ''}
        ${p.order ? `<div class="it-note">${esc(p.order)}</div>` : ''}
        <div class="whens">${whens}</div></div>
      ${p.photo ? `<img class="it-thumb" src="${p.photo}" alt="">` : '<span></span>'}
    </div>
    ${open ? `<div class="it-edit">${linksHTML(id)}${photoHTML(id)}
      ${RO ? '' : `<div class="ed-row"><span class="lbl">排進</span>${T.days.map(d => `<button class="dchip sm" style="--c:${esc(d.color)}" data-act="schedule" data-pid="${id}" data-day="${d.id}"><i></i>${shortDate(d.date)}</button>`).join('')}</div>
      ${placeFormHTML(id, !uses)}`}</div>` : ''}
  </li>`;
}
function renderAll() {
  return `<ol class="ov">${T.days.map(d => {
    const stops = d.items.filter(it => it.p && it.k !== 'move');
    const drive = d.info && d.info.drive ? d.info.drive.split('｜')[0] : '';
    return `<li class="ov-day" style="--dc:${esc(d.color)}" data-act="goto-day" data-day="${d.id}" role="button" tabindex="0">
      <span class="day-dot"></span>
      <div><h2 class="day-line"><span class="day-date">${fmtDate(d.date)}</span><span class="day-title">${esc(d.title)}</span></h2>
      ${d.sub ? `<p class="day-sub">${esc(d.sub)}</p>` : ''}
      <p class="ov-meta">${stops.length} 個地點${drive ? '，' + esc(drive) : ''}${dayRange(d) ? '，' + dayRange(d) : ''}</p></div></li>`;
  }).join('')}</ol>`;
}
function renderStatus() {
  const s = $('#bar .status'); if (!s) return;
  s.innerHTML = RO ? '唯讀：別人分享的行程' : saving ? '<i class="dot"></i>儲存中…' : '已存在這台裝置';
  const u = $('#bar [data-act="undo"]'), r = $('#bar [data-act="redo"]');
  if (u) u.disabled = !hist.past.length; if (r) r.disabled = !hist.future.length;
}
function renderBar() {
  $('#bar').innerHTML = RO
    ? `<span class="status"></span><button class="ibtn" data-act="guide" aria-label="使用說明" title="使用說明">${icon('help')}</button>
       <button class="btn primary" data-act="save-copy">存一份到我的行程</button><button class="btn" data-act="tools">工具</button>`
    : `<span class="status"></span>
       <button class="ibtn" data-act="guide" aria-label="使用說明" title="使用說明">${icon('help')}</button>
       <button class="ibtn" data-act="undo" aria-label="復原">${icon('undo')}</button>
       <button class="ibtn" data-act="redo" aria-label="重做">${icon('redo')}</button>
       <button class="btn primary" data-act="share">${icon('share')}分享</button>
       <button class="btn" data-act="tools">工具</button>`;
  renderStatus();
}
function renderDayChips() {
  const el = $('#daychips'); if (!el) return;
  if (UI.tab !== 'plan') { el.innerHTML = ''; return; }
  el.innerHTML = T.days.map(d => `<button class="dchip" style="--c:${esc(d.color)}" aria-pressed="${d.id === UI.day}" data-act="mapday" data-day="${d.id}"><i></i>${shortDate(d.date)}</button>`).join('');
  const cur = $('.dchip[aria-pressed="true"]', el);
  if (cur) { const l = cur.offsetLeft - el.offsetLeft; if (l < el.scrollLeft || l + cur.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = l - 20; }
}

/* ---------- drag and drop ---------- */
function destroySortable() { sortables.forEach(s => { try { s.destroy(); } catch (e) {} }); sortables = []; }
function initSortable() {
  destroySortable();
  $$('#scroll ol.items').forEach(el => {
    sortables.push(new Sortable(el, {
      group: 'items', animation: reduceMotion() ? 0 : 160, delay: 230, delayOnTouchOnly: true, touchStartThreshold: 6,
      draggable: '.item', filter: '.it-edit', preventOnFilter: false,
      ghostClass: 'is-ghost', chosenClass: 'is-chosen', dragClass: 'is-drag', forceFallback: true, fallbackOnBody: true, fallbackTolerance: 4,
      scroll: true, bubbleScroll: true, onEnd: onDragEnd
    }));
  });
}
function onDragEnd(ev) {
  const order = $$('#scroll ol.items').map(ol => ({ day: ol.dataset.day, list: ol.dataset.list, ids: $$(':scope > .item', ol).map(li => li.dataset.id) }));
  const movedId = ev && ev.item && ev.item.dataset.id;
  const changed = commit(t => {
    const all = {};
    t.days.forEach(d => d.items.concat(d.alts).forEach(it => { all[it.id] = it; }));
    order.forEach(o => { const d = t.days.find(x => x.id === o.day); if (d) d[o.list] = o.ids.map(id => all[id]).filter(Boolean); });
  });
  if (changed && movedId) { const loc = findItem(T, movedId); if (loc) { UI.day = loc.d.id; UI.sel = movedId; render(); } }
  else if (!changed) render();
}

/* ---------- map ---------- */
function mapModel() {
  const pins = [], routes = [];
  if (UI.tab === 'places') {
    const usage = placeUsage(T);
    Object.entries(T.places).forEach(([id, p]) => {
      if (p.lat == null) return; const u = usage[id]; const sel = UI.sel === 'p:' + id;
      pins.push({ key: 'p:' + id, pid: id, lat: p.lat, lng: p.lng, color: u ? u[0].d.color : '#647075', cat: p.cat, name: p.name, time: '', full: true, hollow: !u, sel, prio: sel ? 100 : u ? 5 : 4, minZoom: 10.5 });
    });
    return { pins, routes };
  }
  T.days.forEach(d => {
    const cur = UI.tab === 'all' || d.id === UI.day;
    const seq = [], seen = {};
    d.items.forEach(it => {
      const p = placeOf(T, it); if (!p || p.lat == null || it.k === 'act') return;
      if (it.k === 'move' && !UI.detail && p.cat !== 'stay') return;
      seq.push([p.lng, p.lat]);
      if (seen[it.p]) { if (UI.sel === it.id) Object.assign(seen[it.p], { sel: true, prio: 100, key: it.id, iid: it.id }); return; }
      const sel = UI.sel === it.id;
      seen[it.p] = { key: it.id, iid: it.id, pid: it.p, day: d.id, lat: p.lat, lng: p.lng, color: d.color, cat: p.cat, name: p.name, time: UI.tab === 'plan' ? it.t || '' : '', full: cur, hollow: !!it.opt, sel, prio: sel ? 100 : cur ? 10 : 1, minZoom: UI.tab === 'all' ? 10.5 : 0 };
      pins.push(seen[it.p]);
    });
    if (cur && UI.tab === 'plan') d.alts.forEach(it => {
      const p = placeOf(T, it); if (!p || p.lat == null || seen[it.p]) return; const sel = UI.sel === it.id;
      seen[it.p] = { key: it.id, iid: it.id, pid: it.p, day: d.id, lat: p.lat, lng: p.lng, color: d.color, cat: p.cat, name: p.name, time: '備案', full: true, hollow: true, sel, prio: sel ? 100 : 3, minZoom: 0 };
      pins.push(seen[it.p]);
    });
    if (cur && seq.length > 1) routes.push({ coords: seq, color: d.color, all: UI.tab === 'all' });
  });
  if (UI.tab === 'plan') { const curP = new Set(pins.filter(p => p.full).map(p => p.pid)); return { pins: pins.filter(p => p.full || !curP.has(p.pid)), routes }; }
  return { pins, routes };
}
function renderMapData() { if (M) M.setModel(mapModel()); }
function dayPoints(d) {
  const pts = [];
  d.items.forEach(it => { const p = placeOf(T, it); if (!p || p.lat == null || it.k === 'act') return; if (it.k === 'move' && !UI.detail && p.cat !== 'stay') return; pts.push([p.lng, p.lat]); });
  return pts;
}
function fitForTab(animate = true) {
  if (!M) return;
  let pts;
  if (UI.tab === 'plan') { const d = dayById(T, UI.day); pts = d ? dayPoints(d) : []; if (!pts.length) pts = allPoints(); }
  else pts = mapModel().pins.filter(p => p.full).map(p => [p.lng, p.lat]);
  M.fit(pts, { animate, center: T.center });
}
const allPoints = () => Object.values(T.places).filter(p => p.lat != null).map(p => [p.lng, p.lat]);
function focusPlace(pid) { const p = T.places[pid]; if (p && p.lat != null && M) M.focus(p.lat, p.lng); }
function onPin(pn) {
  if (pn.pid && UI.tab === 'places') { UI.sel = 'p:' + pn.pid; UI.open = 'p:' + pn.pid; render(); scrollToEl($(`.prow[data-pid="${pn.pid}"]`)); return; }
  const changedDay = UI.day !== pn.day;
  UI.sel = pn.iid; UI.day = pn.day;
  if (UI.tab === 'all') { UI.tab = 'plan'; saveUI(); render(); fitForTab(); }
  else { saveUI(); render(); if (changedDay) fitForTab(); }
  scrollToEl($(`.item[data-id="${pn.iid}"]`));
}
function scrollToEl(el, block = 'center') {
  if (!el) return; spyMute = Date.now() + 900;
  try { el.scrollIntoView({ block, behavior: reduceMotion() ? 'auto' : 'smooth' }); } catch (e) { el.scrollIntoView(); }
}
function onScrollSpy() {
  if (!T || UI.tab !== 'plan' || Date.now() < spyMute) return;
  cancelAnimationFrame(spyRaf);
  spyRaf = requestAnimationFrame(() => {
    const sc = $('#scroll'); if (!sc) return;
    const line = sc.getBoundingClientRect().top + Math.min(160, sc.clientHeight * 0.35);
    let cur = null;
    $$('.day', sc).forEach(sec => { if (sec.getBoundingClientRect().top <= line) cur = sec.dataset.day; });
    cur = cur || (T.days[0] && T.days[0].id);
    if (cur && cur !== UI.day) {
      UI.day = cur; saveUI();
      $$('.day', sc).forEach(s => s.classList.toggle('is-cur', s.dataset.day === cur));
      renderDayChips(); renderMapData();
      clearTimeout(spyFit); spyFit = setTimeout(() => fitForTab(), 140);
    }
  });
}

/* ---------- pick a spot on the map ---------- */
function startPick(label, cb) {
  pick = { shrink: false };
  $('#pickbar .txt').textContent = label; $('#pickbar').hidden = false;
  $('#layer').classList.add('away');
  if (isNarrow() && !UI.mapBig) { pick.shrink = true; UI.mapBig = true; $('#app').classList.add('map-big'); setTimeout(() => M && M.resize(), 50); }
  M.startPick((lat, lng) => { endPick(); cb(lat, lng); });
}
function endPick(cancelled) {
  if (!pick) return;
  if (pick.shrink) { UI.mapBig = false; $('#app').classList.remove('map-big'); setTimeout(() => M && M.resize(), 50); }
  pick = null; M.endPick(); $('#pickbar').hidden = true; $('#layer').classList.remove('away');
  if (cancelled && !sheetOpen()) M.setTemp(null);
}

/* ---------- sheets ---------- */
function swatchesHTML(cur, act, day) {
  return `<div class="swatches">${PALETTE.map(c => `<button class="sw" style="--c:${c}" aria-label="${c}" aria-pressed="${(cur || '').toLowerCase() === c.toLowerCase()}" data-act="${act}" data-v="${c}"${day ? ` data-day="${day}"` : ''}></button>`).join('')}
    <input type="color" value="${esc(cur || '#E9792B')}" aria-label="自訂顏色" ${day ? `data-df="color" data-day="${day}"` : 'data-tf="accent"'}></div>`;
}
function openDaySheet(id) {
  const d = dayById(T, id); if (!d) return; const info = d.info || {};
  openSheet(`<h2 class="sh-title">編輯 ${fmtDate(d.date)}</h2>
    <div class="ed-grid two">
      <label class="fld"><span>日期</span><input type="date" value="${esc(d.date)}" data-df="date" data-day="${id}"></label>
      <label class="fld"><span>標題</span><input value="${esc(d.title)}" data-df="title" data-day="${id}"></label></div>
    <label class="fld"><span>重點</span><input value="${esc(d.sub || '')}" data-df="sub" data-day="${id}" placeholder="這天最想做的事"></label>
    <div class="fld"><span>這天的顏色</span>${swatchesHTML(d.color, 'daycolor', id)}</div>
    ${INFO_FIELDS.map(([k, l]) => `<label class="fld"><span>${l}</span><textarea rows="2" data-df="info.${k}" data-day="${id}">${esc(info[k] || '')}</textarea></label>`).join('')}
    <div class="sh-actions"><button class="btn" data-act="sort-day" data-day="${id}">依時間排序</button><button class="btn danger" data-act="del-day" data-day="${id}">刪除這天</button><span class="sp"></span><button class="btn primary" data-act="sheet-close">完成</button></div>`);
}
function placePickHTML(dayId, q) {
  const usage = placeUsage(T); q = (q || '').trim().toLowerCase();
  const ids = Object.keys(T.places).filter(id => { const p = T.places[id]; return !q || [p.name, p.ko, p.order].join(' ').toLowerCase().includes(q); })
    .sort((a, b) => (usage[a] ? 1 : 0) - (usage[b] ? 1 : 0) || T.places[a].name.localeCompare(T.places[b].name, 'zh-Hant'));
  if (!Object.keys(T.places).length) return '<li class="np-loc">這趟旅行還沒有地點。用上面的「新地點」搜尋一個。</li>';
  if (!ids.length) return '<li class="np-loc">找不到。可以改用「新地點」搜尋。</li>';
  return ids.map(id => {
    const p = T.places[id], u = usage[id];
    return `<li class="${u ? '' : 'unsched'}" style="--dc:${esc(u ? u[0].d.color : '#647075')}"><button data-act="add-pick" data-pid="${id}" data-day="${dayId}">
      <span class="it-ic">${icon(p.cat)}</span><span class="it-body"><span class="it-name">${esc(p.name)}</span>
      <span class="it-note" style="display:block">${u ? '已排：' + u.map(x => shortDate(x.d.date)).join('、') : '還沒排'}${p.ko ? '｜' + esc(p.ko) : ''}</span></span></button></li>`;
  }).join('');
}
function openAddSheet(dayId, mode) {
  const d = dayById(T, dayId); if (!d) return;
  mode = mode || (Object.keys(T.places).length ? 'mine' : 'new');
  if (mode === 'new' && !NP) NP = { lat: null, lng: null };
  const segs = [['mine', '我的地點'], ['new', '新地點'], ['plain', '純行程']];
  const time = ($('#add-time') && $('#add-time').value) || guessTime(d);
  let body = '';
  if (mode === 'mine') body = `<input class="search" id="add-q" type="search" placeholder="搜尋這趟旅行的地點" autocomplete="off" style="margin:0"><ul class="pick-list" id="add-list" data-day="${dayId}">${placePickHTML(dayId, '')}</ul>`;
  else if (mode === 'new') body = newPlaceFormHTML(dayId);
  else body = `<label class="fld"><span>名稱</span><input id="pl-name" placeholder="例如：回飯店休息、查放榜" autofocus></label>
    <label class="fld"><span>類型</span><select id="pl-kind"><option value="act">活動</option><option value="move">交通／休息</option></select></label>
    <label class="fld"><span>備註</span><input id="pl-note"></label>
    <div class="sh-actions"><span class="sp"></span><button class="btn" data-act="sheet-close">取消</button><button class="btn primary" data-act="plain-save" data-day="${dayId}">加入</button></div>`;
  openSheet(`<h2 class="sh-title">加到 ${fmtDate(d.date)}</h2>
    <div class="seg">${segs.map(([v, l]) => `<button class="seg-b" aria-pressed="${mode === v}" data-act="add-mode" data-day="${dayId}" data-v="${v}">${l}</button>`).join('')}</div>
    <label class="fld" style="max-width:160px"><span>時間</span><input type="time" id="add-time" value="${esc(time)}"></label>
    ${body}`, { onClose: () => { NP = null; if (M) M.setTemp(null); } });
}
function newPlaceFormHTML(dayId) {
  return `<div class="fld"><span>搜尋地點</span>
      <form class="search-row" data-form="np-search"><input id="np-q" type="search" placeholder="店名、景點或地址" autocomplete="off" enterkeyhint="search" autofocus><button class="btn sm" type="submit">${icon('search')}搜尋</button></form>
      <ul class="pick-list results" id="np-results"></ul></div>
    <label class="fld"><span>名稱</span><input id="np-name" placeholder="例如：西歸浦每日偶來市場" value="${esc(NP && NP.name || '')}"></label>
    <div class="ed-grid two">
      <label class="fld"><span>當地名稱（選填）</span><input id="np-ko" value="${esc(NP && NP.ko || '')}"></label>
      <label class="fld"><span>類型</span><select id="np-cat">${catOptions(NP && NP.cat || 'food')}</select></label></div>
    <div class="fld"><span>位置</span>
      <p class="np-loc${NP && NP.lat != null ? ' ok' : ''}" id="np-loc">${npLocText()}</p>
      <div class="loc-btns"><button class="btn sm" data-act="np-pick">在地圖上點選</button></div>
      <input id="np-url" placeholder="或貼上 Google／Naver 地圖網址" inputmode="url" autocomplete="off" style="margin-top:6px"></div>
    <label class="fld"><span>點什麼／備註</span><textarea id="np-order" rows="2">${esc(NP && NP.order || '')}</textarea></label>
    <div class="sh-actions"><span class="sp"></span><button class="btn" data-act="sheet-close">取消</button><button class="btn primary" data-act="np-save" data-day="${dayId || ''}">${dayId ? '加入行程' : '新增地點'}</button></div>`;
}
function npLocText() {
  if (!NP || NP.lat == null) return '還沒有位置。先用上面的搜尋找，找不到就在地圖上點，或貼地圖網址。';
  return `${NP.src}：${NP.lat.toFixed(5)}, ${NP.lng.toFixed(5)}`;
}
function setNP(lat, lng, src) {
  NP = Object.assign(NP || {}, { lat, lng, src });
  if (M) { M.setTemp(lat, lng); M.focus(lat, lng); }
  const loc = $('#np-loc'); if (loc) { loc.textContent = npLocText(); loc.classList.add('ok'); }
}
function readNP() { NP = NP || {}; ['name', 'ko', 'cat', 'order'].forEach(f => { const el = $('#np-' + f); if (el) NP[f] = el.value.trim(); }); }
let lastResults = [];
async function runSearch() {
  const q = ($('#np-q') || {}).value || ''; const box = $('#np-results'); if (!box || !q.trim()) return;
  box.innerHTML = '<li class="np-loc">搜尋中…</li>';
  const bias = M ? M.center() : T.center;
  try {
    lastResults = await searchPlaces(q, bias);
    if (!lastResults.length) { box.innerHTML = '<li class="np-loc">找不到。OpenStreetMap 不一定有小店，可以在地圖上點選位置，或貼上 Google 地圖網址。</li>'; return; }
    box.innerHTML = lastResults.map((r, i) => `<li><button data-act="np-result" data-i="${i}" type="button"><span class="it-ic" style="--dc:#647075">${icon(r.cat)}</span>
      <span class="it-body"><span class="it-name">${esc(r.name)}</span><span class="it-note" style="display:block">${esc(r.sub)}</span></span></button></li>`).join('') +
      '<li class="np-loc src">搜尋結果來自 OpenStreetMap</li>';
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    box.innerHTML = '<li class="np-loc">搜尋服務暫時連不上。可以在地圖上點選位置，或貼上 Google 地圖網址。</li>';
  }
}
function openNewPlaceSheet() { NP = { lat: null, lng: null }; openSheet(`<h2 class="sh-title">新增地點</h2>${newPlaceFormHTML('')}`, { onClose: () => { NP = null; if (M) M.setTemp(null); } }); }

/* ---------- guide ---------- */
function guideHTML() {
  const steps = [
    ['list', '看每一天', `往下滑就是下一天，${isNarrow() ? '上面' : '右邊'}的地圖會跟著換成那天的路線。點地圖上方的日期，可以直接跳到那天。`],
    ['other', '看地點細節', '點任何一個行程，會展開時間、備註、要點什麼，還有 Google 和 Naver 地圖按鈕，出發時直接導航。點地圖上的圖釘，也會跳到那一項。'],
    ['drag', '改行程', `${isTouch() ? '長按一下再拖曳' : '按住拖曳'}，可以換順序，也可以拖到別天。每天最下面的「備案」，拖進上面就排進行程了。要加新的地方，按「＋ 新增地點或行程」，可以直接搜尋店名。`],
    ['share', '分享給旅伴', '修改會自動存在這台裝置，不用按儲存。按「分享」產生連結傳給旅伴，對方打開就能看，也能存一份自己改。']
  ];
  return `<h2 class="sh-title">怎麼用旅圖</h2>
    <p class="guide-lede">${isNarrow() ? '上面是地圖，下面是每一天的行程。' : '左邊是每一天的行程，右邊是地圖。'}兩邊是連動的。</p>
    <ol class="guide">${steps.map(([ic, t, d]) => `<li><span class="g-ic">${icon(ic)}</span><div><b>${t}</b><p>${d}</p></div></li>`).join('')}</ol>
    <p class="guide-more">行程只存在這個瀏覽器裡，換手機或換瀏覽器就看不到。要搬過去，用「分享」連結或「工具」裡的備份檔。這份說明隨時可以從下方的 ${icon('help')} 再打開。</p>
    <div class="sh-actions"><span class="sp"></span><button class="btn primary" data-act="sheet-close" autofocus>開始使用</button></div>`;
}
function openGuide() { prefs.set('guide-seen', 1); openSheet(guideHTML()); }

function openTools() {
  const tools = [
    ...(RO ? [] : [['share', 'share', '分享連結', '產生連結，旅伴打開就能看，也能存一份自己改']]),
    ['export', 'sheet', '匯出 Excel', '每天一欄的行程表、逐項明細和地點清單'],
    ['copytext', 'copy', '複製成文字', '貼到 LINE 或筆記'],
    ['backup', 'download', '下載備份檔', '換裝置或給別人時，用首頁的「匯入」打開'],
    ['guide', 'help', '使用說明', '第一次用的人從這裡看起']
  ];
  openSheet(`<h2 class="sh-title">工具</h2>
    <div class="tool-list">${tools.map(([a, ic, t, s]) => `<button class="tool" data-act="${a}">${icon(ic)}<span><b>${t}</b><small>${s}</small></span></button>`).join('')}</div>
    ${RO ? '' : `
    <h3 class="sh-sub">配色</h3>
    <div class="themes">${THEMES.map((t, i) => `<button class="theme" data-act="theme" data-v="${i}" aria-pressed="${(T.accent || '').toLowerCase() === t.accent.toLowerCase()}"><span>${t.name}</span><span class="strip">${t.days.map(c => `<i style="--c:${c}"></i>`).join('')}</span></button>`).join('')}</div>
    <div class="fld"><span>主色（按鈕、分頁）</span>${swatchesHTML(T.accent, 'accent')}</div>
    <h3 class="sh-sub">行程資料</h3>
    <label class="fld"><span>行程名稱</span><input data-tf="title" value="${esc(T.title)}"></label>
    <label class="fld"><span>路線</span><input data-tf="route" value="${esc(T.route || '')}" placeholder="例如：台北 → 濟州 → 台北"></label>
    <div class="sh-actions"><button class="btn danger" data-act="del-trip">刪除這趟旅行</button><span class="sp"></span><button class="btn primary" data-act="sheet-close">完成</button></div>`}
    ${RO ? '<div class="sh-actions"><span class="sp"></span><button class="btn primary" data-act="sheet-close">完成</button></div>' : ''}`);
}
async function openShare() {
  openSheet(`<h2 class="sh-title">分享「${esc(T.title)}」</h2><p class="np-loc">正在產生連結…</p>`);
  await flushSave();
  let url = '';
  try { url = await shareUrl(T); } catch (e) { openSheet(`<h2 class="sh-title">分享</h2><p class="np-loc">這個瀏覽器沒辦法產生分享連結。改用「工具」裡的「下載備份檔」傳給對方。</p><div class="sh-actions"><span class="sp"></span><button class="btn primary" data-act="sheet-close">完成</button></div>`); return; }
  const long = url.length > 7000;
  const canNative = typeof navigator.share === 'function';
  const hasPhotos = Object.values(T.places).some(p => p.photo);
  openSheet(`<h2 class="sh-title">分享「${esc(T.title)}」</h2>
    <p class="guide-lede">拿到連結的人可以看完整的行程，也可以存一份到他自己的「我的行程」再修改。他改的不會影響你這份。</p>
    <input class="share-url" id="share-url" readonly value="${esc(url)}" aria-label="分享連結">
    <div class="sh-actions" style="margin-top:0">
      <button class="btn primary" data-act="copy-share">${icon('link')}複製連結</button>
      ${canNative ? `<button class="btn" data-act="native-share">用其他 App 分享</button>` : ''}
    </div>
    <ul class="share-notes">
      <li>連結裡就是這份行程的內容。之後你再修改，要重新分享一次，對方才看得到新版本。</li>
      ${hasPhotos ? '<li>你加的照片不會放進連結。</li>' : ''}
      ${long ? '<li>這個連結比較長，少數聊天軟體可能會截斷。如果對方打不開，改傳備份檔。</li>' : ''}
    </ul>
    <div class="sh-actions"><button class="btn" data-act="backup">${icon('download')}改傳備份檔</button><span class="sp"></span><button class="btn" data-act="sheet-close">完成</button></div>`);
  window.__shareUrl = url;
}

/* ---------- actions ---------- */
function moveWithin(id, dir) {
  commit(t => { const L = findItem(t, id); if (!L) return; const arr = L.d[L.list]; const j = L.i + dir; if (j < 0 || j >= arr.length) return; [arr[L.i], arr[j]] = [arr[j], arr[L.i]]; });
}
async function resizeImage(file, max, q) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  } finally { URL.revokeObjectURL(url); }
}
function pickPhoto(pid) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; if (!f) return;
    try { const data = await resizeImage(f, 1000, 0.75); commit(t => { t.places[pid].photo = data; }); toast('照片加好了'); }
    catch (e) { toast('這張照片讀不了，換一張試試'); }
  };
  inp.click();
}
function addItem(dayId, item) {
  let id = null;
  commit(t => { const d = t.days.find(x => x.id === dayId); id = nid(t); item.id = id; if (!item.t) delete item.t; insertByTime(d.items, item); });
  return id;
}

export const actions = {
  tab(el) {
    UI.tab = el.dataset.v; UI.open = null; if (UI.tab !== 'places' && UI.sel && String(UI.sel).startsWith('p:')) UI.sel = null;
    saveUI(); render(); $('#scroll').scrollTop = 0; fitForTab();
    if (UI.tab === 'plan') { const s = $('#day-' + UI.day); if (s) scrollToEl(s, 'start'); }
  },
  item(el) {
    const id = el.dataset.id; const loc = findItem(T, id); if (!loc) return;
    const dayChanged = UI.day !== loc.d.id;
    UI.sel = id; UI.open = UI.open === id ? null : id; UI.day = loc.d.id; saveUI(); render();
    if (dayChanged) fitForTab(); else if (loc.it.p) focusPlace(loc.it.p);
  },
  'day-focus'(el, e) { if (e.target.closest('[data-act="day-edit"]')) return; const id = el.dataset.day; if (UI.day === id) { fitForTab(); return; } UI.day = id; saveUI(); render(); fitForTab(); },
  'day-edit'(el, e) { e.stopPropagation(); openDaySheet(el.dataset.day); },
  mapday(el) { UI.day = el.dataset.day; saveUI(); render(); fitForTab(); scrollToEl($('#day-' + UI.day), 'start'); },
  'goto-day'(el) { UI.tab = 'plan'; UI.day = el.dataset.day; saveUI(); render(); fitForTab(); requestAnimationFrame(() => scrollToEl($('#day-' + UI.day), 'start')); },
  add(el) { NP = null; openAddSheet(el.dataset.day); },
  'add-mode'(el) { if (el.dataset.v === 'new') readNP(); openAddSheet(el.dataset.day, el.dataset.v); },
  'add-pick'(el) {
    const pid = el.dataset.pid, day = el.dataset.day; const t = ($('#add-time') || {}).value || '';
    const id = addItem(day, { t, k: T.places[pid].cat === 'stay' ? 'stay' : 'stop', p: pid });
    closeSheet(); UI.sel = id; UI.open = id; UI.day = day; render(); focusPlace(pid); scrollToEl($(`.item[data-id="${id}"]`));
  },
  'plain-save'(el) {
    const name = (($('#pl-name') || {}).value || '').trim(); if (!name) { toast('先輸入名稱'); return; }
    const day = el.dataset.day, t = ($('#add-time') || {}).value || '', k = $('#pl-kind').value, n = $('#pl-note').value.trim();
    const item = { t, k, x: name }; if (n) item.n = n;
    const id = addItem(day, item);
    if (k === 'move' && !UI.detail) { UI.detail = true; saveUI(); }
    closeSheet(); UI.sel = id; render(); scrollToEl($(`.item[data-id="${id}"]`));
  },
  'np-result'(el) {
    const r = lastResults[+el.dataset.i]; if (!r) return;
    const nm = $('#np-name'); if (nm && (!nm.value.trim() || nm.dataset.auto === '1')) { nm.value = r.name; nm.dataset.auto = '1'; }
    const cat = $('#np-cat'); if (cat && r.cat !== 'other') cat.value = r.cat;
    setNP(r.lat, r.lng, '搜尋到的位置'); $('#np-results').innerHTML = '';
  },
  'np-pick'() { readNP(); startPick('點地圖上的位置', (lat, lng) => setNP(lat, lng, '你在地圖上點的位置')); },
  'np-save'(el) {
    readNP(); if (!NP.name) { toast('先輸入名稱'); return; }
    const day = el.dataset.day; const t = ($('#add-time') || {}).value || '';
    let pid = null, id = null;
    commit(tr => {
      pid = nid(tr, 'p'); const p = { name: NP.name, cat: NP.cat || 'other' };
      if (NP.ko) p.ko = NP.ko; if (NP.order) p.order = NP.order; if (NP.lat != null) { p.lat = +NP.lat.toFixed(6); p.lng = +NP.lng.toFixed(6); }
      tr.places[pid] = p;
      if (!tr.center && p.lat != null) tr.center = { lat: p.lat, lng: p.lng, zoom: 10 };
      if (day) { const d = tr.days.find(x => x.id === day); id = nid(tr); const it = { id, t, k: p.cat === 'stay' ? 'stay' : 'stop', p: pid }; if (!t) delete it.t; insertByTime(d.items, it); }
    });
    const hadLoc = NP.lat != null; closeSheet();
    if (day) { UI.sel = id; UI.open = id; UI.day = day; render(); scrollToEl($(`.item[data-id="${id}"]`)); }
    else { UI.sel = 'p:' + pid; UI.open = 'p:' + pid; render(); scrollToEl($(`.prow[data-pid="${pid}"]`)); }
    if (hadLoc) focusPlace(pid); else toast('已新增。之後可以在地點資料裡補上位置');
  },
  opt(el) { commit(t => { const L = findItem(t, el.dataset.id); if (L) { if (L.it.opt) delete L.it.opt; else L.it.opt = true; } }); },
  up(el) { moveWithin(el.dataset.id, -1); },
  down(el) { moveWithin(el.dataset.id, 1); },
  del(el) { const id = el.dataset.id; commit(t => { const L = findItem(t, id); if (L) L.d[L.list].splice(L.i, 1); }); if (UI.open === id) UI.open = null; if (UI.sel === id) UI.sel = null; render(); toast('已刪除，可以按復原'); },
  'photo-add'(el) { pickPhoto(el.dataset.pid); },
  'photo-del'(el) { commit(t => { delete t.places[el.dataset.pid].photo; }); },
  'pick-place'(el) { const pid = el.dataset.pid; startPick(`點地圖，把「${T.places[pid].name}」移到那裡`, (lat, lng) => { commit(t => { t.places[pid].lat = +lat.toFixed(6); t.places[pid].lng = +lng.toFixed(6); }); toast('位置已更新'); }); },
  'pick-cancel'() { endPick(true); },
  place(el) { const pid = el.dataset.pid; UI.sel = 'p:' + pid; UI.open = UI.open === 'p:' + pid ? null : 'p:' + pid; render(); focusPlace(pid); },
  schedule(el) {
    const pid = el.dataset.pid, day = el.dataset.day; const d = dayById(T, day); const t = guessTime(d);
    addItem(day, { t, k: T.places[pid].cat === 'stay' ? 'stay' : 'stop', p: pid });
    toast(`已排進 ${shortDate(d.date)} ${t}，可以到行程裡改時間`);
  },
  'place-del'(el) { const pid = el.dataset.pid; commit(t => { delete t.places[pid]; }); UI.open = null; UI.sel = null; render(); toast('已刪除地點，可以按復原'); },
  'new-place'() { openNewPlaceSheet(); },
  cat(el) { UI.cat = el.dataset.v; renderHead(); renderScroll(); renderMapData(); },
  'add-day'() {
    let id = null;
    commit(t => { const last = t.days[t.days.length - 1]; const dt = last ? parseDate(last.date) : new Date(); if (last) dt.setDate(dt.getDate() + 1); id = 'd' + (t.nextId++); t.days.push({ id, date: isoDate(dt), title: `第 ${t.days.length + 1} 天`, sub: '', color: (THEMES.find(x => x.accent === t.accent) || THEMES[0]).days[t.days.length % 7], info: {}, items: [], alts: [] }); });
    UI.day = id; render(); scrollToEl($('#day-' + id), 'start'); openDaySheet(id);
  },
  'del-day'(el) { const id = el.dataset.day; if (T.days.length <= 1) { toast('至少要留一天'); return; } commit(t => { t.days = t.days.filter(d => d.id !== id); }); closeSheet(); UI.day = T.days[0].id; render(); fitForTab(); toast('已刪除這天，可以按復原'); },
  'sort-day'(el) { commit(t => { const d = t.days.find(x => x.id === el.dataset.day); const ts = d.items.map((it, i) => [it, i]); ts.sort((a, b) => (a[0].t || '99') < (b[0].t || '99') ? -1 : (a[0].t || '99') > (b[0].t || '99') ? 1 : a[1] - b[1]); d.items = ts.map(x => x[0]); }); toast('已依時間排序'); },
  daycolor(el) { const id = el.dataset.day, c = el.dataset.v; commit(t => { t.days.find(x => x.id === id).color = c; }); $$('.sheet .sw').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === c)); },
  accent(el) { const c = el.dataset.v; commit(t => { t.accent = c; }); $$('.sheet .sw').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === c)); },
  theme(el) { const th = THEMES[+el.dataset.v]; commit(t => { t.accent = th.accent; t.days.forEach((d, i) => { d.color = th.days[i % th.days.length]; }); }); openTools(); },
  export() { exportXlsx(T).catch(() => toast('Excel 沒有做成功，請再試一次')); },
  copytext() { copyText(tripText(T), '已複製整份行程'); },
  backup() { exportJSON(RO ? T : T); toast('備份檔已下載'); },
  share() { openShare(); },
  'copy-share'() { const u = window.__shareUrl || ($('#share-url') || {}).value; if (u) copyText(u, '連結已複製，可以貼給旅伴了'); },
  'native-share'() { const u = window.__shareUrl; if (u && navigator.share) navigator.share({ title: T.title, text: `${T.title}（旅圖）`, url: u }).catch(() => {}); },
  'del-trip'(el) {
    if (el.dataset.armed !== '1') { el.dataset.armed = '1'; el.textContent = '確定刪除？刪了不能復原，再按一次'; return; }
    const id = T.id; closeSheet(); deleteTrip(id).then(() => { toast('已刪除這趟旅行'); location.hash = '#/'; });
  },
  'save-copy'() { if (onSaveCopy) onSaveCopy(T); },
  guide() { openGuide(); },
  tools() { openTools(); },
  undo() { undo(); }, redo() { redo(); },
  fit() { fitForTab(); },
  zin() { M && M.zoomBy(1); }, zout() { M && M.zoomBy(-1); },
  mapsize() { UI.mapBig = !UI.mapBig; saveUI(); $('#app').classList.toggle('map-big', UI.mapBig); setTimeout(() => { M && M.resize(); fitForTab(); }, 80); }
};

export function onInput(e) {
  const t = e.target;
  if (t.id === 'pq') { UI.q = t.value; renderScroll(); renderMapData(); }
  else if (t.id === 'add-q') { const list = $('#add-list'); list.innerHTML = placePickHTML(list.dataset.day, t.value); }
  else if (t.id === 'np-name') { t.dataset.auto = '0'; }
  else if (t.id === 'np-url') {
    const v = t.value.trim(); const l = $('#np-loc'); if (!v) return;
    const c = coordsFromText(v);
    if (c) { const nm = nameFromUrl(v); const n = $('#np-name'); if (nm && n && !n.value.trim()) n.value = nm; setNP(c[0], c[1], '從網址讀到的位置'); }
    else if (l) { l.textContent = isShortMapLink(v) ? '這是手機分享的短網址，裡面沒有座標。先在瀏覽器打開它，等網址變長之後再複製貼上；或直接在地圖上點選。' : '這個網址裡找不到座標。可以改用搜尋，或在地圖上點選。'; l.classList.remove('ok'); }
  }
}
export function onSubmit(e) {
  const f = e.target;
  if (f.dataset.form === 'np-search') { e.preventDefault(); runSearch(); }
}
export function onChange(e) {
  const t = e.target;
  if (t.id === 'detail') { UI.detail = t.checked; saveUI(); render(); return; }
  if (t.dataset.f) return onItemField(t);
  if (t.dataset.pf) return onPlaceField(t);
  if (t.dataset.df) return onDayField(t);
  if (t.dataset.tf) return onTripField(t);
}
export function onKey(e) {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z' && !e.target.closest('input,textarea')) { e.preventDefault(); e.shiftKey ? redo() : undo(); return true; }
  if (e.key === 'Escape') { if (pick) { endPick(true); return true; } if (!sheetOpen() && UI.open) { UI.open = null; render(); return true; } }
  return false;
}
function onItemField(t) {
  const id = t.dataset.id, f = t.dataset.f, v = t.value.trim();
  if (f === 'move') {
    const [day, list] = v.split('|');
    commit(tr => { const L = findItem(tr, id); if (!L) return; L.d[L.list].splice(L.i, 1); const d = tr.days.find(x => x.id === day); if (list === 'items') insertByTime(d.items, L.it); else d.alts.push(L.it); });
    UI.day = day; render(); fitForTab(); scrollToEl($(`.item[data-id="${id}"]`)); return;
  }
  commit(tr => { const L = findItem(tr, id); if (!L) return; if (v) L.it[f] = v; else delete L.it[f]; }, { defer: true });
}
function onPlaceField(t) {
  const pid = t.dataset.pid, f = t.dataset.pf, v = t.value.trim(); const p = T.places[pid]; if (!p) return;
  if (f === 'url') {
    if (!v) return; const c = coordsFromText(v);
    if (!c) { toast(isShortMapLink(v) ? '短網址裡沒有座標。先在瀏覽器打開，再複製完整網址' : '這個網址裡沒有座標。可以改用「在地圖上調整位置」'); return; }
    commit(tr => { tr.places[pid].lat = +c[0].toFixed(6); tr.places[pid].lng = +c[1].toFixed(6); });
    toast('位置已更新'); focusPlace(pid); return;
  }
  if (f === 'name' && !v) { t.value = p.name; return; }
  commit(tr => { if (v) tr.places[pid][f] = v; else delete tr.places[pid][f]; }, { defer: true });
}
function onDayField(t) {
  const id = t.dataset.day, f = t.dataset.df, v = t.value.trim();
  if (f === 'title' && !v) return;
  if (f === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
  commit(tr => { const d = tr.days.find(x => x.id === id); if (!d) return; if (f.startsWith('info.')) { d.info = d.info || {}; const k = f.slice(5); if (v) d.info[k] = v; else delete d.info[k]; } else d[f] = v; }, { defer: true });
  if (f === 'color') $$('.sheet .sw').forEach(b => b.setAttribute('aria-pressed', b.dataset.v.toLowerCase() === v.toLowerCase()));
}
function onTripField(t) {
  const f = t.dataset.tf, v = t.value.trim(); if (f === 'title' && !v) return;
  commit(tr => { tr[f] = v; }, { defer: true });
}
