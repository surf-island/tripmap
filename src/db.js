/*
 * 行程存放處。現在存在瀏覽器的 IndexedDB（每台裝置各自一份）。
 * 之後接上 Supabase 時，只要換掉這個檔案裡的五個函式（listTrips／getTrip／putTrip／deleteTrip／onChange），
 * 其他程式都不用改。
 */
const DB = 'tripmap', STORE = 'trips';
let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    if (!('indexedDB' in window)) { rej(new Error('no-idb')); return; }
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }).catch(e => { dbp = null; throw e; });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode); const s = t.objectStore(STORE);
    let out; const r = fn(s); if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  });
}
/* localStorage fallback (private browsing in some browsers has no IndexedDB) */
const LS = 'tripmap:trip:';
const ls = {
  list() { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(LS)) { try { out.push(JSON.parse(localStorage.getItem(k))); } catch (e) {} } } return out; },
  get(id) { try { return JSON.parse(localStorage.getItem(LS + id)); } catch (e) { return null; } },
  put(t) { localStorage.setItem(LS + t.id, JSON.stringify(t)); },
  del(id) { localStorage.removeItem(LS + id); }
};

const bc = (() => { try { return new BroadcastChannel('tripmap'); } catch (e) { return null; } })();

export async function listTrips() {
  let all;
  try { all = await tx('readonly', s => s.getAll()); } catch (e) { all = ls.list(); }
  return (all || []).map(t => ({
    id: t.id, title: t.title, route: t.route || '', updatedAt: t.updatedAt || 0,
    start: t.days[0] && t.days[0].date, end: t.days.length ? t.days[t.days.length - 1].date : '', days: t.days.length,
    stops: t.days.reduce((n, d) => n + d.items.filter(i => i.p && i.k !== 'move').length, 0),
    colors: t.days.slice(0, 7).map(d => d.color), accent: t.accent
  })).sort((a, b) => b.updatedAt - a.updatedAt);
}
export async function getTrip(id) {
  try { return await tx('readonly', s => s.get(id)); } catch (e) { return ls.get(id); }
}
export async function putTrip(trip) {
  try { await tx('readwrite', s => s.put(trip)); } catch (e) { ls.put(trip); }
  if (bc) bc.postMessage({ type: 'put', id: trip.id, updatedAt: trip.updatedAt });
}
export async function deleteTrip(id) {
  try { await tx('readwrite', s => s.delete(id)); } catch (e) { ls.del(id); }
  if (bc) bc.postMessage({ type: 'del', id });
}
/** Another tab changed a trip. */
export function onChange(cb) { if (bc) bc.onmessage = e => cb(e.data); }
