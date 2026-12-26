// Goal Maths offline support. The page registers this once it has loaded; from then on the game
// (and the pinned Three.js for the 3-D prize games) is kept in the browser's cache, so it opens
// and reloads with no signal, for example in airplane mode.
//
// - The page itself is fetched from the network first, so a load with signal always gets the
//   latest version, and falls back to the cached copy when the network fails or is too slow.
// - Three.js is pinned to one version, so it's cache-first: it never changes.
// - Google Fonts are cached as they're used; with no copy the system font is used, as before.
//
// Paths are relative to this file, so it works at the site root or under a subpath
// (e.g. GitHub Pages at /football-math-game/).
const VERSION = 'goalmaths-v1';
const THREE = [
  'https://cdn.jsdelivr.net/npm/three@0.185.1/build/three.module.min.js',
  'https://cdn.jsdelivr.net/npm/three@0.185.1/build/three.core.min.js'
];
const FONTS = 'https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;700;800&display=swap';
const PAGE = new URL('./', self.location).href;
const NET_WAIT = 4000; // ms to wait for the network before using the cached page

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // The page must be cached for install to succeed; Three.js and fonts are a bonus.
    await c.put(PAGE, await fetch(PAGE, { cache: 'reload' }));
    await Promise.all(THREE.map(u =>
      fetch(u, { mode: 'cors' }).then(r => r.ok && c.put(u, r)).catch(() => {})));
    try {
      const css = await fetch(FONTS);
      if (css.ok){
        const text = await css.clone().text();
        await c.put(FONTS, css);
        const files = [...text.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(m => m[1]);
        await Promise.all(files.map(u => fetch(u).then(r => r.ok && c.put(u, r)).catch(() => {})));
      }
    } catch (err) { /* no fonts: the system font is used */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== VERSION) await caches.delete(k);
    await self.clients.claim();
  })());
});

function isPage(req, url){
  return req.mode === 'navigate' ||
    (url.origin === self.location.origin && (url.href.split(/[?#]/)[0] === PAGE ||
      url.pathname.endsWith('/index.html')));
}

async function pageFirst(req){
  const c = await caches.open(VERSION);
  const net = fetch(req).then(r => {
    if (r.ok) c.put(PAGE, r.clone());
    return r;
  });
  const timeout = new Promise(res => setTimeout(res, NET_WAIT, null));
  try {
    const r = await Promise.race([net, timeout]);
    if (r) return r;
  } catch (err) { /* offline: fall through to the cache */ }
  const hit = await c.match(PAGE);
  if (hit) return hit;
  return net; // nothing cached yet: let the network answer (or fail) as normal
}

async function cacheFirst(req){
  const c = await caches.open(VERSION);
  const hit = await c.match(req, { ignoreVary: true });
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok || r.type === 'opaque') c.put(req, r.clone());
  return r;
}

async function staleWhileRevalidate(req){
  const c = await caches.open(VERSION);
  const hit = await c.match(req, { ignoreVary: true });
  const net = fetch(req).then(r => {
    if (r.ok || r.type === 'opaque') c.put(req, r.clone());
    return r;
  });
  if (hit){ net.catch(() => {}); return hit; }
  return net;
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (isPage(req, url)) e.respondWith(pageFirst(req));
  else if (url.hostname === 'cdn.jsdelivr.net') e.respondWith(cacheFirst(req));
  else if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com')
    e.respondWith(staleWhileRevalidate(req));
});

// The page asks whether everything it needs offline is in the cache, to show "Ready offline".
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'ready?') return;
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    const need = [PAGE, ...THREE];
    const have = await Promise.all(need.map(u => c.match(u, { ignoreVary: true })));
    const ok = have.every(Boolean);
    if (e.source) e.source.postMessage({ type: 'ready', page: !!have[0], ok });
  })());
});
