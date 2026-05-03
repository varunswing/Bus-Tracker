const express = require('express');
const db = require('../database/db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
    try {
        const rows = await db.many(
            `SELECT s.id, s.bus_id, s.route_id, s.created_at,
                    b.number AS bus_number, b.registration_no, b.color AS bus_color,
                    r.name AS route_name, r.code AS route_code, r.color AS route_color
               FROM bus_subscriptions s
               LEFT JOIN buses  b ON b.id = s.bus_id
               LEFT JOIN routes r ON r.id = s.route_id
              WHERE s.user_id = $1
              ORDER BY s.created_at DESC`,
            [req.user.id]
        );
        res.json({ subscriptions: rows });
    } catch (err) {
        console.error('List subs error:', err);
        res.status(500).json({ error: 'Could not load subscriptions.' });
    }
});

router.post('/', requireAuth, async (req, res) => {
    try {
        const { bus_id, route_id } = req.body || {};
        if (!bus_id && !route_id) return res.status(400).json({ error: 'Provide a bus_id or route_id to follow.' });
        // The unique index uses COALESCE(bus_id,-1), COALESCE(route_id,-1) so we
        // can use ON CONFLICT via its column list without a name.
        await db.query(
            `INSERT INTO bus_subscriptions (user_id, bus_id, route_id)
             VALUES ($1, $2, $3)
             ON CONFLICT ON CONSTRAINT ux_bus_subscriptions_uniq DO NOTHING`,
            [req.user.id, bus_id || null, route_id || null]
        ).catch(async (err) => {
            // Some Postgres installs expose the unique index name differently.
            // Fall back to a soft insert that ignores duplicate key violations.
            if (err.code !== '42704' && err.code !== '42P10') throw err;
            try {
                await db.query(
                    `INSERT INTO bus_subscriptions (user_id, bus_id, route_id) VALUES ($1, $2, $3)`,
                    [req.user.id, bus_id || null, route_id || null]
                );
            } catch (e2) {
                if (e2.code !== '23505') throw e2;
            }
        });
        res.status(201).json({ ok: true });
    } catch (err) {
        console.error('Subscribe error:', err);
        res.status(500).json({ error: 'Could not follow.' });
    }
});

router.delete('/:id', requireAuth, async (req, res) => {
    try {
        await db.query('DELETE FROM bus_subscriptions WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
        res.json({ ok: true });
    } catch (err) {
        console.error('Unsubscribe error:', err);
        res.status(500).json({ error: 'Could not unfollow.' });
    }
});

module.exports = router;
