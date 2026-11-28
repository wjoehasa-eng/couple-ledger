/* 우리집 가계부 — 앱 껍데기만 캐시합니다.
   사용자가 불러온 기록은 브라우저 저장소(IndexedDB)에 있고, 여기에는 남기지 않습니다.
   #s= 연결 링크는 주소의 해시(#)라 서버로 가지 않고, 동기화 요청은 다른 출처라 여기서 건드리지 않습니다. */
var CACHE = 'couple-ledger-v1.2.0';
var ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/app.js',
  './js/util.js',
  './js/store.js',
  './js/csv.js',
  './js/sync.js',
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
  if (url.origin !== location.origin) return;   // 동기화 요청은 브라우저가 그대로 보낸다

  if (req.mode === 'navigate') {
    // 새로고침·#s= 링크 진입은 항상 네트워크 먼저. 오프라인이면 마지막 껍데기로.
    e.respondWith(
      fetch(req).catch(function () {
        return caches.match('./index.html').then(function (hit) {
          return hit || caches.match('./');
        });
      })
    );
    return;
  }

  // 껍데기 파일: 캐시를 바로 주고, 뒤에서 새 버전으로 바꿔 둔다.
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
