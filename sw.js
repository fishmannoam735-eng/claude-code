// Midway Derby offline cache. VERSION changes on every build, so a new build replaces the old files.
const VERSION = 'derby-1839a4431f';
const FILES = ['./', 'index.html', 'accessibility.html', 'privacy.html', 'install.html', 'icons/install-qr.png', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // the Android install file and its version note always come from the network
  if (/\.apk$|apk\.json$/.test(new URL(req.url).pathname)) return;
  // the game page: cached copy first (instant, works offline); query strings like ?lang= share one copy
  e.respondWith(caches.open(VERSION).then(async c => {
    const url = new URL(req.url); url.search = '';
    const hit = await c.match(req.mode === 'navigate' && url.pathname.endsWith('/') ? 'index.html' : url.href);
    if (hit) return hit;
    try { const res = await fetch(req); if (res.ok && url.origin === location.origin) c.put(url.href, res.clone()); return res; }
    catch (err) { return (await c.match('index.html')) || Response.error(); }
  }));
});
