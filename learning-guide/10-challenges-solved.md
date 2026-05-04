# 10 — Challenges We Actually Solved

> Seven real bugs / design problems encountered while building this. Each with the symptom, the root cause, the fix, and the lesson.
> **These are the stories to tell in interviews.** They show you can diagnose, not just code.

---

## Format for each story

- **Symptom** — what you saw
- **First suspicion** — what you thought was wrong
- **Root cause** — what was actually wrong
- **Fix** — code/config change
- **What you learned** — transferable insight

---

## Challenge 1 — Migrating from SQLite to Postgres

### Symptom
The app was originally built with `better-sqlite3`. When we tried to deploy it to Vercel, everything worked locally but the serverless function crashed immediately with `ELIBBAD` (native module load failure).

### First suspicion
Bad `node_modules` — tried `npm ci`, re-uploaded. No help.

### Root cause
`better-sqlite3` is a **native C++ module**. It needs to be compiled for the exact platform it runs on. Vercel's serverless functions run on a custom Linux image, and the `better-sqlite3` binary in `node_modules` was compiled for macOS.

Also, even if we compiled it for Linux, **SQLite is a file-based DB**, and serverless functions have an **ephemeral filesystem** — the `.sqlite` file would be reset on each cold start.

### Fix
Migrate to Postgres hosted on Neon. This meant:

1. **Rewriting `backend/database/schema.sql`** — SQLite → Postgres syntax.
   - `INTEGER PRIMARY KEY AUTOINCREMENT` → `SERIAL PRIMARY KEY`
   - `TEXT` → same (Postgres) 
   - `BLOB` → `BYTEA`
   - `DATETIME DEFAULT CURRENT_TIMESTAMP` → `TIMESTAMPTZ NOT NULL DEFAULT NOW()`
   - `JSON text` → `JSONB`
   - Added indexes, CHECK constraints
2. **Rewriting `backend/database/db.js`** — synchronous SQLite → async Postgres.
   ```javascript
   // Before:
   const stmt = db.prepare('SELECT * FROM users WHERE id = ?');
   const user = stmt.get(5);

   // After:
   const user = await db.one('SELECT * FROM users WHERE id = $1', [5]);
   ```
3. **Updating every route handler** — added `async`/`await`, changed placeholders `?` → `$1`, `$2, …`, updated unique-violation error check from SQLite's `SQLITE_CONSTRAINT` to Postgres' `23505`.
4. **Installing `@neondatabase/serverless` + `ws` + `pg`**, removing `better-sqlite3`.

### What you learned
- Native modules don't travel well.
- Database choice isn't just about the SQL dialect — it's about **where the data lives** (filesystem vs managed service) and **connection model** (in-process vs network).
- Sync → async migration is mechanical but tedious. Use grep + search/replace carefully.

---

## Challenge 2 — Socket.IO doesn't work on Vercel

### Symptom
After migrating everything to Postgres and deploying, the map loaded fine but the driver's "Start Trip" broadcast never reached students' maps.

### First suspicion
JWT auth issue in socket middleware.

### Root cause
Vercel serverless functions are **request-scoped**. Each invocation handles one HTTP request and shuts down. When the frontend did `io.connect()`, the WebSocket upgrade attempt hit the function, the function immediately returned, and the socket died.

Even if we got the upgrade through (which we couldn't — Vercel's edge doesn't support WS tunneling to functions), the server couldn't hold the connection for the next push.

### Fix
Implement the dual-transport pattern described in [08-realtime-tracking.md](./08-realtime-tracking.md):

1. Split `backend/server.js` (with Socket.IO + `.listen`) from `backend/app.js` (Express only, no listen).
2. `api/index.js` imports `buildApp(null)` — no Socket.IO.
3. `backend/server.js` imports `buildApp(io)` — with Socket.IO, for local dev.
4. `public/js/realtime.js` **always** polls `/api/buses/live` every 3.5s. On top of that, it **optionally** subscribes to Socket.IO events when available.

### What you learned
- "Serverless" is a constraint, not a feature. It changes what abstractions you can use.
- **App-factory pattern**: separate "what the app does" from "where it runs."
- Polling is boring but reliable. Never dismiss it.

---

## Challenge 3 — Source code was accessible at `/backend/server.js`

### Symptom
After deploy, out of curiosity, visited `https://bus-tracker-five-ochre.vercel.app/backend/server.js`. Got the entire file contents.

### First suspicion
Just need to add it to `.vercelignore`.

### Root cause
`.vercelignore` excludes files from the upload, but doesn't block the URL pattern. Also, our first attempt used `rewrites` in `vercel.json`:

```json
"rewrites": [
    { "source": "/backend/(.*)", "destination": "/api/blocked" }
]
```

This didn't work. Why? **`rewrites` run AFTER Vercel's filesystem check.** When a request for `/backend/server.js` comes in:

```
Vercel routing order:
  1. redirects         (before filesystem)
  2. filesystem check  ← if /backend/server.js exists, serve it
  3. rewrites          (only reached if filesystem check misses)
  4. 404
```

Since the file existed, step 2 served it. Our rewrite was never consulted.

### Fix
Use **`redirects`** instead, which run **before** the filesystem check:

```json
"redirects": [
    { "source": "/backend/(.*)",      "destination": "/api/blocked", "permanent": false },
    { "source": "/package.json",      "destination": "/api/blocked", "permanent": false },
    { "source": "/package-lock.json", "destination": "/api/blocked", "permanent": false },
    { "source": "/\\.env(.*)?",       "destination": "/api/blocked", "permanent": false }
]
```

Also kept `.vercelignore` to exclude `backend/` from the upload (belt + braces).

### What you learned
- Read platform routing rules carefully. `rewrites` and `redirects` sound similar but fire at different stages.
- Defense in depth: redirect the URL AND exclude the file from deployment.
- Always QA your deploy with `curl https://<site>/some-sensitive-path` to test.

---

## Challenge 4 — Service worker cached old assets across deploys

### Symptom
User on their laptop reported "mobile shows my profile changes but laptop still shows the old version."

### First suspicion
Vercel CDN cache not invalidating. Tried purging via dashboard.

### Root cause
The Vercel CDN was fine. The **service worker** on the user's laptop had cached the old `main.css`, `ui.js`, and page HTML. On every reload, the SW's `fetch` handler returned the cached version first, then updated cache in background (stale-while-revalidate). So only on the **second** reload would the user see fresh content — and usually they'd close the tab before that.

### Fix (two layers)

1. **Bump the cache version on every deploy.**
   ```javascript
   const CACHE = 'lnct-bus-v3';   // was 'v2'
   ```
   The `activate` handler deletes any cache whose name ≠ current, so `lnct-bus-v2` gets nuked entirely. Next navigation = cache miss = fresh network fetch.

2. **Auto-reload on controller change** in `pwa.js`:
   ```javascript
   navigator.serviceWorker.addEventListener('controllerchange', () => {
       if (reloaded) return;
       reloaded = true;
       window.location.reload();
   });
   setInterval(() => reg.update(), 5 * 60 * 1000);
   ```
   When the new SW activates (`self.clients.claim()` in the new SW fires `controllerchange` on existing pages), the page auto-reloads once. Users running the PWA never need to hard-refresh again.

### What you learned
- Service workers are **brilliantly helpful** (offline) and **nasty to debug** (caching).
- Always bump the cache version on deploy. Build it into your release process.
- Use Chrome DevTools → Application → Service Workers to unregister during development.
- The `controllerchange` auto-reload is a small amount of code that saves users from "just do a hard refresh" support tickets.

---

## Challenge 5 — Demo credentials shown to every visitor

### Symptom
The login page had a `<details>` block labelled "Demo credentials for testing" with admin/driver/student emails and passwords visible to anyone who opened `/login.html`.

### First suspicion
Obvious — just hide the UI block. But we wanted to be more thorough about *why* this happened and *what to really fix*.

### Root cause
The block was convenient during development but got shipped to production. Three separate issues compounded:

1. No separation between "dev-only UI" and "prod UI."
2. The demo admin password `Admin@1234` was well-known and unchanged.
3. Seed code used the same default every time, so any re-seed would reset any rotation.

### Fix
1. **Remove the `<details>` block** from `public/login.html`.
2. **Rotate the admin password** to something non-default, via a one-line SQL UPDATE with a fresh bcrypt hash.
3. **Update `seed.js` and `bootstrap-neon.sql`** to use the new password by default so `db:reset` doesn't revert.
4. **Update `.env.example`** and README to reflect the new default.
5. **Document in `learning-guide/05-authentication-and-security.md`** that force-password-reset on first admin login is a future improvement.

### What you learned
- Code that's convenient in dev is a security hole in prod.
- Defaults become real passwords. Rotate on day 1.
- Auditing isn't a one-time thing. Every page deserves a "would I be OK if this were indexed by Google?" review.

---

## Challenge 6 — The "Driver" role tab had a blank icon

### Symptom
Login page showed "Student" and "Admin" tabs with icons, but "Driver" tab had an empty square where the icon should be.

### First suspicion
Typo in the class name. Inspected — class was `fa-solid fa-steering-wheel`, which looked right.

### Root cause
`fa-steering-wheel` is a **Font Awesome Pro** icon. We're using the free (open-source) CSS from CDN:

```html
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.2/css/all.min.css">
```

Pro icons aren't in the free CSS. The rule matched, but no glyph → empty square.

### Fix
Replace every `fa-steering-wheel` reference with `fa-user-tie` (a free icon that visually reads as "staff / driver"):

```bash
# Found 5 files: public/login.html, public/signup.html, public/index.html,
# public/admin.html, public/js/ui.js
rg -l 'fa-steering-wheel' | xargs sed -i '' 's/fa-steering-wheel/fa-user-tie/g'
```

(We actually did it with our `StrReplace` tool, one file at a time.)

### What you learned
- Always check whether an icon is in the **free** tier of your icon library.
- Browser DevTools → Elements → inspect the empty span → check computed content. If `content: ""` despite the class, it's a missing glyph.
- Keep a reference of your icon library's free subset.

---

## Challenge 7 — Vercel environment variables not updating after save

### Symptom
Added `DATABASE_URL` in Vercel's env var panel. Saved. Refreshed the deployed site — still got "DATABASE_URL is not set" errors.

### First suspicion
Typo in the variable name or value.

### Root cause
**Vercel doesn't auto-redeploy on env var change.** The currently-deployed functions still have the *old* environment baked in. You must explicitly redeploy to pick up new env vars.

### Fix
Three ways:
1. Vercel dashboard → Deployments → latest deploy → ⋯ → **Redeploy**.
2. Push an empty commit to trigger a new deploy:
   ```bash
   git commit --allow-empty -m "Redeploy to pick up env vars"
   git push
   ```
3. Trigger via CLI: `vercel --prod`.

### What you learned
- Environment variables are **build-time** on most serverless platforms, not runtime.
- Always redeploy after env changes.
- Use `vercel env ls` to verify what's actually set from the CLI.

---

## Bonus — Things that almost-went-wrong

### Rate limiter fired on legitimate polling

Early in development, we set `rateLimit({ max: 10 })` globally. Every page polling `/api/buses/live` every 3.5s ate through the quota in 35 seconds. We got 429 errors on the admin dashboard.

**Fix:** scope the limiter only to `/auth/*`. Regular polling has no brute-force risk.

### `morgan` crashed on Vercel

`morgan('dev')` is fine locally, but Vercel's Node runtime doesn't give it a proper TTY. We got warnings but logs still appeared. Could've switched to `morgan('combined')` for production-style logs. Didn't bother for a college project.

### `bcrypt` vs `bcryptjs`

Tried `bcrypt` (native) first. Compilation failed on Vercel's build step. Switched to `bcryptjs` — pure JS, 5× slower but who cares, it's 50ms.

### JSONB vs TEXT for `routes.stops`

First draft stored stops as `TEXT` with JSON strings. Then we wanted to do `SELECT routes WHERE stops @> '[{"name": "Karond Square"}]'` — requires JSONB, not TEXT. Migrated. Lesson: if you might ever query into a JSON column, use JSONB from day one.

---

## Meta-lesson: debugging process

Each of these followed a pattern:

1. **Observe** — exactly what did I see? Write it down.
2. **Hypothesise** — what's the most likely cause?
3. **Verify** — can I reproduce? Is my hypothesis right?
4. **Fix** — narrowest change that resolves it.
5. **Document** — a note in `learning-guide/10-challenges-solved.md` so future you doesn't relearn.

The best interview stories follow this exact structure. "I saw X. I thought it was Y. Actually it was Z because of A. I fixed it by doing B. What I took away was C."

---

## What you should be able to explain after this file

1. Why native modules (`better-sqlite3`, native `bcrypt`) fail on Vercel.
2. Why `redirects` (not `rewrites`) is the right `vercel.json` tool for blocking source-code URLs.
3. How to bust a service-worker cache on every deploy.
4. Why default passwords + a public demo credential block is a security hole.
5. The difference between Font Awesome free and Pro icons.
6. Why env var changes on Vercel require a redeploy.

And more importantly: the **meta-lesson** — walk any bug through observe → hypothesise → verify → fix → document.

---

**Next:** [11-interview-prep.md](./11-interview-prep.md) — the 20 questions you'll be asked, with answers.
