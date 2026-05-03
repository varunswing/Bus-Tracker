// Local / self-hosted entrypoint. Listens on a port and attaches Socket.IO
// for sub-second live-location updates. For Vercel deploys, use api/index.js.

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const http = require('http');
const { Server: SocketIOServer } = require('socket.io');

const db = require('./database/db');
const { verifyToken } = require('./middleware/auth');
const { buildApp } = require('./app');

const PORT = parseInt(process.env.PORT || '3000', 10);

const server = http.createServer();
const io = new SocketIOServer(server, { cors: { origin: true, credentials: true } });

// Build the Express app with Socket.IO available. Attach it to the server.
const app = buildApp(io);
server.on('request', app);

io.use((socket, next) => {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (token) {
        const claims = verifyToken(token);
        if (claims) socket.user = claims;
    }
    next();
});

io.on('connection', (socket) => {
    socket.join('bus-live');
    socket.emit('connected', { ok: true, user: socket.user || null });

    // Low-latency driver pings via socket.
    socket.on('driver:ping', async (data) => {
        try {
            if (!socket.user || (socket.user.role !== 'driver' && socket.user.role !== 'admin')) return;
            const { bus_id, lat, lng, speed_kmh, heading, accuracy_m } = data || {};
            if (!bus_id || typeof lat !== 'number' || typeof lng !== 'number') return;

            const bus = await db.one(
                `SELECT id, driver_id, number, registration_no, color, route_id, status
                   FROM buses WHERE id = $1 AND is_active = TRUE`,
                [bus_id]
            );
            if (!bus) return;
            if (socket.user.role === 'driver' && bus.driver_id !== socket.user.sub) return;

            await db.query(
                `INSERT INTO bus_locations (bus_id, driver_id, lat, lng, speed_kmh, heading, accuracy_m)
                 VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                [bus.id, socket.user.sub, lat, lng, speed_kmh ?? null, heading ?? null, accuracy_m ?? null]
            );

            if (bus.status === 'idle' || bus.status === 'offline') {
                await db.query("UPDATE buses SET status = 'on_trip', updated_at = NOW() WHERE id = $1", [bus.id]);
            }

            io.to('bus-live').emit('bus:location', {
                bus_id: bus.id,
                number: bus.number,
                registration_no: bus.registration_no,
                color: bus.color,
                route_id: bus.route_id,
                lat, lng,
                speed_kmh: speed_kmh ?? null,
                heading: heading ?? null,
                recorded_at: new Date().toISOString(),
            });
        } catch (e) {
            console.error('Socket ping error:', e);
        }
    });
});

server.listen(PORT, () => {
    console.log(`LNCT Bus Tracker listening on http://localhost:${PORT}`);
    console.log(`DB: ${db.DATABASE_URL ? new URL(db.DATABASE_URL).host : '(DATABASE_URL not set)'}`);
    console.log(`Realtime: Socket.IO  ·  Polling fallback active`);
});

module.exports = { app, server, io };
