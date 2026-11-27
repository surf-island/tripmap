import { $, esc, shortDate, isoDate, addDays, openSheet, closeSheet, toast } from './util.js';
import { icon } from './icons.js';
import { newTrip } from './model.js';
import { listTrips, putTrip } from './db.js';
import { readTripFile, codeFromLink } from './share.js';
import { searchPlaces } from './search.js';
import { sampleTrip } from './sample.js';

let NT = null, destResults = [];

export async function mountHome() {
  const app = $('#app'); app.className = 'home-view';
  document.documentElement.style.setProperty('--accent', '#E9792B');
  document.title = '旅圖：把行程排在地圖上';
  const trips = await listTrips();
  app.innerHTML = `<main class="home">
    <header class="home-head">
      <div class="brand"><span class="brand-mark">${icon('other')}</span>旅圖</div>
      <h1 class="home-title">把每天的行程排在地圖上</h1>
      <p class="home-lede">拖曳排序、改時間、記下要點什麼，每個地點都能一鍵打開 Google 和 Naver 地圖。排好之後，用一個連結分享給旅伴。</p>
      <div class="home-actions">
        <button class="btn primary big" data-act="new-trip">${icon('plus')}開新的旅行</button>
        <button class="btn big" data-act="import">${icon('upload')}匯入</button>
      </div>
    </header>
    <section class="trips" aria-labelledby="trips-h">
      <h2 id="trips-h" class="trips-h">我的行程</h2>
      ${trips.length ? `<ul class="trip-list">${trips.map(cardHTML).join('')}</ul>` : `
        <div class="empty home-empty">
          <p>還沒有行程。開一趟新的旅行，或先打開範例看看怎麼用。</p>
          <button class="btn" data-act="open-sample">看範例行程</button>
        </div>`}
    </section>
    <p class="home-note">行程只存在這個瀏覽器裡，不會上傳到任何地方。換手機或換瀏覽器時，用行程裡的「分享」連結或「下載備份檔」搬過去。</p>
    <footer class="home-foot">地圖：OpenFreeMap、© OpenStreetMap 貢獻者｜地點搜尋：Photon、Nominatim</footer>
  </main>`;
}
function cardHTML(t) {
  const range = t.start ? `${shortDate(t.start)}${t.end && t.end !== t.start ? '–' + shortDate(t.end) : ''}` : '';
  const upd = new Date(t.updatedAt);
  return `<li><a class="trip-card" href="#/t/${esc(t.id)}">
    <span class="strip">${(t.colors.length ? t.colors : ['#ccc']).map(c => `<i style="--c:${esc(c)}"></i>`).join('')}</span>
    <span class="tc-body"><b>${esc(t.title)}</b>
      <span class="tc-meta">${[range, `${t.days} 天`, `${t.stops} 個地點`].filter(Boolean).join('，')}</span>
      ${t.route ? `<span class="tc-route">${esc(t.route)}</span>` : ''}
      <span class="tc-upd">上次修改 ${upd.getMonth() + 1}/${upd.getDate()}</span></span>
  </a></li>`;
}

function newTripHTML() {
  const start = isoDate(new Date(Date.now() + 30 * 864e5));
  return `<h2 class="sh-title">開新的旅行</h2>
    <label class="fld"><span>名稱</span><input id="nt-title" placeholder="例如：東京 5 日" autofocus></label>
    <div class="fld"><span>目的地</span>
      <form class="search-row" data-form="dest-search"><input id="nt-q" type="search" placeholder="城市或地區，例如：東京、濟州島" autocomplete="off" enterkeyhint="search"><button class="btn sm" type="submit">${icon('search')}搜尋</button></form>
      <ul class="pick-list results" id="nt-results"></ul>
      <p class="np-loc" id="nt-dest">可以先跳過。之後加第一個地點時，地圖會自動移過去。</p></div>
    <div class="ed-grid two">
      <label class="fld"><span>出發日期</span><input id="nt-start" type="date" value="${start}"></label>
      <label class="fld"><span>天數</span><input id="nt-days" type="number" min="1" max="30" value="3" inputmode="numeric"></label></div>
    <div class="sh-actions"><span class="sp"></span><button class="btn" data-act="sheet-close">取消</button><button class="btn primary" data-act="create-trip">建立</button></div>`;
}
function importHTML() {
  return `<h2 class="sh-title">匯入行程</h2>
    <div class="tool-list">
      <button class="tool" data-act="import-file">${icon('upload')}<span><b>打開備份檔</b><small>從行程「工具 → 下載備份檔」存下來的 .json 檔</small></span></button>
    </div>
    <label class="fld"><span>或貼上別人傳給你的分享連結</span>
      <form class="search-row" data-form="import-link"><input id="imp-link" placeholder="https://…#/s/…" autocomplete="off" inputmode="url"><button class="btn sm" type="submit">打開</button></form></label>
    <div class="sh-actions"><span class="sp"></span><button class="btn" data-act="sheet-close">取消</button></div>`;
}
async function saveAndOpen(trip, msg) {
  await putTrip(trip); closeSheet(); location.hash = '#/t/' + trip.id; if (msg) toast(msg);
}

export const actions = {
  'new-trip'() { NT = {}; openSheet(newTripHTML()); },
  'dest-pick'(el) {
    const r = destResults[+el.dataset.i]; if (!r) return;
    NT = { center: { lat: r.lat, lng: r.lng, zoom: /city|town|village|island|state|county|region|province/.test(r.type) ? 10 : 13 }, region: r.name };
    const d = $('#nt-dest'); d.textContent = `目的地：${r.name}${r.sub ? '（' + r.sub + '）' : ''}`; d.classList.add('ok');
    $('#nt-results').innerHTML = '';
    const ti = $('#nt-title'); if (!ti.value.trim() || ti.dataset.auto === '1') { ti.value = `${r.name} ${($('#nt-days').value || 3)} 日`; ti.dataset.auto = '1'; }
  },
  async 'create-trip'() {
    const days = Math.max(1, Math.min(30, parseInt($('#nt-days').value, 10) || 1));
    const ti = $('#nt-title');
    const title = (ti.dataset.auto === '1' && NT && NT.region) ? `${NT.region} ${days} 日` : (ti.value.trim() || (NT && NT.region ? `${NT.region} 之旅` : '新的旅行'));
    const start = $('#nt-start').value || isoDate(new Date());
    const t = newTrip({ title, start, days, region: NT && NT.region || '', center: NT && NT.center || null });
    t.route = '';
    await saveAndOpen(t);
  },
  import() { openSheet(importHTML()); },
  'import-file'() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      try {
        const t = await readTripFile(f);
        const all = await listTrips();
        if (all.some(x => x.id === t.id)) { t.id = t.id + '-' + Date.now().toString(36); t.title += '（匯入）'; }
        t.updatedAt = Date.now();
        await saveAndOpen(t, `已匯入「${t.title}」`);
      } catch (e) { toast('這個檔案打不開。請確認是旅圖的備份檔（.json）'); }
    };
    inp.click();
  },
  async 'open-sample'() { await saveAndOpen(sampleTrip(), '這是範例行程，可以隨便改，不要了就在「工具」裡刪除'); }
};
export function onInput(e) { if (e.target.id === 'nt-title') e.target.dataset.auto = '0'; }
export async function onSubmit(e) {
  const f = e.target;
  if (f.dataset.form === 'dest-search') {
    e.preventDefault();
    const q = $('#nt-q').value.trim(); const box = $('#nt-results'); if (!q) return;
    box.innerHTML = '<li class="np-loc">搜尋中…</li>';
    try {
      destResults = await searchPlaces(q, null);
      box.innerHTML = destResults.length ? destResults.slice(0, 6).map((r, i) => `<li><button type="button" data-act="dest-pick" data-i="${i}"><span class="it-ic" style="--dc:#647075">${icon('other')}</span><span class="it-body"><span class="it-name">${esc(r.name)}</span><span class="it-note" style="display:block">${esc(r.sub)}</span></span></button></li>`).join('')
        : '<li class="np-loc">找不到這個地方。換個寫法試試，例如英文名稱。</li>';
    } catch (er) { if (er && er.name !== 'AbortError') box.innerHTML = '<li class="np-loc">搜尋服務暫時連不上，可以先跳過。</li>'; }
  } else if (f.dataset.form === 'import-link') {
    e.preventDefault();
    const code = codeFromLink($('#imp-link').value);
    if (!code) { toast('這不是旅圖的分享連結'); return; }
    closeSheet(); location.hash = '#/s/' + code;
  }
}
