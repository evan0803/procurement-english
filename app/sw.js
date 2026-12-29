// ══ 採購英文複習 App — Service Worker ═══════════════════════════════════════
// 目的：打開就能用（訊號差或離線也行），且不干擾 Supabase 資料存取。
const SHELL = 'prcmt-shell-v3';      // 頁面與圖示；改這個檔案的快取規則時才需要換號
const AUDIO = 'prcmt-audio-v1';      // 音檔另外放，換版時不必重新下載
const NAV_WAIT = 600;                // 開頁面最多等網路這麼久（毫秒），逾時先開上次的版本

const SHELL_FILES = [
  './',
  './index.html',
  './quick.html',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/quick-180.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(SHELL)
      .then(cache => cache.addAll(SHELL_FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(names => Promise.all(names.filter(n => n !== SHELL && n !== AUDIO).map(n => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;                    // 寫入請求絕不攔截
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;     // 跨網域（Supabase）直接放行，確保雲端讀寫即時

  if (req.mode === 'navigate') return event.respondWith(page(event, url));
  if (url.pathname.endsWith('.mp3')) return event.respondWith(sound(req, url));
  // 音檔清單會隨自動補音檔更新，用快取優先的話手機會一直拿到舊清單
  if (/\/(manifest|hashes)\.json$/.test(url.pathname)) return event.respondWith(fresh(req));
  event.respondWith(cached(req));
});

// 頁面：網路優先，但不乾等。逾時就先開上次的版本，新版在背景存好，下次打開就是新的。
async function page(event, url) {
  const cache = await caches.open(SHELL), key = url.origin + url.pathname, old = await cache.match(key);
  const net = fetch(event.request).then(async res => {
    if (res.ok) await cache.put(key, res.clone());
    return res;
  });
  event.waitUntil(net.catch(() => {}));
  if (!old) return net.catch(async () => (await cache.match('./index.html')) || Response.error());
  return Promise.race([net.catch(() => old), new Promise(r => setTimeout(r, NAV_WAIT, old))]);
}

// 音檔：快取優先，而且一律存完整檔案。播放器送的是「只要其中一段」的 Range 請求，
// 伺服器回 206；206 不能放進快取，直接拿整檔回給 iPhone 又會拒播，所以要自己切段。
async function sound(req, url) {
  const cache = await caches.open(AUDIO);
  let res = await cache.match(url.href) || (!url.search && await cache.match(url.href, { ignoreSearch: true }));
  if (!res) {
    res = await fetch(url.href).catch(() => null);
    if (res && res.status !== 200) return res;
    if (res) {
      await cache.delete(url.origin + url.pathname, { ignoreSearch: true });   // 同一句的舊錄音
      await cache.put(url.href, res.clone());
    } else res = await cache.match(url.href, { ignoreSearch: true });          // 離線：有舊錄音就先用
    if (!res) return Response.error();
  }
  const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!range) return res;
  const buf = await res.arrayBuffer(), size = buf.byteLength, start = +range[1], end = range[2] ? Math.min(+range[2], size - 1) : size - 1;
  if (start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    'Content-Type': res.headers.get('Content-Type') || 'audio/mpeg', 'Accept-Ranges': 'bytes',
    'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Content-Length': String(end - start + 1) } });
}

// 網路優先，離線才用快取
async function fresh(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch { return (await cache.match(req)) || Response.error(); }
}

// 圖示等不常變的檔案：快取優先。只存成功的回應，免得把 404 記住
async function cached(req) {
  const cache = await caches.open(SHELL), hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.status === 200) await cache.put(req, res.clone());
  return res;
}
