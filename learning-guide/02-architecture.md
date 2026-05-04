# 02 — Architecture

> How every piece fits together. If you remember one diagram from this guide, make it the one below.

---

## The whole system in one diagram

```
              ┌──────────────────────────────┐
              │   User's browser / PWA       │
              │   (Mobile or Desktop)        │
              │                              │
              │  ┌──────────────────────┐    │
              │  │ public/*.html        │    │
              │  │  + public/js/*.js    │◄─── HTML / CSS / JS / images
              │  │  + service-worker.js │    │     served from Vercel CDN
              │  └──────────────────────┘    │     (static edge)
              │                              │
              │  Leaflet map tiles ──────────┼──► OpenStreetMap CDN
              │                              │
              └──────────────┬───────────────┘
                             │  HTTPS
                             │  /api/*  (JSON)
                             ▼
              ┌──────────────────────────────┐
              │  Vercel Serverless Function  │
              │  (api/index.js)              │
              │                              │
              │  ┌──────────────────────┐    │
              │  │  Express app         │    │   ← backend/app.js (factory)
              │  │   ├── middleware     │    │
              │  │   │    ├── helmet    │    │
              │  │   │    ├── cors      │    │
              │  │   │    ├── rateLimit │    │
              │  │   │    ├── attachUser│    │   ← JWT decode
              │  │   │    └── requireAuth│    │
              │  │   └── routes         │    │
              │  │        ├── /auth     │    │
              │  │        ├── /buses    │    │
              │  │        ├── /routes   │    │
              │  │        ├── /trips    │    │
              │  │        ├── /locations│    │
              │  │        ├── /notices  │    │
              │  │        ├── /subscriptions│ │
              │  │        └── /admin    │    │
              │  └──────────────────────┘    │
              │                              │
              │  @neondatabase/serverless    │
              │  (connection pool over WS)   │
              └──────────────┬───────────────┘
                             │  Postgres wire protocol
                             │  (SSL, port 5432)
                             ▼
              ┌──────────────────────────────┐
              │  Neon Postgres — pooler      │   ← one logical DB,
              │  (ap-southeast-1 region)     │     multiple branches
              │                              │     (main / preview)
              │  tables: users, buses,       │
              │  routes, bus_locations,      │
              │  trips, notices, …           │
              └──────────────────────────────┘
```

---

## The three layers

### 1. Presentation layer (`public/`)

- **Pure static files** served from Vercel's edge CDN — no Node.js, no build step.
- **Zero-framework** vanilla HTML + CSS + JavaScript.
- One shared CSS file (`public/styles/main.css`), five shared JS files (`api.js`, `ui.js`, `auth-guard.js`, `pwa.js`, `realtime.js`).
- A page = one `.html` file that pulls those shared scripts.
- Runs entirely in the browser. Talks to the backend only over `/api/*` HTTPS calls.

**Why static?** Because a bus-tracker is not a Facebook. Every page is simple. A framework (React/Vue) would add build time, bundle size, and a learning curve for no payoff. Vanilla fits.

### 2. API layer (`backend/` + `api/index.js`)

- An **Express** app configured in `backend/app.js` (a factory function — see file 06).
- Wrapped by `api/index.js` for Vercel serverless.
- Also wrapped by `backend/server.js` for local / self-hosted runs (adds Socket.IO).
- Every request flows through: `helmet` → `cors` → `morgan (logs)` → `express.json()` → `attachUser (JWT)` → route handlers.
- The only global state is the **database connection pool** — everything else is request-scoped.

### 3. Data layer (`backend/database/` + Neon)

- Postgres database hosted on Neon (serverless Postgres).
- Connected via `@neondatabase/serverless` — a driver that uses **WebSockets** to tunnel the Postgres protocol so it works inside Vercel serverless functions (which can't hold long-lived TCP connections).
- Thin query helpers in `backend/database/db.js`: `query`, `one`, `many`, `withTx`.

---

## Request flow: a student opens the live map

Let's trace one real interaction end-to-end.

```
1.  User types  https://bus-tracker-five-ochre.vercel.app/map.html
           │
           ▼
2.  Vercel CDN serves  public/map.html           [edge, cached, ~30ms]
           │
           │  HTML loads /js/api.js, /js/ui.js, /js/realtime.js, leaflet.js, socket.io client
           ▼
3.  Browser parses HTML, runs scripts.
    realtime.js kicks off:
      - tries socket.io (fails on Vercel serverless → that's OK)
      - starts polling /api/buses/live every 3.5s
           │
           ▼
4.  Browser → Vercel function (api/index.js):  GET /api/buses/live
           │                                   Authorization: Bearer <JWT>
           │
           ▼
5.  Express stack:
      helmet    → sets security headers
      cors      → same-origin, no preflight
      attachUser → decodes JWT, loads user from DB, attaches to req.user
      route /api/buses/live → queries Postgres
           │
           ▼
6.  Postgres on Neon returns buses with their latest location.
    Express serialises to JSON.
           │
           ▼
7.  Browser receives JSON, updates Leaflet markers.
    User sees every bus in real time.
           │
           │  every 3.5s, go back to step 4
           ▼
```

Timing: step 1–3 is ~200ms (mostly Leaflet + Socket.IO client download, cached on subsequent visits). Steps 4–7 are ~100–200ms per poll, of which about 80% is the Vercel function cold-start on the first hit of the region.

---

## Request flow: a driver broadcasts GPS

```
1.  Driver opens /driver.html → taps "Start Trip & Broadcast"
           │
           ▼
2.  Browser:
      - navigator.geolocation.watchPosition(…)     ← browser GPS API
      - POST /api/trips/start (returns { trip_id }) ← records trip start
      - Every new GPS fix →
           │
           ▼
3.  POST /api/locations/ping { bus_id, lat, lng, speed_kmh, heading }
           │
           ▼
4.  Express → routes/locations.js:
      INSERT INTO bus_locations (…)
      UPDATE buses SET status = 'on_trip'
           │
           ▼
5.  Response to driver: { ok: true }
           │
           │  …meanwhile, students polling /api/buses/live see the new row
           ▼
6.  Every student's map marker animates to the new coord.
```

**Latency:** ~300–800ms from driver's GPS update → students see the new marker. The poll interval is the bottleneck, not the database.

---

## Authentication flow

```
1.  POST /api/auth/login  { email, password, role }
           │
           ▼
2.  Express:
      - Look up user by email in Postgres
      - bcrypt.compare(password, user.password_hash)
      - If match, signToken(user) → JWT
           │
           ▼
3.  Response: { token, user }
           │
           ▼
4.  Browser stores token in localStorage (js/api.js).
    Every subsequent request includes:
        Authorization: Bearer <token>
           │
           ▼
5.  attachUser middleware decodes the JWT, loads user from DB, attaches to req.
    requireAuth / requireRole gates per route.
```

---

## Static vs dynamic: Vercel's key insight

Vercel's file structure determines routing:

| URL path | Served from | Speed |
|---|---|---|
| `/anything.html`, `/js/*.js`, `/styles/*.css`, `/icons/*.png` | `public/*` (static, CDN-edge-cached) | ~30–80ms worldwide |
| `/api/**` | `api/index.js` (serverless function) | ~100–500ms (cold start + query) |
| `/backend/**`, `/.env*`, `/package.json` | **BLOCKED** by `vercel.json` redirects | 301 → `/api/blocked` |

This separation is what makes the app cheap to run. Static assets cost almost nothing; only the dynamic `/api/*` calls consume serverless function time.

---

## Dual-environment architecture (why `app.js` and `server.js` are separate)

```
                     backend/app.js
                (Express app, NO .listen)
                          │
          ┌───────────────┴───────────────┐
          │                               │
          ▼                               ▼
   backend/server.js               api/index.js
   (local dev + self-host)         (Vercel serverless)
   + Socket.IO                     no Socket.IO
   + app.listen(3000)              no listen — function export
```

**Why split?** Vercel serverless functions are **request-scoped**. Each invocation spins up, handles one HTTP request, and shuts down. There's no long-running process. So:

- Socket.IO (which needs a persistent connection) **can't live** in the serverless function.
- But we still want Socket.IO to work when running `npm start` locally or on a VPS.

The solution: make the core Express app reusable and add environment-specific wiring.

```javascript
// backend/app.js
module.exports = function buildApp(io = null) {
    const app = express();
    app.use(helmet());
    // ...
    app.use('/api/buses', busesRoutes);
    // ...
    if (io) { /* wire socket events */ }
    return app;
};

// backend/server.js (local)
const io = new Server(httpServer);
const app = buildApp(io);
httpServer.listen(3000);

// api/index.js (Vercel)
const app = buildApp(null);   // no socket support
module.exports = app;
```

More on this pattern in file 06. The takeaway here: **separate the "what" from the "where"**. App logic ≠ deployment target.

---

## Security boundaries

```
┌────────────── Public (anyone on the internet) ──────────────┐
│                                                             │
│   /                 /login.html          /signup.html       │
│   /map.html         /api/auth/login      /api/auth/config   │
│   /api/auth/signup                                          │
│                                                             │
└─────────────────────────────┬───────────────────────────────┘
                              │ JWT issued on successful login
                              ▼
┌────────────── Authenticated (any role) ─────────────────────┐
│                                                             │
│   /dashboard.html   /profile.html        /routes.html       │
│   /api/buses/live   /api/routes          /api/auth/me       │
│   /api/notices      /api/subscriptions                      │
│                                                             │
└─────────┬───────────────────┬───────────────────┬───────────┘
          │                   │                   │
          ▼                   ▼                   ▼
     ┌────────┐         ┌─────────┐          ┌──────────┐
     │student │         │ driver  │          │  admin   │
     │        │         │         │          │          │
     │ follow │         │ /driver │          │ /admin   │
     │ buses  │         │  .html  │          │  .html   │
     │        │         │ start   │          │ CRUD     │
     │        │         │ trip    │          │ every-   │
     │        │         │ ping    │          │ thing    │
     └────────┘         └─────────┘          └──────────┘
```

Each boundary is enforced **twice**:

1. **Server-side** — middleware (`requireAuth`, `requireRole('admin')`) on every protected route. This is the actual enforcement.
2. **Client-side** — `public/js/auth-guard.js` redirects before page render. This is just UX; it's not a security layer.

Never trust client-side gates alone — anyone can edit JavaScript in DevTools.

---

## Data consistency & ownership

| Table | Owner | Who writes | Who reads |
|---|---|---|---|
| `users` | Admin | `/auth/signup` (self-register), `/admin/users` (create), `/auth/me` (self-edit) | Everyone (self), admin (all) |
| `routes` | Admin | `/admin/routes` (admin only) | Everyone |
| `buses` | Admin | `/admin/buses` | Everyone |
| `bus_locations` | System | `/locations/ping` (driver) | Everyone via `/buses/live` |
| `trips` | Driver | `/trips/start`, `/trips/end` (driver for own bus) | Driver (own), admin (all) |
| `bus_subscriptions` | Student | `/subscriptions` (self) | Student (own) |
| `notices` | Admin | `/notices` (admin) | Everyone |

---

## What you should be able to explain after this file

1. The three layers: static frontend, Express API on serverless, Neon Postgres.
2. Why `app.js` and `server.js` are separate (app-factory pattern).
3. The request flow for a student viewing the map.
4. Why WebSocket / Socket.IO can't be used in Vercel serverless.
5. How authentication flows from login → JWT → every subsequent request.

---

**Next:** [03-tech-stack.md](./03-tech-stack.md) — every dependency, with "why this, not X."
