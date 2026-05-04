# 12 — Glossary

> Every technical term used in this guide, A–Z.
> Look up what you don't remember; skip what you do.

---

## A

**ACID** — A set of guarantees a database transaction offers: **A**tomicity (all-or-nothing), **C**onsistency (rules like foreign keys hold), **I**solation (transactions don't interfere), **D**urability (committed data survives crashes). Postgres is fully ACID.

**API** — Application Programming Interface. In our case, the HTTP endpoints at `/api/*`.

**App factory pattern** — A function that returns a fresh Express app instance. Lets the same core app run in different environments (local with Socket.IO, serverless without). See `backend/app.js`.

**ARIA** — Accessible Rich Internet Applications. HTML attributes like `role="alert"` that tell screen readers about UI semantics.

**async / await** — JavaScript syntax for working with Promises. `await someAsyncThing()` pauses the function until the Promise resolves. Only works inside `async` functions.

**attachUser** — Our middleware (in `backend/middleware/auth.js`) that tries to decode the JWT from the Authorization header and loads the matching user from the DB into `req.user`. Doesn't reject if no token — just doesn't set `req.user`.

**Audit log** — A table that records "who did what, when." Not yet implemented in this project; a future improvement.

---

## B

**Bcrypt** — A password-hashing function designed to be **slow** (takes ~50ms per hash). Includes a per-password salt automatically. Attacker can't precompute a rainbow table. We use `bcryptjs` (pure JS implementation).

**Bearer token** — An HTTP auth scheme where the client sends `Authorization: Bearer <token>`. Whoever bears the token is granted access. JWTs are commonly used as bearer tokens.

**BYTEA** — Postgres type for binary data. Not used here, but what you'd migrate a SQLite `BLOB` to.

---

## C

**CDN (Content Delivery Network)** — A network of servers around the world that cache static files near users. Vercel serves `public/*` from its CDN.

**CHECK constraint** — A Postgres rule that validates data at INSERT/UPDATE time. We use it for `role IN ('student','driver','admin')`.

**Cold start** — First request after a serverless function has been idle. The platform has to start up a Node process, load code, etc. Typically 500-1500ms. Subsequent requests are "warm" and much faster.

**Connection pool** — A cache of reusable database connections. Opening a fresh connection per query is slow and expensive; a pool keeps N open and hands them out.

**CORS** — Cross-Origin Resource Sharing. HTTP headers that tell the browser whether `site-a.com` is allowed to call `api.site-b.com`. Our `cors()` middleware handles this.

**`controllerchange`** — An event on `navigator.serviceWorker` that fires when a new service worker takes over control of a page. We listen for it and auto-reload so users get fresh content on deploys.

**CSP (Content Security Policy)** — An HTTP header that declares which script/image/style origins the browser should trust. Mitigates XSS.

**CSRF (Cross-Site Request Forgery)** — An attack where a malicious site tricks a logged-in user's browser into making requests on their behalf. Mitigated by CSRF tokens or SameSite cookies. We partially mitigate by using Bearer tokens in localStorage (which malicious sites can't read) instead of cookies.

**CRUD** — Create, Read, Update, Delete. The four basic database operations.

---

## D

**DivIcon** — A Leaflet marker that uses HTML instead of an image. Lets us style markers with CSS, FA icons, etc.

**`DO $$ ... $$`** — Postgres syntax for an anonymous PL/pgSQL block. We use it for idempotent migrations.

**Durable connection** — A long-lived TCP connection (like WebSocket). Contrast with request-scoped HTTP.

---

## E

**EDGE (Vercel Edge)** — Vercel's global CDN + lightweight runtime. Static files are served from here in ~30ms worldwide.

**Environment variable** — A key-value string available at `process.env.KEY`. Used for secrets (DB credentials, JWT secret).

**Ephemeral filesystem** — A serverless function's filesystem resets between invocations. Anything you write is lost. That's why we can't use file-based SQLite.

**ETA (Estimated Time of Arrival)** — In this project, the minutes-from-now a bus will reach a stop.

---

## F

**Factory function** — A function that returns an object. `buildApp()` in `backend/app.js` is one.

**Fetch API** — Browser's built-in HTTP client. `fetch(url, options)` returns a Promise. Our `api.js` wraps it.

**Foreign key (FK)** — A column that references another table's primary key, enforcing a relationship. E.g. `buses.driver_id REFERENCES users(id)`.

---

## G

**Geolocation API** — The browser API `navigator.geolocation`. `watchPosition(callback)` fires `callback` every time the device's location updates.

---

## H

**Helmet** — Node middleware that sets ~15 security-related HTTP headers in one line.

**Hero section** — A visually prominent card at the top of a page. Our dashboard has a "Your Bus" hero.

**httpOnly cookie** — A cookie JavaScript cannot read. Safer than localStorage against XSS, but harder to use with Bearer-token APIs.

**HTTPS** — HTTP over TLS/SSL. Encrypts the wire. Vercel provides free certificates from Let's Encrypt and forces HTTPS.

---

## I

**Idempotent** — An operation that can be run multiple times with the same result as running it once. Our migration block is idempotent — `ADD COLUMN IF NOT EXISTS` is a no-op if the column exists.

**`includeFiles`** — A Vercel config option that bundles extra files with a function. We use `"backend/**"` so `api/index.js` can `require('../backend/app')`.

**Index** — A data structure that speeds up lookups on specific columns. Trade-off: faster SELECT, slightly slower INSERT/UPDATE.

**IP (`express-rate-limit`)** — The client's IP address is the default key for rate limiting.

---

## J

**JSONB** — Postgres' binary-JSON type. Supports indexing and querying into the JSON document. We use it for `routes.stops`.

**JWT (JSON Web Token)** — A self-contained token that proves identity. Three parts: header (algorithm), payload (claims like `sub`, `role`, `exp`), signature (HMAC of header+payload using a secret). Anyone with the secret can verify; anyone without can't forge.

---

## K

**Kubernetes** — A container orchestration platform. Not used here — Vercel is a much higher-level abstraction. Would be overkill for this scale.

---

## L

**LATERAL (`LEFT JOIN LATERAL`)** — A Postgres JOIN variant where the right side can reference columns from the left. Lets us do "for each bus, get the latest location" efficiently.

**Leaflet** — Open-source JS mapping library. Renders maps with tile layers + markers.

**localStorage** — A browser key-value store. Persists across sessions. Our JWT is stored here.

**Logging middleware** — `morgan('dev')` — prints a log line per HTTP request.

**LNCT ID** — The enrollment/staff identifier used by LNCT Bhopal. Regex: `^(0\d{3}[A-Z]{2}\d{6}|LNCT-(STU|EMP|DRV)-\d{3,6})$`.

---

## M

**Manifest.json** — PWA metadata file that tells browsers how to install the app (name, icons, display mode).

**Middleware** — In Express, a function `(req, res, next) => …` that runs before the route handler. Chains together.

**Migration** — A change to the database schema. Ours are SQL statements in `schema.sql`, applied manually or via `npm run db:init`.

**Morgan** — HTTP request logger for Express.

---

## N

**Neon** — The Postgres-as-a-service provider we use. Serverless, branchable, has a pooler endpoint.

**Network-first (SW strategy)** — Try network, fall back to cache if offline. Used for HTML.

**node_modules** — Where npm installs dependencies. Never checked into git.

**npm** — Node Package Manager. Installs dependencies from `package.json`.

---

## O

**OpenStreetMap (OSM)** — Free, open-source map tile data. Leaflet uses it by default.

**ORM (Object-Relational Mapper)** — A library that translates between database rows and code objects. We **don't** use one — raw SQL instead. Alternatives: Prisma, Sequelize, TypeORM.

**`ON CONFLICT DO UPDATE`** — Postgres syntax for upsert. If the INSERT would violate a unique constraint, UPDATE the existing row instead.

**`ON DELETE SET NULL` / `CASCADE`** — Foreign key behaviours. SET NULL nullifies the reference when the parent is deleted; CASCADE deletes the child.

---

## P

**Parameterised query** — SQL where values are passed as separate parameters, not string-concatenated. Prevents SQL injection.

**PostgreSQL (Postgres)** — An open-source relational database.

**Pooler** — A middleman that reuses DB connections. Essential for serverless. Neon has one at `<host>-pooler.neon.tech`.

**Progressive Web App (PWA)** — A website that can be installed to the home screen and works offline.

**PWA install prompt** — Browser UI that says "Install this app?" Triggered by `beforeinstallprompt` event.

---

## Q

**Query parameter** — URL-encoded data after `?`. E.g. `/api/admin/users?role=driver`.

---

## R

**Rate limit** — Restricts how many requests a client can make in a time window. `express-rate-limit` does this.

**RBAC (Role-Based Access Control)** — Authorization via roles. Our roles: student, driver, admin.

**Redis** — An in-memory data store. Not used here, but would be the next step for caching or pub/sub at scale.

**`redirects`** — Vercel config rule that rewrites URLs at the edge, **before** the filesystem check. Use for blocking sensitive paths.

**`rewrites`** — Vercel config rule that internally routes URLs **after** the filesystem check. Use for routing `/api/*` to a function.

**Request-scoped** — State that only lives for one HTTP request. Serverless functions are request-scoped.

**RETURNING** — Postgres syntax: `INSERT ... RETURNING *` returns the inserted row(s).

**Rollback** — Undo a transaction if any statement fails.

---

## S

**Salt** — Random bytes mixed into a password before hashing. Prevents rainbow-table attacks. Bcrypt adds a unique salt per password.

**`SERIAL`** — Postgres pseudo-type that auto-increments an integer. Our `id` columns use this.

**Server-Sent Events (SSE)** — HTTP-based server push. Simpler than WebSocket, one-way only.

**Service worker** — A script that runs in a separate thread, independent of any page. Intercepts network requests, provides offline caching.

**Session** — Server-side state associated with a logged-in user. We **don't** use sessions; we use JWTs (stateless).

**Signed token** — A token with a cryptographic signature proving it hasn't been tampered with. JWTs are signed.

**Skip waiting (`self.skipWaiting()`)** — Service worker method that tells the browser "don't wait for the old SW to die; activate me now."

**Socket.IO** — A library for bi-directional realtime comms over WebSocket (or long-polling fallback). Doesn't work on Vercel serverless.

**SQL injection** — Classic attack where user input is concatenated into a query, letting the attacker execute arbitrary SQL. Prevented by parameterised queries.

**SSL / TLS** — Cryptographic protocols for secure transport. HTTPS = HTTP + TLS.

**Stale-while-revalidate (SW strategy)** — Serve cached version immediately, fetch fresh in background for next request. Used for JS/CSS/images.

**Static file** — A file served as-is without server-side processing. `public/*` in our app.

**Stateless** — Doesn't remember state between requests. Our API is stateless (all state lives in Postgres or the JWT).

---

## T

**Tile layer** — Map imagery divided into `256×256` pixel squares loaded on demand. Leaflet uses this via OSM.

**TLS certificate** — Cryptographic proof a domain is who it says. Vercel auto-provisions these.

**Toast** — A small, temporary notification at the bottom/top of a screen. Our `UI.showToast()`.

**Transaction** — A group of SQL statements that succeed or fail together. Our `withTx()` helper.

**TTL (Time-To-Live)** — How long something is valid before expiring. JWT `exp`, cache TTL, etc.

---

## U

**Unique constraint** — DB rule: no two rows can have the same value in this column. Postgres throws error code `23505` on violation.

**Upsert** — Insert-or-update. `ON CONFLICT DO UPDATE` in Postgres.

---

## V

**Vercel** — The platform hosting our app. Serves static files from a CDN and runs `api/*.js` as serverless functions.

**VAPID keys** — Voluntary Application Server Identification for Web Push. Needed for PWA push notifications. Not implemented here yet.

**Vite** — A modern frontend build tool. Not used here (no build step).

---

## W

**Warm start** — Serverless function invocation that reuses an existing container. Fast — typically 40-100ms.

**WebSocket (WS)** — A persistent bi-directional TCP connection for browser ↔ server. Doesn't fit serverless.

**`withTx`** — Our helper function in `db.js` that runs a callback inside a BEGIN/COMMIT transaction.

**Worker threads** — Not used here, but service workers run in one.

---

## X

**XSS (Cross-Site Scripting)** — Attack where an attacker injects JS into a page viewed by another user. Mitigated by escaping HTML (`UI.escapeHtml()`) and CSP headers.

---

## Y

**YAML** — A data format. Not used here (we use JSON everywhere).

---

## Z

**Zero-downtime deploy** — Vercel achieves this automatically: the old deploy keeps serving until the new one is ready, then traffic switches.

---

## Acronym index (quick reference)

| Acronym | Stands for |
|---|---|
| ACID | Atomicity, Consistency, Isolation, Durability |
| API | Application Programming Interface |
| ARIA | Accessible Rich Internet Applications |
| CDN | Content Delivery Network |
| CORS | Cross-Origin Resource Sharing |
| CSP | Content Security Policy |
| CSRF | Cross-Site Request Forgery |
| CRUD | Create, Read, Update, Delete |
| DB | Database |
| DDL | Data Definition Language (CREATE, ALTER) |
| DML | Data Manipulation Language (INSERT, UPDATE) |
| DX | Developer Experience |
| ETA | Estimated Time of Arrival |
| FK | Foreign Key |
| HMAC | Hash-based Message Authentication Code |
| HTTP | HyperText Transfer Protocol |
| HTTPS | HTTP over TLS |
| JSON | JavaScript Object Notation |
| JWT | JSON Web Token |
| ORM | Object-Relational Mapper |
| OSM | OpenStreetMap |
| PK | Primary Key |
| PWA | Progressive Web App |
| RBAC | Role-Based Access Control |
| REST | Representational State Transfer |
| SQL | Structured Query Language |
| SSE | Server-Sent Events |
| SSL | Secure Sockets Layer (older name for TLS) |
| SW | Service Worker |
| TLS | Transport Layer Security |
| TTL | Time-To-Live |
| UX | User Experience |
| WS | WebSocket |
| XSS | Cross-Site Scripting |

---

**End of guide.** You now have everything. Start with the README if you haven't, and make sure to do the out-loud recall exercise — that's what actually turns reading into knowing.
