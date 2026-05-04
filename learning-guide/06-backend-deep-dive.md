# 06 — Backend Deep Dive

> Express, the app-factory pattern, middleware, routes, and how transactions work.
> Files covered: `backend/app.js`, `backend/server.js`, `api/index.js`, `backend/middleware/*`, `backend/routes/*`, `backend/database/db.js`.

---

## File tree at a glance

```
backend/
├── app.js              ← Express factory. NO .listen().  Reusable core.
├── server.js           ← Local entrypoint. Adds Socket.IO + .listen(PORT).
├── middleware/
│   └── auth.js         ← JWT sign/verify, attachUser, requireAuth, requireRole
├── database/
│   ├── db.js           ← Neon pool + query() / one() / many() / withTx()
│   ├── schema.sql      ← Postgres schema (idempotent)
│   ├── init.js         ← Applies schema on startup / via npm run db:init
│   ├── seed.js         ← Seeds demo users & data (npm run db:seed)
│   └── bootstrap-neon.sql ← One-paste schema+seed for Neon web UI
└── routes/
    ├── auth.js          ← /api/auth/{signup, login, me, change-password, config}
    ├── buses.js         ← /api/buses (list / get / create / update / live / me)
    ├── routes.js        ← /api/routes (CRUD)
    ├── locations.js     ← /api/locations/ping, /locations/bus/:id
    ├── trips.js         ← /api/trips/{start, end, active, byBus}
    ├── notices.js       ← /api/notices (list / create / delete)
    ├── subscriptions.js ← /api/subscriptions (follow / unfollow)
    └── admin.js         ← /api/admin/{stats, users, createUser, updateUser, deleteUser}
```

Eight route modules. One middleware file. Four DB files. That's the whole backend.

---

## The app-factory pattern

The most important pattern in this codebase. Once you get it, the rest clicks.

### The problem

We want the **same Express app** to run in two different environments:

| Environment | Needs |
|---|---|
| Local dev / self-hosted (`npm start`) | Socket.IO, `.listen(port)`, a long-running process |
| Vercel serverless (`api/index.js`) | No Socket.IO, no `.listen()`, handler exported as a module |

### The naïve approach (what we didn't do)

```javascript
// backend/server.js — all in one file
const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(…);
app.use('/api/buses', …);
io.on('connection', …);
server.listen(3000);
```

This is fine locally, but fails on Vercel because `server.listen` never returns (it blocks forever), and Vercel expects a function handler to export.

### The factory pattern (what we did)

`backend/app.js` — the core, NO listening:

```javascript
// Pseudo-code — real file is about 50 lines
function buildApp(io = null) {
    const app = express();

    app.use(helmet());
    app.use(cors());
    app.use(morgan('dev'));
    app.use(express.json({ limit: '1mb' }));
    app.use(attachUser);

    app.use('/api/auth',          authRoutes);
    app.use('/api/buses',         busesRoutes);
    app.use('/api/routes',        routesRoutes);
    app.use('/api/locations',     locationsRoutes);
    app.use('/api/trips',         tripsRoutes);
    app.use('/api/notices',       noticesRoutes);
    app.use('/api/subscriptions', subscriptionsRoutes);
    app.use('/api/admin',         adminRoutes);

    app.use(express.static(path.join(__dirname, '..', 'public')));

    if (io) {
        io.on('connection', (socket) => { /* driver:ping, etc. */ });
    }

    return app;
}

module.exports = { buildApp };
```

`backend/server.js` — local wrapper:

```javascript
const http = require('http');
const { Server } = require('socket.io');
const { buildApp } = require('./app');

const httpServer = http.createServer();
const io = new Server(httpServer, { cors: { origin: '*' } });
const app = buildApp(io);
httpServer.on('request', app);
httpServer.listen(process.env.PORT || 3000);
```

`api/index.js` — Vercel wrapper:

```javascript
const { buildApp } = require('../backend/app');
const app = buildApp(null);
module.exports = app;
```

### Why this pattern is idiomatic

- **Separation of concerns:** `app.js` = what the app IS. `server.js` / `api/index.js` = where and how it RUNS.
- **Testability:** tests can call `buildApp()` with a mock `io` and assert routes in-memory — no real HTTP server needed.
- **Deploy flexibility:** we could easily add a third environment (Docker, AWS Lambda, Cloudflare Workers) by writing a new wrapper.

---

## Middleware chain (the order matters)

The order in `app.js` is deliberate. Each request flows through:

```
Request
   │
   ▼
┌──────────────────────────────────────────────────────┐
│  1. helmet()                                         │  ← security headers BEFORE anything else
├──────────────────────────────────────────────────────┤
│  2. cors()                                           │  ← CORS preflights short-circuit here
├──────────────────────────────────────────────────────┤
│  3. morgan('dev')                                    │  ← log every request
├──────────────────────────────────────────────────────┤
│  4. express.json({ limit: '1mb' })                   │  ← parses JSON body into req.body
├──────────────────────────────────────────────────────┤
│  5. attachUser                                       │  ← if Bearer token, decode and load user
├──────────────────────────────────────────────────────┤
│  6. router.use('/api/auth', …)                       │  ← route matching
│     └── requireAuth (on protected routes)            │  ← if no req.user, 401
│         └── requireRole('admin')                     │  ← if wrong role, 403
│             └── route handler                        │  ← finally, the business logic
├──────────────────────────────────────────────────────┤
│  7. express.static('public')                         │  ← fallback to static files
├──────────────────────────────────────────────────────┤
│  8. (implicit) 404 handler                           │
└──────────────────────────────────────────────────────┘
```

**Why `attachUser` is separate from `requireAuth`:**

- `attachUser` tries to decode the token but doesn't reject if missing. Some routes are public (`/api/buses/live` for non-logged-in users).
- `requireAuth` rejects if `req.user` wasn't set.
- Separating them lets us write `app.use(attachUser)` once globally and scope `requireAuth` per-route.

---

## The DB layer: `backend/database/db.js`

Four helpers. That's the entire abstraction.

```javascript
const { Pool } = require('@neondatabase/serverless');
const ws = require('ws');

if (typeof window === 'undefined') {
    // Running in Node — tell Neon's driver to use the 'ws' package for WebSocket transport
    require('@neondatabase/serverless').neonConfig.webSocketConstructor = ws;
}

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
});

async function query(text, params) {
    return pool.query(text, params);
}

async function one(text, params) {
    const { rows } = await pool.query(text, params);
    return rows[0] || null;
}

async function many(text, params) {
    const { rows } = await pool.query(text, params);
    return rows;
}

async function withTx(fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

module.exports = { pool, query, one, many, withTx, DATABASE_URL: process.env.DATABASE_URL };
```

### Design choices

1. **No ORM.** Every query is raw SQL with `$1, $2, …` placeholders. Smaller bundle, full control, and we learn SQL.
2. **`one()` vs `many()`** — explicit intent in the caller. `one()` returns a single row or null; `many()` returns an array. Rarely use `query()` directly except for INSERT/UPDATE with RETURNING.
3. **`withTx()`** — takes a callback that receives a dedicated `client`, runs BEGIN/COMMIT, auto-rolls back on throw.
4. **Pool per process** — `pool` is created once per module load. In serverless, each function invocation gets a fresh module, but Neon's driver maintains the pool across warm invocations.

---

## Route module pattern

Every route file follows the same shape. Pick one as a template.

### Example: `backend/routes/buses.js`

```javascript
const express = require('express');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');
const router = express.Router();

// GET /api/buses/live — public (no auth needed)
router.get('/live', async (_req, res) => {
    try {
        const buses = await db.many(`
            SELECT b.id, b.number, b.registration_no, b.status, b.color,
                   r.name AS route_name, r.code AS route_code,
                   u.name AS driver_name,
                   l.lat, l.lng, l.speed_kmh, l.recorded_at
              FROM buses b
              LEFT JOIN routes r ON r.id = b.route_id
              LEFT JOIN users  u ON u.id = b.driver_id
              LEFT JOIN LATERAL (
                  SELECT lat, lng, speed_kmh, recorded_at
                    FROM bus_locations
                   WHERE bus_id = b.id
                   ORDER BY recorded_at DESC
                   LIMIT 1
              ) l ON TRUE
             WHERE b.is_active = TRUE
        `);
        res.json({ buses });
    } catch (err) {
        console.error('GET /buses/live failed:', err);
        res.status(500).json({ error: 'Failed to load buses.' });
    }
});

// POST /api/buses — admin only
router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
    try {
        const { number, registration_no, … } = req.body;
        const bus = await db.one(
            `INSERT INTO buses (number, registration_no, …) VALUES ($1,$2,…) RETURNING *`,
            [number, registration_no, …]
        );
        res.status(201).json({ bus });
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'Bus number exists.' });
        console.error(err);
        res.status(500).json({ error: 'Could not create bus.' });
    }
});

module.exports = router;
```

### Consistent rules

1. **`try/catch` around every handler.** Async errors must be caught or Express returns 500 silently.
2. **Log server errors** (`console.error`) but return generic messages to the client. Don't leak stack traces.
3. **Handle `23505`** (Postgres unique-violation code) explicitly — translate to 409 Conflict.
4. **`req.user`** comes from `attachUser` — always check role explicitly for admin routes.

---

## Error handling philosophy

### Status codes we use

| Status | When |
|---|---|
| `200` | Success (GET/PATCH/PUT) |
| `201` | Created (POST) |
| `400` | Bad request — missing fields, invalid format |
| `401` | No auth — token missing or invalid |
| `403` | Wrong role — authenticated but not permitted |
| `404` | Resource not found |
| `409` | Conflict — usually unique constraint violation |
| `429` | Too many requests (rate limit) |
| `500` | Unexpected server error |

### Error shape

Every error response is a JSON object with at least `error`:

```json
{ "error": "A human-readable message." }
```

This contract is enforced by the frontend's `API.request` wrapper — it does `throw new Error(data.error || res.statusText)` so every caller can `try { … } catch (err) { showToast(err.message); }`.

---

## Transactions in practice

### When to use `withTx`

Use a transaction whenever **two writes must succeed or fail together**.

### Example: starting a trip atomically

```javascript
// backend/routes/trips.js
router.post('/start', requireAuth, requireRole('driver','admin'), async (req, res) => {
    const { bus_id, route_id, direction } = req.body;
    try {
        const trip = await db.withTx(async (client) => {
            const t = await client.query(
                `INSERT INTO trips (bus_id, route_id, driver_id, direction, status)
                 VALUES ($1, $2, $3, $4, 'active')
                 RETURNING *`,
                [bus_id, route_id, req.user.id, direction]
            );
            await client.query(
                `UPDATE buses SET status = 'on_trip', trip_direction = $1, updated_at = NOW()
                  WHERE id = $2`,
                [direction, bus_id]
            );
            return t.rows[0];
        });
        res.status(201).json({ trip });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Could not start trip.' });
    }
});
```

If the second UPDATE fails (e.g. the bus was deleted mid-transaction), the INSERT into `trips` is rolled back. Data consistency preserved.

---

## Static file serving

```javascript
app.use(express.static(path.join(__dirname, '..', 'public')));
```

Serves everything in `/public/*` at the root URL. In **local dev** this is important (you visit `http://localhost:3000/dashboard.html` and Express serves it). On Vercel, this is **never hit** because the CDN serves `/public/*` directly.

Having it means the same app runs everywhere without config.

---

## Environment variables (the ones that matter)

| Variable | Purpose | Where |
|---|---|---|
| `DATABASE_URL` | Postgres connection string (Neon pooler) | Vercel + local `.env` |
| `JWT_SECRET` | Signs all JWTs. 48+ random bytes | Vercel + local `.env` |
| `JWT_EXPIRES_IN` | Token lifetime (default `7d`) | Optional |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Seed admin | `.env` (used by `seed.js` only) |
| `INSTITUTION_NAME`, `INSTITUTION_SHORT`, `INSTITUTION_CITY` | Branding strings | Optional |
| `LNCT_ID_PATTERN` | Override the ID regex | Optional |
| `PORT` | Local server port (default 3000) | Local only |

### Startup validation

If `DATABASE_URL` is missing, `db.js` logs a clear warning and every query will fail with a readable message. We don't crash at startup because in some environments (static preview) the app might be loaded without DB access.

---

## NPM scripts

From `package.json`:

```json
"scripts": {
    "start": "node backend/server.js",
    "dev": "NODE_ENV=development node backend/server.js",
    "db:init": "node backend/database/init.js",
    "db:seed": "node backend/database/seed.js",
    "db:reset": "node backend/database/init.js && node backend/database/seed.js",
    "vercel-build": "echo 'No build step — static frontend in /public'"
}
```

- **`start`** — production-like local server.
- **`dev`** — same, with `NODE_ENV=development` so logs are verbose.
- **`db:init`** — runs `schema.sql` against `DATABASE_URL`.
- **`db:seed`** — inserts demo users, routes, buses, notices.
- **`db:reset`** — nukes and re-seeds. Useful after schema changes locally.
- **`vercel-build`** — Vercel runs this on deploy. We have nothing to build (pure static + serverless).

---

## Debugging tips

### Log every incoming request

`morgan('dev')` gives you `POST /api/auth/login 200 45ms` style lines.

### Inspect `req.user`

Add `console.log('[route] user:', req.user)` inside any handler to see what `attachUser` decoded.

### Query logging

Wrap `db.query` temporarily:
```javascript
async function query(text, params) {
    console.log('[sql]', text, params);
    return pool.query(text, params);
}
```

### Check Vercel function logs

Vercel dashboard → your project → Deployments → click a deployment → Functions tab → real-time log stream.

---

## What you should be able to explain after this file

1. The app-factory pattern and why we need it.
2. The middleware chain order and why `attachUser` ≠ `requireAuth`.
3. What `withTx` does and when to use it.
4. Why every route has `try/catch` + `console.error` + generic client message.
5. How `db.query('… $1, $2 …', [a, b])` prevents SQL injection.

---

**Next:** [07-frontend-deep-dive.md](./07-frontend-deep-dive.md) — vanilla JS architecture, API wrapper, PWA, service worker.
