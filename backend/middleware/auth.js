const jwt = require('jsonwebtoken');
const db = require('../database/db');

const JWT_SECRET = process.env.JWT_SECRET || 'lnct-bus-tracker-dev-secret-change-me-in-production';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

function signToken(user) {
    return jwt.sign(
        { sub: user.id, role: user.role, name: user.name, email: user.email },
        JWT_SECRET,
        { expiresIn: JWT_EXPIRES_IN }
    );
}

function verifyToken(token) {
    try {
        return jwt.verify(token, JWT_SECRET);
    } catch {
        return null;
    }
}

function extractToken(req) {
    const auth = req.headers.authorization || '';
    if (auth.startsWith('Bearer ')) return auth.slice(7);
    if (req.query && req.query.token) return String(req.query.token);
    return null;
}

// Attaches req.user if a valid token is present. Does not reject on absence.
async function attachUser(req, _res, next) {
    try {
        const token = extractToken(req);
        if (!token) return next();
        const claims = verifyToken(token);
        if (!claims) return next();
        const user = await db.one(
            `SELECT id, lnct_id, name, email, role, phone, address, department, year, profile_photo,
                    is_active, email_verified, created_at
               FROM users WHERE id = $1`,
            [claims.sub]
        );
        if (user && user.is_active) req.user = user;
        next();
    } catch (err) {
        console.error('[auth] attachUser error:', err.message);
        next();
    }
}

function requireAuth(req, res, next) {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    next();
}

function requireRole(...roles) {
    return (req, res, next) => {
        if (!req.user) return res.status(401).json({ error: 'Authentication required' });
        if (!roles.includes(req.user.role)) {
            return res.status(403).json({ error: `Requires role: ${roles.join(' or ')}` });
        }
        next();
    };
}

module.exports = {
    JWT_SECRET,
    signToken,
    verifyToken,
    attachUser,
    requireAuth,
    requireRole,
};
