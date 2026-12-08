/* 우리집 가계부 — 앱 껍데기만 캐시합니다.
   사용자가 불러온 기록은 브라우저 저장소(IndexedDB)에 있고, 여기에는 남기지 않습니다.
   #s= 연결 링크는 주소의 해시(#)라 서버로 가지 않고, 동기화 요청은 다른 출처라 여기서 건드리지 않습니다.
   v1.3.1: 껍데기 파일도 네트워크 먼저(no-cache)로 받아, 온라인일 때는 항상 새로 배포된 버전이 바로 뜨게 했습니다.
   v1.3.2: 반복 지출 스마트 묶기(원래 메모 펼침), 소비지표 기준값 직접 수정, 입주 예정일 계산을 반영했습니다.
   v1.3.3: 홈·패턴 기간 직접 지정, 진단 기준 수정 버튼 강조, 입주 재무설계를 월별 남는 돈으로 바꿨습니다.
   v1.3.4: 4인 전체 평균(국가데이터처 공식 통계)은 수정 버튼·연필 아이콘 없이 읽기 전용으로 보여줍니다.
   v1.3.5: 상단 자물쇠 버튼으로 잠금 항목(비밀지출)을 이 기기에만 담고, 켰을 때만 합계에 더합니다.
   v1.3.6: 반복 지출 정렬 기준(개월·월평균·총액·횟수·최근)을 고를 수 있게 하고, 내역에 기간(1개월·3개월·1년·전체·기간 지정)을 더했습니다.
   v1.3.7: 한지·종이오린 새 아이콘을 반영했습니다.
   v1.3.8: 잠금 항목을 나만 보는 비공개 구글 시트(#l=)와 연결해, 앱을 지우거나 기기를 바꿔도 남게 했습니다.
   v1.3.10: 내보내기 파일의 '입금'을 수입으로 제대로 나누고, 수입 행은 총지출·카테고리·월별 집계에서 뺐습니다
            (예전에 '지출'로 저장된 입금 행은 같은 파일을 다시 올리면 구분만 바로잡습니다).
   v1.4.0: 계산 버그 3종(월별 남는 돈에 수입 합산, 진행 중인 당월이 월평균에 포함, 소비지표 카테고리 매핑)을 고쳤고,
            생활 그룹을 10개로 늘리고 카페·커피 묶기, 20·24년생 목표(월 350만 원), 이번 달 지출 페이스·3층 생활비·
            편의 비용·변동비만 보기·이 내역 보기(드릴다운)를 넣었습니다.
   v1.5.0: 월평균을 마감된 달 기준으로 통일해(생활비 3층·주체별·편의 비용·카테고리), 이번 달 페이스를 경상 지출로
            다시 계산했습니다(보험·비정기 제외, 고정비 + 변동비 일할 추산). 기본 소비지표를 '내 목표 기준'으로 바꾸고,
            내 목표 기준을 생활 그룹으로 묶어 비교하며, 쿠팡이츠/쿠팡·전기·수도·가스 분류를 다듬었습니다.
            내역 검색이 입력자별 비중까지 바로 갱신되고, 월 소득을 넣으면 연결된 기기로 바로 보냅니다. */
var CACHE = 'couple-ledger-v1.5.0';
var ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/app.js',
  './js/util.js',
  './js/store.js',
  './js/csv.js',
  './js/sync.js',
  './js/secret-sheet.js',
  './js/demo.js',
  './js/analytics.js',
  './js/periodbar.js',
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

  // 껍데기 파일 전체: 네트워크 먼저(캐시 무시하고 서버 확인) → 받은 것으로 캐시 갱신 → 오프라인이면 캐시로.
  e.respondWith(
    fetch(req, { cache: 'no-cache' }).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
      }
      return res;
    }).catch(function () {
      return caches.match(req).then(function (hit) {
        if (hit) return hit;
        if (req.mode === 'navigate') {
          return caches.match('./index.html').then(function (fallback) {
            return fallback || caches.match('./');
          });
        }
        return hit;
      });
    })
  );
});
