const express = require('express');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Postgres already returns JSONB as parsed arrays — no JSON.parse needed.
function rowToRoute(r) {
    if (!r) return null;
    return { ...r, stops: Array.isArray(r.stops) ? r.stops : [] };
}

function validateStops(stops) {
    if (!Array.isArray(stops)) return 'stops must be an array';
    for (const s of stops) {
        if (typeof s !== 'object' || s === null) return 'each stop must be an object';
        if (!s.name) return 'each stop must have a name';
        if (typeof s.lat !== 'number' || typeof s.lng !== 'number') return `stop "${s.name}" must include numeric lat/lng`;
    }
    return null;
}

router.get('/', requireAuth, async (_req, res) => {
    try {
        const rows = await db.many('SELECT * FROM routes WHERE is_active = TRUE ORDER BY code ASC, name ASC');
        res.json({ routes: rows.map(rowToRoute) });
    } catch (err) {
        console.error('List routes error:', err);
        res.status(500).json({ error: 'Could not list routes.' });
    }
});

router.get('/:id', requireAuth, async (req, res) => {
    try {
        const r = await db.one('SELECT * FROM routes WHERE id = $1', [req.params.id]);
        if (!r) return res.status(404).json({ error: 'Route not found' });
        const buses = await db.many(
            'SELECT id, number, registration_no, status, color FROM buses WHERE route_id = $1 AND is_active = TRUE',
            [req.params.id]
        );
        res.json({ route: rowToRoute(r), buses });
    } catch (err) {
        console.error('Get route error:', err);
        res.status(500).json({ error: 'Could not fetch route.' });
    }
});

router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
    const b = req.body || {};
    if (!b.name || !b.start_point || !b.end_point) {
        return res.status(400).json({ error: 'name, start_point, end_point are required' });
    }
    const stops = b.stops || [];
    const err = validateStops(stops);
    if (err) return res.status(400).json({ error: err });

    try {
        const row = await db.one(
            `INSERT INTO routes (name, code, description, start_point, end_point,
                                 start_lat, start_lng, end_lat, end_lng, stops,
                                 distance_km, duration_min, color)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)
             RETURNING *`,
            [
                b.name, b.code || null, b.description || null,
                b.start_point, b.end_point,
                b.start_lat || null, b.start_lng || null, b.end_lat || null, b.end_lng || null,
                JSON.stringify(stops),
                b.distance_km || null, b.duration_min || null, b.color || '#2563eb',
            ]
        );
        res.status(201).json({ route: rowToRoute(row) });
    } catch (e) {
        if (e.code === '23505') return res.status(409).json({ error: 'A route with that name or code already exists.' });
        console.error('Create route error:', e);
        res.status(500).json({ error: 'Could not create route.' });
    }
});

router.patch('/:id', requireAuth, requireRole('admin'), async (req, res) => {
    const body = req.body || {};
    const allowed = ['name', 'code', 'description', 'start_point', 'end_point',
                     'start_lat', 'start_lng', 'end_lat', 'end_lng',
                     'distance_km', 'duration_min', 'color', 'is_active'];
    const sets = [];
    const values = [];
    let i = 1;
    for (const k of allowed) {
        if (k in body) {
            sets.push(`${k} = $${i++}`);
            values.push(body[k]);
        }
    }
    if ('stops' in body) {
        const err = validateStops(body.stops);
        if (err) return res.status(400).json({ error: err });
        sets.push(`stops = $${i++}::jsonb`);
        values.push(JSON.stringify(body.stops));
    }
    if (sets.length === 0) return res.status(400).json({ error: 'No fields to update.' });
    values.push(req.params.id);
    try {
        const row = await db.one(
            `UPDATE routes SET ${sets.join(', ')}, updated_at = NOW()
              WHERE id = $${i} RETURNING *`,
            values
        );
        if (!row) return res.status(404).json({ error: 'Route not found' });
        res.json({ route: rowToRoute(row) });
    } catch (e) {
        console.error('Update route error:', e);
        res.status(500).json({ error: 'Could not update route.' });
    }
});

router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
    await db.query('UPDATE routes SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
});

module.exports = router;
