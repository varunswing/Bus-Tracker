# 08 — Real-Time Location Tracking

> The most technically interesting problem in this project.
> Why naive WebSockets don't work on serverless, what we built instead, and the tradeoffs.

---

## The problem in one sentence

**Drivers broadcast GPS coordinates; every student's map should reflect each new coordinate within a second — but our deployment target (Vercel serverless) can't hold a long-lived WebSocket connection.**

---

## Why naive WebSocket doesn't fit Vercel

### What WebSocket needs

A WebSocket is a persistent TCP connection that stays open for minutes to hours. Once established:

- Server can push messages to the client without the client asking.
- Bi-directional, low-latency (~5ms round-trip).
- Perfect for chat, collaborative editing, and **live GPS broadcasts**.

### What Vercel serverless gives us

A serverless function has a lifecycle of:

1. Receive HTTP request.
2. Execute handler (max 30s on hobby plan, 60s on pro).
3. Return response.
4. Shut down (or be kept "warm" for ~15 minutes, then die).

**Functions can't hold a TCP connection** beyond their request lifespan. If the driver wants to push 500 GPS pings over 30 minutes, that's 500 function invocations, not one.

### What happens if you try anyway

- `io.on('connection', …)` inside the Vercel handler registers a listener.
- The function returns → the listener disappears → the socket hangs up.
- Client sees "connection closed" immediately.
- Reconnect spam fills the logs.

---

## Our solution: dual-transport

```
┌──────────────────────────────────────────────────────────────┐
│                     DRIVER                                   │
│   navigator.geolocation.watchPosition → pos every 1–3 sec    │
│                                                              │
│   On each position:                                          │
│     1. POST /api/locations/ping          ← always runs       │
│     2. if (socket.connected) emit        ← when local/self-  │
│                                              hosted only    │
└──────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────┐
│                     BACKEND                                  │
│                                                              │
│  (Vercel)  /api/locations/ping  →  INSERT INTO bus_locations │
│                                                              │
│  (Local)   same, PLUS  io.emit('bus:location', …)            │
└──────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────┐
│                     STUDENT                                  │
│                                                              │
│   realtime.js:                                               │
│     • Try socket.io connection                               │
│         └─ if connected: listen to 'bus:location' events     │
│             and update marker instantly (~50ms latency)      │
│                                                              │
│     • ALWAYS: poll /api/buses/live every 3.5s                │
│             and update markers                               │
│             (this is the reliable fallback)                  │
└──────────────────────────────────────────────────────────────┘
```

### Two independent paths

1. **HTTP POST + HTTP GET polling** — the **guaranteed, works-everywhere** path. Latency ~3.5s.
2. **Socket.IO emit + subscribe** — the **low-latency, local-only** bonus. Latency ~50ms.

Both paths are always wired. On Vercel, only path 1 succeeds. On a VPS or locally, both run and the map gets near-instant updates.

---

## `public/js/realtime.js` — the abstraction

### Public interface

```javascript
window.Realtime = {
    start({ onBusLocation, pollInterval = 3500 }) { … },
    stop() { … },
};
```

Any page that wants live bus locations calls:

```javascript
Realtime.start({
    onBusLocation: (buses) => {
        buses.forEach(updateBusMarker);
    },
});
```

### Internal behaviour

```javascript
function start({ onBusLocation, pollInterval = 3500 }) {
    let socket = null;
    let pollTimer = null;

    // 1. Kick off a Socket.IO attempt (will fail silently on Vercel).
    try {
        socket = io({
            transports: ['websocket', 'polling'],
            reconnection: true,
            reconnectionAttempts: 3,
        });
        socket.on('bus:location', onBusLocation);
    } catch { /* no socket.io client, that's fine */ }

    // 2. ALWAYS start polling. Even if socket works, this is the reliability floor.
    async function poll() {
        try {
            const { buses } = await API.buses.live();
            onBusLocation(buses);
        } catch (e) { console.warn('poll failed', e); }
    }
    poll();                                      // fire immediately
    pollTimer = setInterval(poll, pollInterval);

    return () => {                               // returns an unsubscribe
        if (socket) socket.disconnect();
        if (pollTimer) clearInterval(pollTimer);
    };
}
```

### Why always poll, even when socket works?

- Simpler failure model — one path always runs.
- Socket reconnects can drop a few seconds of updates; polling fills the gap.
- Cost is tiny (~2KB response every 3.5s per user).

### Why 3.5 seconds?

Tuned empirically. Too fast = unnecessary Vercel function invocations (costs add up at scale). Too slow = buses appear to teleport between coordinates. 3.5s is a reasonable balance for a campus bus (which updates every 2–5 seconds from the driver's phone).

---

## Driver-side: broadcasting GPS

From `public/driver.html`:

```javascript
watchId = navigator.geolocation.watchPosition(
    (pos) => {
        const { latitude, longitude, speed, heading, accuracy } = pos.coords;
        const speedKmh = speed != null ? (speed * 3.6) : null;

        const payload = {
            bus_id: myBus.id,
            lat: latitude, lng: longitude,
            speed_kmh: speedKmh, heading: heading ?? null, accuracy_m: accuracy ?? null,
        };

        // Two-track broadcast:
        if (broadcastSocket && broadcastSocket.connected) {
            broadcastSocket.emit('driver:ping', payload);           // fast path
        }
        API.locations.ping(payload).catch(() => {});                 // durable path — always stored
    },
    (err) => console.error('geolocation error', err),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
);
```

### The geolocation API in detail

- **`watchPosition`** fires a callback each time the device detects a meaningful position change.
- **`enableHighAccuracy: true`** — ask the OS to use GPS (not cell-tower approximation).
- **`maximumAge: 2000`** — don't reuse a cached position older than 2 seconds.
- **`timeout: 15000`** — give up if no fix in 15 seconds.

### Battery drain considerations

High-accuracy GPS + 1-second updates = the driver's phone battery drains ~3× faster. In production we'd:

- Throttle emits to every 2–3 seconds (already getting maxAge-cached reads).
- Pause when the device is stationary (< 5 km/h for 30 seconds).
- Suggest the driver plugs in while driving.

---

## Server-side: writing a ping

From `backend/routes/locations.js`:

```javascript
router.post('/ping', requireAuth, requireRole('driver','admin'), async (req, res) => {
    try {
        const { bus_id, lat, lng, speed_kmh, heading, accuracy_m } = req.body;
        if (!bus_id || lat == null || lng == null) {
            return res.status(400).json({ error: 'bus_id, lat, lng required' });
        }
        await db.query(
            `INSERT INTO bus_locations (bus_id, driver_id, lat, lng, speed_kmh, heading, accuracy_m)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [bus_id, req.user.id, lat, lng, speed_kmh, heading, accuracy_m]
        );
        res.json({ ok: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Could not record location.' });
    }
});
```

### Why INSERT, never UPDATE?

- `bus_locations` is append-only. Every ping is a row.
- Enables historical queries: "what was the path of bus X on date Y?"
- Simple to reason about. No race conditions.

### What `/buses/live` looks up

We combine all buses with **only their most recent location row** via `LEFT JOIN LATERAL`. See the query in file 04.

---

## Server-side: the Socket.IO half (local only)

In `backend/server.js` (not Vercel):

```javascript
const io = new Server(httpServer, { cors: { origin: '*' } });

io.use((socket, next) => {
    const token = socket.handshake.auth?.token;
    const claims = verifyToken(token);
    if (!claims) return next(new Error('unauthorized'));
    socket.user = claims;
    next();
});

io.on('connection', (socket) => {
    console.log('[io] connected', socket.user.email);

    socket.on('driver:ping', async (payload) => {
        if (socket.user.role !== 'driver' && socket.user.role !== 'admin') return;
        await db.query(
            `INSERT INTO bus_locations (bus_id, driver_id, lat, lng, speed_kmh, heading, accuracy_m)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [payload.bus_id, socket.user.sub, payload.lat, payload.lng, payload.speed_kmh, payload.heading, payload.accuracy_m]
        );
        // Fan out to every connected client.
        io.emit('bus:location', [payload]);
    });
});
```

Note the **auth middleware inside `io.use`** — same JWT mechanism as HTTP.

---

## Timing breakdown

| Phase | HTTP path | Socket.IO path |
|---|---|---|
| GPS fix | ~1s | ~1s |
| Driver → Server | ~150ms (HTTP) | ~20ms (WS) |
| DB write | ~30ms | ~30ms |
| Student poll interval | **up to 3500ms** | **0ms (push)** |
| Server → Student | ~100ms | ~10ms |
| Total worst-case | **~5s** | **~1s** |

On a VPS/local you get ~1s. On Vercel you get ~5s. Both are "live enough" for a bus that moves at ~20 km/h.

---

## When would we move off Vercel?

If the latency matters for a feature that polling can't serve (e.g. a video chat or collab cursor), you need sticky WebSockets. Options:

- **Render / Railway / Fly.io** — give you a long-running Node process; Socket.IO works natively.
- **Cloudflare Workers + Durable Objects** — edge-native WebSocket support.
- **Ably / Pusher / Supabase Realtime** — managed WebSocket services; your backend publishes to them, they fan out to clients.

For a bus tracker, 3.5s polling is perfectly acceptable. We stay on Vercel.

---

## Scaling thoughts

### Current scale

- ~30 buses × 1 ping / 3s = **10 writes/sec**.
- ~100 students × 1 poll / 3.5s = **~30 reads/sec**.
- Well under any limit.

### If we 100×

- 3,000 writes/sec to `bus_locations` — Postgres can handle this on a single box.
- 300 GETs/sec of `/buses/live` — this is where caching matters. Options:
  - Add a 500ms TTL cache (the query gives everyone the same result).
  - Fan out via Redis pub/sub.
  - Switch to Server-Sent Events (SSE) — HTTP-streaming, simpler than WebSocket.

### At 1000×

- Shard `bus_locations` by month (partitioning).
- Dedicated realtime service (e.g. Ably) for fanout.
- Read replicas for `/buses/live`.

Mentioning these in an interview shows you can **see past the current stage**.

---

## Server-Sent Events (SSE) — a middle ground we didn't pick

SSE = HTTP response with `Content-Type: text/event-stream`, kept open, server streams chunks.

| Feature | SSE | WebSocket | Polling |
|---|---|---|---|
| Push from server | Yes | Yes | No |
| Bi-directional | No | Yes | N/A |
| Works over HTTP/1.1 | Yes | Requires upgrade | Yes |
| Vercel serverless support | **Partial** (with workarounds) | No | Yes |
| Complexity | Medium | High | Low |

SSE would have been reasonable, but:
- Still needs a long-running handler for the stream.
- Vercel specifically doesn't love open streams beyond the timeout.
- Polling is simpler and fits our use case.

---

## What you should be able to explain after this file

1. Why WebSockets don't work on Vercel serverless.
2. The dual-transport pattern (socket for speed, polling for reliability).
3. Why polling **always** runs, even when socket is connected.
4. How `navigator.geolocation.watchPosition` works and what its options do.
5. Why `bus_locations` is append-only.
6. When you'd migrate off Vercel to get real WebSockets.

---

**Next:** [09-deployment-vercel-neon.md](./09-deployment-vercel-neon.md) — serverless deployment, env vars, CDN, Neon pooler.
