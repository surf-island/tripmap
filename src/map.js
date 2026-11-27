import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { ICON } from './icons.js';
import { reduceMotion, isNarrow } from './util.js';

/* 街道地圖：OpenFreeMap（免費、不用金鑰，資料來自 OpenStreetMap） */
export const STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';
const EMPTY = { type: 'FeatureCollection', features: [] };

export function createMap(el, { onPin, onReady } = {}) {
  const map = new maplibregl.Map({
    container: el, style: STYLE_URL, center: [121.5, 25.05], zoom: 2,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxPitch: 0,
    localIdeographFontFamily: '"Noto Sans TC","Noto Sans KR","PingFang TC","Apple SD Gothic Neo",sans-serif'
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation && map.keyboard.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

  let ready = false, pending = null, temp = null, picking = null;
  const status = document.createElement('div'); status.className = 'map-status'; status.hidden = true; el.appendChild(status);
  const fail = msg => { status.textContent = msg; status.hidden = false; };
  const failT = setTimeout(() => { if (!ready) fail('地圖還沒載入。請確認網路連線，或重新整理頁面。'); }, 15000);

  /* 圖釘畫成地圖上的圖示，這樣文字標籤會自動避開圖釘，不會疊在一起 */
  function pinImage(cat, color, hollow, sel) {
    const R = 2, r = sel ? 15 : 11.5, ring = sel ? 6 : 0, pad = 3 + ring, half = r + pad, size = Math.ceil(half * 2 * R);
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.scale(R, R);
    if (sel) { g.beginPath(); g.arc(half, half, r + 4.5, 0, Math.PI * 2); g.fillStyle = color + '4D'; g.fill(); }
    g.save(); g.shadowColor = 'rgba(20,30,30,.35)'; g.shadowBlur = 3; g.shadowOffsetY = 1;
    g.beginPath(); g.arc(half, half, r, 0, Math.PI * 2); g.fillStyle = hollow ? '#fff' : color; g.fill(); g.restore();
    g.beginPath(); g.arc(half, half, r - 1, 0, Math.PI * 2); g.lineWidth = 2;
    if (hollow) { g.setLineDash([3.2, 2.2]); g.strokeStyle = color; } else g.strokeStyle = '#fff';
    g.stroke(); g.setLineDash([]);
    const is = r * 1.18, sc = is / 24; g.save(); g.translate(half - is / 2, half - is / 2); g.scale(sc, sc);
    g.lineWidth = 2.3; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = hollow ? color : '#fff';
    g.stroke(new Path2D(ICON[cat] || ICON.other)); g.restore();
    return { img: g.getImageData(0, 0, size, size), R };
  }
  map.on('styleimagemissing', e => {
    const id = e.id; if (!id || !id.startsWith('pin|')) return;
    const [, cat, color, h, s] = id.split('|');
    const { img, R } = pinImage(cat, color, h === '1', s === '1');
    if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: R });
  });
  const textField = ['case', ['get', 'label'], ['format', ['get', 'time'], { 'font-scale': 0.92, 'text-color': '#647075' }, ['get', 'name'], {}], ''];
  const textLayout = sel => ({
    'text-field': textField, 'text-font': ['Noto Sans Bold'], 'text-size': sel ? 13.5 : 12.5,
    'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': sel ? 1.75 : 1.6,
    'text-justify': 'auto', 'text-max-width': 14, 'text-optional': true, 'text-padding': 1, 'symbol-sort-key': ['get', 'rank']
  });
  const iconLayout = { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': false, 'icon-padding': 0, 'symbol-sort-key': ['get', 'rank'] };
  const textPaint = { 'text-color': '#22272A', 'text-halo-color': 'rgba(255,255,255,.95)', 'text-halo-width': 1.8 };

  map.on('load', () => {
    clearTimeout(failT); status.hidden = true;
    map.addSource('trip', { type: 'geojson', data: EMPTY });
    map.addSource('trip-route', { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'trip-dots', type: 'circle', source: 'trip', filter: ['==', ['get', 'kind'], 'dot'],
      paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-opacity': 0.6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5 } });
    map.addLayer({ id: 'trip-route', type: 'line', source: 'trip-route', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'w'], 'line-opacity': ['get', 'o'] } });
    // 由上往下擺放：選到的圖釘和它的標籤最先、其他圖釘其次、標籤最後，所以標籤會避開所有圖釘
    map.addLayer({ id: 'trip-labels', type: 'symbol', source: 'trip', filter: ['all', ['==', ['get', 'kind'], 'pin'], ['get', 'label']], layout: textLayout(false), paint: textPaint });
    map.addLayer({ id: 'trip-pins', type: 'symbol', source: 'trip', filter: ['==', ['get', 'kind'], 'pin'], layout: iconLayout });
    map.addLayer({ id: 'trip-pins-sel', type: 'symbol', source: 'trip', filter: ['==', ['get', 'kind'], 'sel'], layout: Object.assign({}, iconLayout, textLayout(true)), paint: textPaint });
    ['trip-pins', 'trip-pins-sel', 'trip-dots'].forEach(l => {
      map.on('mouseenter', l, () => { if (!picking) map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', l, () => { if (!picking) map.getCanvas().style.cursor = ''; });
    });
    ready = true;
    if (pending) { apply(pending); pending = null; }
    onReady && onReady();
  });
  map.on('error', e => {
    if (!ready && e && e.error && /style|Failed to fetch|NetworkError/i.test(String(e.error.message || e.error))) fail('地圖載入失敗。請確認網路連線，或重新整理頁面。');
  });
  map.on('click', e => {
    if (picking) { const cb = picking; endPick(); cb(e.lngLat.lat, e.lngLat.lng); return; }
    const t = 10, p = e.point;
    const hits = map.queryRenderedFeatures([[p.x - t, p.y - t], [p.x + t, p.y + t]], { layers: ['trip-pins-sel', 'trip-pins', 'trip-dots'] });
    if (!hits.length || !onPin) return;
    let best = hits[0], bd = Infinity;
    hits.forEach(h => { const q = map.project(h.geometry.coordinates); const d = Math.hypot(q.x - p.x, q.y - p.y) + (h.layer.id === 'trip-dots' ? 6 : 0); if (d < bd) { bd = d; best = h; } });
    const pn = byKey[best.properties.key]; if (pn) onPin(pn);
  });
  map.on('zoomend', () => { if (ready && lastModel) apply(lastModel); });

  let byKey = {}, lastModel = null;
  function apply(model) {
    lastModel = model; byKey = {};
    const z = map.getZoom();
    const feats = model.pins.map(pn => {
      byKey[pn.key] = pn;
      const kind = !pn.full ? 'dot' : pn.sel ? 'sel' : 'pin';
      const label = pn.full && (pn.sel || z >= (pn.minZoom || 0));
      const name = pn.name.length > 14 ? pn.name.slice(0, 13) + '…' : pn.name;
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [pn.lng, pn.lat] },
        properties: { key: pn.key, kind, color: pn.color, icon: `pin|${pn.cat}|${pn.color}|${pn.hollow ? 1 : 0}|${pn.sel ? 1 : 0}`, label, name, time: pn.time ? pn.time + ' ' : '', rank: 100 - (pn.prio || 0) } };
    });
    map.getSource('trip').setData({ type: 'FeatureCollection', features: feats });
    map.getSource('trip-route').setData({
      type: 'FeatureCollection',
      features: model.routes.map(r => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: r.coords }, properties: { color: r.color, w: r.all ? 2.6 : 3.4, o: r.all ? 0.7 : 0.85 } }))
    });
  }
  function padding() {
    const n = isNarrow();
    return { top: n ? 58 : 66, bottom: n ? 52 : 64, left: n ? 30 : 44, right: n ? 56 : 90 };
  }
  const api = {
    map,
    setModel(model) { if (ready) apply(model); else pending = model; },
    /** points: [[lng,lat], …] */
    fit(points, { animate = true, center = null } = {}) {
      const go = () => {
        const dur = animate && !reduceMotion() ? 550 : 0;
        if (!points.length) {
          if (center) map.easeTo({ center: [center.lng, center.lat], zoom: center.zoom || 10, duration: dur });
          return;
        }
        if (points.length === 1) { map.easeTo({ center: points[0], zoom: Math.max(map.getZoom(), 14), duration: dur, padding: padding() }); return; }
        const b = new maplibregl.LngLatBounds(points[0], points[0]); points.forEach(p => b.extend(p));
        map.fitBounds(b, { padding: padding(), maxZoom: 15, duration: dur });
      };
      if (map.loaded() || ready) go(); else map.once('load', go);
    },
    focus(lat, lng) {
      if (!ready) return;
      const pt = map.project([lng, lat]); const c = map.getContainer();
      const pad = padding();
      const inside = pt.x > pad.left && pt.x < c.clientWidth - pad.right && pt.y > pad.top && pt.y < c.clientHeight - pad.bottom;
      if (inside && map.getZoom() >= 11) return;
      map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 13.5), duration: reduceMotion() ? 0 : 450 });
    },
    zoomBy(d) { map.easeTo({ zoom: map.getZoom() + d, duration: reduceMotion() ? 0 : 250 }); },
    center() { const c = map.getCenter(); return { lat: c.lat, lng: c.lng, zoom: map.getZoom() }; },
    startPick(cb) { picking = cb; el.classList.add('picking'); map.getCanvas().style.cursor = 'crosshair'; },
    endPick() { endPick(); },
    get picking() { return !!picking; },
    setTemp(lat, lng) {
      if (temp) { temp.remove(); temp = null; }
      if (lat == null) return;
      const e = document.createElement('div'); e.className = 'mk-temp';
      temp = new maplibregl.Marker({ element: e, anchor: 'center' }).setLngLat([lng, lat]).addTo(map);
    },
    resize() { map.resize(); }
  };
  function endPick() { picking = null; el.classList.remove('picking'); map.getCanvas().style.cursor = ''; }
  return api;
}
