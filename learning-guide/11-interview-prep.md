# 11 — Interview Prep

> The 20 questions that will come up about this project, with answers you can actually give.
> Read once. Say each answer out loud at least twice.
> The goal is to **sound like you** — not a memorised script.

---

## The 60-second elevator pitch

Practice this until it flows without thinking:

> "I built a live GPS bus-tracking web app for LNCT Bhopal called LNCT Bus Tracker. Drivers open the app on their phone, tap one big button, and broadcast their GPS in real-time. Students see every campus bus on a live map with per-route ETAs, and the transport admin has a full dashboard to manage buses, routes, and notices. The whole thing is role-based — students, drivers, admin — and it's gated by LNCT enrollment ID so only real students and staff can register. On the tech side, it's Node.js + Express on the backend, vanilla HTML/CSS/JS on the frontend, Postgres via Neon, and it deploys as a serverless app on Vercel. It's also a PWA, so users can install it to their home screen. One of the most interesting technical problems was that Vercel's serverless functions can't hold a long-lived WebSocket connection for Socket.IO, so I built a dual-transport system — Socket.IO when running locally, HTTP polling as the reliable fallback that always works on serverless."

Breakdown:
- **What** — live GPS bus tracking for LNCT Bhopal.
- **Who** — drivers, students, admin.
- **How** — 3-role system, LNCT-ID-gated.
- **Stack** — Node + Express + Postgres (Neon) + vanilla JS + Vercel + PWA.
- **Hook** — dual-transport realtime to work around serverless constraints.

Never start with the stack. Always start with **the problem you solved**.

---

## The 20 questions

### 1. "Walk me through your project."

Give the 60-second pitch above, then pause. Let them steer.

---

### 2. "What was the biggest technical challenge?"

> "Making real-time location work on Vercel. Vercel's serverless functions can't hold a long-lived WebSocket, which is what Socket.IO needs. So if I'd wired it naively, every driver's broadcast would've died immediately. I solved it by splitting the Express app into a factory function that can be wired with OR without Socket.IO, and adding HTTP polling as a reliable fallback. The frontend abstraction in `realtime.js` tries Socket.IO but always polls every 3.5 seconds regardless. On a VPS you get ~50ms latency; on Vercel you get ~3.5s. Both are 'live enough' for a bus moving at 20 km/h, but the code is identical — the deployment target decides which transport wins."

Key beats: named the constraint, explained the split-app-factory pattern, gave concrete numbers, showed awareness of the trade-off.

---

### 3. "Why Postgres, not MongoDB?"

> "Our data is relational — users have roles, buses belong to routes, drivers are users, trips link all three. Foreign keys keep this consistent. If I'd used MongoDB, I'd either be doing client-side joins or denormalising and dealing with consistency manually. Postgres gives me ACID transactions for free — important for something like starting a trip, where I need to INSERT a trip row and UPDATE the bus status atomically. That said, one column IS JSON — the route's list of stops — because stops are always read with their route and order matters. So I used Postgres' JSONB for that. Best of both worlds."

Key beats: relational data, foreign keys, transactions, JSONB as the escape hatch.

---

### 4. "How does authentication work?"

> "JWT-based, stateless. On login, the server verifies the password with bcrypt, then signs a JWT containing the user ID, role, and name. The client stores it in localStorage. Every subsequent request sends `Authorization: Bearer <token>`. A middleware decodes it, loads the user from the database, and attaches to `req.user`. I deliberately chose JWT over session cookies because serverless doesn't have a persistent session store — JWTs are self-contained so every request is independently verifiable. For role-based access, I have a `requireRole('admin')` middleware that gates admin endpoints. And I also have a client-side `auth-guard.js` for UX — but that's not my security layer; it's just to avoid rendering pages the user can't access. The server always enforces."

Key beats: bcrypt + JWT + middleware, stateless, UX vs security.

---

### 5. "How do you store passwords?"

> "Bcrypt with a cost factor of 10. Every password gets a unique salt baked into the hash. I never store or even log plaintext passwords. The `password_hash` column is explicitly stripped from any user object returned to the client. For the default admin password, I rotated it from the published demo value on day one and updated the seed script accordingly."

Bonus if they dig deeper:
- "The cost factor of 10 means 2^10 = 1024 rounds, about 50ms per hash — slow enough to make brute force infeasible but not so slow that login UX suffers."

---

### 6. "Have you thought about SQL injection?"

> "Yes. Every query uses parameterised placeholders — `$1, $2` in Postgres. The driver separates the query template from the values, so user input can never be interpreted as SQL. I reviewed every `db.query` call to make sure no string concatenation happens. That's the primary defense. On top of that, input validation rejects malformed data at the edge — LNCT IDs must match a regex, emails match a basic pattern, passwords have a minimum length."

---

### 7. "What would you do differently if you were starting over?"

Pick ONE honest answer. Don't list ten things or you'll sound scattered.

> "I'd add TypeScript from day one. I kept it vanilla JS to learn the web platform fundamentals, and that was genuinely valuable. But the API-response shapes between frontend and backend are conventions in my head, not enforced contracts. Every time I change a database field, I have to mentally trace it through the middleware, the route, the API wrapper, and each page that uses it. TypeScript would turn that into compile-time checking. That's the single biggest DX regret."

Other honest answers:
- "I'd add real unit tests from the start. I relied on manual testing, which slowed iteration as the app grew."
- "I'd use httpOnly cookies instead of localStorage for the JWT. localStorage works but is a small XSS exposure."

---

### 8. "How would you scale this to 10,000 users?"

Walk the path, don't jump.

> "At 10k users, the bottleneck would be the `/api/buses/live` endpoint — every student polling every 3.5 seconds means ~3000 requests per second. That's a lot of Postgres hits. First step: **add a short-TTL cache** — the query gives everyone the same answer, so I'd cache the result for 500ms in Redis or even in-process memory. That drops DB load 10×. Second step: if write volume matters, **partition `bus_locations`** by month or by `bus_id` so indexes stay tight. Third step: move realtime off polling entirely — use a managed WebSocket service like Ably or Pusher, publish each driver ping once, fan out to thousands of subscribers at their edge. At that point I'd probably also move off Vercel to a platform with long-lived connections like Render or Fly.io. Though honestly — 10,000 students, each polling at 3.5s — on this stack it probably just works. I'd measure first."

Key beats: bottleneck identified, staged response, "I'd measure first" (engineering maturity).

---

### 9. "How do you deploy it?"

> "Git push. That's it. Vercel watches the GitHub repo, rebuilds the project in about 30 seconds per deploy, and serves it. The static frontend lives in `/public` and is cached on Vercel's global CDN. The backend API is bundled as a serverless function in `/api/index.js`. The Neon Postgres DB sits behind a connection pooler because each function invocation could otherwise exhaust the connection limit. I use `vercel.json` for config — rewrites route `/api/*` to the function, redirects block URLs like `/backend/*` and `/.env` so source code can't leak, and headers set security and caching policies."

---

### 10. "What's a PWA and why did you build one?"

> "A Progressive Web App is a website that a browser can install like a native app. Technically it needs three things — a manifest JSON for install metadata, a service worker for offline caching, and HTTPS. Users add it to their home screen, open it like an app, and it works even with spotty signal because the service worker caches the last-known content. For a bus tracker that's important because students check it standing at the stop, sometimes with weak cell data. A PWA gives me 'app-like' without any app store, no Flutter, no React Native, no iOS/Android teams. One codebase, both platforms, instant updates via git push."

---

### 11. "How does the service worker help?"

> "Three things. One, it pre-caches the app shell — all HTML, CSS, JS, icons — so the first load after installation is instant. Two, it uses a network-first strategy for HTML — always tries fresh, falls back to cache only if offline. Three, it uses a stale-while-revalidate strategy for static assets — serves cached instantly, updates in background for next load. One gotcha I hit was that users weren't getting updates after new deploys. I fixed it by bumping a cache version on every release, so the `activate` handler wipes the old cache entirely, and adding a `controllerchange` listener that auto-reloads the page once when the new worker takes over. Deploy = users see fresh within 5 minutes, no hard refresh needed."

---

### 12. "Tell me about your database schema."

> "Seven tables. `users` holds identity for all three roles — students, drivers, admins — with a role check constraint at the DB level. `routes` has a name, code, and a JSONB column for the ordered list of stops. `buses` are physical vehicles with an assigned driver and route as foreign keys. `bus_locations` is an append-only table — every GPS ping from every driver becomes a row, with an index on `(bus_id, recorded_at DESC)` so 'latest location for every bus' queries stay fast. `trips` records shifts — a driver starting and ending a broadcast. `bus_subscriptions` is the follow-relation for students. `notices` is admin announcements. The migration block at the bottom of `schema.sql` is idempotent so re-running on an existing DB is safe."

---

### 13. "Why did you add indexes on those specific columns?"

> "Indexes support specific queries. `idx_users_role` because 'give me all drivers' is a common admin query. `idx_users_lnct` because signup has to check if an LNCT ID is taken. `idx_buses_driver`, `idx_buses_route`, `idx_buses_status` because the live map filters by those. The most important one is `idx_bus_locations_bus_time(bus_id, recorded_at DESC)` — that's what makes the `LEFT JOIN LATERAL` to fetch the latest ping per bus fast even with millions of rows."

---

### 14. "What's `LEFT JOIN LATERAL`?"

> "It's a correlated subquery in SQL — lets the inner query reference columns from the outer row. In my case, `LEFT JOIN LATERAL (SELECT * FROM bus_locations WHERE bus_id = b.id ORDER BY recorded_at DESC LIMIT 1)` runs once per bus row and picks the latest location. Without LATERAL I'd need window functions or a sub-aggregation, which are slower and harder to read. LATERAL reads like 'for each bus, give me the newest ping'."

---

### 15. "Walk me through what happens when a student opens the map."

Give the request flow from file 02:

> "The browser loads `map.html` — that's a static file served from Vercel's CDN, so it comes from an edge server near the user in about 30ms. The HTML loads Leaflet JS, my `api.js`, and `realtime.js`. `realtime.js` starts polling `/api/buses/live` every 3.5 seconds. That hits the serverless function, which does a single SQL query that joins buses with their latest location, driver name, and route name, and returns JSON. Each response updates the Leaflet markers on the map. Meanwhile, a driver's browser is doing `navigator.geolocation.watchPosition` and POSTing to `/api/locations/ping` every time the GPS moves. That inserts a row. Within 3.5s, every student's next poll sees it."

---

### 16. "What security measures do you have?"

Seven layers. Memorise them in order.

> "Seven layers, actually. One, HTTPS everywhere via Vercel's automatic TLS. Two, security headers — helmet middleware plus custom headers in vercel.json for X-Frame-Options, Referrer-Policy, Permissions-Policy. Three, path blocking via vercel.json redirects so you can't fetch `/backend/server.js` or `/.env`. Four, rate limiting on `/api/auth/*` so brute force is infeasible. Five, input validation — LNCT ID regex, email regex, password min length. Six, bcrypt password hashing and JWT for auth. Seven, role-based authorization middleware on every protected route. They're independent — an attacker has to break all seven to compromise anything. And honestly, I could go further — first-login password reset, audit log, 2FA — none of which I've built yet."

---

### 17. "How does the frontend talk to the backend?"

> "A thin wrapper in `public/js/api.js`. It's basically `fetch` with authentication headers and JSON parsing built in. Every endpoint is a method — `API.buses.live()`, `API.auth.login(body)`. The wrapper automatically attaches `Authorization: Bearer <token>` from localStorage, parses JSON responses, and throws a structured Error on failure with the error message from the server. If a request gets 401, it auto-clears the session — probably the token expired. This means every page uses the same pattern: `try { const { buses } = await API.buses.live(); } catch (err) { showToast(err.message); }`."

---

### 18. "Why vanilla JS and not React?"

> "Honest answer: for this app, a framework would've been overhead without payoff. I have ten pages with no shared reactive state, ~5 shared helpers, and simple data flow — fetch, render, re-render. React would've added a build step, a bundler, probably TypeScript, and maybe 150KB of JS for something this small. Plus, I wanted to prove to myself that I understood the raw web platform — Fetch, DOM, localStorage, Service Worker — before reaching for an abstraction. If the app grew to have a complex shared state tree — say a persistent sidebar with chat — I'd reach for Svelte or maybe Preact. React honestly still wouldn't be my first pick at this size."

---

### 19. "Have you used Git properly on this project?"

> "Yes. Every logical change is its own commit with a message explaining the why, not just the what. I branch for feature work, open PRs (even for solo work, so Vercel gives me a preview URL to test). My commit messages follow the 'short imperative' convention — 'Add profile page with editable fields', not 'updated stuff'. I never commit `.env`, keys, or credentials. I keep a `.gitignore` and a separate `.vercelignore` for deploy-only exclusions."

---

### 20. "What would you add to this project next?"

Pick 2-3 concrete things; don't ramble.

> "Three things, prioritised. One, force-password-reset on first admin login — right now any deploy starts with a known default, which is a hole. Two, an audit log table with middleware that writes a row for every admin action — who created, updated, or deleted what. Three, push notifications so students get alerted when their bus is 5 minutes away — would need VAPID keys and service worker push handlers. Longer-term, migration to TypeScript and a real test suite would pay off."

---

## Things to avoid saying

| Don't say | Say instead |
|---|---|
| "It's just a simple CRUD app." | "It's a role-based GPS tracking app with realtime location broadcasting." |
| "I used Express to do the backend." | "I used Express as the HTTP framework on Node.js, with an app-factory pattern so the same app runs on serverless and on a traditional server." |
| "Yeah I know JWT I guess." | "JWT is stateless auth — the token is self-contained, which is perfect for serverless where there's no session store." |
| "We copied it from a tutorial." | "I modelled the API wrapper after patterns I've seen in production apps, but wrote it from scratch to fit our needs." |
| "It works on my laptop." | "On Vercel it gets ~3.5s latency for the live map because serverless can't hold WebSockets; on a VPS with Socket.IO enabled I'd get ~50ms." |

---

## Stories to have ready

Interviewers love stories. Prepare three.

### Story 1: "Tell me a bug you debugged."

Use Challenge #3 from file 10 (source code exposure via rewrites vs redirects).

> "So I deployed the app, poked around, and typed `/backend/server.js` into the URL bar out of curiosity — and it served the whole source file. Embarrassing. First reaction was 'just add it to `.vercelignore`,' which excludes it from the upload. Then I tried a `rewrites` rule in `vercel.json` to redirect that path. Still didn't work. I read the Vercel routing docs and realized: rewrites run AFTER the filesystem check, so if the file exists, it's served first. Switched to `redirects`, which run BEFORE filesystem — problem solved. Also kept `.vercelignore` as defense in depth. Lesson was: read the platform's routing order carefully. `rewrites` and `redirects` sound similar but fire at different stages."

### Story 2: "Tell me a time you had to learn something fast."

Use the SQLite → Postgres migration from file 10, challenge 1.

### Story 3: "Tell me about a design decision."

Use the dual-transport pattern from file 08 / challenge 2 in file 10.

---

## Final tips

1. **Know your code.** Interviewers will ask you to open your repo and walk through a specific file. Have `vercel.json`, `schema.sql`, `app.js`, `api.js` memorable.
2. **Speak trade-offs.** Never say "X is better than Y." Always say "X makes sense here because Z, but if the situation were W, I'd reach for Y."
3. **Numbers beat adjectives.** "It's fast" — meh. "It's ~100ms on warm invocations, ~800ms on cold start" — good.
4. **Pause to think.** If asked something hard, take 5 seconds. Better than a flustered non-answer.
5. **Admit gaps honestly.** "I haven't implemented X yet, but I'd approach it by …" is better than bluffing.

---

## What you should have memorised

- The 60-second pitch (word for word almost).
- The stack list and why each choice was made (file 03).
- The 7 security layers (file 05).
- The dual-transport story (file 08).
- The 3 prepared stories from above.
- At least 2 honest gaps / future improvements.

That's ~30 minutes of material if you can deliver it calmly.

---

**Next:** [12-glossary.md](./12-glossary.md) — A–Z of every technical term.
