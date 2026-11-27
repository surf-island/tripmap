import { fmtDate, shortDate, downloadBlob, toast } from './util.js';
import { CATS, INFO_FIELDS, itemName, itemSub, placeOf, links, placeUsage } from './model.js';

export function lineOf(T, it) {
  const sub = itemSub(T, it);
  return `${it.t ? it.t + ' ' : ''}${itemName(T, it)}${it.opt ? '（選配）' : ''}${sub ? '｜' + sub : ''}`;
}
export function tripText(T) {
  const out = [T.title, T.route || '', ''];
  T.days.forEach(d => {
    out.push(`${fmtDate(d.date)} ${d.title}`);
    d.items.forEach(it => out.push(lineOf(T, it)));
    const info = d.info || {}; INFO_FIELDS.forEach(([k, l]) => { if (info[k]) out.push(`${l}：${info[k]}`); });
    if (d.alts.length) out.push('備案：' + d.alts.map(it => itemName(T, it)).join('、'));
    out.push('');
  });
  return out.join('\n').trim() + '\n';
}

export async function exportXlsx(T) {
  toast('正在準備 Excel…');
  const X = await import('xlsx');
  const wb = X.utils.book_new();
  // 1. 行程表：一天一欄
  const cols = T.days.map(d => {
    const c = [fmtDate(d.date), d.title, d.sub || ''];
    d.items.forEach(it => c.push(lineOf(T, it)));
    const info = d.info || {}; const inf = INFO_FIELDS.filter(([k]) => info[k]);
    if (inf.length) { c.push(''); inf.forEach(([k, l]) => c.push(`${l}：${info[k]}`)); }
    if (d.alts.length) { c.push(''); c.push('備案'); d.alts.forEach(it => c.push(lineOf(T, it))); }
    return c;
  });
  const n = Math.max(1, ...cols.map(c => c.length)); const rows = [];
  for (let i = 0; i < n; i++) rows.push(cols.map(c => c[i] == null ? '' : c[i]));
  const ws1 = X.utils.aoa_to_sheet(rows); ws1['!cols'] = cols.map(() => ({ wch: 38 }));
  X.utils.book_append_sheet(wb, ws1, '行程表');
  // 2. 明細
  const det = [['日期', '時間', '名稱', '當地名稱', '類型', '做什麼', '備註', '點什麼', '狀態', 'Google 地圖', 'Naver 地圖', '緯度', '經度']];
  T.days.forEach(d => [['items', ''], ['alts', '備案']].forEach(([list, tag]) => d[list].forEach(it => {
    const p = placeOf(T, it); const L = p ? links(T, it.p) : null;
    det.push([shortDate(d.date), it.t || '', itemName(T, it), p ? p.ko || '' : '', it.k === 'move' ? '交通／休息' : it.k === 'act' ? '活動' : p ? CATS[p.cat] || '' : '',
      p ? it.x || '' : '', it.n || '', p ? p.order || '' : '', tag || (it.opt ? '選配' : ''), L ? L.gm : '', L ? L.nv : '',
      p && p.lat != null ? +(+p.lat).toFixed(6) : '', p && p.lng != null ? +(+p.lng).toFixed(6) : '']);
  })));
  const ws2 = X.utils.aoa_to_sheet(det);
  ws2['!cols'] = [8, 7, 24, 22, 9, 18, 30, 44, 7, 16, 16, 11, 11].map(w => ({ wch: w }));
  linkify(X, ws2, det, [9, 10]);
  X.utils.book_append_sheet(wb, ws2, '明細');
  // 3. 地點
  const usage = placeUsage(T);
  const pl = [['名稱', '當地名稱', '類型', '標記', '點什麼', '排在哪天', 'Google 地圖', 'Naver 地圖', '緯度', '經度']];
  Object.entries(T.places).forEach(([id, p]) => {
    const L = links(T, id); const u = usage[id];
    pl.push([p.name, p.ko || '', CATS[p.cat] || '', p.tag === 'chain' ? '連鎖' : p.tag === 'multi' ? '多分店' : '', p.order || '',
      u ? u.map(x => shortDate(x.d.date) + (x.alt ? ' 備案' : '')).join('、') : '還沒排', L.gm, L.nv,
      p.lat != null ? +(+p.lat).toFixed(6) : '', p.lng != null ? +(+p.lng).toFixed(6) : '']);
  });
  const ws3 = X.utils.aoa_to_sheet(pl);
  ws3['!cols'] = [24, 22, 9, 7, 44, 16, 16, 16, 11, 11].map(w => ({ wch: w }));
  linkify(X, ws3, pl, [6, 7]);
  X.utils.book_append_sheet(wb, ws3, '地點');
  const buf = X.write(wb, { bookType: 'xlsx', type: 'array' });
  downloadBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${T.title}.xlsx`);
  toast('Excel 已下載');
}
function linkify(X, ws, rows, colsIdx) {
  rows.forEach((r, i) => {
    if (!i) return;
    colsIdx.forEach(c => {
      const v = r[c]; if (!v) return; const a = X.utils.encode_cell({ r: i, c });
      if (ws[a]) { ws[a].l = { Target: v }; ws[a].v = c === colsIdx[0] ? '開 Google 地圖' : '開 Naver 地圖'; ws[a].t = 's'; }
    });
  });
}
