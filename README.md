# MY WORLD JOURNEY

訪問した国・地域を世界地図で見せられる、旅の記録Webアプリ(PWA)。
サーバー・有料API・ビルド工程は不要で、静的ファイルだけで動きます。

- 訪問済み=ターコイズブルー / 未訪問=ダークグレー
- 閲覧画面(人に見せる用)と編集画面を分離
- 国(195)と地域(52: 台湾・香港・マカオ・プエルトリコなど)を別々に集計
- **地球儀モード**(ドラッグで回転・慣性つき・ピンチで拡大)と**平面モード**(日本が中央)を切り替え可能。起動時は日本が中心
- 小国(シンガポール・モナコ・バチカンなど)は地図上に丸マーカーを併用(拡大すると本来の形で表示)
- データは端末内(localStorage)に自動保存。JSONでバックアップ・復元
- **リンク/QRコードで別の端末へ引き継ぎ**(サーバー不要)
- ホーム画面に追加でき、オフラインでも開けます

## 起動方法

### いちばん簡単
`index.html` をブラウザで開くだけで動きます(保存も可能)。ただしPWA機能(ホーム画面追加・オフライン)は https または localhost でのみ有効です。

### ローカルサーバーで確認(PWAも試せる)
```bash
cd my-world-journey
python3 -m http.server 8000
# → http://localhost:8000/ を開く
```

## GitHub Pages への公開手順
1. GitHubで新しいリポジトリを作る(例: `my-world-journey`)。公開(Public)でも、プランによってはPrivateでもPagesを使えます。
2. このフォルダの中身を、リポジトリの直下にそのままアップロードする(`tools/node_modules` は不要)。
   ```bash
   cd my-world-journey
   git init && git add . && git commit -m "MY WORLD JOURNEY"
   git branch -M main
   git remote add origin https://github.com/<ユーザー名>/my-world-journey.git
   git push -u origin main
   ```
3. GitHubのリポジトリで **Settings → Pages → Build and deployment** を開き、Source を **Deploy from a branch**、Branch を **main / (root)** にして Save。
4. 1〜2分後に `https://<ユーザー名>.github.io/my-world-journey/` で公開されます。
5. スマホでそのURLを開き、ホーム画面に追加します。
   - iPhone: Safari の共有ボタン →「ホーム画面に追加」
   - Android / PC(Chrome・Edge): メニュー →「アプリをインストール」/「ホーム画面に追加」

パスはすべて相対パスなので、サブフォルダ(`/my-world-journey/`)でもそのまま動きます。

## 使い方
- **閲覧**: 訪問国数・訪問地域数・訪問大陸数と地図を表示。地図の国をタップすると国名と訪問情報が出ます。
  - 地球儀: ドラッグで回転、ピンチ/ホイール/+−で拡大縮小、ダブルタップでズーム。「◎」で日本を中心に戻す、「↻」で自動回転(初期はOFF)。
  - 平面: 左右ドラッグで中心の経度を回せます(日本が中央)。拡大すると上下にも動かせます。
  - 下の一覧の国をタップすると、その国へ回転してズームします。
  - PCでは矢印キーで回転、+/-で拡大縮小もできます。
- **編集**(右上「編集」): 検索、大陸・種別・状態の絞り込み、チェックで登録・解除。「表示中をすべて訪問済みに」で一括登録(確認あり)。行右端の矢印で訪問年・都市・メモを入力できます(任意)。
- **データ管理**(編集 → データ管理): JSON書き出し、復元(置き換え/統合)、全削除(確認あり)、直前の状態に戻す、**他の端末への引き継ぎ(リンク/QR)**。
- バックアップが30日以上ない場合、編集画面でお知らせします(1週間スヌーズ可)。
- 誤操作対策: チェック操作・一括操作は「元に戻す」で取り消せます。復元・全削除の直前の状態は端末内に保存されます。

## データの保存先と複数端末での利用
- 保存先は**その端末・そのブラウザの中**(localStorage)です。別の端末や別のブラウザには自動では共有されません。iPhoneでは、Safariで開いた場合とホーム画面に追加したアプリとで保存領域が別になります。
- Safariのタブだけで使い、長期間開かないと、iOSの仕様で保存データが削除されることがあります。**ホーム画面に追加して使う**ことと、**ときどきバックアップを書き出す**ことをおすすめします。
- 別の端末に移すには、データ管理の「リンクとQRコードを作る」を使います。リンクには訪問国・地域だけが入ります(訪問年・都市・メモはJSONバックアップで移動)。
  公開URL(https)で開いて作成してください。localhostやファイルから作ったリンクは、その端末でしか使えません。
- 2台以上で常に同じ内容に保ちたい場合は、クラウド保存(Firebase / Supabaseなど)が必要です。この版には含まれていません。

## 国・地域の扱い
- 「国」= 国連加盟193か国 + バチカン市国 + パレスチナ(国連オブザーバー国家) = 195
- 「地域」= 台湾・香港・マカオ・プエルトリコ・グリーンランド・ニューカレドニアなど52
  (台湾は国連非加盟のため地域として扱っています。分類を変えたい場合は `tools/build-data.mjs` の `OBSERVERS` などを編集して再生成してください)
- コソボは地域として扱っています。
- IDはISO 3166-1 alpha-2(例: `JP`, `SG`, `TW`)。

## データ形式(バックアップJSON)
```json
{
  "app": "MY WORLD JOURNEY",
  "schema": 1,
  "entries": {
    "SG": { "name": "シンガポール", "visited": true, "years": [2019, 2023], "cities": "マリーナベイ", "memo": "..." }
  }
}
```
将来の項目追加に備え `schema` を持たせています。読み込み時に未知の国コードは無視され、形式不正のファイルは拒否されます。

## ファイル構成
```
index.html / manifest.webmanifest / sw.js   アプリ本体・PWA
css/style.css, css/fonts/                   見た目・国旗フォント
js/app.js                                   アプリのロジック
js/world-data.js                            国・地域マスタ(自動生成)
js/world-geo.js                             地図の形状データ(自動生成・経緯度のTopoJSON)
js/vendor/geo-lib.js                        d3-geo / topojson-client / qrcode-generator を1つにまとめたもの
icons/                                      アイコン
tools/build-data.mjs                        world-data.js の再生成(任意)
```
`world-data.js` / `world-geo.js` / `vendor/geo-lib.js` を作り直す場合: `cd tools && npm install && npm run build`

更新を公開したら `sw.js` の `CACHE` のバージョン(`mwj-v1.1.0`)を上げると、利用者の端末のキャッシュが入れ替わります。

## 利用データ・ライセンス
- 地図: Natural Earth(パブリックドメイン)/ world-atlas(ISC)
- 描画ライブラリ: d3-geo・topojson-client(ISC)、qrcode-generator(MIT)
- 国・地域データ: mledoze/countries(ODbL)/ world-countries
- 国旗: Twemoji Country Flags(MIT、図柄は CC-BY 4.0 — 画面下部にクレジット表示)
