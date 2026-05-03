// LNCT Bus Tracker service worker.
// Strategy: network-first for HTML + API, stale-while-revalidate for static assets.
// IMPORTANT: bump the CACHE name on every deploy that changes CSS/JS/HTML — the
// 'activate' handler deletes any cache whose name doesn't match, which is how
// users get fresh assets on next page load.
const CACHE = 'lnct-bus-v3';
const PRECACHE = [
    '/',
    '/index.html',
    '/login.html',
    '/signup.html',
    '/map.html',
    '/dashboard.html',
    '/driver.html',
    '/admin.html',
    '/routes.html',
    '/notices.html',
    '/profile.html',
    '/styles/main.css',
    '/js/api.js',
    '/js/ui.js',
    '/js/auth-guard.js',
    '/js/pwa.js',
    '/js/realtime.js',
    '/manifest.json',
    '/icons/icon-192.png',
    '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE).then((cache) => cache.addAll(PRECACHE).catch(() => null))
    );
    self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    );
    self.clients.claim();
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // Never cache API + socket.io traffic.
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;

    // Same-origin HTML: network-first, fall back to cache.
    if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
        event.respondWith(
            fetch(req).then((res) => {
                const clone = res.clone();
                caches.open(CACHE).then((c) => c.put(req, clone)).catch(() => null);
                return res;
            }).catch(() => caches.match(req).then((r) => r || caches.match('/index.html')))
        );
        return;
    }

    // Static assets: cache-first, update in background.
    event.respondWith(
        caches.match(req).then((cached) => {
            const network = fetch(req).then((res) => {
                const clone = res.clone();
                if (res.ok) caches.open(CACHE).then((c) => c.put(req, clone)).catch(() => null);
                return res;
            }).catch(() => cached);
            return cached || network;
        })
    );
});
