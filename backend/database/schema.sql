-- LNCT Bus Tracker — Postgres schema (Neon + any standard Postgres).
-- Idempotent: safe to re-run on an existing DB.

-- ---------------------------------------------------------------------------
-- Users: students, drivers, admins. Every non-admin must have an LNCT ID.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id              SERIAL PRIMARY KEY,
    lnct_id         TEXT UNIQUE,
    name            TEXT NOT NULL,
    email           TEXT UNIQUE NOT NULL,
    phone           TEXT,
    address         TEXT,
    password_hash   TEXT NOT NULL,
    role            TEXT NOT NULL CHECK(role IN ('student','driver','admin')),
    department      TEXT,
    year            INTEGER,
    profile_photo   TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    email_verified  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_lnct ON users(lnct_id);

-- ---------------------------------------------------------------------------
-- Routes: named campus routes with ordered stops as JSONB.
-- stops JSON shape: [{ "name": "Habibganj Station", "lat": 23.25, "lng": 77.43, "order": 1, "eta_min": 0 }, ...]
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS routes (
    id             SERIAL PRIMARY KEY,
    name           TEXT NOT NULL UNIQUE,
    code           TEXT UNIQUE,
    description    TEXT,
    start_point    TEXT NOT NULL,
    end_point      TEXT NOT NULL,
    start_lat      DOUBLE PRECISION,
    start_lng      DOUBLE PRECISION,
    end_lat        DOUBLE PRECISION,
    end_lng        DOUBLE PRECISION,
    stops          JSONB NOT NULL DEFAULT '[]'::jsonb,
    distance_km    DOUBLE PRECISION,
    duration_min   INTEGER,
    color          TEXT DEFAULT '#2563eb',
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Buses: physical vehicles.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS buses (
    id                SERIAL PRIMARY KEY,
    number            TEXT NOT NULL UNIQUE,
    registration_no   TEXT NOT NULL UNIQUE,
    model             TEXT,
    capacity          INTEGER NOT NULL DEFAULT 40,
    driver_id         INTEGER REFERENCES users(id)  ON DELETE SET NULL,
    route_id          INTEGER REFERENCES routes(id) ON DELETE SET NULL,
    status            TEXT NOT NULL DEFAULT 'idle'
                      CHECK(status IN ('idle','on_trip','paused','maintenance','offline')),
    trip_direction    TEXT CHECK(trip_direction IN ('to_college','to_stop')),
    color             TEXT DEFAULT '#22c55e',
    notes             TEXT,
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_buses_driver ON buses(driver_id);
CREATE INDEX IF NOT EXISTS idx_buses_route  ON buses(route_id);
CREATE INDEX IF NOT EXISTS idx_buses_status ON buses(status);

-- ---------------------------------------------------------------------------
-- Bus location history: every GPS ping from a driver.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bus_locations (
    id           BIGSERIAL PRIMARY KEY,
    bus_id       INTEGER NOT NULL REFERENCES buses(id) ON DELETE CASCADE,
    driver_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
    lat          DOUBLE PRECISION NOT NULL,
    lng          DOUBLE PRECISION NOT NULL,
    speed_kmh    DOUBLE PRECISION,
    heading      DOUBLE PRECISION,
    accuracy_m   DOUBLE PRECISION,
    recorded_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_bus_locations_bus_time ON bus_locations(bus_id, recorded_at DESC);

-- ---------------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trips (
    id             SERIAL PRIMARY KEY,
    bus_id         INTEGER NOT NULL REFERENCES buses(id)  ON DELETE CASCADE,
    route_id       INTEGER REFERENCES routes(id) ON DELETE SET NULL,
    driver_id      INTEGER REFERENCES users(id)  ON DELETE SET NULL,
    direction      TEXT CHECK(direction IN ('to_college','to_stop')),
    started_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at       TIMESTAMPTZ,
    start_lat      DOUBLE PRECISION,
    start_lng      DOUBLE PRECISION,
    end_lat        DOUBLE PRECISION,
    end_lng        DOUBLE PRECISION,
    distance_km    DOUBLE PRECISION,
    status         TEXT NOT NULL DEFAULT 'active'
                   CHECK(status IN ('active','completed','cancelled')),
    notes          TEXT
);

CREATE INDEX IF NOT EXISTS idx_trips_bus_status ON trips(bus_id, status);

-- ---------------------------------------------------------------------------
-- Student bus subscriptions ("follow").
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bus_subscriptions (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
    bus_id      INTEGER REFERENCES buses(id)  ON DELETE CASCADE,
    route_id    INTEGER REFERENCES routes(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- A partial unique index using COALESCE so (user_id, bus_id, route_id)
-- stays unique whether bus_id or route_id is NULL.
CREATE UNIQUE INDEX IF NOT EXISTS ux_bus_subscriptions_uniq
    ON bus_subscriptions (user_id, COALESCE(bus_id, -1), COALESCE(route_id, -1));

-- ---------------------------------------------------------------------------
-- Notices
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notices (
    id           SERIAL PRIMARY KEY,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL,
    audience     TEXT NOT NULL DEFAULT 'all'
                 CHECK(audience IN ('all','students','drivers')),
    severity     TEXT NOT NULL DEFAULT 'info'
                 CHECK(severity IN ('info','warning','urgent')),
    author_id    INTEGER REFERENCES users(id)  ON DELETE SET NULL,
    bus_id       INTEGER REFERENCES buses(id)  ON DELETE SET NULL,
    route_id     INTEGER REFERENCES routes(id) ON DELETE SET NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at   TIMESTAMPTZ
);

-- ---------------------------------------------------------------------------
-- Idempotent migrations (safe to run against an older DB)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
    BEGIN ALTER TABLE users  ADD COLUMN IF NOT EXISTS profile_photo TEXT; EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE users  ADD COLUMN IF NOT EXISTS address TEXT;       EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE buses  ADD COLUMN IF NOT EXISTS trip_direction TEXT; EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE buses  ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#22c55e'; EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE routes ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#2563eb'; EXCEPTION WHEN others THEN NULL; END;
END $$;
