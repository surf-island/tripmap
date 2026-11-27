import { clone, downloadBlob } from './util.js';
import { normalizeTrip } from './model.js';

/* 分享連結：把整份行程壓縮後放進網址的 # 後面。
 * # 後面的內容不會傳到任何伺服器，只在打開連結的人的瀏覽器裡解開。照片不放進連結。 */
const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = str => { const s = atob(str.replace(/-/g, '+').replace(/_/g, '/')); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }

export function stripForShare(trip) {
  const t = clone(trip);
  Object.values(t.places).forEach(p => { delete p.photo; });
  delete t.updatedAt; delete t.createdAt;
  return t;
}
export async function encodeTrip(trip) {
  const json = new TextEncoder().encode(JSON.stringify(stripForShare(trip)));
  if (typeof CompressionStream === 'function') {
    try { return 'z' + b64u(await pipe(json, new CompressionStream('deflate-raw'))); } catch (e) {}
  }
  return 'j' + b64u(json);
}
export async function decodeTrip(code) {
  const kind = code[0], body = code.slice(1);
  let bytes = unb64u(body);
  if (kind === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
  else if (kind !== 'j') throw new Error('bad');
  return normalizeTrip(JSON.parse(new TextDecoder().decode(bytes)));
}
export async function shareUrl(trip) {
  const base = location.href.split('#')[0];
  return base + '#/s/' + await encodeTrip(trip);
}

export function exportJSON(trip) {
  const blob = new Blob([JSON.stringify({ app: 'tripmap', trip }, null, 1)], { type: 'application/json' });
  downloadBlob(blob, `${trip.title}.tripmap.json`);
}
export async function readTripFile(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  return normalizeTrip(data && data.trip ? data.trip : data);
}
/** A pasted share link or a raw code. */
export function codeFromLink(s) {
  s = String(s || '').trim();
  const m = s.match(/#\/s\/([A-Za-z0-9_-]+)/); if (m) return m[1];
  if (/^[zj][A-Za-z0-9_-]{20,}$/.test(s)) return s;
  return null;
}
