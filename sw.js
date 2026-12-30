// Offline cache. Raise VERSION after changing any file so phones pick up the update.
const VERSION = 'orbis-28';
const TILES = 'orbis-satellite';            // NASA pictures: kept across updates, oldest dropped past TILE_MAX
const TILE_MAX = 700;
const FONTS = 'orbis-fonts';                // theme lettering, kept once a theme has been used
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'sat.js', 'learn.js', 'guesses.js', 'study.js', 'stats.js', 'themes.js', 'themes.css', 'live.js', 'live.css', 'play.js', 'play.css', 'privacy.html', 'themes/paper.jpg', 'themes/plate.jpg', 'themes/wear.png', 'lib/d3.min.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'data/world.json', 'data/places.json'];

self.addEventListener('install', e => {
  // always fetch fresh copies (skip the browser's short-term cache) when a new version installs
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // only Orbis caches: other apps on this address keep theirs
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('orbis-') && k !== VERSION && k !== TILES && k !== FONTS).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
let puts = 0;
async function tile(req) {
  const c = await caches.open(TILES), hit = await c.match(req.url);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) {
    c.put(req.url, res.clone());
    if (++puts % 40 === 0) c.keys().then(k => { for (const old of k.slice(0, Math.max(0, k.length - TILE_MAX))) c.delete(old); });
  }
  return res;
}
// cache first; continent detail files are added the first time they are opened
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.hostname === 'gibs.earthdata.nasa.gov') { e.respondWith(tile(e.request)); return; }
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(c => c.match(e.request.url).then(hit => hit || fetch(e.request).then(res => { if (res.ok) c.put(e.request.url, res.clone()); return res; }))));
    return;
  }
  if (u.origin !== location.origin) return;   // MapTap calls go straight through and are never stored
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit || fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return res;
  })));
});
