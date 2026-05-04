# 09 — Deployment: Vercel + Neon

> How the app gets from your laptop to `https://bus-tracker-five-ochre.vercel.app`.
> Files covered: `vercel.json`, `.vercelignore`, `api/index.js`, `api/blocked.js`, `.env.example`.

---

## The deploy model

```
┌──────────────────────────────────────────────────────────────┐
│                 GitHub repo                                  │
│                 (git push)                                   │
└───────────────────────────┬──────────────────────────────────┘
                            │  webhook
                            ▼
┌──────────────────────────────────────────────────────────────┐
│                       Vercel                                 │
│                                                              │
│  1. Clone repo                                               │
│  2. Read vercel.json                                         │
│  3. Build step: "echo 'No build step'" (nothing to build)    │
│  4. Bundle each api/*.js as a serverless function            │
│     with includeFiles: "backend/**"                          │
│  5. Upload public/* to the CDN                               │
│  6. Invalidate edge cache                                    │
│  7. Deploy live at https://<project>.vercel.app              │
└───────────────────────────┬──────────────────────────────────┘
                            │
            ┌───────────────┼───────────────┐
            ▼               ▼               ▼
        ┌───────┐       ┌──────────┐    ┌────────┐
        │ CDN   │       │ Serverless│    │ Neon   │
        │ edges │       │ functions │    │ Postgres│
        │ world-│       │ (us-east) │    │ (ap-   │
        │ wide  │       │           │    │ sg-1)  │
        └───────┘       └──────────┘    └────────┘
           │                │                │
           │                └────┬───────────┘
           │                     │ DATABASE_URL env var
           ▼                     ▼
    public/*.html         api/index.js → buildApp() → Express
    static, cached        → query Postgres via @neondatabase/serverless
```

Push to main = deploy in ~30 seconds.

---

## `vercel.json` — annotated

```json
{
    "$schema": "https://openapi.vercel.sh/vercel.json",
    "version": 2,
    "buildCommand": "echo 'No build step — static frontend in /public'",
    "outputDirectory": "public",
```

- **`outputDirectory: "public"`** — tells Vercel to serve `public/*` as static assets. No bundler output needed.
- **`buildCommand`** — we literally don't build anything.

```json
    "functions": {
        "api/index.js": {
            "memory": 512,
            "maxDuration": 30,
            "includeFiles": "backend/**"
        }
    },
```

- **`memory: 512`** — 512 MB allocated per function invocation. Enough for Express + bcrypt.
- **`maxDuration: 30`** — max 30 seconds per request. Our longest request is a login (~100ms), so this is generous.
- **`includeFiles: "backend/**"`** — **critical**. By default Vercel only bundles `api/*.js` and their `require()`-reachable deps. We need `backend/**` (routes, middleware, DB) bundled with the function so it can `require('../backend/app')`.

```json
    "rewrites": [
        { "source": "/api/(.*)",   "destination": "/api/index" },
        { "source": "/api",        "destination": "/api/index" }
    ],
```

- Any URL that starts with `/api/...` is routed to `api/index.js`. That single function handles every route Express has.

```json
    "redirects": [
        { "source": "/backend/(.*)",            "destination": "/api/blocked", "permanent": false },
        { "source": "/package.json",            "destination": "/api/blocked", "permanent": false },
        { "source": "/package-lock.json",       "destination": "/api/blocked", "permanent": false },
        { "source": "/\\.env(.*)?",             "destination": "/api/blocked", "permanent": false }
    ],
```

- **`redirects` run BEFORE the filesystem check**, unlike `rewrites`.
- This is our defense against accidentally serving `backend/server.js` or `package.json` as public files. See file 05.

```json
    "headers": [ … security + caching headers … ]
}
```

- Covered in detail in file 05.

---

## `api/index.js` — the thin wrapper

```javascript
const { buildApp } = require('../backend/app');
const app = buildApp(null);
module.exports = app;
```

That's it. Three lines.

### Why `module.exports = app`?

Vercel's Node runtime expects `module.exports` to be either:

- A function with signature `(req, res)` — Vercel will call it for each request.
- An Express app (which *is* a function with that signature via Express' internal handling).

So exporting the Express app directly works.

### What happens on each request

1. Vercel receives HTTP request for `/api/buses/live`.
2. Vercel spins up a Node container (or reuses a warm one).
3. `api/index.js` is loaded → calls `buildApp(null)` → returns Express app.
4. Express app is invoked as `(req, res) => …`.
5. Middleware chain runs → route handler → response.
6. Container is put back in the pool or shut down after ~15 min of idle.

### Cold start vs warm start

- **Cold start** (first request after deploy or 15 min idle): ~800–1500ms including Node boot + `require` tree.
- **Warm start** (subsequent requests): ~40–100ms function overhead.

On Vercel, you can mitigate cold starts with:
- Smaller bundle (our `backend/**` is small — we're fine).
- Pro plan (keeps more containers warm).
- "Cron jobs" that ping the function every few minutes (hack).

---

## `api/blocked.js` — the security 404

```javascript
module.exports = (req, res) => {
    res.status(404).send('Not found');
};
```

Used as the redirect target in `vercel.json` for any path we want to hide. Returns a generic 404 so an attacker can't distinguish "file doesn't exist" from "file exists but is blocked."

---

## `.vercelignore`

```
.git
node_modules
scripts/
.env*
cursor_health_tracking_application_enha.md
learning-guide/
```

Tells Vercel which paths NOT to upload during deploy. Belt + braces:
- `vercel.json redirects` blocks requests to sensitive URLs.
- `.vercelignore` prevents those files from even being on Vercel's servers.

---

## Environment variables on Vercel

### Via the Vercel dashboard

1. Project → **Settings** → **Environment Variables**.
2. Add each key-value.
3. **Tick Production + Preview + Development** so it applies everywhere.
4. Save.
5. **Trigger a redeploy** — env var changes don't take effect until you redeploy (Deployments tab → ⋯ → Redeploy, OR push a tiny change).

### Required vars

| Key | Purpose |
|---|---|
| `DATABASE_URL` | Neon pooler connection string — **use the pooled one, not the direct one** |
| `JWT_SECRET` | Long random string (`openssl rand -hex 48`) |

### Optional

| Key | Purpose |
|---|---|
| `ADMIN_EMAIL` | Default admin email for `db:seed` |
| `ADMIN_PASSWORD` | Default admin password for `db:seed` |
| `INSTITUTION_NAME` / `_SHORT` / `_CITY` | Branding text |
| `LNCT_ID_PATTERN` | Override the regex if another college uses this code |
| `JWT_EXPIRES_IN` | Default `'7d'` |

### DO NOT put on Vercel

- Your Neon DB password alone (should only ever appear inside `DATABASE_URL`).
- Anything labelled "development" (debug tokens, test API keys).

---

## Neon Postgres — the database layer

### What's Neon?

A managed Postgres service that:

- Runs in multiple cloud regions.
- Separates compute from storage — scale independently.
- Supports **branching** — `git branch`-like for databases (useful for preview deploys).
- Scales to zero when idle (saves money).
- Provides a **connection pooler** at a special `...-pooler.neon.tech` URL.

### Why we need the pooler for Vercel

Traditional Postgres has a connection limit (~100). Each Vercel function invocation could open a new connection, exhausting the pool instantly.

The Neon **pooler** is a PgBouncer-style middleman:
- Clients talk to the pooler.
- The pooler keeps a small pool of real connections to Postgres.
- Serves 10,000s of short-lived clients with a handful of real connections.

**Always use the pooled URL on serverless.** The direct URL is for long-running apps (like your local `npm start`).

### Connection string format

```
postgresql://USER:PASSWORD@HOST-pooler.neon.tech/DBNAME?sslmode=require
```

- `HOST-pooler` — the key prefix.
- `?sslmode=require` — Neon enforces TLS.

### Neon branches

Each deployment preview on Vercel can optionally use a Neon branch of the database. Vercel's Neon integration sets this up for you:

- `main` branch → production DB.
- `preview` branch → Vercel preview env DB.
- `dev` branch → Development.

Branches share storage (copy-on-write) so they're near-free in space.

---

## First-time deploy checklist

1. **Create the Neon project.**
   - Go to neon.tech → create a new project.
   - Note down the pooled connection string.

2. **Run the bootstrap SQL in Neon's SQL editor.**
   - Paste `backend/database/bootstrap-neon.sql` into the SQL Editor.
   - Click Run. All tables created + demo data seeded.

3. **Create the Vercel project.**
   - Import the GitHub repo.
   - Vercel auto-detects Node and the `api/` folder.

4. **Add environment variables on Vercel.**
   - `DATABASE_URL` (pooled), `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`.

5. **Deploy.**
   - First deploy takes ~30s.
   - Visit `https://<project>.vercel.app/login.html`.
   - Log in as admin (`admin@lnct.ac.in` / whatever password you seeded).

6. **Verify.**
   - Check every core page (dashboard, driver, admin, profile, map).
   - Open the browser console — should be clean.
   - Try `/backend/server.js` — should redirect to 404 (security check).

7. **Rotate the admin password.**
   - Use the profile page OR run an UPDATE on Neon SQL editor with a fresh bcrypt hash.
   - Don't rely on the demo password.

---

## CI/CD in practice

### Branch model

- `main` = production.
- Any feature branch → Vercel automatically builds a **preview deployment** at `<project>-git-<branch>.vercel.app`.
- Merge PR → production redeploys.

### PR previews

Free with Vercel. Every PR you open gets its own URL. Easy to share with teachers/interviewers to demo a feature before merging.

### Rollback

- Vercel dashboard → Deployments → click any past deploy → **Promote to Production**.
- Instant. No rebuild.

---

## Monitoring and observability

### Vercel's built-in logs

- Dashboard → Deployments → [deploy] → Functions tab.
- Tails stdout/stderr of every function invocation in real time.
- Shows errors with stack traces.

### Neon's query stats

- Neon dashboard → Monitoring tab.
- Shows slow queries, connections, IOPS.

### What we don't have (yet)

- APM (Application Performance Monitoring) — tools like New Relic, Sentry, Datadog.
- Alerting — "email me if any function 500s more than 5 times in 5 minutes."
- Uptime monitoring — tools like UptimeRobot, Pingdom.

For a college project, Vercel's dashboard is enough.

---

## Cost breakdown (hobby plan, small user base)

| Resource | Free tier | Our usage | Cost |
|---|---|---|---|
| Vercel bandwidth | 100 GB / mo | ~2 GB | $0 |
| Vercel function invocations | 100k / day | ~5k | $0 |
| Vercel function GB-seconds | 100k / mo | ~2k | $0 |
| Neon storage | 3 GB | ~50 MB | $0 |
| Neon compute | 191.9 hrs / mo | ~20 hrs | $0 |
| **Total** | — | — | **$0** |

This stays free until roughly 1000 active daily users.

### What to change if you scale

- **Vercel Pro** ($20/mo per member) — higher limits, team features.
- **Neon Scale** ($19/mo) — 10 GB storage, more compute.

---

## Disaster recovery

### If Vercel is down

- Static site is served from global CDN — usually stays up.
- `/api/*` returns 500 — users can read but not write.
- Postgres is unaffected.

### If Neon is down

- Every `/api/*` fails.
- Site still renders but shows error toasts on any data fetch.

### If you lose your admin password

- `psql` into Neon directly.
- `UPDATE users SET password_hash = '<new bcrypt hash>' WHERE email = 'admin@lnct.ac.in';`
- Or run `npm run db:seed` locally with the env var pointing at Neon — will upsert the admin.

### If you accidentally `DELETE FROM users`

- Neon has **point-in-time recovery** on paid plans.
- On free tier: whatever was in your most recent backup. Create a Neon branch from a snapshot and restore.

### Backups

- Neon auto-snapshots daily.
- You should also run `pg_dump` to S3 weekly if this is real. For a college project, Neon's built-in history is enough.

---

## Things we explicitly DIDN'T do (and why)

| Thing | Why skipped |
|---|---|
| Dockerising the backend | Vercel handles runtime for us; Docker would duplicate work |
| Setting up CI tests | No test suite yet — would be worth adding before adding more features |
| Infra-as-code (Terraform) | Overkill for one project |
| Kubernetes | Off-scale by 10,000× |
| Custom domain | `vercel.app` is free and works |

---

## What you should be able to explain after this file

1. The difference between `rewrites` and `redirects` in `vercel.json`.
2. Why `includeFiles: "backend/**"` is necessary.
3. Why we must use Neon's **pooled** URL on Vercel.
4. What a Vercel "cold start" is and how to reduce it.
5. How env var changes require a redeploy.
6. What a preview deployment is and how it uses a DB branch.

---

**Next:** [10-challenges-solved.md](./10-challenges-solved.md) — seven real bugs and their fixes.
