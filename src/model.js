import { clamp, addMin, uid, isoDate, addDays } from './util.js';

export const CATS = {
  food: '吃', cafe: '咖啡', sweet: '甜點麵包', sight: '景點', nature: '自然', sea: '海邊',
  shop: '購物', stay: '住宿', transport: '交通', other: '其他'
};
export const INFO_FIELDS = [['stay', '住宿'], ['drive', '交通'], ['book', '預訂'], ['memo', '提醒']];
export const PALETTE = ['#E9792B', '#2B8C86', '#C8465A', '#B98A12', '#5A8A3A', '#3A6BAE', '#8757AE', '#4B5459'];
export const THEMES = [
  { name: '柑橘', accent: '#E9792B', days: ['#E9792B', '#2B8C86', '#C8465A', '#B98A12', '#5A8A3A', '#3A6BAE', '#8757AE'] },
  { name: '海', accent: '#22789A', days: ['#22789A', '#3C9E9A', '#5D7FCC', '#2E5592', '#2C9672', '#7469C0', '#4F8BA6'] },
  { name: '山茶花', accent: '#C23B57', days: ['#C23B57', '#DD7350', '#AE4482', '#C88A47', '#87569B', '#D0627F', '#94443F'] },
  { name: '玄武岩', accent: '#3E494F', days: ['#3E494F', '#6C7C83', '#8B6C57', '#5B7A63', '#7A688C', '#4D6C8C', '#97794C'] }
];
export const SCHEMA = 1;

/** A blank trip. center: {lat,lng,zoom} for the first map view and as search bias. */
export function newTrip({ title = '新的旅行', start, days = 3, region = '', center = null } = {}) {
  start = start || isoDate(new Date());
  const n = clamp(+days || 1, 1, 60);
  const now = Date.now();
  return {
    schema: SCHEMA, id: uid(), title, route: '', region, center, accent: THEMES[0].accent, nextId: 1,
    createdAt: now, updatedAt: now, places: {},
    days: Array.from({ length: n }, (_, i) => ({
      id: 'd' + (i + 1), date: addDays(start, i), title: `第 ${i + 1} 天`, sub: '',
      color: THEMES[0].days[i % 7], info: {}, items: [], alts: []
    }))
  };
}

/** Make sure an imported trip has every field the editor relies on. */
export function normalizeTrip(t) {
  if (!t || typeof t !== 'object' || !Array.isArray(t.days)) throw new Error('不是行程檔');
  t.schema = SCHEMA;
  t.id = t.id || uid();
  t.title = String(t.title || '未命名的旅行');
  t.places = t.places && typeof t.places === 'object' ? t.places : {};
  t.accent = t.accent || THEMES[0].accent;
  let maxN = 0;
  const bump = id => { const m = /^[a-z]+(\d+)$/.exec(id || ''); if (m) maxN = Math.max(maxN, +m[1]); };
  t.days.forEach((d, i) => {
    d.id = d.id || 'd' + (i + 1); bump(d.id);
    d.title = d.title || `第 ${i + 1} 天`; d.color = d.color || THEMES[0].days[i % 7];
    d.info = d.info || {}; d.items = Array.isArray(d.items) ? d.items : []; d.alts = Array.isArray(d.alts) ? d.alts : [];
    d.items.concat(d.alts).forEach(it => { bump(it.id); it.k = it.k || 'stop'; if (it.p && !t.places[it.p]) delete it.p; });
  });
  Object.keys(t.places).forEach(bump);
  t.nextId = Math.max(+t.nextId || 1, maxN + 1);
  t.createdAt = t.createdAt || Date.now(); t.updatedAt = t.updatedAt || Date.now();
  if (!t.center) { const p = Object.values(t.places).find(p => p.lat != null); if (p) t.center = { lat: p.lat, lng: p.lng, zoom: 9 }; }
  return t;
}

export const dayById = (T, id) => T.days.find(d => d.id === id);
export function findItem(T, id) {
  for (const d of T.days) for (const list of ['items', 'alts']) {
    const i = d[list].findIndex(x => x.id === id);
    if (i >= 0) return { d, list, i, it: d[list][i] };
  }
  return null;
}
export function nid(T, pre = 'i') { const n = T.nextId || 1; T.nextId = n + 1; return pre + n; }
export const placeOf = (T, it) => it && it.p ? T.places[it.p] : null;
export function itemCat(T, it) { if (it.k === 'move') return 'move'; if (it.k === 'act') return 'act'; const p = placeOf(T, it); return p ? p.cat : 'other'; }
export function itemName(T, it) {
  const p = placeOf(T, it);
  if (it.k === 'move') return it.x || (p ? p.name : '移動');
  return p ? p.name : (it.x || '未命名');
}
export function itemSub(T, it) {
  const p = placeOf(T, it);
  if (it.k === 'move') return [p && it.x ? p.name : '', it.n].filter(Boolean).join('｜');
  return [p ? it.x : '', it.n].filter(Boolean).join('｜');
}
export function dayRange(d) { const ts = d.items.map(i => i.t).filter(Boolean).sort(); return ts.length ? `${ts[0]}–${ts[ts.length - 1]}` : ''; }
export function prevTime(list, idx) { for (let j = idx - 1; j >= 0; j--) if (list[j].t) return list[j].t; return ''; }
export function guessTime(d) { const ts = d.items.map(i => i.t).filter(Boolean).sort(); return ts.length ? addMin(ts[ts.length - 1], 60) : '10:00'; }
export function insertByTime(list, it) {
  if (!it.t) { list.push(it); return; }
  let i = list.length;
  for (let j = 0; j < list.length; j++) if (list[j].t && list[j].t > it.t) { i = j; break; }
  list.splice(i, 0, it);
}
export function placeUsage(T) {
  const u = {};
  T.days.forEach(d => {
    d.items.forEach(it => { if (it.p) (u[it.p] = u[it.p] || []).push({ d, it, alt: false }); });
    d.alts.forEach(it => { if (it.p) (u[it.p] = u[it.p] || []).push({ d, it, alt: true }); });
  });
  return u;
}
export function links(T, pid) {
  const p = T.places[pid]; const q = p.gq || p.ko || p.name;
  return {
    gm: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q),
    nv: p.naver || ('https://map.naver.com/p/search/' + encodeURIComponent(p.ko || p.name)),
    gs: 'https://www.google.com/search?q=' + encodeURIComponent(p.ko || p.name),
    img: 'https://www.google.com/search?tbm=isch&q=' + encodeURIComponent(q)
  };
}
export const tagChip = p => p && p.tag === 'chain' ? '<span class="chip chip-chain">連鎖</span>' : p && p.tag === 'multi' ? '<span class="chip chip-multi">多分店</span>' : '';

/** Read coordinates out of a pasted Google / Naver / Apple / plain "lat,lng" link. */
export function coordsFromText(s) {
  s = String(s || '').trim(); if (!s) return null;
  let m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) ||
    s.match(/[?&](?:q|query|ll|center|destination|sll)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i) ||
    s.match(/^\s*(-?\d{1,2}\.\d+)\s*[,，]\s*(-?\d{1,3}\.\d+)\s*$/);
  if (m) { const a = +m[1], b = +m[2]; if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return [a, b]; }
  m = s.match(/[?&]c=(\d{6,9}(?:\.\d+)?),(\d{6,9}(?:\.\d+)?)/);   // Naver: web mercator metres
  if (m) { const R = 6378137, x = +m[1], y = +m[2]; return [(2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI, x / R * 180 / Math.PI]; }
  m = s.match(/[?&](?:lng|lon)=(-?\d+\.\d+).*?[?&]lat=(-?\d+\.\d+)/);
  if (m) return [+m[2], +m[1]];
  return null;
}
export function nameFromUrl(s) { const m = String(s).match(/\/place\/([^/@?]+)/); if (!m) return ''; try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch (e) { return ''; } }
export const isShortMapLink = s => /(maps\.app\.goo\.gl|goo\.gl\/maps|naver\.me\/)/i.test(String(s));
