// ══ 採購英文複習 App — Service Worker ═══════════════════════════════════════
// 目的：手機加到主畫面後可離線開啟外殼（shell），且不干擾 Supabase 資料存取。
const VERSION = 'v2';
const CACHE_NAME = 'prcmt-shell-' + VERSION;

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(
        names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;

  // 非 GET（POST/PATCH/DELETE…）一律不攔截，交給瀏覽器原生處理
  // 例如 Supabase 的寫入請求絕不能被 SW 攔下。
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // 跨網域（Supabase 等）一律不攔截，直接放行，確保雲端讀寫永遠即時。
  if (url.origin !== self.location.origin) return;

  // 音檔清單：network-first。它會隨自動補音檔更新，走 cache-first 的話
  // 手機會一直拿到舊清單，新句子永遠用不到自然語音。離線才用快取。
  if (url.pathname.endsWith('/manifest.json')) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then(cached => cached || Response.error()))
    );
    return;
  }

  // Navigation（整頁載入）：network-first，失敗才 fallback 快取，
  // 這樣未來部署新版 index.html 不會被舊快取卡死。
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
    );
    return;
  }

  // 同網域靜態資源（manifest、icons、之後的 audio/*.mp3…）：cache-first，
  // 快取沒有才發網路請求並補快取。
  // 只快取成功的回應：音檔尚未生成時 ./audio/*.mp3 會回 404，若把 404 也存進
  // 快取，之後真的放上音檔仍會一直吃到舊的 404，直到 CACHE_NAME 版本號變動。
  event.respondWith(
    caches.match(req).then(cached => cached || fetch(req).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
      }
      return res;
    }))
  );
});
