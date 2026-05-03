const express = require('express');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

async function hydrate(bus) {
    if (!bus) return null;
    const driver = bus.driver_id
        ? await db.one('SELECT id, name, phone, lnct_id FROM users WHERE id = $1', [bus.driver_id])
        : null;
    const route = bus.route_id
        ? await db.one('SELECT id, name, code, color FROM routes WHERE id = $1', [bus.route_id])
        : null;
    const location = await db.one(
        `SELECT lat, lng, speed_kmh, heading, recorded_at
           FROM bus_locations WHERE bus_id = $1 ORDER BY recorded_at DESC LIMIT 1`,
        [bus.id]
    );
    return { ...bus, driver, route, last_location: location || null };
}

router.get('/', requireAuth, async (_req, res) => {
    try {
        const buses = await db.many('SELECT * FROM buses WHERE is_active = TRUE ORDER BY number ASC');
        const hydrated = await Promise.all(buses.map(hydrate));
        res.json({ buses: hydrated });
    } catch (err) {
        console.error('List buses error:', err);
        res.status(500).json({ error: 'Could not list buses.' });
    }
});

router.get('/live', requireAuth, async (_req, res) => {
    try {
        const rows = await db.many(
            `SELECT b.id, b.number, b.registration_no, b.status, b.color, b.trip_direction,
                    b.route_id, b.driver_id,
                    r.name AS route_name, r.color AS route_color,
                    u.name AS driver_name, u.phone AS driver_phone,
                    loc.lat, loc.lng, loc.speed_kmh, loc.heading, loc.recorded_at
               FROM buses b
               LEFT JOIN routes r ON r.id = b.route_id
               LEFT JOIN users  u ON u.id = b.driver_id
               LEFT JOIN LATERAL (
                   SELECT lat, lng, speed_kmh, heading, recorded_at
                     FROM bus_locations
                    WHERE bus_id = b.id
                 ORDER BY recorded_at DESC
                    LIMIT 1
               ) loc ON TRUE
              WHERE b.is_active = TRUE
              ORDER BY b.number ASC`
        );
        res.json({ buses: rows });
    } catch (err) {
        console.error('Live buses error:', err);
        res.status(500).json({ error: 'Could not load live data.' });
    }
});

router.get('/me/assigned', requireAuth, requireRole('driver', 'admin'), async (req, res) => {
    try {
        const bus = await db.one('SELECT * FROM buses WHERE driver_id = $1 AND is_active = TRUE LIMIT 1', [req.user.id]);
        res.json({ bus: bus ? await hydrate(bus) : null });
    } catch (err) {
        console.error('Assigned bus error:', err);
        res.status(500).json({ error: 'Could not fetch assigned bus.' });
    }
});

router.get('/:id', requireAuth, async (req, res) => {
    try {
        const bus = await db.one('SELECT * FROM buses WHERE id = $1', [req.params.id]);
        if (!bus) return res.status(404).json({ error: 'Bus not found' });
        res.json({ bus: await hydrate(bus) });
    } catch (err) {
        console.error('Get bus error:', err);
        res.status(500).json({ error: 'Could not fetch bus.' });
    }
});

router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
    const { number, registration_no, model, capacity, driver_id, route_id, color, notes } = req.body || {};
    if (!number || !registration_no) return res.status(400).json({ error: 'number and registration_no are required.' });
    try {
        const row = await db.one(
            `INSERT INTO buses (number, registration_no, model, capacity, driver_id, route_id, color, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [number, registration_no, model || null, capacity || 40, driver_id || null, route_id || null, color || '#22c55e', notes || null]
        );
        res.status(201).json({ bus: await hydrate(row) });
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'A bus with that number or registration already exists.' });
        console.error('Create bus error:', err);
        res.status(500).json({ error: 'Could not create bus.' });
    }
});

router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
    const allowed = ['number', 'registration_no', 'model', 'capacity', 'driver_id', 'route_id', 'color', 'status', 'notes', 'is_active'];
    const sets = [];
    const values = [];
    let i = 1;
    for (const k of allowed) {
        if (k in (req.body || {})) {
            sets.push(`${k} = $${i++}`);
            values.push(req.body[k]);
        }
    }
    if (sets.length === 0) return res.status(400).json({ error: 'No fields to update.' });
    values.push(req.params.id);
    try {
        const row = await db.one(
            `UPDATE buses SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${i} RETURNING *`,
            values
        );
        if (!row) return res.status(404).json({ error: 'Bus not found' });
        res.json({ bus: await hydrate(row) });
    } catch (err) {
        console.error('Update bus error:', err);
        res.status(500).json({ error: 'Could not update bus.' });
    }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
    await db.query('UPDATE buses SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
});

module.exports = router;
