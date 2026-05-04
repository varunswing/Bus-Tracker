# LNCT Bus Tracker

Real-time campus bus tracking for **LNCT Bhopal**. Role-based web + PWA — sign up with your LNCT enrollment / staff ID, follow your bus on a live map, broadcast your location as a driver, and manage everything from the admin console.

**Deploys to Vercel + Neon Postgres in ~5 minutes.**

![role pills](https://img.shields.io/badge/Role-Student-blue)
![role pills](https://img.shields.io/badge/Role-Driver-green)
![role pills](https://img.shields.io/badge/Role-Admin-red)
![PWA](https://img.shields.io/badge/PWA-ready-brightgreen)
![Vercel](https://img.shields.io/badge/Deploys-Vercel-black)
![Neon](https://img.shields.io/badge/Postgres-Neon-lightblue)

---

## Features

| For | What they can do |
|---|---|
| **Student** | Sign up with LNCT enrollment ID. View the live map, follow routes/buses, get notices, install as a PWA. |
| **Driver**  | Sign up with LNCT staff ID. One-tap "Start Trip" broadcasts GPS (Socket.IO locally, HTTP on Vercel). Pause, resume, end trips. See trip history. |
| **Admin**   | Default account `admin@lnct.ac.in`. Manage buses, routes (with stops & colours), drivers, and students. Post notices (info / warning / urgent). |

### Under the hood

- **Express** backend, deployed as a single **Vercel serverless function** (also runs fine standalone on any Node host).
- **Neon Postgres** via `@neondatabase/serverless` — no connection pooling headaches on serverless.
- **Leaflet** + **OpenStreetMap** map (no API keys).
- **JWT auth** with LNCT ID-gated signup (regex enforced on both client and server).
- **Socket.IO** for sub-second updates when self-hosted. **HTTP polling** every 3.5s as the universal fallback — on Vercel (no websocket support), polling is the only transport and works perfectly.
- **Helmet, CORS, rate-limiting, and input validation** on every route.
- **PWA**: manifest, service worker with offline cache, install prompt, 192/512 icons.
- **Idempotent seed** with realistic LNCT Bhopal data: 5 routes, 5 buses, 5 drivers, 3 students, 1 welcome notice.

---

## Documentation / Learning Guide

Want to understand every moving piece of this project? There's a 13-file, ~4200-line technical walkthrough in [`learning-guide/`](./learning-guide/README.md) covering:

- Project overview, architecture diagrams, and tech-stack trade-offs
- Database design (schema, ER, JSONB, migrations, indexes)
- Authentication & the 7 layers of security
- Backend deep-dive (Express, app-factory pattern, transactions)
- Frontend deep-dive (vanilla JS, PWA, service worker)
- Real-time tracking (Socket.IO + HTTP polling dual-transport)
- Vercel + Neon deployment mechanics
- Seven real bugs we solved (and how)
- Interview prep (Q&A format for 20 common questions)
- A–Z glossary

Start at [`learning-guide/README.md`](./learning-guide/README.md).

---

## Quick start (local dev, 5 min)

You need a Postgres database. The easiest is **Neon's free tier** (the same DB you'll use in production):

1. Go to [neon.tech](https://neon.tech), sign up (free), create a project.
2. Copy the **pooled** connection string from the dashboard.
3. In this repo:

```bash
git clone <this repo>
cd Bus-Tracker

# install
npm install

# configure
cp .env.example .env
# edit .env and paste the Neon DATABASE_URL

# initialise schema + seed demo data
npm run db:reset

# start local dev server (with Socket.IO)
npm start
```

Open **http://localhost:3000**.

### Demo credentials

| Role    | Email                       | Password       |
|---------|-----------------------------|----------------|
| Admin   | `admin@lnct.ac.in`          | `Varun&Akash`  |
| Driver  | `rajesh.driver@lnct.ac.in`  | `Driver@1234`  |
| Student | `aditi.sharma@lnct.ac.in`   | `Student@1234` |

Other seeded drivers (`sanjay.driver@lnct.ac.in`, `mahesh.driver@lnct.ac.in`, `irfan.driver@lnct.ac.in`, `prakash.driver@lnct.ac.in`) all use `Driver@1234`.

---

## Deploy to Vercel

This repo is already configured for a one-shot Vercel deploy:

- `api/index.js` — serverless entrypoint that re-uses the exact same Express app used locally
- `vercel.json` — rewrites every `/api/*` to the serverless function, sets caching & security headers, blocks leaks of `backend/*` source files
- `.vercelignore` — keeps dotfiles, scripts, and the old chat log out of the deployment

### Steps

1. **Create a Neon database** (free): neon.tech → new project → copy the pooled connection string.

2. **Push this repo to GitHub.**

3. **Import in Vercel** (vercel.com/new):
    - Select the repo.
    - Framework preset: **Other**.
    - Root directory: `.` (repository root).
    - Build command: leave blank (we don't bundle).
    - Output directory: leave blank (`public/` is picked up from `vercel.json`).

4. **Set the Environment Variables** in the Vercel project settings → Environment Variables:

    | Name | Value | Environments |
    |---|---|---|
    | `DATABASE_URL`       | `postgresql://…@ep-…-pooler.…neon.tech/neondb?sslmode=require` | Production, Preview, Development |
    | `JWT_SECRET`         | A long random string (≥ 48 chars) | Production, Preview, Development |
    | `ADMIN_EMAIL`        | `admin@lnct.ac.in`                | Production, Preview, Development |
    | `ADMIN_PASSWORD`     | Your choice (used on first seed)  | Production, Preview, Development |
    | `INSTITUTION_NAME`   | `LNCT Bhopal`                     | Production, Preview, Development |
    | `INSTITUTION_SHORT`  | `LNCT`                            | Production, Preview, Development |
    | `LNCT_ID_PATTERN`    | `^(0\d{3}[A-Z]{2}\d{6}\|LNCT-(STU\|EMP\|DRV)-\d{3,6})$` | Production, Preview, Development |

5. **Click Deploy.** Vercel will build and give you a URL like `https://lnct-bus-tracker.vercel.app`.

6. **Initialise the database** (one-time). Run these **locally** (they connect directly to Neon):

    ```bash
    # make sure DATABASE_URL is set in your local .env
    npm run db:init
    npm run db:seed
    ```

    Or you can install `vercel` CLI and run the scripts inside the Vercel environment:

    ```bash
    npm i -g vercel
    vercel env pull .env.production.local
    cp .env.production.local .env
    npm run db:init && npm run db:seed
    ```

7. Open the Vercel URL, sign in with the demo admin (or a driver/student you just seeded), and everything works — including live bus location updates via HTTP polling.

### Alternative: Vercel CLI

```bash
npm i -g vercel
vercel login
vercel --prod
```

This will guide you through the same steps, including prompting for env vars on first deploy.

---

## Realtime — two transports, one frontend

**On the frontend** (`public/js/realtime.js`) the map and dashboard subscribe to a unified `Realtime` helper:

```js
Realtime.subscribe({
    pollMs: 3500,
    onBuses:  (buses) => { /* redraw markers */ },
    onNotice: (n)     => { /* toast */ },
});
```

Internally it does:

1. **Always** poll `/api/buses/live` every 3.5 seconds. This alone is enough — the map stays fresh on any host (Vercel, Render, a school VM).
2. **Also try** to open a Socket.IO connection. If it succeeds (local dev, any WebSocket-capable host) you get **sub-second** updates on top of the polling. If it fails (Vercel serverless) the client quietly continues polling.

Because the socket and the poll both call the same map-refresh function, there's no split rendering logic — just one update pipeline with two entry points.

### Driver broadcast flow

```
┌──────────┐  watchPosition()  ┌─────────────────────┐        HTTP POST      ┌─────────────────────┐
│  Driver  │─────────────────▶│  Vercel function     │──────insert row────▶│  Neon Postgres       │
│ (mobile) │   every 2–5 sec  │  POST /api/locations │                      │  bus_locations       │
└──────────┘                   │       /ping          │                      └─────────────────────┘
                               └─────────────────────┘                                 │
                                       ▲                                               │
                                       │ GET /api/buses/live every 3.5s                │
                                       │                                               │
┌─────────────────┐                    │                                               │
│ Student / Admin │────────────────────┘─────────◀──────────────────────────────────────┘
│     tabs        │
└─────────────────┘
```

On self-hosted installs (`npm start`), the same `POST /ping` is complemented by a Socket.IO event — students get the marker move in under a second.

---

## LNCT ID format

Signup validates the LNCT ID against `LNCT_ID_PATTERN`. The default accepts:

- **Student enrollment**: `0126CS221123` (4-digit college code + 2-letter branch + 6-digit roll number)
- **Staff / driver**:     `LNCT-STU-123`, `LNCT-EMP-1234`, `LNCT-DRV-101`

Set `LNCT_ID_PATTERN=.*` during early dev to accept any string.

---

## Project structure

```
bus-tracker/
├── api/
│   ├── index.js                    # Vercel serverless entrypoint → Express app
│   └── blocked.js                  # Hard-404s for path redirects (anti-leak)
├── backend/
│   ├── app.js                      # Express factory (no listen) — runs on both Vercel and locally
│   ├── server.js                   # Local entrypoint: listens, attaches Socket.IO
│   ├── database/
│   │   ├── schema.sql              # Postgres schema (idempotent)
│   │   ├── db.js                   # Neon + pg client
│   │   ├── init.js                 # Applies schema
│   │   └── seed.js                 # LNCT demo data (idempotent)
│   ├── middleware/auth.js          # JWT issue / verify / role guards
│   └── routes/
│       ├── auth.js                 # signup / login / /me / change-password
│       ├── buses.js                # CRUD + /live feed
│       ├── routes.js               # CRUD for named routes with JSONB stops
│       ├── locations.js            # driver ping + history
│       ├── trips.js                # start / end trip
│       ├── notices.js              # admin broadcasts
│       ├── subscriptions.js        # student "follow" bus / route
│       └── admin.js                # stats + user management
├── public/                         # Served by Vercel's CDN + locally by Express
│   ├── index.html, login.html, signup.html
│   ├── map.html, dashboard.html, driver.html, admin.html
│   ├── routes.html, notices.html
│   ├── manifest.json, service-worker.js, icons/
│   ├── styles/main.css
│   └── js/api.js, ui.js, auth-guard.js, realtime.js, pwa.js
├── scripts/generate-icons.js       # SVG → PNG PWA icons
├── vercel.json                     # Routing, caching, security headers
├── .vercelignore
├── .env.example
├── package.json
└── README.md
```

---

## API reference

All non-public routes require `Authorization: Bearer <token>`.

| Method & path                            | Role         | Purpose |
|------------------------------------------|--------------|---------|
| `GET  /api/health`                       | public       | `{ ok, runtime: "vercel-serverless"\|"standalone" }` |
| `GET  /api/auth/config`                  | public       | Institution + LNCT ID regex |
| `POST /api/auth/signup`                  | public       | LNCT-ID-gated signup (student/driver) |
| `POST /api/auth/login`                   | public       | Role-aware sign-in |
| `GET  /api/auth/me`                      | authed       | Current user |
| `GET  /api/buses/live`                   | authed       | **Polled by every client every 3.5s** |
| `GET/POST/PATCH/DELETE /api/buses`       | authed/admin | CRUD |
| `GET/POST/PATCH/DELETE /api/routes`      | authed/admin | CRUD |
| `POST /api/locations/ping`               | driver/admin | Push a GPS point |
| `GET  /api/locations/bus/:busId`         | authed       | Ping history |
| `POST /api/trips/start` / `:id/end`      | driver/admin | Trip lifecycle |
| `GET  /api/trips/active` / `bus/:busId`  | authed       | Trip lists |
| `GET/POST/DELETE /api/subscriptions`     | authed       | Follow buses/routes |
| `GET/POST/DELETE /api/notices`           | authed/admin | Notice feed |
| `GET  /api/admin/stats` / `/users`       | admin        | Admin console |

### Socket.IO events (standalone only)

- `bus:location` — `{ bus_id, number, lat, lng, speed_kmh, heading, recorded_at, ... }`
- `trip:started`, `trip:ended`
- `notice:new`

---

## Scripts

```bash
npm start          # Local server on :3000 (Socket.IO + polling)
npm run dev        # Same with NODE_ENV=development
npm run db:init    # Apply Postgres schema
npm run db:seed    # Seed demo LNCT data (idempotent)
npm run db:reset   # db:init + db:seed
node scripts/generate-icons.js  # Regenerate PWA icons from icon.svg
```

---

## Security notes

- Passwords are bcrypt-hashed (10 rounds).
- JWTs are signed with `JWT_SECRET` — use a 48+ char random value in production.
- `helmet` adds CSP; Leaflet, Socket.IO, Font Awesome, Google Fonts are whitelisted.
- Rate limiting on `/api/auth/*` (40 req / 15 min per IP).
- Drivers can only ping the bus assigned to them — enforced server-side.
- Admin account creation is **not** exposed via public signup.
- `vercel.json` redirects block direct access to `/backend/*`, `/package.json`, `/.env*`, etc., before Vercel checks the filesystem.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `DATABASE_URL is not set` on boot | Add it to `.env` locally, or Vercel → Project Settings → Environment Variables. |
| Vercel function times out | `maxDuration` is 30s in `vercel.json`; first invocation (cold start) can approach this when Neon is waking. Second call is fast. Consider Neon's "Scale to zero delay" setting if it bites often. |
| `relation "users" does not exist` on Vercel | You forgot to run `npm run db:init` against the Neon DB. Run it locally with `DATABASE_URL` pointing at Neon. |
| Map never updates on Vercel | Polling is every 3.5s — give it a few seconds. Check the browser Network tab for `GET /api/buses/live`. If that 401s, your JWT expired — sign in again. |
| Socket.IO red error in console on Vercel | Expected. Vercel serverless doesn't support WebSockets. Polling handles it. |
| "Forbidden" when driver tries to broadcast | The driver's account must be linked to a bus (`buses.driver_id`). Log in as admin, go to Admin → Buses → edit a bus → assign this driver. |

---

## Roadmap

- Google / magic-link sign-in (reference pattern available).
- Push notifications via Web Push for delay alerts.
- ETA prediction at each stop based on current speed + route geometry.
- Offline queue for driver pings during brief GPS outages.
- Capacitor wrap for Google Play / App Store.
