/* MY WORLD JOURNEY - Service Worker
 * 方針: アプリ本体をキャッシュして、電波がなくても開けるようにする。
 *       通常はキャッシュを先に返し、裏で最新版を取得して次回起動時に反映する
 *       (stale-while-revalidate)。ファイルを更新したら CACHE のバージョンを上げてください。
 * 注意: ユーザーの訪問データは localStorage にあり、このキャッシュとは無関係です。
 */
const CACHE = 'mwj-v1.1.0';
const ASSETS = [
  './',
  'index.html',
  'css/style.css',
  'css/fonts/TwemojiCountryFlags.woff2',
  'js/app.js',
  'js/world-data.js',
  'js/world-geo.js',
  'js/vendor/geo-lib.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mwj-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // ページ遷移は ?utm などが付いても index.html を返す
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);
    if (cached) { event.waitUntil(network); return cached; }
    const res = await network;
    if (res) return res;
    if (req.mode === 'navigate') {
      const fallback = await cache.match('index.html');
      if (fallback) return fallback;
    }
    return new Response('オフラインで、まだ保存されていないファイルです。', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});
