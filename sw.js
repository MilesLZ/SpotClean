// App-shell cache: the app opens instantly/offline; Spotify and sync calls always go to the network.
const CACHE = 'spotclean-v2';
const SHELL = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg',
  'js/main.js', 'js/util.js', 'js/merge.js', 'js/store.js', 'js/settings-schema.js', 'js/auth.js', 'js/spotify.js', 'js/player.js',
  'js/library.js', 'js/actions.js', 'js/engine.js', 'js/sync.js', 'js/input.js', 'js/tiles.js', 'js/ui.js', 'js/swipemode.js', 'js/settings-ui.js'];

self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // stale-while-revalidate for our own files
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
