# 05 — Authentication & Security

> How we keep this app safe enough for a college deployment.
> Seven layers of protection — know all of them.

---

## The 7 layers of defense

```
┌─────────────────────────────────────────────────────────────────┐
│ Layer 1 — HTTPS transport (Vercel-enforced)                     │  ← encrypts wire
├─────────────────────────────────────────────────────────────────┤
│ Layer 2 — Security headers (helmet + vercel.json)               │  ← browser policy
├─────────────────────────────────────────────────────────────────┤
│ Layer 3 — Path blocking (vercel.json redirects)                 │  ← hide secrets
├─────────────────────────────────────────────────────────────────┤
│ Layer 4 — Rate limiting (express-rate-limit on /auth/*)         │  ← anti-bot
├─────────────────────────────────────────────────────────────────┤
│ Layer 5 — Input validation (regex, explicit checks)             │  ← reject bad data
├─────────────────────────────────────────────────────────────────┤
│ Layer 6 — Auth: password hashing (bcrypt) + JWT (stateless)     │  ← who are you
├─────────────────────────────────────────────────────────────────┤
│ Layer 7 — Authorization: role middleware (requireRole)          │  ← what can you do
└─────────────────────────────────────────────────────────────────┘
```

An attacker has to break through **all seven** to compromise a record. Each layer is cheap; together they're hard.

---

## Layer 1 — HTTPS everywhere

Vercel automatically provisions TLS certificates (Let's Encrypt) and forces HTTPS. No config needed.

**Why this matters:** every request includes `Authorization: Bearer <JWT>`. Without TLS, a malicious Wi-Fi hotspot could steal the token and impersonate the user.

---

## Layer 2 — Security headers

### From `helmet` middleware (server-side)

```javascript
app.use(helmet());
```

Sets:

| Header | Purpose |
|---|---|
| `X-DNS-Prefetch-Control: off` | Stops leaking user activity via DNS lookups |
| `Strict-Transport-Security` | Forces HTTPS for 6 months after first visit |
| `X-Frame-Options: SAMEORIGIN` | Prevents our site being iframed by an attacker |
| `X-Content-Type-Options: nosniff` | Stops browsers from second-guessing MIME types |
| `X-XSS-Protection: 0` | Disables old browser XSS filter (was buggy) |
| `Referrer-Policy` | Stops leaking our URLs to third parties |

### From `vercel.json` (CDN-edge)

```json
"headers": [
  { "source": "/(.*)",
    "headers": [
      { "key": "X-Frame-Options", "value": "SAMEORIGIN" },
      { "key": "X-Content-Type-Options", "value": "nosniff" },
      { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
      { "key": "Permissions-Policy", "value": "geolocation=(self), camera=(), microphone=()" }
    ]
  }
]
```

**`Permissions-Policy: geolocation=(self)`** is important — it explicitly declares that our site uses GPS, which:
- Clearly documents the permission in code review.
- Prevents third-party scripts (if any leak in) from accessing GPS.

---

## Layer 3 — Path blocking

If you deployed an Express + Vercel app naïvely, Vercel would happily serve **every file in the repo** including:

- `backend/server.js` — reveals your entire route structure
- `package.json` — lists dependencies and versions (attackers can target known CVEs)
- `.env.example` — might accidentally contain a real secret if you fat-finger it
- `backend/database/schema.sql` — your full DB schema

Our defense is in `vercel.json`:

```json
"redirects": [
  { "source": "/backend/(.*)",      "destination": "/api/blocked", "permanent": false },
  { "source": "/package.json",      "destination": "/api/blocked", "permanent": false },
  { "source": "/package-lock.json", "destination": "/api/blocked", "permanent": false },
  { "source": "/\\.env(.*)?",       "destination": "/api/blocked", "permanent": false }
]
```

**Why `redirects`, not `rewrites`?**

Vercel's routing order:

```
redirects  →  filesystem check  →  rewrites  →  404
```

- **Rewrites** run *after* the filesystem check, so `GET /backend/server.js` would find the file and serve it first.
- **Redirects** run *before*, so the URL pattern wins.

Belt + braces: also add `.vercelignore` to exclude files from the deploy bundle entirely. (It's a best-effort belt; the redirect is the real belt.)

`/api/blocked` itself is a tiny function that returns a hard 404:

```javascript
// api/blocked.js
module.exports = (req, res) => {
    res.status(404).send('Not found');
};
```

---

## Layer 4 — Rate limiting

From `backend/routes/auth.js`:

```javascript
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,   // 15 min
    max: 40,                     // 40 requests per IP per window
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

router.post('/signup', authLimiter, async (req, res) => { … });
router.post('/login',  authLimiter, async (req, res) => { … });
```

**What this stops:**
- Brute-force password guessing (40 tries in 15 min → 160/hr → useless against a bcrypt hash that takes 50ms each to check).
- Credential-stuffing (attackers trying leaked password lists).

**What it doesn't stop:**
- Distributed attacks from many IPs. We'd need a WAF (Cloudflare, Vercel's own firewall) for that.

**Why only on `/auth/*`?**
- Other routes are fine at higher rates (users loading the map poll every 3.5s).
- Rate-limiting everywhere would cripple normal users.

---

## Layer 5 — Input validation

### LNCT ID format

```javascript
const DEFAULT_LNCT_PATTERN = '^(0\\d{3}[A-Z]{2}\\d{6}|LNCT-(STU|EMP|DRV)-\\d{3,6})$';
const lnctRegex = new RegExp(process.env.LNCT_ID_PATTERN || DEFAULT_LNCT_PATTERN);
```

This matches:
- `0126CS221123` — student enrollment format (college, branch, year, serial).
- `LNCT-EMP-0456` or `LNCT-DRV-103` — staff format.

Anything else is rejected with a specific error message. A signup with `admin` or `xss<script>` simply fails regex.

### Email format

```javascript
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
```

Loose regex — just enforces the "has @ and a dot". We don't verify deliverability (would require sending a real email).

### Password

```javascript
if (String(password).length < 6) return res.status(400).json({ error: '…' });
```

Minimum 6 chars. Real-world apps would enforce more, but this is an MVP.

### SQL injection — prevented by parameterised queries

Every query in the codebase uses `$1, $2, …` placeholders:

```javascript
await db.query(
    'SELECT * FROM users WHERE email = $1',
    [email.toLowerCase()]
);
```

**Never string-concatenate user input into SQL.** Our query layer forces you into the safe path.

---

## Layer 6 — Authentication

### Password hashing with bcrypt

Source: `backend/routes/auth.js`

```javascript
// On signup:
const hash = await bcrypt.hash(password, 10);
// Store `hash` in DB.

// On login:
const ok = await bcrypt.compare(password, user.password_hash);
```

**What bcrypt does differently from a normal hash (SHA-256, etc.):**

1. **Salt** — each hash has a unique random salt baked in. Two users with the same password get different hashes. An attacker can't use rainbow tables.
2. **Slow by design** — the "10" is the cost factor: 2^10 = 1024 rounds of a derivation function. Takes ~50ms per hash. Multiply that by billions of brute-force attempts — infeasible.
3. **Self-describing** — the hash string contains the algorithm, cost, salt, and hash all in one. `bcrypt.compare` reads all of that and re-derives, then compares.

**Example hash:**
```
$2a$10$9mF7LF5IIOo2DQ6FkN6hKO6xUik.vW1DpI8lrgkyKlnlbqbrGEfDa
 └┬┘ └┬┘ └──────────────┬────────────────┘└────────┬─────┘
  │   │                 │                          │
  │   │                 salt (22 chars base64)     hash
  │   cost factor (2^10 rounds)
  algorithm (2a = bcrypt)
```

### JWT (JSON Web Tokens)

Source: `backend/middleware/auth.js`

```javascript
function signToken(user) {
    return jwt.sign(
        { sub: user.id, role: user.role, name: user.name, email: user.email },
        JWT_SECRET,
        { expiresIn: '7d' }
    );
}
```

### JWT flow in full

```
┌──────────────────────────────────────────────────────────────────┐
│  1.  POST /api/auth/login  { email, password }                   │
│                                                                  │
│  2.  Server:  bcrypt.compare(password, user.password_hash)       │
│                 → OK                                             │
│  3.  Server:  signToken(user)                                    │
│                 → JWT string (header.payload.signature)          │
│  4.  Response: { token, user }                                   │
│                                                                  │
│  ─── browser stores token in localStorage ──                     │
│                                                                  │
│  5.  Every subsequent request:                                   │
│         GET /api/buses/live                                      │
│         Authorization: Bearer <token>                            │
│                                                                  │
│  6.  Server (attachUser middleware):                             │
│         jwt.verify(token, JWT_SECRET)  ← signature check         │
│         db.query(SELECT … FROM users WHERE id = claims.sub)      │
│         req.user = freshly loaded user                           │
│                                                                  │
│  7.  Route handler uses req.user freely.                         │
└──────────────────────────────────────────────────────────────────┘
```

### Anatomy of a JWT

A JWT is three base64url-encoded JSON blobs separated by dots:

```
eyJhbGciOiJIUzI1NiIs… . eyJzdWIiOjEsInJvbGUi… . 9m7GvQsL5PPuV3K8pJB2aSRG9lB…
└────── header ──────┘ └──────── payload ──────┘ └──────── signature ─────────┘

header:    { "alg":"HS256", "typ":"JWT" }
payload:   { "sub":1, "role":"admin", "name":"LNCT Transport Admin",
             "email":"admin@lnct.ac.in", "iat":1714651200, "exp":1715256000 }
signature: HMAC-SHA256(base64url(header) + "." + base64url(payload), JWT_SECRET)
```

**What matters:**
- `sub` (subject) = user ID.
- `role` in payload so we can cheaply check without DB hits.
- `iat` (issued at) + `exp` (expires at) are standard.
- The **signature** is the only part an attacker can't forge without knowing `JWT_SECRET`. Any tampering to header or payload breaks verification.

### Token lifetime

7 days (`JWT_EXPIRES_IN: '7d'`). Shorter = more logins. Longer = bigger damage if stolen. Seven days is a compromise.

### Revocation

**JWTs can't be revoked** without a server-side blocklist. Our only revocation today is "the token expires in 7 days." For real production:

- Keep a `revoked_tokens` table; middleware checks it.
- Or switch to short (15-min) access tokens + long-lived refresh tokens.

### Why JWT and not session cookies?

| Dimension | Session | JWT |
|---|---|---|
| Server state | Yes (session store) | No |
| Horizontally scales | Needs a shared store (Redis) | Just works |
| Revocation | Easy (delete session) | Hard |
| Size | Small cookie | ~300 bytes |
| Serverless fit | Awkward | Native |

Because we're on Vercel serverless, JWT is the obvious choice.

### Why localStorage, not httpOnly cookies?

localStorage: JavaScript can read the token — easier to include in fetch headers.
httpOnly cookie: JS can't read it — slightly safer against XSS.

**We chose localStorage** because:
- The app has no third-party script inclusions (Leaflet comes from a CDN we control via CSP).
- httpOnly cookies fight with Vercel's edge cache and CSRF protection.

If we scaled up, we'd move to httpOnly cookies + CSRF tokens.

---

## Layer 7 — Authorization (RBAC)

Authentication = "are you who you say you are."
Authorization = "can you do this specific thing."

### Role system

Three roles, stored in `users.role`, enforced with a DB check constraint:

```sql
role TEXT NOT NULL CHECK(role IN ('student','driver','admin'))
```

### Server-side middleware (the actual enforcement)

```javascript
function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    next();
}

function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: 'Authentication required' });
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
        }
        next();
    };
}
```

Usage:

```javascript
router.post('/admin/users', requireAuth, requireRole('admin'), async (req, res) => { … });
router.post('/trips/start', requireAuth, requireRole('driver','admin'), async (req, res) => { … });
router.get('/profile',      requireAuth, async (req, res) => { … });
```

### Client-side guard (UX only)

```javascript
// public/js/auth-guard.js — used as:
// <script src="/js/auth-guard.js" data-roles="admin"></script>

const user = window.API.session.getUser();
if (!user || !allowed.includes(user.role)) {
    location.href = '/login.html?from=' + encodeURIComponent(location.pathname);
}
```

This is **not** security. It's a "don't render the admin page for a student" convenience. Every protected route on the server still enforces via `requireRole`.

**Golden rule of auth:** assume the client is hostile.

---

## Additional hardening (already done)

### Stripping password hashes from response

```javascript
function rowToUser(u) {
    if (!u) return null;
    const { password_hash, ...safe } = u;
    return safe;
}
```

Every user object returned to the client has `password_hash` explicitly deleted. Defense against accidental API leaks.

### Consistent error messages on login

```javascript
if (!user) return res.status(401).json({ error: 'No active account found with those credentials.' });
if (!ok)   return res.status(401).json({ error: 'Incorrect password.' });
```

We tell attackers whether the user exists. **Better:** use the same error for both ("Invalid credentials"). Honest trade-off: we chose UX over hardening here. A real-world app would unify.

### Role check at login

```javascript
if (role && user.role !== role) {
    return res.status(403).json({ error: `This account is registered as ${user.role}, not ${role}…` });
}
```

Stops a student from logging in via the Admin tab — both a UX nicety and a tiny extra check.

---

## What we haven't done (honest gaps)

| Gap | Fix |
|---|---|
| No email verification | Add a token-based flow on signup |
| No forgot-password | Add email-based reset tokens |
| No force-password-change on first admin login | Add `must_change_password` flag |
| No 2FA | TOTP with a library like `speakeasy` |
| No CSRF tokens | Move to httpOnly cookies first, then add tokens |
| No content-security-policy header | Add a strict CSP once 3rd-party script origins are locked down |
| No audit log | Add `audit_log` table, middleware |
| No IP-based login lockout | Track failures per user, temp-lock after N |

A senior engineer would know most of these. Naming them in an interview shows maturity.

---

## What you should be able to explain after this file

1. The seven layers of defense, in order.
2. Why bcrypt is slow *on purpose*.
3. How a JWT proves identity without a server-side session.
4. The difference between authentication and authorization.
5. Why `redirects` vs `rewrites` matters for preventing source-code exposure.
6. Why rate-limiting only `/auth/*` makes sense.

---

**Next:** [06-backend-deep-dive.md](./06-backend-deep-dive.md) — Express app-factory, middleware chain, transactions.
