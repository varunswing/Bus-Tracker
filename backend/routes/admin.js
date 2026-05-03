const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../database/db');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth, requireRole('admin'));

router.get('/stats', async (_req, res) => {
    try {
        const [buses, onTrip, routes, students, drivers, pings24h, activeTrips] = await Promise.all([
            db.one('SELECT COUNT(*)::int AS n FROM buses  WHERE is_active = TRUE'),
            db.one("SELECT COUNT(*)::int AS n FROM buses WHERE status = 'on_trip' AND is_active = TRUE"),
            db.one('SELECT COUNT(*)::int AS n FROM routes WHERE is_active = TRUE'),
            db.one("SELECT COUNT(*)::int AS n FROM users WHERE role = 'student' AND is_active = TRUE"),
            db.one("SELECT COUNT(*)::int AS n FROM users WHERE role = 'driver'  AND is_active = TRUE"),
            db.one("SELECT COUNT(*)::int AS n FROM bus_locations WHERE recorded_at > NOW() - INTERVAL '1 day'"),
            db.one("SELECT COUNT(*)::int AS n FROM trips WHERE status = 'active'"),
        ]);
        res.json({
            totalBuses: buses.n,
            onTrip:     onTrip.n,
            totalRoutes: routes.n,
            totalStudents: students.n,
            totalDrivers:  drivers.n,
            pings24h:      pings24h.n,
            activeTrips:   activeTrips.n,
        });
    } catch (err) {
        console.error('Admin stats error:', err);
        res.status(500).json({ error: 'Could not load stats.' });
    }
});

router.get('/users', async (req, res) => {
    try {
        let sql = `SELECT id, lnct_id, name, email, phone, role, department, year, is_active, created_at
                     FROM users`;
        const params = [];
        if (req.query.role) {
            params.push(req.query.role);
            sql += ` WHERE role = $${params.length}`;
        }
        sql += ' ORDER BY role, name ASC';
        const users = await db.many(sql, params);
        res.json({ users });
    } catch (err) {
        console.error('List users error:', err);
        res.status(500).json({ error: 'Could not list users.' });
    }
});

router.patch('/users/:id', async (req, res) => {
    const allowed = ['name', 'phone', 'role', 'department', 'year', 'is_active', 'lnct_id', 'email'];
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
        const user = await db.one(
            `UPDATE users SET ${sets.join(', ')}, updated_at = NOW()
              WHERE id = $${i}
              RETURNING id, lnct_id, name, email, phone, role, department, year, is_active`,
            values
        );
        if (!user) return res.status(404).json({ error: 'User not found' });
        res.json({ user });
    } catch (e) {
        console.error('Admin update user error:', e);
        res.status(500).json({ error: 'Could not update user.' });
    }
});

router.post('/users', async (req, res) => {
    try {
        const { lnct_id, name, email, phone, password, role, department, year } = req.body || {};
        if (!name || !email || !password || !role) return res.status(400).json({ error: 'name, email, password, role are required.' });
        if (!['student', 'driver', 'admin'].includes(role)) return res.status(400).json({ error: 'Invalid role.' });
        const hash = await bcrypt.hash(password, 10);
        const user = await db.one(
            `INSERT INTO users (lnct_id, name, email, phone, password_hash, role, department, year, email_verified)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,TRUE)
             RETURNING id, lnct_id, name, email, phone, role, department, year, is_active`,
            [lnct_id || null, name, email.toLowerCase(), phone || null, hash, role, department || null, year || null]
        );
        res.status(201).json({ user });
    } catch (e) {
        if (e.code === '23505') return res.status(409).json({ error: 'Email or LNCT ID already in use.' });
        console.error('Admin create user error:', e);
        res.status(500).json({ error: 'Could not create user.' });
    }
});

router.delete('/users/:id', async (req, res) => {
    await db.query('UPDATE users SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
});

module.exports = router;
