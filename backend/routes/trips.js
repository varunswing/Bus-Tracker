const express = require('express');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');

module.exports = function (io) {
    const router = express.Router();

    router.post('/start', requireAuth, requireRole('driver', 'admin'), async (req, res) => {
        try {
            const { bus_id, route_id, direction, start_lat, start_lng } = req.body || {};
            if (!bus_id) return res.status(400).json({ error: 'bus_id is required' });

            const bus = await db.one('SELECT * FROM buses WHERE id = $1', [bus_id]);
            if (!bus) return res.status(404).json({ error: 'Bus not found' });
            if (req.user.role === 'driver' && bus.driver_id !== req.user.id) {
                return res.status(403).json({ error: 'You can only start a trip on your assigned bus.' });
            }

            const active = await db.one(
                `SELECT id FROM trips WHERE bus_id = $1 AND status = 'active' LIMIT 1`,
                [bus.id]
            );
            if (active) return res.status(409).json({ error: 'This bus already has an active trip.', trip_id: active.id });

            const trip = await db.one(
                `INSERT INTO trips (bus_id, route_id, driver_id, direction, start_lat, start_lng)
                 VALUES ($1, $2, $3, $4, $5, $6)
                 RETURNING *`,
                [bus.id, route_id || bus.route_id || null, req.user.id, direction || null, start_lat || null, start_lng || null]
            );

            await db.query(
                `UPDATE buses SET status = 'on_trip', trip_direction = $1, updated_at = NOW() WHERE id = $2`,
                [direction || null, bus.id]
            );

            if (io) io.to('bus-live').emit('trip:started', { bus_id: bus.id, trip });
            res.status(201).json({ trip });
        } catch (err) {
            console.error('Start trip error:', err);
            res.status(500).json({ error: 'Could not start trip.' });
        }
    });

    router.post('/:id/end', requireAuth, requireRole('driver', 'admin'), async (req, res) => {
        try {
            const trip = await db.one('SELECT * FROM trips WHERE id = $1', [req.params.id]);
            if (!trip) return res.status(404).json({ error: 'Trip not found' });
            if (req.user.role === 'driver' && trip.driver_id !== req.user.id) {
                return res.status(403).json({ error: 'Only the trip\'s driver can end it.' });
            }
            if (trip.status !== 'active') return res.status(409).json({ error: `Trip is already ${trip.status}.` });

            await db.query(
                `UPDATE trips
                    SET status = 'completed', ended_at = NOW(),
                        end_lat = $1, end_lng = $2
                  WHERE id = $3`,
                [req.body?.end_lat || null, req.body?.end_lng || null, trip.id]
            );

            await db.query(
                `UPDATE buses SET status = 'idle', trip_direction = NULL, updated_at = NOW() WHERE id = $1`,
                [trip.bus_id]
            );

            if (io) io.to('bus-live').emit('trip:ended', { bus_id: trip.bus_id, trip_id: trip.id });
            res.json({ ok: true });
        } catch (err) {
            console.error('End trip error:', err);
            res.status(500).json({ error: 'Could not end trip.' });
        }
    });

    router.get('/active', requireAuth, async (_req, res) => {
        try {
            const rows = await db.many(
                `SELECT t.*, b.number AS bus_number, b.registration_no,
                        u.name AS driver_name,
                        r.name AS route_name, r.color AS route_color
                   FROM trips t
                   LEFT JOIN buses b  ON b.id = t.bus_id
                   LEFT JOIN users u  ON u.id = t.driver_id
                   LEFT JOIN routes r ON r.id = t.route_id
                  WHERE t.status = 'active'
                  ORDER BY t.started_at DESC`
            );
            res.json({ trips: rows });
        } catch (err) {
            console.error('Active trips error:', err);
            res.status(500).json({ error: 'Could not list trips.' });
        }
    });

    router.get('/bus/:busId', requireAuth, async (req, res) => {
        try {
            const rows = await db.many(
                'SELECT * FROM trips WHERE bus_id = $1 ORDER BY started_at DESC LIMIT 50',
                [req.params.busId]
            );
            res.json({ trips: rows });
        } catch (err) {
            console.error('Bus trips error:', err);
            res.status(500).json({ error: 'Could not list trips.' });
        }
    });

    return router;
};
