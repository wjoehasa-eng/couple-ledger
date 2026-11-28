/* 우리집 가계부 — 앱 껍데기만 캐시합니다.
   사용자가 불러온 기록은 브라우저 저장소(IndexedDB)에 있고, 여기에는 남기지 않습니다. */
var CACHE = 'couple-ledger-v1.0.0';
var ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/app.js',
  './js/util.js',
  './js/store.js',
  './js/csv.js',
  './js/demo.js',
  './js/analytics.js',
  './js/home.js',
  './js/pattern.js',
  './js/diagnosis.js',
  './js/list.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(ASSETS.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(function () { return caches.match('./index.html'); })
    );
    return;
  }
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return res;
      }).catch(function () { return hit; });
    })
  );
});
