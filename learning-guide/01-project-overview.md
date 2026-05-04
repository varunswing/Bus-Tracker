# 01 — Project Overview

## The elevator pitch (30 seconds)

LNCT Bhopal runs a fleet of college buses across the city. Every morning, hundreds of students wait at stops with no idea when their bus will arrive — and the transport office gets calls like "where is LNCT-03?" all day. We built a **full-stack live GPS tracking system** — drivers broadcast their position from a browser on their phone, students see every bus on a live map with per-stop ETAs, and the transport admin has a dashboard to manage buses, routes, drivers, and notices. The whole thing runs as a **Progressive Web App** so it installs to the home screen on Android and iOS like a native app, and it's deployed **serverlessly** on Vercel with a Postgres database on Neon.

---

## The problem in detail

### Who struggles today?

| Role | Pain point |
|---|---|
| **Student** | Doesn't know if the bus is 5 minutes away or 30 minutes late. Leaves home blindly. Misses the bus. Or waits an hour at a wet, cold stop. |
| **Parent** | Anxious about whether the child is on the bus or not. Calls the college constantly. |
| **Driver** | No way to inform the college or students of delays without phoning the transport office, which then has to relay to everyone. |
| **Transport admin** | Has to manually coordinate between drivers and students. No audit trail of which bus went where and when. No central place to push a notice ("Bus LNCT-04 delayed by 30 min due to roadwork"). |

### Why existing solutions don't fit

- **Google Maps / Waze** → no way for a driver to broadcast publicly to a specific audience; no per-route ETA for a third-party observer.
- **Paid fleet-tracking SaaS** → expensive, requires a GPS hardware device per bus, usually non-campus-specific UX.
- **WhatsApp groups** → no structure, noisy, no ETAs, no audit.

### What we built instead

A purpose-built, LNCT-branded PWA that:

- Uses the **driver's own phone GPS** — no hardware, no extra cost.
- Is **LNCT-ID-gated** — only registered students/drivers get in; no public leakage.
- Runs on **any browser** — no app-store install, but installable as an app if desired.
- Is **serverless** — zero fixed infrastructure cost on the free tier of Vercel + Neon.

---

## Users & roles (3 personas)

### 1. Student (the majority of users)

- Signs up with their **LNCT enrollment ID** (e.g. `0126CS221123`).
- Follows one or more routes or specific buses.
- Sees a **personalised "Your Bus" hero** on the dashboard with the last GPS ping time.
- Opens the live map to see every campus bus in real time.
- Reads notices ("No buses today" / "Route 3 delayed").
- **Cannot** see the admin console or any driver-only controls.

### 2. Driver (small but critical)

- Signs up with a **staff ID** (e.g. `LNCT-EMP-0456`) — admin can also create them directly.
- Is assigned to one bus by the admin.
- Taps a **giant "Start Trip & Broadcast" button** — the app starts watching GPS and pushing coordinates to the server.
- Can pause/end the trip at any time.
- Sees live stats: current speed, pings sent, last coordinate.

### 3. Admin (transport office)

- Created by seeding the database, or by another admin.
- Has a full dashboard: **Buses · Routes · Drivers · Students · Notices**.
- Can CRUD every entity.
- Posts notices to all users / students only / drivers only with severity (info, warning, urgent).
- Sees live stats at a glance (total buses, on-trip count, total routes, total students).

---

## Feature list

### For everyone
- [x] Live interactive map (Leaflet + OpenStreetMap) showing every active bus
- [x] Filter-by-route on the map
- [x] Notice board (read)
- [x] Installable as a PWA (Add to Home Screen)
- [x] Works offline — showing the last known bus positions

### Student-specific
- [x] Enrollment-ID-gated registration
- [x] Follow a bus / route (subscriptions)
- [x] Dashboard hero with "Your Bus" status
- [x] Profile editing (phone, address, department, year)
- [x] Change password

### Driver-specific
- [x] Staff-ID-gated registration
- [x] See assigned bus + route
- [x] One-tap "Start Trip & Broadcast"
- [x] Pause / end trip
- [x] Live GPS stats (speed, pings, last coordinate)
- [x] Trip history

### Admin-specific
- [x] CRUD on Buses · Routes · Drivers · Students
- [x] Post / delete notices
- [x] Stats dashboard

### Behind the scenes
- [x] JWT-based authentication
- [x] Bcrypt password hashing
- [x] Role-based access control (server middleware + client guard)
- [x] Rate-limited login / signup (40 req / 15 min)
- [x] Helmet security headers
- [x] Content-Security-Policy, X-Frame-Options, Permissions-Policy
- [x] Vercel `redirects` blocking access to `backend/`, `.env*`, `package.json`
- [x] Auto-reload on new service-worker deploy (no more stale cache)
- [x] Idempotent database migrations (safe to re-run)

---

## Why this is a good project to discuss with an interviewer

| Dimension | What interviewers look for | How this project delivers |
|---|---|---|
| **Real user value** | Not just a CRUD toy | Solves a daily pain for thousands of students |
| **Multiple roles** | Auth / RBAC experience | 3 distinct roles with separate UIs |
| **Real-time** | Shows distributed-systems thinking | Socket.IO + HTTP polling dual-transport |
| **PWA** | Modern web platform fluency | Installable, offline-capable, service-worker-managed |
| **Serverless** | Cloud-native deployment | Vercel functions + Neon pooler |
| **Security** | Production awareness | 7+ layers of hardening (see file 05) |
| **DB migration** | "Have you dealt with real data?" | Migrated from SQLite → Postgres (file 10) |
| **Trade-offs** | Engineering maturity | Every choice has a "why X, not Y" answer (file 03) |

---

## What's NOT in it (yet)

Being honest about scope helps interviews. We deliberately didn't build:

- **Push notifications** — requires Firebase/VAPID; out of MVP scope.
- **Audit log** — no "who changed what" table yet.
- **Force password reset on first login** — admin default password still works until changed.
- **Payment** — out of scope entirely.
- **Multiple campuses** — single-tenant by design (but `INSTITUTION_NAME` / `INSTITUTION_SHORT` env vars are the seed of multi-tenancy).
- **2FA** — single-factor auth today.
- **Accessibility audit** — we use semantic HTML but haven't formally tested with screen readers.

Mentioning these proactively in an interview shows you know the **difference between "MVP" and "production"**, which is a senior-engineering trait.

---

## What you should be able to say after reading this file

1. "The project is a live campus-bus tracker for LNCT Bhopal with three roles: student, driver, admin."
2. "It uses the driver's phone GPS, broadcasts to students' maps via Socket.IO or HTTP polling, and the whole thing runs serverlessly on Vercel with Neon Postgres."
3. "The main tech is Node.js + Express on the backend, vanilla HTML/JS on the frontend, Leaflet for the map, and it's a PWA."

If you can say those three sentences cleanly, you've got the elevator pitch. The rest of the guide is depth.

---

**Next:** [02-architecture.md](./02-architecture.md) — system diagram, layers, request flow.
