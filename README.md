# 旅圖

把每天的行程排在地圖上：拖曳排序、改時間、記下要點什麼，每個地點都能一鍵打開 Google 和 Naver 地圖，排好之後用一個連結分享給旅伴。

## 功能

- 有街道的地圖，全世界都能用（[OpenFreeMap](https://openfreemap.org)，資料來自 OpenStreetMap，免費、不用金鑰）
- 搜尋地點自動定位（[Photon](https://photon.komoot.io)，連不上時改用 Nominatim），也可以貼 Google／Naver 地圖網址，或在地圖上點選
- 行程、地點、全覽三個分頁；拖曳排序、改時間、備註、選配、備案
- 每個地點有 Google 地圖、Naver 地圖、搜尋、看照片按鈕，也可以加自己的照片
- 分享連結（唯讀，對方可以存一份自己改）、備份檔匯入匯出、匯出 Excel、複製成文字
- 可以換配色

## 資料存在哪

目前沒有伺服器，也不用登入。行程存在每個人自己的瀏覽器（IndexedDB）。

- 分享連結把整份行程壓縮後放在網址 `#` 後面，不會傳到任何伺服器。照片不會放進連結。
- 換裝置時用「分享」連結或「工具 → 下載備份檔」，再到首頁「匯入」。

之後要加帳號、多人一起編輯、跨裝置同步，可以接上 Supabase：只要改 `src/db.js` 裡的 `listTrips`、`getTrip`、`putTrip`、`deleteTrip`、`onChange` 五個函式。

## 自己在電腦上跑

需要 Node.js 20 以上。

```bash
npm install
npm run dev      # 開發用，打開終端機顯示的網址
npm run build    # 產生要上線的檔案到 dist/
```

## 上線（GitHub Pages）

1. 到 repo 的 **Settings → Pages**，把 **Source** 設成 **GitHub Actions**。
2. 把程式碼推到 `main`，`.github/workflows/deploy.yml` 會自動建置並發佈。
3. 網址會是 `https://<你的帳號>.github.io/<repo 名稱>/`。

## 程式結構

| 檔案 | 做什麼 |
|---|---|
| `src/main.js` | 網址路由：首頁 `#/`、行程 `#/t/<id>`、分享連結 `#/s/<內容>` |
| `src/home.js` | 首頁：我的行程、開新的旅行、匯入 |
| `src/editor.js` | 行程編輯畫面（列表、分頁、拖曳、各種對話框） |
| `src/map.js` | 地圖（MapLibre）：圖釘、路線、標籤、在地圖上點選 |
| `src/model.js` | 行程資料的結構和共用函式 |
| `src/db.js` | 存檔（瀏覽器 IndexedDB） |
| `src/share.js` | 分享連結、備份檔 |
| `src/search.js` | 地點搜尋 |
| `src/export.js` | Excel、文字匯出 |
| `src/sample.js` | 首頁的範例行程 |

## 第三方服務的使用規範

- 地圖：OpenFreeMap 公開服務，需保留 OpenStreetMap 標示（地圖右下角）。
- 搜尋：Photon 與 Nominatim 都是免費公開服務，請適量使用。網站只在按下「搜尋」時查詢一次，不做邊打字邊查。流量變大時，應改成自架或付費的搜尋服務。
