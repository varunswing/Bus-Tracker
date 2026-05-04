# 03 — Tech Stack: what, why, and why-not

> Every dependency with a "what it does," "why we picked it," and "what we rejected."
> Interviewers love the **rejected alternatives** question. Know them.

---

## Top-line summary

| Layer | Choice | 2 alternatives rejected |
|---|---|---|
| Backend runtime | **Node.js 18+** | Python/Flask, Go |
| Backend framework | **Express 4** | Fastify, NestJS |
| Database | **Postgres** (Neon) | MySQL, MongoDB |
| ORM / query layer | **Raw SQL via `@neondatabase/serverless`** | Prisma, Sequelize |
| Auth | **JWT + bcryptjs** | Session cookies, OAuth-only |
| Frontend | **Vanilla HTML/CSS/JS** | React, Vue, Svelte |
| Map | **Leaflet + OSM** | Google Maps, Mapbox |
| Realtime | **Socket.IO + HTTP polling fallback** | Pusher, SSE |
| Hosting | **Vercel serverless** | Render, Railway, AWS EC2 |
| DB hosting | **Neon** | Supabase, RDS, Heroku PG |
| PWA | **Service worker + manifest** | Ionic, Capacitor |

---

## Backend

### Node.js 18+
- **What:** JavaScript runtime outside the browser.
- **Why:** Huge ecosystem, same language as frontend, Vercel's native runtime. Version 18+ for native `fetch`, top-level `await`, and stable Web Crypto.
- **Why not Python/Flask?** Would work, but Vercel's Python runtime has cold-start and concurrency limitations. Also splits the team's mental model.
- **Why not Go?** Great for high-throughput, but no need here, and slower to prototype.

### Express 4 — [`express@^4.21`](https://expressjs.com/)
- **What:** Minimalist HTTP routing + middleware framework.
- **Why:** Well-known, massive community, every tutorial uses it. Works great as a serverless handler because it exposes the underlying `(req, res, next)` signature.
- **Why not Fastify?** Faster, but marginal at our scale, and docs are thinner.
- **Why not NestJS?** Over-engineered for an app of this size. Decorators, modules, and DI add cognitive load with no payoff for ~8 routes.

### `bcryptjs@^2.4` — password hashing
- **What:** Pure-JS implementation of the bcrypt algorithm.
- **Why:** Works in both Node and serverless (no native module compilation). Slower than native `bcrypt` but that's *fine* — a 10-round hash takes ~50ms, which is the whole point of bcrypt (slow by design to resist brute force).
- **Why not `bcrypt` (native)?** Requires compiling a C++ addon, which Vercel's build step sometimes mishandles.
- **Why not `argon2`?** Better algorithm, but same issue — needs native compilation.

### `jsonwebtoken@^9` — JWT sign/verify
- **What:** Creates and validates JSON Web Tokens.
- **Why:** Stateless auth is a natural fit for serverless (there's no server-side session store to keep around). Every request carries its own proof of identity.
- **Why not session cookies?** Would need a session store (Redis, etc.), which is more infra.

### `helmet@^8` — security headers
- **What:** Sets HTTP headers that harden the app against common attacks (XSS, clickjacking, MIME sniffing).
- **Why:** One-line best practice. Every Node.js tutorial should ship with it, few do.

### `cors@^2` — Cross-Origin Resource Sharing
- **What:** Sets `Access-Control-*` headers so the browser lets us call our own API.
- **Why:** Even same-origin apps need it in some edge cases (e.g. when the API is on a slightly different subdomain).

### `express-rate-limit@^7` — per-IP throttling
- **What:** Limits how many requests per IP per time window hit a route.
- **Why:** Protects `/api/auth/login` from credential-stuffing attacks. Set to 40 requests / 15 minutes, which is generous for humans but stops bots.

### `morgan@^1` — HTTP request logger
- **What:** Writes a log line per request (method, URL, status, latency).
- **Why:** Essential for debugging in Vercel logs. Costs nothing.

### `dotenv@^16` — load `.env` file
- **What:** Parses `.env` and puts values on `process.env`.
- **Why:** So secrets live outside git. Vercel injects env vars directly at runtime, so this only matters locally.

### `@neondatabase/serverless@^0.10` — Neon Postgres driver
- **What:** A Postgres driver that speaks the wire protocol over **WebSocket**, so it works inside serverless functions that can't hold a long-lived TCP connection.
- **Why:** Native `pg` works in a normal Node server but is flaky in serverless. Neon's driver is purpose-built for this.
- **Gotcha:** Needs the `ws` package for the WebSocket transport outside the browser.

### `pg@^8` — standard Postgres driver
- **What:** The canonical PostgreSQL client for Node.
- **Why we still have it:** Used as a peer for the Neon driver, and would be the fallback if we ever self-host the database.

### `ws@^8` — WebSocket client for Node
- **What:** WebSocket client library for Node (browser doesn't need it; it has `WebSocket` built in).
- **Why:** Required by `@neondatabase/serverless` to talk to Neon over WS.

### `socket.io@^4` — bi-directional realtime (local only)
- **What:** A library that wraps WebSockets and falls back to long polling, with rooms/namespaces/auth baked in.
- **Why:** Good DX for driver→students broadcast when running a real server.
- **Why not raw WebSockets?** Reconnect handling, serialisation, room subscriptions would all be manual.
- **Caveat:** Does NOT work on Vercel serverless — see file 08.

---

## Database

### Postgres (via Neon)
- **What:** An open-source relational database.
- **Why:**
  1. **Relational data** — users, buses, routes, trips, subscriptions all have clear foreign keys.
  2. **JSONB** — for `routes.stops` (an ordered list of GPS points), Postgres' JSONB type is as convenient as Mongo but inside a relational DB.
  3. **ACID transactions** — important for trip start/end consistency.
  4. **Maturity** — 25+ years of production hardening.
- **Why not MySQL?** Would work. Postgres wins on JSONB and extension ecosystem.
- **Why not MongoDB?** Our data is relational; forcing it into a document store would be fighting the tool. Also, strong consistency matters here.

### Neon (hosting)
- **What:** Serverless Postgres — a managed PG that scales to zero, has branching (like Git for databases), and talks the WebSocket-Postgres variant.
- **Why:** Perfect match for Vercel. Free tier is generous. "Pooler" endpoint built in.
- **Why not Supabase?** Bundles an entire BaaS (auth, storage, realtime). We wanted just the database; the rest we built ourselves to learn.
- **Why not RDS?** Expensive for a student project, requires AWS account, slower to set up.

---

## Frontend

### Vanilla HTML + CSS + JavaScript — no framework
- **What:** Plain `.html`, `.css`, `.js` files, no bundler.
- **Why:**
  1. **Bundle size** — zero framework overhead; first paint under 200ms.
  2. **Deploy simplicity** — copy files to Vercel's `public/` and they're served.
  3. **Learning value** — forces you to understand the browser, not just a framework abstraction.
  4. **App complexity** — we have ~10 pages with ~5 shared helpers. React would be like using a crane to hang a picture frame.
- **Why not React?** Would be fine, but adds build step (Vite/webpack), bundler config, TypeScript (probably), and a wall of node_modules. Not worth it for this size.
- **Why not Svelte?** Great choice for next time; we wanted to prove "you don't always need a framework."

### Leaflet 1.9 + OpenStreetMap — mapping
- **What:** Open-source JS map library using OSM tile data.
- **Why:**
  1. **Free tiles** — no Google Maps API key or quota.
  2. **Small footprint** — ~40KB.
  3. **Good plugin ecosystem** — routing, clustering, etc.
- **Why not Google Maps?** Requires API key, tracks users, imposes quotas, and costs money above a threshold.
- **Why not Mapbox?** Paid tier kicks in fast; overkill for basic markers and a tile layer.

### Font Awesome 6 (free) — icons
- **What:** Icon font + CSS classes like `fa-bus`, `fa-user-tie`.
- **Why:** Zero-code-change icon insertion. Huge library.
- **Caveat:** Some icons (like `fa-steering-wheel`) are **Pro-only**. We learned this the hard way when the icon rendered blank (see file 10, challenge #6).

### Inter font (Google Fonts)
- **What:** A modern sans-serif optimised for UI.
- **Why:** Looks professional, pairs well with the blue/teal palette.

### Socket.IO client (4.x)
- **What:** The browser-side counterpart to the server library.
- **Why:** When we do have a WebSocket-capable server (local dev), we use it for low latency. On Vercel it fails and we fall back to HTTP polling.

### PWA stack: `manifest.json` + `service-worker.js`
- **manifest.json** — tells the browser how to install the app (icon, name, start URL, display mode).
- **service-worker.js** — a script that runs in a separate thread, intercepts network requests, and provides offline caching + auto-update on deploy.

---

## Deployment stack

### Vercel (static hosting + serverless functions)
- **What:** A platform that:
  - Serves `public/` from a global CDN.
  - Auto-deploys on git push.
  - Runs `api/*.js` as serverless functions.
- **Why:**
  1. **Free tier is usable** — 100 GB bandwidth/mo, 100k function invocations/day.
  2. **Zero config** — Node runtime auto-detected.
  3. **Git integration** — push = deploy.
  4. **Pairs natively with Neon** — one-click connection.
- **Why not Netlify?** Same idea, slightly less optimal for Node runtimes.
- **Why not Render / Railway?** Both give you a long-running server (no serverless tradeoffs), but you pay more. Good choice if we outgrow Vercel.

### `vercel.json` — deployment config
- **What:** Declares rewrites (`/api/*` → function), redirects (block `/backend/*`), cache headers, function memory/timeout.
- **Why declarative?** Config-as-code. See file 09 for a deep walk-through.

---

## Build & dev tooling

### npm — package manager
- **What:** Installs dependencies listed in `package.json`.
- **Why:** Ships with Node. pnpm / yarn offer no meaningful edge at our scale.

### `sharp@^0.33` (devDependency) — icon generation
- **What:** High-performance image resizer used only for generating PWA icons from a source SVG.
- **Why devDep?** Runs once during `scripts/generate-icons.js`, never in production.

### No bundler, no transpiler, no TypeScript (yet)
- **Why?** Because at this scale, each adds friction without payoff.
- **When to add them?** When you start importing 20+ modules per page, or when team size grows past 2 people. TypeScript is the first to add.

---

## Security extras (no deps, all config)

| Layer | Tech | What it does |
|---|---|---|
| HTTP headers | `helmet` + `vercel.json` | CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy |
| Password storage | `bcryptjs` | One-way hash + salt so database dumps don't leak passwords |
| Auth | `jsonwebtoken` | Signed token with user identity, verified per request |
| Rate limit | `express-rate-limit` | Stops brute force on `/auth/*` |
| Input validation | custom regex + explicit checks | LNCT ID pattern, email regex, password min-length |
| File exposure | `vercel.json` redirects | Blocks direct access to `/backend/*`, `/.env*`, `/package.json` |
| Transport | Vercel enforced HTTPS | Free cert from Let's Encrypt, auto-renew |

---

## If you're asked "why didn't you use X?"

### "Why not a framework like Next.js or Remix?"
- We wanted to teach ourselves the raw web platform (Leaflet + Fetch + native HTML) before reaching for abstractions.
- Next.js would have added hundreds of MB of node_modules for an app where we have ~10 pages and no shared state complexity.
- Next.js's routing convention (`pages/` / `app/`) would not have fundamentally changed any of the interesting problems — realtime, auth, Neon, PWA.

### "Why not TypeScript?"
- The project is small enough that runtime errors from typos are rare.
- Learning TypeScript + Node + Postgres + Vercel + PWA all at once was more load than value.
- **Would add next** if we keep evolving it — the `User` shape, API contracts, and DB rows would all benefit.

### "Why not GraphQL?"
- We have ~12 distinct endpoints. REST is a natural fit.
- GraphQL shines when you have overlapping data needs across many screens. Here, each page needs a distinct payload.

### "Why not Redis?"
- No use case yet — no real-time pub/sub, no session store, no cache layer needed.
- If we scale to 10,000 concurrent users, Redis pub/sub becomes the cleanest way to fan out driver GPS updates to students.

---

## What you should be able to explain after this file

1. Why Postgres (not Mongo), Express (not Fastify), vanilla JS (not React).
2. What Neon's `serverless` driver does differently from `pg`.
3. Why bcrypt is *slow on purpose*.
4. When you'd add TypeScript / Redis / a framework to this project.

---

**Next:** [04-database-design.md](./04-database-design.md) — schema, ER diagram, indexes, migrations.
