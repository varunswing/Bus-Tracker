# 07 — Frontend Deep Dive

> Why we chose vanilla JS, how the files fit together, how the PWA works, and what the service worker does.
> Files covered: `public/*.html`, `public/js/*.js`, `public/service-worker.js`, `public/manifest.json`.

---

## High-level layout

```
public/
├── index.html          ← landing page
├── login.html          ← role-tabbed login form
├── signup.html         ← student + driver signup (admin created separately)
├── dashboard.html      ← student home (Your Bus hero)
├── driver.html         ← big-button Start Trip UI
├── admin.html          ← full CRUD dashboard
├── profile.html        ← edit profile + change password
├── map.html            ← live map with marker clustering
├── routes.html         ← browse all routes
├── notices.html        ← read all notices
│
├── js/
│   ├── api.js          ← fetch wrapper + session store
│   ├── ui.js           ← renderNavbar, toast, modal, formatters
│   ├── auth-guard.js   ← role-based client-side gate
│   ├── pwa.js          ← service-worker registration + install banner
│   └── realtime.js     ← Socket.IO + polling fallback
│
├── styles/main.css     ← ~500 lines, no preprocessor
├── service-worker.js   ← offline cache + auto-update
├── manifest.json       ← PWA install metadata
└── icons/              ← 192px + 512px icons for home-screen install
```

10 HTML pages × ~5 shared scripts = each page is ~200 lines of its own logic + shared helpers.

---

## Why vanilla JS, seriously

### Quantified decision

| Factor | React + Vite | Vanilla |
|---|---|---|
| Initial JS download | ~150KB gzipped | ~8KB (api.js + ui.js + pwa.js) |
| First contentful paint | ~800ms (parse React) | ~100ms |
| Build time | ~15s | 0s (no build) |
| Files to understand | `package.json`, `vite.config.js`, `tsconfig.json`, `App.tsx`, `routes.tsx`, …| 5 HTML files + 5 JS files |
| Deploy step | `npm run build && deploy dist/` | `git push` |
| Time to onboard a new dev | ~2 hrs | ~15 min |

For an app with **no shared reactive state** (each page loads its own data, rarely interacts with another page), React is overhead without benefit.

### When would React win?

- If pages shared a complex state tree (e.g. a chat sidebar on every page).
- If the UI had many reactive widgets (graphs, dropdowns that filter other parts of the page).
- If the team had 3+ frontend devs.

None apply here.

---

## `public/js/api.js` — the API wrapper

A 100-line module that gives us a clean, typed-ish interface to the backend.

### Three responsibilities

1. **Session store** — get/set/clear the JWT and user object in `localStorage`.
2. **Auth-aware fetch** — automatically attaches `Authorization: Bearer <token>`.
3. **Endpoint map** — `API.auth.login(body)` instead of `fetch('/api/auth/login', …)`.

### Core helper

```javascript
async function request(path, { method = 'GET', body, auth = true, raw = false } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    const token = getToken();
    if (auth && token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(path, {
        method, headers,
        body: body ? JSON.stringify(body) : undefined,
    });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : await res.text();
    if (!res.ok) {
        if (res.status === 401 && auth) clearSession();   // ← auto-logout on 401
        const message = (data && data.error) || res.statusText || 'Request failed';
        const err = new Error(message);
        err.status = res.status;
        err.data = data;
        throw err;
    }
    return raw ? res : data;
}
```

Key behaviour:
- On `401`, we clear the local session — probably the token expired.
- Every error is a real JS `Error` with `.status` and `.data` attached. Callers do `try { … } catch (err) { showToast(err.message); }`.

### Endpoint map (excerpt)

```javascript
const api = {
    auth: {
        login:          (body) => request('/api/auth/login',  { method: 'POST', body, auth: false }),
        me:             ()     => request('/api/auth/me'),
        updateProfile:  (body) => request('/api/auth/me',     { method: 'PATCH', body }),
        changePassword: (body) => request('/api/auth/change-password', { method: 'POST', body }),
    },
    buses:       { live: () => request('/api/buses/live'), … },
    subscriptions: { follow: (b) => request('/api/subscriptions', { method: 'POST', body: b }), … },
    // …
};
window.API = api;
```

This turns every page into:

```javascript
const { buses } = await API.buses.live();
```

No URL string repeated across pages. Rename an endpoint? Change one line.

### Session store

```javascript
const TOKEN_KEY = 'lnct_bus_token';
const USER_KEY  = 'lnct_bus_user';

function getToken() { return localStorage.getItem(TOKEN_KEY); }
function getUser()  { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; } }
function setSession(token, user) { /* store both, notify subscribers */ }
function clearSession() { /* remove both, notify */ }
```

### Observer pattern for cross-component reactivity

```javascript
const listeners = new Set();
function notify() { listeners.forEach((fn) => fn(getUser())); }

api.session.onChange = (fn) => {
    listeners.add(fn);
    fn(getUser());                              // fire immediately with current state
    return () => listeners.delete(fn);          // return unsubscribe
};
```

Lets the navbar auto-update when you log in/out on a different tab (future use).

---

## `public/js/ui.js` — shared UI helpers

One big IIFE exposing `window.UI`. Functions:

| Function | Purpose |
|---|---|
| `UI.renderNavbar(activePath)` | Paints the top nav, role-aware, auto-hydrated from `API.session` |
| `UI.showToast(message, opts)` | Bottom-center pill notification |
| `UI.openModal(id)` / `UI.closeModal(id)` | Toggle `.modal-overlay` open/close |
| `UI.wireModalDismiss()` | One call at page load; handles click-outside + `[data-close-modal]` |
| `UI.timeAgo(iso)` | `"5 min ago"` style relative time |
| `UI.formatKmh(v)` | `"32 km/h"` or `"—"` |
| `UI.statusPill(status)` | Coloured chip for bus status |
| `UI.rolePill(role)` | Coloured chip for user role |
| `UI.escapeHtml(s)` | XSS-safe HTML escaper for innerHTML assembly |

### Why a utility module, not inline per-page?

- Every page already loads `<script src="/js/ui.js">`, so the cost is paid once.
- Consistency: every toast, modal, navbar looks identical across pages.
- Changes in one place apply everywhere.

### `renderNavbar` — the role-aware core

```javascript
const ROLE_NAV = {
    student: [
        { href: '/dashboard.html', label: 'My Dashboard', icon: 'fa-gauge' },
        { href: '/map.html',       label: 'Live Map',     icon: 'fa-map-location-dot' },
        { href: '/routes.html',    label: 'Routes',       icon: 'fa-route' },
        { href: '/notices.html',   label: 'Notices',      icon: 'fa-bullhorn' },
    ],
    driver: [ /* subset */ ],
    admin:  [ /* superset with /admin.html */ ],
};
```

Every protected page starts with `<div id="navbar"></div>` + `UI.renderNavbar(location.pathname)`. The nav reads the current session and renders the right set of links. Students **never see** the Admin link — not rendered, not just hidden.

---

## `public/js/auth-guard.js` — client-side route gate

A one-liner you add to any page header:

```html
<script src="/js/auth-guard.js" data-roles="admin"></script>
```

The script:
1. Reads `data-roles` from its own `<script>` tag.
2. Checks `API.session.getUser()`.
3. If not authed → redirects to `/login.html?from=<current>` so the user comes back after logging in.
4. If authed but wrong role → redirects to their role-specific home (admin → `/admin.html`, etc.).

```javascript
const user = window.API && window.API.session.getUser();
const token = window.API && window.API.session.getToken();
if (!token || !user) {
    location.href = `${redirect}?from=${encodeURIComponent(location.pathname)}`;
}
if (allowed.length && !allowed.includes(user.role)) {
    location.href = user.role === 'admin' ? '/admin.html' : '/driver.html'; // etc.
}
```

**Remember:** this is UX, not security. See file 05.

---

## Progressive Web App (PWA)

Three files make the app installable:

### 1. `public/manifest.json`

```json
{
  "name": "LNCT Bus Tracker",
  "short_name": "LNCT Bus",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#2563eb",
  "theme_color": "#2563eb",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

What each field does:

- **`name` / `short_name`** — full and home-screen label.
- **`start_url`** — where the app opens when launched from home screen.
- **`display: "standalone"`** — hides the browser chrome so it looks native.
- **`theme_color`** — used by the OS for the status bar colour on Android.
- **`icons`** — must be ≥ 192×192 and ≥ 512×512 to qualify for installability.

Loaded in `<head>` of every page: `<link rel="manifest" href="/manifest.json">`.

### 2. `public/js/pwa.js`

Handles:

- Service-worker registration.
- Listening for `beforeinstallprompt` to show a custom "Install app?" banner.
- Auto-reload when a new service worker takes over (so deploys propagate instantly).

```javascript
navigator.serviceWorker.register('/service-worker.js');

let reloaded = false;
navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();            // page sees fresh content after new SW activates
});

setInterval(() => reg.update().catch(() => {}), 5 * 60 * 1000);  // check for new SW every 5 min
```

### 3. `public/service-worker.js`

A script that runs in a separate thread, independent of any page. Lives once per origin.

```javascript
const CACHE = 'lnct-bus-v3';                   // bump on every deploy
const PRECACHE = [ '/', '/index.html', … , '/js/api.js', '/styles/main.css', … ];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE).then((cache) => cache.addAll(PRECACHE))
    );
    self.skipWaiting();                        // don't wait for old SW to die
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
        )
    );
    self.clients.claim();                      // take over pages already loaded
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);

    // Never cache API + WebSocket
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;

    // Navigation (HTML) — network-first, fall back to cache (offline)
    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req).then((res) => {
                caches.open(CACHE).then((c) => c.put(req, res.clone()));
                return res;
            }).catch(() => caches.match(req))
        );
        return;
    }

    // Static assets (JS/CSS/images) — cache-first, update in background (stale-while-revalidate)
    event.respondWith(
        caches.match(req).then((cached) => {
            const network = fetch(req).then((res) => {
                if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
                return res;
            }).catch(() => cached);
            return cached || network;
        })
    );
});
```

### Cache strategies explained

| Strategy | Used for | Trade-off |
|---|---|---|
| **Network-first** | HTML navigations | Fresh content on every reload; offline still works via cache fallback |
| **Stale-while-revalidate** | JS, CSS, images | Fast (serves cached), updates for next visit |
| **Never cache** | `/api/*` | Always live data |

### The cache-busting problem (and its fix)

**Problem:** if we just re-deploy without bumping the `CACHE` constant, returning users keep seeing the old SW's cache.

**Fix:** bump `CACHE = 'lnct-bus-vN'` on every deploy. The `activate` handler deletes any cache whose name ≠ current. This is the single best cache-invalidation hack on the web.

Combined with the `controllerchange` auto-reload in `pwa.js`, users get fresh content within ~5 minutes of any deploy, without closing tabs.

---

## Leaflet integration (the map)

In `map.html`, `driver.html`, `dashboard.html`:

```html
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
```

Usage:

```javascript
const map = L.map('map-element').setView([23.307, 77.402], 12);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap',
}).addTo(map);

// Custom bus marker using a DivIcon + our own HTML
const marker = L.marker([lat, lng], {
    icon: L.divIcon({
        className: '',
        html: `<div class="bus-marker on_trip" style="background:${color};">
                 <i class="fa-solid fa-bus"></i>
               </div>`,
        iconSize: [38, 38], iconAnchor: [19, 19],
    }),
}).addTo(map);
```

**Why `L.divIcon`?** Default Leaflet markers are PNG sprites. A DivIcon lets us use HTML (with CSS animations, FA icons, custom colours) for each bus. Used to give the "pulsing ring around active buses" effect.

---

## Styling: one CSS file, no preprocessor

`public/styles/main.css` — ~500 lines, organised by section with `/* ---------- */` comment banners.

### Design tokens (top of file)

```css
:root {
    --primary:      #2563eb;
    --primary-600:  #1d4ed8;
    --accent:       #0ea5e9;
    --success:      #16a34a;
    --ink:          #0f172a;
    --line:         #e2e8f0;
    --radius:       14px;
    --shadow-sm:    0 1px 2px rgba(15,23,42,.06), …;
}
```

Using CSS variables gives us:
- A single place to tweak the palette.
- Role-specific overrides (`.navbar-driver { border-top: 3px solid #16a34a; }`) without needing a CSS preprocessor.

### Mobile-first approach

Every `.grid` collapses to single-column via media queries:

```css
.form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }
@media (max-width: 560px) {
    .form-row { grid-template-columns: 1fr; }
}
```

---

## Accessibility (current state)

What we have:
- Semantic HTML (`<nav>`, `<main>`, `<section>`, `<header>`, `<label for="…">`).
- ARIA where appropriate (`role="tablist"`, `role="alert"`).
- Keyboard-focusable interactive elements.

What's missing (honest):
- No screen-reader test.
- Colour contrast not formally verified.
- Focus rings default — could be more prominent.

**Interview angle:** "Semantic HTML is the foundation. I'd run axe-core or lighthouse a11y audit next."

---

## How a page typically loads

Take `dashboard.html`:

```
1.  HTML parses.
2.  <head> references loaded in parallel:
      - Google Fonts (Inter)
      - Font Awesome CSS (CDN)
      - /styles/main.css
      - /manifest.json (for PWA install)
3.  Body renders static chrome (navbar placeholder, hero card skeleton).
4.  <script src="/js/api.js"></script>           ← sets up window.API
5.  <script src="/js/ui.js"></script>            ← sets up window.UI
6.  <script src="/js/pwa.js"></script>           ← registers service worker
7.  <script src="/js/auth-guard.js"             ← checks role, may redirect
         data-roles="student,driver,admin">
8.  Inline <script>:
      - UI.renderNavbar(location.pathname)
      - loadAll()   ← fires all data fetches in parallel:
          Promise.all([API.buses.live(), API.routes.list(), …])
      - renders to DOM when each resolves
9.  Page interactive; polls /api/buses/live every 45s in background.
```

Total first-contentful-paint: ~300ms on 3G, ~80ms on desktop broadband.

---

## What you should be able to explain after this file

1. Why we chose vanilla JS for this app specifically (size, no shared state).
2. How `api.js` centralises every HTTP call and handles 401 auto-logout.
3. How `UI.renderNavbar` achieves role-aware navigation.
4. The two service-worker caching strategies and when each applies.
5. Why bumping `CACHE = 'lnct-bus-vN'` is the best cache-invalidation trick.
6. How `controllerchange` + `reload()` gives users deploy freshness without manual refresh.

---

**Next:** [08-realtime-tracking.md](./08-realtime-tracking.md) — Socket.IO, polling, and the dual-transport story.
