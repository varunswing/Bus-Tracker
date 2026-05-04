# LNCT Bus Tracker — Learning Guide

> A complete, teacher-and-interview-ready walkthrough of this project.
> Written so you can read any file standalone, or read the whole thing top-to-bottom in ~60 minutes.

**Live demo:** [bus-tracker-five-ochre.vercel.app](https://bus-tracker-five-ochre.vercel.app/)
**Source:** you're looking at it.
**Stack in one line:** Node.js + Express on Vercel serverless + Postgres on Neon + vanilla JS / Leaflet PWA frontend.

---

## Who this guide is for

1. **You** — so that when someone asks "walk me through the project," you can explain anything: why a particular column exists, why Socket.IO doesn't work on Vercel, why we need a pooler for Neon, what a service worker is.
2. **Interviewers** — to show depth, not just "I built an app." Every file here has at least one non-obvious technical decision explained.
3. **Your teachers** — to document the project for evaluation with diagrams, comparisons, and trade-offs.

---

## How to use this guide

| Goal | Read in order |
|---|---|
| **Crash course (20 min)** | `01` → `02` → `11` |
| **Full technical study (60 min)** | `01` → `02` → `03` → `04` → `05` → `06` → `07` → `08` → `09` |
| **Prepping for an interview tomorrow** | `11` first, then skim `10` for talking points |
| **Teacher viva / project report** | All files, in order |
| **Something broke — I need to debug** | `10` (challenges and fixes) |

Every file follows the same structure:

1. **What** — what the topic is in one line
2. **Why** — why this matters / why we chose this
3. **How** — the mechanism, with code references
4. **Gotchas** — things that tripped us up

---

## Table of contents

| # | File | One-line summary |
|---|---|---|
| 00 | [README.md](./README.md) | This file |
| 01 | [01-project-overview.md](./01-project-overview.md) | Problem, solution, users, features, live URL |
| 02 | [02-architecture.md](./02-architecture.md) | System diagram, layers, request/data flow |
| 03 | [03-tech-stack.md](./03-tech-stack.md) | Every dependency with "why this, not X" |
| 04 | [04-database-design.md](./04-database-design.md) | Schema, ER diagram, JSONB, indexes, migrations |
| 05 | [05-authentication-and-security.md](./05-authentication-and-security.md) | JWT, bcrypt, RBAC, helmet, CSP, rate limiting |
| 06 | [06-backend-deep-dive.md](./06-backend-deep-dive.md) | Express, app-factory pattern, middleware, routes, transactions |
| 07 | [07-frontend-deep-dive.md](./07-frontend-deep-dive.md) | Vanilla JS structure, API wrapper, PWA, service worker |
| 08 | [08-realtime-tracking.md](./08-realtime-tracking.md) | Socket.IO vs HTTP polling; why dual-transport |
| 09 | [09-deployment-vercel-neon.md](./09-deployment-vercel-neon.md) | Serverless deployment, env vars, CDN, Neon pooler |
| 10 | [10-challenges-solved.md](./10-challenges-solved.md) | 7 real bugs and how we fixed them |
| 11 | [11-interview-prep.md](./11-interview-prep.md) | Q&A format: the 20 questions you'll be asked |
| 12 | [12-glossary.md](./12-glossary.md) | A–Z of every technical term in this guide |

---

## Prerequisites

You don't need to know these deeply, but recognising them will help:

- **Node.js + npm** — JavaScript runtime and package manager
- **Express** — Node.js web framework
- **Postgres / SQL** — relational database
- **HTML/CSS/JS** — no frameworks used; just the web platform
- **HTTP** — request/response, status codes, headers
- **JWT** — token-based authentication (explained in file 05)

If any term is unfamiliar, check [12-glossary.md](./12-glossary.md) — it defines every acronym and jargon word used in this guide.

---

## Project one-liner

> **A role-based, LNCT-ID-gated, live GPS bus-tracking PWA for LNCT Bhopal — drivers broadcast their location from their phones, students see every campus bus on a live map with ETAs, and the transport admin manages buses, routes, and notices. Deployed serverlessly on Vercel with a Neon Postgres database.**

---

## Demo credentials

| Role | Email | Password |
|---|---|---|
| Admin | `admin@lnct.ac.in` | `Varun&Akash` |
| Driver | `rajesh.driver@lnct.ac.in` | `Driver@1234` |
| Student | `aditi.sharma@lnct.ac.in` | `Student@1234` |

---

## Quick directory map

```
Bus-Tracker/
├── api/                      ← Vercel serverless entry (api/index.js)
├── backend/                  ← Express app + routes + DB layer
│   ├── app.js                ← Express factory (no .listen)
│   ├── server.js             ← Local server (adds Socket.IO + listen)
│   ├── middleware/auth.js    ← JWT verify + role middleware
│   ├── database/
│   │   ├── db.js             ← Neon pool + query helpers
│   │   ├── schema.sql        ← Postgres schema (idempotent)
│   │   ├── init.js           ← Applies schema
│   │   ├── seed.js           ← Seeds demo data
│   │   └── bootstrap-neon.sql← One-shot schema+seed for Neon web UI
│   └── routes/               ← auth, buses, routes, locations, trips, notices, subscriptions, admin
├── public/                   ← Static frontend (served directly by Vercel)
│   ├── *.html                ← 8 pages: index, login, signup, map, dashboard, driver, admin, profile, routes, notices
│   ├── js/                   ← api.js, ui.js, auth-guard.js, pwa.js, realtime.js
│   ├── styles/main.css
│   ├── service-worker.js     ← PWA offline + cache control
│   └── manifest.json         ← PWA install config
├── vercel.json               ← Vercel config (rewrites, redirects, headers)
└── package.json              ← deps + scripts
```

---

## A note on learning

Don't try to memorise this guide. Instead, for each file:

1. Read once for understanding.
2. Open the referenced source files and match them to the explanation.
3. Close the guide and try to explain it out loud as if someone just asked you "how does auth work in your project?"
4. If you stumble, re-read the section.

That active recall is what turns reading into retention. You'll know you've learned it when you can answer an unseen question about the system on the spot.

---

**Next:** start with [01-project-overview.md](./01-project-overview.md).
