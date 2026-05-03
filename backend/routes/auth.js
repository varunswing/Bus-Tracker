const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../database/db');
const { signToken, requireAuth } = require('../middleware/auth');

const router = express.Router();

const DEFAULT_LNCT_PATTERN = '^(0\\d{3}[A-Z]{2}\\d{6}|LNCT-(STU|EMP|DRV)-\\d{3,6})$';
const lnctRegex = new RegExp(process.env.LNCT_ID_PATTERN || DEFAULT_LNCT_PATTERN);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function rowToUser(u) {
    if (!u) return null;
    const { password_hash, ...safe } = u;
    return safe;
}

function validateLnctId(id) {
    if (!id) return 'LNCT ID / enrollment number is required';
    if (!lnctRegex.test(id)) {
        return `Invalid LNCT ID. Expected a valid enrollment number (e.g. 0126CS221123) or staff code (e.g. LNCT-EMP-1234).`;
    }
    return null;
}

const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

router.get('/config', (_req, res) => {
    res.json({
        institution: {
            name: process.env.INSTITUTION_NAME || 'LNCT Bhopal',
            short: process.env.INSTITUTION_SHORT || 'LNCT',
            city: process.env.INSTITUTION_CITY || 'Bhopal',
        },
        roles: ['student', 'driver', 'admin'],
        signup_roles: ['student', 'driver'],
        lnct_id_pattern: lnctRegex.source,
        lnct_id_examples: ['0126CS221123 (student)', 'LNCT-EMP-0456 (staff/driver)'],
    });
});

router.post('/signup', authLimiter, async (req, res) => {
    try {
        const { lnct_id, name, email, phone, password, role, department, year } = req.body || {};

        if (!name || !email || !password || !role) {
            return res.status(400).json({ error: 'name, email, password and role are required.' });
        }
        if (!['student', 'driver'].includes(role)) {
            return res.status(400).json({ error: 'Role must be either "student" or "driver". Admin accounts are created by existing admins only.' });
        }
        if (!EMAIL_RE.test(email)) {
            return res.status(400).json({ error: 'Please provide a valid email address.' });
        }
        if (String(password).length < 6) {
            return res.status(400).json({ error: 'Password must be at least 6 characters.' });
        }
        const idError = validateLnctId(lnct_id);
        if (idError) return res.status(400).json({ error: idError });

        const existing = await db.one(
            'SELECT id FROM users WHERE email = $1 OR lnct_id = $2',
            [email.toLowerCase(), lnct_id]
        );
        if (existing) {
            return res.status(409).json({ error: 'An account with that email or LNCT ID already exists.' });
        }

        const hash = await bcrypt.hash(password, 10);
        const inserted = await db.one(
            `INSERT INTO users (lnct_id, name, email, phone, password_hash, role, department, year)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING id, lnct_id, name, email, role, phone, department, year, email_verified`,
            [
                lnct_id,
                String(name).trim(),
                email.toLowerCase().trim(),
                phone || null,
                hash,
                role,
                department || null,
                role === 'student' && year ? parseInt(year, 10) : null,
            ]
        );
        const token = signToken(inserted);
        res.status(201).json({ token, user: inserted });
    } catch (err) {
        console.error('Signup error:', err);
        res.status(500).json({ error: 'Signup failed. Please try again.' });
    }
});

router.post('/login', authLimiter, async (req, res) => {
    try {
        const { email, lnct_id, password, role } = req.body || {};
        if ((!email && !lnct_id) || !password) {
            return res.status(400).json({ error: 'Provide email or LNCT ID, plus password.' });
        }

        const user = email
            ? await db.one('SELECT * FROM users WHERE email = $1', [String(email).toLowerCase().trim()])
            : await db.one('SELECT * FROM users WHERE lnct_id = $1', [String(lnct_id).trim()]);

        if (!user || !user.is_active) {
            return res.status(401).json({ error: 'No active account found with those credentials.' });
        }
        if (role && user.role !== role) {
            return res.status(403).json({
                error: `This account is registered as ${user.role}, not ${role}. Please pick the correct tab.`,
            });
        }

        const ok = await bcrypt.compare(password, user.password_hash);
        if (!ok) {
            return res.status(401).json({ error: 'Incorrect password.' });
        }

        const safe = rowToUser(user);
        const token = signToken(safe);
        res.json({ token, user: safe });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Login failed. Please try again.' });
    }
});

router.get('/me', requireAuth, (req, res) => {
    res.json({ user: req.user });
});

router.patch('/me', requireAuth, async (req, res) => {
    try {
        const allowed = ['name', 'phone', 'address', 'department', 'year', 'profile_photo'];
        const sets = [];
        const values = [];
        let i = 1;
        for (const k of allowed) {
            if (k in (req.body || {})) {
                sets.push(`${k} = $${i++}`);
                values.push(req.body[k]);
            }
        }
        if (sets.length === 0) return res.json({ user: req.user });
        values.push(req.user.id);
        const user = await db.one(
            `UPDATE users SET ${sets.join(', ')}, updated_at = NOW()
              WHERE id = $${i}
              RETURNING id, lnct_id, name, email, role, phone, address, department, year, email_verified, profile_photo`,
            values
        );
        res.json({ user });
    } catch (err) {
        console.error('Profile update error:', err);
        res.status(500).json({ error: 'Could not update profile.' });
    }
});

router.post('/change-password', requireAuth, async (req, res) => {
    try {
        const { current_password, new_password } = req.body || {};
        if (!current_password || !new_password) {
            return res.status(400).json({ error: 'Both current and new passwords are required.' });
        }
        if (String(new_password).length < 6) {
            return res.status(400).json({ error: 'New password must be at least 6 characters.' });
        }
        const row = await db.one('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
        const ok = await bcrypt.compare(current_password, row.password_hash);
        if (!ok) return res.status(401).json({ error: 'Current password is incorrect.' });

        const hash = await bcrypt.hash(new_password, 10);
        await db.query('UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, req.user.id]);
        res.json({ ok: true });
    } catch (err) {
        console.error('Change password error:', err);
        res.status(500).json({ error: 'Could not change password.' });
    }
});

module.exports = router;
