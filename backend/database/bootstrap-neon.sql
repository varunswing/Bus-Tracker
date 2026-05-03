-- LNCT Bus Tracker — one-shot bootstrap for Neon (or any Postgres).
-- Paste this whole file into Neon console → SQL Editor → Run.
-- Idempotent: safe to re-run; existing rows are updated, not duplicated.
--
-- Creates:
--   • All tables + indexes + constraints
--   • 1 admin:     admin@lnct.ac.in          / Varun&Akash
--   • 5 drivers:   rajesh / sanjay / mahesh / irfan / prakash .driver@lnct.ac.in  / Driver@1234
--   • 3 students:  aditi / rahul / sneha  @lnct.ac.in  / Student@1234
--   • 5 routes + 5 buses (one driver and route assigned to each)
--   • 1 welcome notice

-- =============================================================================
-- SCHEMA
-- =============================================================================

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

CREATE TABLE IF NOT EXISTS bus_subscriptions (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
    bus_id      INTEGER REFERENCES buses(id)  ON DELETE CASCADE,
    route_id    INTEGER REFERENCES routes(id) ON DELETE CASCADE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_bus_subscriptions_uniq
    ON bus_subscriptions (user_id, COALESCE(bus_id, -1), COALESCE(route_id, -1));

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

-- Idempotent column-level migrations for older DBs.
DO $$
BEGIN
    BEGIN ALTER TABLE users  ADD COLUMN IF NOT EXISTS profile_photo TEXT; EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE users  ADD COLUMN IF NOT EXISTS address TEXT;       EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE buses  ADD COLUMN IF NOT EXISTS trip_direction TEXT; EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE buses  ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#22c55e'; EXCEPTION WHEN others THEN NULL; END;
    BEGIN ALTER TABLE routes ADD COLUMN IF NOT EXISTS color TEXT DEFAULT '#2563eb'; EXCEPTION WHEN others THEN NULL; END;
END $$;

-- =============================================================================
-- SEED DATA
-- Passwords shown here as cleartext are ONLY for reference — the actual
-- column stores a bcrypt hash. To log in, use the cleartext value.
-- =============================================================================

-- ADMIN: admin@lnct.ac.in / Varun&Akash
INSERT INTO users (lnct_id, name, email, password_hash, role, email_verified, is_active)
VALUES (
    'LNCT-ADMIN-001',
    'LNCT Transport Admin',
    'admin@lnct.ac.in',
    '$2a$10$9mF7LF5IIOo2DQ6FkN6hKO6xUik.vW1DpI8lrgkyKlnlbqbrGEfDa',
    'admin', TRUE, TRUE
)
ON CONFLICT (email) DO UPDATE SET
    lnct_id       = EXCLUDED.lnct_id,
    name          = EXCLUDED.name,
    password_hash = EXCLUDED.password_hash,
    role          = 'admin',
    email_verified= TRUE,
    is_active     = TRUE,
    updated_at    = NOW();

-- DRIVERS: *.driver@lnct.ac.in / Driver@1234
INSERT INTO users (lnct_id, name, email, phone, password_hash, role, department, email_verified, is_active) VALUES
    ('LNCT-DRV-101', 'Rajesh Kumar',     'rajesh.driver@lnct.ac.in',  '9876500011', '$2a$10$/pN/HpAZnf6ZDxiL2r3bp.SvnpUn6Wwla9Sdpwnnkfltei9oVjPTy', 'driver', 'Transport', TRUE, TRUE),
    ('LNCT-DRV-102', 'Sanjay Verma',     'sanjay.driver@lnct.ac.in',  '9876500012', '$2a$10$/pN/HpAZnf6ZDxiL2r3bp.SvnpUn6Wwla9Sdpwnnkfltei9oVjPTy', 'driver', 'Transport', TRUE, TRUE),
    ('LNCT-DRV-103', 'Mahesh Choudhary', 'mahesh.driver@lnct.ac.in',  '9876500013', '$2a$10$/pN/HpAZnf6ZDxiL2r3bp.SvnpUn6Wwla9Sdpwnnkfltei9oVjPTy', 'driver', 'Transport', TRUE, TRUE),
    ('LNCT-DRV-104', 'Mohammad Irfan',   'irfan.driver@lnct.ac.in',   '9876500014', '$2a$10$/pN/HpAZnf6ZDxiL2r3bp.SvnpUn6Wwla9Sdpwnnkfltei9oVjPTy', 'driver', 'Transport', TRUE, TRUE),
    ('LNCT-DRV-105', 'Prakash Yadav',    'prakash.driver@lnct.ac.in', '9876500015', '$2a$10$/pN/HpAZnf6ZDxiL2r3bp.SvnpUn6Wwla9Sdpwnnkfltei9oVjPTy', 'driver', 'Transport', TRUE, TRUE)
ON CONFLICT (email) DO UPDATE SET
    lnct_id       = EXCLUDED.lnct_id,
    name          = EXCLUDED.name,
    phone         = EXCLUDED.phone,
    password_hash = EXCLUDED.password_hash,
    role          = 'driver',
    department    = EXCLUDED.department,
    email_verified= TRUE,
    is_active     = TRUE,
    updated_at    = NOW();

-- STUDENTS: *.@lnct.ac.in / Student@1234
INSERT INTO users (lnct_id, name, email, phone, password_hash, role, department, year, is_active) VALUES
    ('0126CS221123', 'Aditi Sharma',  'aditi.sharma@lnct.ac.in',  '9876511001', '$2a$10$RcU2z4zHcE23lJ3I6yvC5.7UTMH9W50UXKkLORhs4DTnPIKTTP/hO', 'student', 'CSE', 2, TRUE),
    ('0126EC221045', 'Rahul Mishra',  'rahul.mishra@lnct.ac.in',  '9876511002', '$2a$10$RcU2z4zHcE23lJ3I6yvC5.7UTMH9W50UXKkLORhs4DTnPIKTTP/hO', 'student', 'ECE', 2, TRUE),
    ('0126IT231078', 'Sneha Agrawal', 'sneha.agrawal@lnct.ac.in', '9876511003', '$2a$10$RcU2z4zHcE23lJ3I6yvC5.7UTMH9W50UXKkLORhs4DTnPIKTTP/hO', 'student', 'IT',  1, TRUE)
ON CONFLICT (email) DO UPDATE SET
    lnct_id       = EXCLUDED.lnct_id,
    name          = EXCLUDED.name,
    phone         = EXCLUDED.phone,
    password_hash = EXCLUDED.password_hash,
    role          = 'student',
    department    = EXCLUDED.department,
    year          = EXCLUDED.year,
    is_active     = TRUE,
    updated_at    = NOW();

-- ROUTES (5 realistic LNCT Bhopal routes with stops)
INSERT INTO routes (code, name, description, start_point, end_point,
                    start_lat, start_lng, end_lat, end_lng, stops,
                    distance_km, duration_min, color) VALUES
    ('R1', 'Route 1 — MP Nagar ↔ LNCT',       'Via Bittan Market & Roshanpura Square',
     'MP Nagar Zone 1', 'LNCT Main Gate',
     23.2315, 77.4355, 23.307, 77.402,
     '[{"order":1,"name":"MP Nagar Zone 1","lat":23.2315,"lng":77.4355,"eta_min":0},
       {"order":2,"name":"Bittan Market","lat":23.2429,"lng":77.4320,"eta_min":7},
       {"order":3,"name":"Roshanpura Square","lat":23.2603,"lng":77.4017,"eta_min":20},
       {"order":4,"name":"Bhopal Junction","lat":23.2685,"lng":77.4057,"eta_min":26},
       {"order":5,"name":"Karond Square","lat":23.2963,"lng":77.3902,"eta_min":42},
       {"order":6,"name":"LNCT Main Gate","lat":23.307,"lng":77.402,"eta_min":55}]'::jsonb,
     14.5, 55, '#2563eb'),

    ('R2', 'Route 2 — Habibganj ↔ LNCT',      'Via Hoshangabad Road & New Market',
     'Habibganj Railway Station', 'LNCT Main Gate',
     23.2306, 77.4341, 23.307, 77.402,
     '[{"order":1,"name":"Habibganj Station","lat":23.2306,"lng":77.4341,"eta_min":0},
       {"order":2,"name":"BHEL Gate","lat":23.2499,"lng":77.4662,"eta_min":10},
       {"order":3,"name":"Arera Colony","lat":23.2226,"lng":77.4267,"eta_min":18},
       {"order":4,"name":"New Market","lat":23.2356,"lng":77.4050,"eta_min":26},
       {"order":5,"name":"Polytechnic Square","lat":23.2484,"lng":77.4015,"eta_min":33},
       {"order":6,"name":"Karond Square","lat":23.2963,"lng":77.3902,"eta_min":52},
       {"order":7,"name":"LNCT Main Gate","lat":23.307,"lng":77.402,"eta_min":65}]'::jsonb,
     17.8, 65, '#16a34a'),

    ('R3', 'Route 3 — Ayodhya Bypass ↔ LNCT', 'Via Anand Nagar & Piplani',
     'Ayodhya Bypass Chouraha', 'LNCT Main Gate',
     23.2826, 77.4653, 23.307, 77.402,
     '[{"order":1,"name":"Ayodhya Bypass","lat":23.2826,"lng":77.4653,"eta_min":0},
       {"order":2,"name":"Anand Nagar","lat":23.2776,"lng":77.4497,"eta_min":8},
       {"order":3,"name":"Piplani","lat":23.2559,"lng":77.4674,"eta_min":16},
       {"order":4,"name":"Awadhpuri","lat":23.2568,"lng":77.4934,"eta_min":22},
       {"order":5,"name":"Bairagarh Chichli","lat":23.2860,"lng":77.3535,"eta_min":35},
       {"order":6,"name":"LNCT Main Gate","lat":23.307,"lng":77.402,"eta_min":45}]'::jsonb,
     12.2, 45, '#f97316'),

    ('R4', 'Route 4 — Kolar ↔ LNCT',           'Via Chunabhatti & Shahpura',
     'Kolar Bypass', 'LNCT Main Gate',
     23.1678, 77.4296, 23.307, 77.402,
     '[{"order":1,"name":"Kolar Bypass","lat":23.1678,"lng":77.4296,"eta_min":0},
       {"order":2,"name":"Chunabhatti","lat":23.1911,"lng":77.4185,"eta_min":12},
       {"order":3,"name":"Shahpura Lake","lat":23.2036,"lng":77.4256,"eta_min":20},
       {"order":4,"name":"Misrod","lat":23.1926,"lng":77.4605,"eta_min":28},
       {"order":5,"name":"Bhopal Bus Stand","lat":23.2667,"lng":77.4009,"eta_min":45},
       {"order":6,"name":"LNCT Main Gate","lat":23.307,"lng":77.402,"eta_min":72}]'::jsonb,
     21.4, 72, '#a855f7'),

    ('R5', 'Route 5 — Bairagarh ↔ LNCT',       'Via Lalghati & Chiklod Road',
     'Bairagarh', 'LNCT Main Gate',
     23.2828, 77.3370, 23.307, 77.402,
     '[{"order":1,"name":"Bairagarh Main","lat":23.2828,"lng":77.3370,"eta_min":0},
       {"order":2,"name":"Lalghati","lat":23.2820,"lng":77.3587,"eta_min":8},
       {"order":3,"name":"Halalpur Bus Stand","lat":23.2955,"lng":77.3758,"eta_min":14},
       {"order":4,"name":"Phanda Kalan","lat":23.3043,"lng":77.3930,"eta_min":22},
       {"order":5,"name":"LNCT Main Gate","lat":23.307,"lng":77.402,"eta_min":30}]'::jsonb,
     9.6, 30, '#ef4444')
ON CONFLICT (code) DO UPDATE SET
    name         = EXCLUDED.name,
    description  = EXCLUDED.description,
    start_point  = EXCLUDED.start_point,
    end_point    = EXCLUDED.end_point,
    start_lat    = EXCLUDED.start_lat,
    start_lng    = EXCLUDED.start_lng,
    end_lat      = EXCLUDED.end_lat,
    end_lng      = EXCLUDED.end_lng,
    stops        = EXCLUDED.stops,
    distance_km  = EXCLUDED.distance_km,
    duration_min = EXCLUDED.duration_min,
    color        = EXCLUDED.color,
    is_active    = TRUE,
    updated_at   = NOW();

-- BUSES (each gets one driver and one route — rotated in order)
WITH
    d AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY lnct_id) AS rn
        FROM users WHERE role = 'driver' AND lnct_id LIKE 'LNCT-DRV-%'
    ),
    r AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY code) AS rn
        FROM routes WHERE is_active = TRUE
    )
INSERT INTO buses (number, registration_no, model, capacity, color, status, driver_id, route_id)
SELECT v.number, v.registration_no, v.model, v.capacity, v.color, 'idle',
       (SELECT id FROM d WHERE rn = v.n), (SELECT id FROM r WHERE rn = v.n)
  FROM (VALUES
      (1, 'LNCT-01', 'MP-04-AB-1234', 'Tata LP 1512',   52, '#2563eb'),
      (2, 'LNCT-02', 'MP-04-AB-1235', 'Ashok Leyland',  48, '#16a34a'),
      (3, 'LNCT-03', 'MP-04-AB-1236', 'Tata Starbus',   40, '#f97316'),
      (4, 'LNCT-04', 'MP-04-AB-1237', 'Eicher Skyline', 45, '#a855f7'),
      (5, 'LNCT-05', 'MP-04-AB-1238', 'Tata LP 1512',   52, '#ef4444')
  ) AS v(n, number, registration_no, model, capacity, color)
ON CONFLICT (number) DO UPDATE SET
    registration_no = EXCLUDED.registration_no,
    model           = EXCLUDED.model,
    capacity        = EXCLUDED.capacity,
    color           = EXCLUDED.color,
    driver_id       = EXCLUDED.driver_id,
    route_id        = EXCLUDED.route_id,
    is_active       = TRUE,
    updated_at      = NOW();

-- WELCOME NOTICE (only inserted if none exists with this title)
INSERT INTO notices (title, body, audience, severity, author_id)
SELECT 'Welcome to LNCT Bus Tracker',
       'Track every LNCT Bhopal campus bus live. Students — follow your route for accurate ETAs. Drivers — tap "Start Trip" on the Driver Dashboard to broadcast your position. Stay safe!',
       'all', 'info',
       (SELECT id FROM users WHERE role = 'admin' LIMIT 1)
 WHERE NOT EXISTS (SELECT 1 FROM notices WHERE title = 'Welcome to LNCT Bus Tracker');

-- =============================================================================
-- Quick sanity check (optional) — uncomment to see row counts.
-- =============================================================================
-- SELECT 'users'   AS tbl, COUNT(*) FROM users
-- UNION ALL SELECT 'buses',   COUNT(*) FROM buses
-- UNION ALL SELECT 'routes',  COUNT(*) FROM routes
-- UNION ALL SELECT 'notices', COUNT(*) FROM notices;
