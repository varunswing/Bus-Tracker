const express = require('express');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');

module.exports = function (io) {
    const router = express.Router();

    router.get('/', requireAuth, async (req, res) => {
        try {
            const role = req.user.role;
            // audiencePredicate isn't user-controlled — safe to interpolate.
            const audiencePredicate = role === 'admin'
                ? 'TRUE'
                : role === 'driver'
                    ? "(audience = 'all' OR audience = 'drivers')"
                    : "(audience = 'all' OR audience = 'students')";

            const rows = await db.many(
                `SELECT n.*, u.name AS author_name, b.number AS bus_number, r.name AS route_name
                   FROM notices n
                   LEFT JOIN users u  ON u.id = n.author_id
                   LEFT JOIN buses b  ON b.id = n.bus_id
                   LEFT JOIN routes r ON r.id = n.route_id
                  WHERE ${audiencePredicate}
                    AND (n.expires_at IS NULL OR n.expires_at > NOW())
                  ORDER BY
                    CASE n.severity WHEN 'urgent' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,
                    n.created_at DESC
                  LIMIT 50`
            );
            res.json({ notices: rows });
        } catch (err) {
            console.error('List notices error:', err);
            res.status(500).json({ error: 'Could not load notices.' });
        }
    });

    router.post('/', requireAuth, requireRole('admin'), async (req, res) => {
        try {
            const { title, body, audience, severity, bus_id, route_id, expires_at } = req.body || {};
            if (!title || !body) return res.status(400).json({ error: 'title and body are required' });
            const notice = await db.one(
                `INSERT INTO notices (title, body, audience, severity, author_id, bus_id, route_id, expires_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                 RETURNING *`,
                [title, body, audience || 'all', severity || 'info', req.user.id, bus_id || null, route_id || null, expires_at || null]
            );
            if (io) io.to('bus-live').emit('notice:new', notice);
            res.status(201).json({ notice });
        } catch (err) {
            console.error('Create notice error:', err);
            res.status(500).json({ error: 'Could not post notice.' });
        }
    });

    router.delete('/:id', requireAuth, requireRole('admin'), async (req, res) => {
        try {
            await db.query('DELETE FROM notices WHERE id = $1', [req.params.id]);
            res.json({ ok: true });
        } catch (err) {
            console.error('Delete notice error:', err);
            res.status(500).json({ error: 'Could not delete notice.' });
        }
    });

    return router;
};
