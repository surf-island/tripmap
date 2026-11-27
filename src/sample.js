import { newTrip } from './model.js';
import { uid } from './util.js';

/* 範例行程：只放公開的景點和店家，讓第一次來的人看看旅圖長什麼樣子 */
const P = {
  cju: ['濟州國際機場', '제주국제공항', 33.50708, 126.49343, 'transport', ''],
  achim: ['晨笑牧場', '아침미소목장', 33.45444, 126.58661, 'sweet', '무가당 요거트（無糖優格）'],
  manjang: ['萬丈窟', '만장굴', 33.5282, 126.77176, 'nature', '熔岩洞，裡面很涼，帶件外套'],
  woljeong: ['月汀里海邊', '월정리해변', 33.55597, 126.79617, 'sea', ''],
  myeongjin: ['明珍鮑魚', '명진전복', 33.53249, 126.85021, 'food', '전복돌솥밥（鮑魚石鍋飯）'],
  ilchul: ['城山日出峰', '성산일출봉', 33.45806, 126.9425, 'nature', '爬到山頂約 20–30 分鐘'],
  london: ['倫敦貝果博物館 濟州店', '런던베이글뮤지엄 제주점', 33.55447, 126.71398, 'sweet', '쪽파 프레첼（青蔥乳酪貝果）'],
  seopji: ['涉地可支', '섭지코지', 33.42421, 126.93111, 'sea', ''],
  snoopy: ['史努比花園', '스누피가든', 33.4442, 126.77831, 'sight', ''],
  gamgyul: ['柑橘博物館', '서귀포 감귤박물관', 33.27152, 126.60766, 'sight', '冬天可以採柑橘'],
  olle: ['西歸浦每日偶來市場', '서귀포매일올레시장', 33.24872, 126.56406, 'shop', '很多攤 20:00 收'],
  oedolgae: ['外石岩', '외돌개', 33.23911, 126.54483, 'sea', ''],
  jeongbang: ['正房瀑布', '정방폭포', 33.24486, 126.57158, 'nature', ''],
  saeyeon: ['新緣橋', '새연교', 33.23827, 126.55917, 'sight', '晚上有燈光'],
  yongmeori: ['龍頭海岸', '용머리해안', 33.23162, 126.31483, 'sea', '風浪大時會關閉'],
  songak: ['松岳山', '송악산', 33.19944, 126.29056, 'nature', ''],
  osulloc: ["O'sulloc 茶博物館", '오설록 티뮤지엄', 33.30594, 126.28944, 'sight', '綠茶冰淇淋'],
  haejigae: ['Haejigae 海景咖啡', '해지개 카페', 33.46421, 126.30896, 'cafe', '看夕陽'],
  dodu: ['道頭峰', '도두봉', 33.50809, 126.46859, 'nature', '看飛機起降'],
  ihotewoo: ['梨湖木馬燈塔', '이호테우해변', 33.50176, 126.45206, 'sea', '']
};
const D = [
  ['濟州東邊', '晨笑牧場、萬丈窟、月汀里', [['10:00', 'cju', '抵達'], ['11:00', 'achim', '吃優格'], ['13:00', 'london', '午餐'], ['14:30', 'manjang', '走熔岩洞'], ['16:30', 'woljeong', '看海'], ['18:00', 'myeongjin', '晚餐']], [['seopji', '時間夠再去']]],
  ['城山 → 西歸浦', '日出峰、史努比花園、偶來市場', [['07:00', 'ilchul', '看日出'], ['11:00', 'snoopy', '逛花園'], ['14:30', 'gamgyul', '採柑橘'], ['16:00', 'jeongbang', '看瀑布'], ['17:00', 'oedolgae', '散步'], ['18:30', 'olle', '晚餐'], ['20:00', 'saeyeon', '夜景']], []],
  ['西邊 → 濟州市', '龍頭海岸、茶博物館、日落', [['10:30', 'yongmeori', '走海岸'], ['12:00', 'songak', '短走'], ['14:00', 'osulloc', '喝茶'], ['16:30', 'haejigae', '看夕陽'], ['18:30', 'ihotewoo', '燈塔'], ['19:30', 'cju', '回家']], [['dodu', '晚一點的話換成這個']]]
];

export function sampleTrip() {
  const start = new Date(); start.setDate(start.getDate() + 30);
  const t = newTrip({ title: '濟州 3 日（範例）', start: start.toISOString().slice(0, 10), days: 3, region: '韓國濟州島', center: { lat: 33.38, lng: 126.55, zoom: 9 } });
  t.id = 'sample-' + uid(6);
  t.route = '濟州市 → 城山 → 西歸浦 → 濟州市';
  Object.entries(P).forEach(([k, [name, ko, lat, lng, cat, order]]) => { t.places[k] = { name, ko, lat, lng, cat }; if (order) t.places[k].order = order; });
  let n = 1;
  D.forEach(([title, sub, items, alts], i) => {
    const d = t.days[i]; d.title = title; d.sub = sub;
    d.items = items.map(([time, p, x]) => ({ id: 'i' + n++, t: time, k: P[p][4] === 'stay' ? 'stay' : 'stop', p, x }));
    d.alts = alts.map(([p, note]) => ({ id: 'i' + n++, k: 'stop', p, n: note }));
  });
  t.nextId = n + 10;
  return t;
}
