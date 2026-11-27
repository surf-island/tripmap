/* 地點搜尋：用 OpenStreetMap 的免費搜尋服務。
 * 主要用 Photon（komoot 提供），連不上時改用 Nominatim。兩者都請求適量使用，所以只在按下搜尋時查一次。 */

const CAT_BY_TAG = [
  [/restaurant|fast_food|food_court|bbq|noodle|seafood/, 'food'],
  [/cafe|coffee|tea/, 'cafe'],
  [/bakery|confectionery|pastry|ice_cream|dessert|chocolate/, 'sweet'],
  [/hotel|hostel|guest_house|motel|apartment|chalet|camp_site/, 'stay'],
  [/aerodrome|airport|station|bus_station|ferry_terminal|car_rental|terminal/, 'transport'],
  [/beach|bay|coastline|cape|cliff|marina/, 'sea'],
  [/peak|volcano|waterfall|park|garden|nature_reserve|forest|cave|wood|hill|valley|viewpoint/, 'nature'],
  [/museum|attraction|artwork|gallery|theme_park|zoo|aquarium|monument|memorial|castle|temple|place_of_worship|ruins|historic|tourism/, 'sight'],
  [/marketplace|mall|supermarket|convenience|department_store|shop|clothes|gift|cosmetics/, 'shop']
];
export function guessCat(key, value) {
  const s = `${key || ''}=${value || ''}`;
  for (const [re, c] of CAT_BY_TAG) if (re.test(s)) return c;
  return 'other';
}
function photonLabel(p) {
  const parts = [p.street && (p.street + (p.housenumber ? ' ' + p.housenumber : '')), p.district, p.city || p.county, p.state, p.country];
  return parts.filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('，');
}
async function photon(q, bias, signal) {
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', q); u.searchParams.set('limit', '10');
  if (bias) { u.searchParams.set('lat', bias.lat.toFixed(4)); u.searchParams.set('lon', bias.lng.toFixed(4)); u.searchParams.set('location_bias_scale', '0.3'); }
  const r = await fetch(u, { signal }); if (!r.ok) throw new Error('photon ' + r.status);
  const j = await r.json();
  return (j.features || []).map(f => {
    const p = f.properties || {}; const [lng, lat] = f.geometry.coordinates;
    return { name: p.name || p.street || q, sub: photonLabel(p), lat, lng, cat: guessCat(p.osm_key, p.osm_value), type: p.osm_value || '' };
  });
}
async function nominatim(q, bias, signal) {
  const u = new URL('https://nominatim.openstreetmap.org/search');
  u.searchParams.set('q', q); u.searchParams.set('format', 'jsonv2'); u.searchParams.set('limit', '10');
  u.searchParams.set('accept-language', 'zh-TW,zh,en');
  if (bias) { const d = 0.6; u.searchParams.set('viewbox', [bias.lng - d, bias.lat + d, bias.lng + d, bias.lat - d].join(',')); }
  const r = await fetch(u, { signal }); if (!r.ok) throw new Error('nominatim ' + r.status);
  const j = await r.json();
  return j.map(x => ({ name: x.name || x.display_name.split(',')[0], sub: x.display_name, lat: +x.lat, lng: +x.lon, cat: guessCat(x.category, x.type), type: x.type || '' }));
}
let ctl = null;
export async function searchPlaces(q, bias) {
  q = String(q || '').trim(); if (!q) return [];
  if (ctl) ctl.abort(); ctl = new AbortController();
  const signal = ctl.signal;
  try { const r = await photon(q, bias, signal); if (r.length) return r; } catch (e) { if (e.name === 'AbortError') throw e; }
  return nominatim(q, bias, signal);
}
