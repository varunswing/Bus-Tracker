const express = require('express');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');

module.exports = function (io) {
    const router = express.Router();

    // Driver (or admin) pushes a GPS ping for a bus.
    router.post('/ping', requireAuth, requireRole('driver', 'admin'), async (req, res) => {
        try {
            const { bus_id, lat, lng, speed_kmh, heading, accuracy_m } = req.body || {};
            if (!bus_id || typeof lat !== 'number' || typeof lng !== 'number') {
                return res.status(400).json({ error: 'bus_id, lat and lng (numbers) are required.' });
            }
            if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
                return res.status(400).json({ error: 'lat/lng out of range.' });
            }

            const bus = await db.one(
                `SELECT id, driver_id, status, number, registration_no, color, route_id
                   FROM buses WHERE id = $1 AND is_active = TRUE`,
                [bus_id]
            );
            if (!bus) return res.status(404).json({ error: 'Bus not found.' });

            if (req.user.role === 'driver' && bus.driver_id !== req.user.id) {
                return res.status(403).json({ error: 'You can only broadcast for the bus assigned to you.' });
            }

            await db.query(
                `INSERT INTO bus_locations (bus_id, driver_id, lat, lng, speed_kmh, heading, accuracy_m)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [bus.id, req.user.id, lat, lng, speed_kmh ?? null, heading ?? null, accuracy_m ?? null]
            );

            if (bus.status === 'idle' || bus.status === 'offline') {
                await db.query(
                    "UPDATE buses SET status = 'on_trip', updated_at = NOW() WHERE id = $1",
                    [bus.id]
                );
            }

            const payload = {
                bus_id: bus.id,
                number: bus.number,
                registration_no: bus.registration_no,
                color: bus.color,
                route_id: bus.route_id,
                lat, lng,
                speed_kmh: speed_kmh ?? null,
                heading: heading ?? null,
                recorded_at: new Date().toISOString(),
            };
            if (io) io.to('bus-live').emit('bus:location', payload);
            res.json({ ok: true, location: payload });
        } catch (err) {
            console.error('Ping error:', err);
            res.status(500).json({ error: 'Could not record location.' });
        }
    });

    router.get('/bus/:busId', requireAuth, async (req, res) => {
        try {
            const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
            const rows = await db.many(
                `SELECT lat, lng, speed_kmh, heading, recorded_at
                   FROM bus_locations WHERE bus_id = $1 ORDER BY recorded_at DESC LIMIT $2`,
                [req.params.busId, limit]
            );
            res.json({ points: rows });
        } catch (err) {
            console.error('Location history error:', err);
            res.status(500).json({ error: 'Could not load history.' });
        }
    });

    return router;
};
