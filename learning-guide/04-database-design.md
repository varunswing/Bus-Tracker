# 04 — Database Design

> Schema, relationships, indexes, JSONB usage, migrations.
> The single file that maps directly to `backend/database/schema.sql`.

---

## ER diagram (simplified)

```
┌─────────────┐       ┌─────────────┐       ┌──────────────┐
│   users     │       │   routes    │       │    buses     │
│─────────────│       │─────────────│       │──────────────│
│ id (PK)     │───┐   │ id (PK)     │───┐   │ id (PK)      │
│ lnct_id     │   │   │ code UQ     │   │   │ number UQ    │
│ email UQ    │   │   │ name UQ     │   │   │ reg_no UQ    │
│ password_h. │   │   │ stops JSONB │   │   │ driver_id FK ├──┐
│ role        │   │   │ start/end…  │   │   │ route_id FK  ├──┤
│ phone       │   │   │ color       │   │   │ status       │  │
│ address     │   │   └─────────────┘   │   │ color        │  │
│ department  │   │                     │   └──────┬───────┘  │
│ year        │   │                     │          │          │
└──────┬──────┘   │                     │          │          │
       │          │                     │          │          │
       │          │    ┌────────────────┘          │          │
       │          │    │                           │          │
       │          │    │    ┌──────────────────┐   │          │
       │          │    │    │ bus_locations    │   │          │
       │          │    │    │──────────────────│   │          │
       │          │    │    │ id (PK)          │   │          │
       │          └────┼────┤ bus_id FK       │◄──┘          │
       │               │    │ driver_id FK    │──┐           │
       │               │    │ lat, lng        │  │           │
       │               │    │ speed_kmh       │  │           │
       │               │    │ recorded_at idx │  │           │
       │               │    └─────────────────┘  │           │
       │               │                         │           │
       │               │    ┌──────────────────┐ │           │
       │               │    │ trips            │ │           │
       │               │    │──────────────────│ │           │
       │               │    │ id (PK)          │ │           │
       │               └────┤ bus_id FK        │◄┘           │
       │                    │ route_id FK      │             │
       │                    │ driver_id FK     │             │
       │                    │ status           │             │
       │                    │ direction        │             │
       │                    │ started_at       │             │
       │                    │ ended_at         │             │
       │                    └──────────────────┘             │
       │                                                     │
       │                    ┌──────────────────┐             │
       │                    │ bus_subscriptions│             │
       │                    │──────────────────│             │
       └────────────────────┤ user_id FK       │             │
                            │ bus_id FK       ───────────────┤
                            │ route_id FK      │             │
                            └──────────────────┘             │
                                                             │
                            ┌──────────────────┐             │
                            │    notices       │             │
                            │──────────────────│             │
                            │ id (PK)          │             │
                            │ author_id FK user│             │
                            │ bus_id FK        │◄────────────┘
                            │ route_id FK      │
                            │ title, body      │
                            │ severity         │
                            │ audience         │
                            └──────────────────┘
```

---

## Every table, explained

### `users`

The identity of every person in the system — student, driver, or admin.

| Column | Type | Why |
|---|---|---|
| `id` | `SERIAL PRIMARY KEY` | Internal identifier, auto-increment |
| `lnct_id` | `TEXT UNIQUE` | Enrollment number for students, staff code for drivers. Matched against a regex (see file 05) |
| `name` | `TEXT NOT NULL` | Display name |
| `email` | `TEXT UNIQUE NOT NULL` | Login identifier; lowercased before insert |
| `phone` | `TEXT` | Optional contact |
| `address` | `TEXT` | Added in a later migration |
| `password_hash` | `TEXT NOT NULL` | Bcrypt hash — **never the plain password** |
| `role` | `TEXT CHECK IN ('student','driver','admin')` | RBAC — enforced at DB level, not just app |
| `department` | `TEXT` | Student-specific |
| `year` | `INTEGER` | Student-specific |
| `profile_photo` | `TEXT` | URL (future use) |
| `is_active` | `BOOLEAN DEFAULT TRUE` | Soft-delete flag |
| `email_verified` | `BOOLEAN DEFAULT FALSE` | For future email verification |
| `created_at` | `TIMESTAMPTZ DEFAULT NOW()` | Audit |
| `updated_at` | `TIMESTAMPTZ DEFAULT NOW()` | Audit — touched on every update |

**Indexes:**
- `UNIQUE(email)` — implicit via constraint
- `UNIQUE(lnct_id)` — implicit via constraint
- `INDEX idx_users_role` — for "all drivers" queries
- `INDEX idx_users_lnct` — for signup lookup

**Why `CHECK(role IN …)` at DB level?** Defense in depth. Even if buggy app code tries to insert `role='god'`, Postgres rejects it.

---

### `routes`

A named campus route with ordered stops.

| Column | Type | Why |
|---|---|---|
| `id` | `SERIAL PRIMARY KEY` | |
| `code` | `TEXT UNIQUE` | Short code like `R1`, for URLs and UI |
| `name` | `TEXT UNIQUE NOT NULL` | Full name |
| `description` | `TEXT` | |
| `start_point`, `end_point` | `TEXT NOT NULL` | Human-readable |
| `start_lat/lng, end_lat/lng` | `DOUBLE PRECISION` | For map preview |
| `stops` | `JSONB DEFAULT '[]'` | **ordered list of stops** — see below |
| `distance_km` | `DOUBLE PRECISION` | |
| `duration_min` | `INTEGER` | |
| `color` | `TEXT DEFAULT '#2563eb'` | UI accent per route |
| `is_active` | `BOOLEAN` | Soft-delete |
| `created_at/updated_at` | `TIMESTAMPTZ` | Audit |

**Why JSONB for stops?**

A stop is `{ order, name, lat, lng, eta_min }`. A route has 5–10 stops. Three options:

1. **Separate `stops` table with `route_id FK`** — normal-form SQL.
2. **JSONB column** — stores the entire array as a JSON document.
3. **JSON column** — same as JSONB but without indexing or validation.

We chose **JSONB** because:
- Stops are **always fetched together with their route** — we never query "give me all stops named 'Karond Square' across all routes."
- Order matters and is trivially represented in a JSON array.
- Fewer joins.
- Postgres' JSONB supports indexing if we ever need it (e.g. find any route passing through `Karond Square`).

**Trade-off:** Schema-less means app code has to be disciplined about the shape. Mitigated by seeding real data and documenting the shape in code comments.

---

### `buses`

A physical vehicle.

| Column | Type | Why |
|---|---|---|
| `id` | `SERIAL PK` | |
| `number` | `TEXT UNIQUE` | `LNCT-01` — user-facing |
| `registration_no` | `TEXT UNIQUE` | Government plate `MP-04-AB-1234` |
| `model` | `TEXT` | `Tata LP 1512` |
| `capacity` | `INTEGER DEFAULT 40` | |
| `driver_id` | `INTEGER REFERENCES users(id) ON DELETE SET NULL` | |
| `route_id` | `INTEGER REFERENCES routes(id) ON DELETE SET NULL` | |
| `status` | `TEXT CHECK IN ('idle','on_trip','paused','maintenance','offline')` | State machine |
| `trip_direction` | `TEXT CHECK IN ('to_college','to_stop')` | |
| `color` | `TEXT DEFAULT '#22c55e'` | UI accent |
| `notes` | `TEXT` | |
| `is_active` | `BOOLEAN` | |
| `created_at/updated_at` | `TIMESTAMPTZ` | |

**Why `ON DELETE SET NULL`, not CASCADE?**

If a driver is deleted, we **don't** want their bus to be deleted too — the bus is still a real vehicle. Same for routes. `SET NULL` unlinks without destroying data.

**Indexes:**
- `idx_buses_driver` — for "which bus does this driver own"
- `idx_buses_route` — for "all buses on this route"
- `idx_buses_status` — for map-filter queries (only `on_trip` buses)

---

### `bus_locations`

Append-only GPS history. Every ping from a driver = one row.

| Column | Type |
|---|---|
| `id` | `BIGSERIAL PK` — note `BIGSERIAL` because this table grows fastest |
| `bus_id` | `FK → buses(id) ON DELETE CASCADE` |
| `driver_id` | `FK → users(id) ON DELETE SET NULL` |
| `lat`, `lng` | `DOUBLE PRECISION NOT NULL` |
| `speed_kmh`, `heading`, `accuracy_m` | `DOUBLE PRECISION` |
| `recorded_at` | `TIMESTAMPTZ DEFAULT NOW()` |

**Critical index:**
```sql
CREATE INDEX idx_bus_locations_bus_time
    ON bus_locations(bus_id, recorded_at DESC);
```

This index turns "give me the **latest** location of every bus" from a full table scan (millions of rows) to a near-instant lookup. Every `/api/buses/live` call uses this.

**Why append-only?**
- GPS history is a stream; we never update a past ping.
- Keeping history lets us later compute trip distance, speed graphs, heatmaps, etc.
- Simpler to reason about and cache.

**Future:** TTL or partitioning by date to prevent unlimited growth. Not a problem at our scale yet.

---

### `trips`

A driver's shift. One row per "Start Trip" → "End Trip" event.

| Column | Type |
|---|---|
| `id` | `SERIAL PK` |
| `bus_id` | `FK → buses ON DELETE CASCADE` |
| `route_id`, `driver_id` | `FK → … ON DELETE SET NULL` |
| `direction` | `TEXT CHECK IN ('to_college','to_stop')` |
| `started_at`, `ended_at` | `TIMESTAMPTZ` |
| `start_lat/lng, end_lat/lng` | `DOUBLE PRECISION` |
| `distance_km` | `DOUBLE PRECISION` |
| `status` | `TEXT CHECK IN ('active','completed','cancelled')` |
| `notes` | `TEXT` |

A trip is the business-level equivalent of a driver's shift. `bus_locations` is the raw GPS data *within* a trip.

---

### `bus_subscriptions`

Students "follow" a bus or a route. This powers the "Your Bus" hero on the dashboard.

| Column | Type |
|---|---|
| `id` | `SERIAL PK` |
| `user_id` | `FK → users ON DELETE CASCADE` |
| `bus_id` | `FK → buses ON DELETE CASCADE` (nullable) |
| `route_id` | `FK → routes ON DELETE CASCADE` (nullable) |
| `created_at` | `TIMESTAMPTZ` |

**Clever constraint — the trick in this schema:**

```sql
CREATE UNIQUE INDEX ux_bus_subscriptions_uniq
    ON bus_subscriptions (user_id, COALESCE(bus_id, -1), COALESCE(route_id, -1));
```

The `COALESCE(bus_id, -1)` trick replaces NULL with a sentinel value during index comparison. This means `(user_id=5, bus_id=NULL, route_id=2)` and `(user_id=5, bus_id=3, route_id=2)` are two distinct rows — but `(user_id=5, bus_id=NULL, route_id=2)` can only exist once.

**Why?** Postgres treats `NULL != NULL` by default in unique indexes, so naive `UNIQUE(user_id, bus_id, route_id)` would allow duplicates when any column is NULL.

---

### `notices`

Admin announcements.

| Column | Type |
|---|---|
| `id` | `SERIAL PK` |
| `title`, `body` | `TEXT NOT NULL` |
| `audience` | `TEXT CHECK IN ('all','students','drivers')` |
| `severity` | `TEXT CHECK IN ('info','warning','urgent')` |
| `author_id` | `FK → users ON DELETE SET NULL` |
| `bus_id`, `route_id` | optional FKs for targeted notices |
| `created_at`, `expires_at` | `TIMESTAMPTZ` |

---

## Migrations — the idempotent `DO $$` pattern

Our schema is "apply-from-scratch OR upgrade an existing DB" in the same file. The trick is at the bottom of `schema.sql`:

```sql
DO $$
BEGIN
    BEGIN ALTER TABLE users  ADD COLUMN IF NOT EXISTS profile_photo TEXT;
        EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE users  ADD COLUMN IF NOT EXISTS address TEXT;
        EXCEPTION WHEN others THEN NULL; END;
    …
END $$;
```

### What's going on

- `ADD COLUMN IF NOT EXISTS` is itself idempotent — it's a no-op if the column already exists.
- The wrapping `BEGIN … EXCEPTION WHEN others THEN NULL; END;` swallows *any* error (e.g. if a column exists with a slightly different type). Belt + braces.
- `DO $$ … $$` is Postgres' anonymous procedural block — lets us run multi-statement PL/pgSQL without creating a function.

### Why not a real migration tool (Flyway, Knex)?

- Would add a dependency and a state table (`schema_migrations`).
- At this scale, one idempotent SQL file is easier to reason about.
- **Would add** if we had 20+ migrations or multiple devs applying them.

---

## The bootstrap pattern — `bootstrap-neon.sql`

A separate SQL file that combines **schema** + **seed data** (admin, drivers, students, routes, buses, welcome notice) into **one paste-into-Neon-web-UI block**.

It exists because:
1. Users deploying from Vercel don't have a local Node shell to run `npm run db:seed`.
2. Neon's web SQL editor is the lowest-friction way to initialise a new project.
3. It's **idempotent** — uses `ON CONFLICT (email) DO UPDATE` so re-runs don't error.

Pre-computed **bcrypt hashes** are embedded directly in the SQL so no Node is needed to seed passwords.

Trade-off: if you ever change default passwords, you have to recompute the hash. Documented in the file header comments.

---

## Query patterns we actually use

### 1. "Give me every bus with its latest location + driver + route" (the hot path)

Used by `/api/buses/live` on every map poll.

```sql
SELECT
    b.id, b.number, b.registration_no, b.status, b.color,
    r.name  AS route_name,
    r.code  AS route_code,
    u.name  AS driver_name,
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
WHERE b.is_active = TRUE;
```

**`LEFT JOIN LATERAL`** is a correlated subquery — it runs the inner query once per outer row. Combined with `idx_bus_locations_bus_time`, it's the fastest way to pick up "latest row per group" in Postgres.

### 2. "Start a trip" (transactional)

```javascript
await db.withTx(async (client) => {
    const trip = await client.query(
        `INSERT INTO trips (bus_id, route_id, driver_id, status) VALUES ($1,$2,$3,'active') RETURNING *`,
        [bus_id, route_id, driver_id]
    );
    await client.query(
        `UPDATE buses SET status = 'on_trip', updated_at = NOW() WHERE id = $1`,
        [bus_id]
    );
    return trip.rows[0];
});
```

Wrapped in a transaction so that if either statement fails, neither takes effect — the bus can't be "on_trip" without a trip row, and vice versa.

---

## Data volumes (back-of-envelope)

For LNCT Bhopal:

| Table | Rows / year |
|---|---|
| users | ~10,000 (students + some drivers + admins) |
| routes | ~20 |
| buses | ~30 |
| trips | ~30 buses × 2 trips/day × 250 days = **15,000** |
| bus_locations | ~30 buses × 2 trips/day × 1 hr × 1 ping / 3s = **~1.8M per year** |
| notices | ~100 |

`bus_locations` is the only one that needs attention. At 1.8M/year it's fine; at 10× we'd partition by month or add a TTL.

---

## What you should be able to explain after this file

1. Why `stops` is JSONB, not a separate table.
2. Why `ON DELETE SET NULL` vs `CASCADE` matters.
3. How `idx_bus_locations_bus_time` makes `/buses/live` fast.
4. The COALESCE-sentinel trick for unique indexes with nulls.
5. Why the migration block uses `DO $$ … EXCEPTION` wrapping.
6. The difference between `trips` (business events) and `bus_locations` (raw GPS).

---

**Next:** [05-authentication-and-security.md](./05-authentication-and-security.md) — JWT, bcrypt, RBAC, all the hardening.
