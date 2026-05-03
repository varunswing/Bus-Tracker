// Express app factory. Returns a configured `app` without calling .listen().
//
// Used by:
//   - backend/server.js (local dev: listens + attaches Socket.IO)
//   - api/index.js     (Vercel serverless: exports as default handler)
//
// Pass an optional Socket.IO server instance so routes that emit events
// still work where a socket layer exists. In Vercel/serverless, pass null.

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');

const { attachUser } = require('./middleware/auth');

const authRoutes           = require('./routes/auth');
const busesRoutes          = require('./routes/buses');
const routesRoutes         = require('./routes/routes');
const noticesRoutesFactory = require('./routes/notices');
const locationsFactory     = require('./routes/locations');
const tripsFactory         = require('./routes/trips');
const subsRoutes           = require('./routes/subscriptions');
const adminRoutes          = require('./routes/admin');

function buildApp(io = null) {
    const app = express();

    app.disable('x-powered-by');
    app.set('trust proxy', 1); // respect Vercel's X-Forwarded-* headers

    app.use(
        helmet({
            contentSecurityPolicy: {
                useDefaults: true,
                directives: {
                    'default-src':  ["'self'"],
                    'img-src':      ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org', 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
                    'script-src':   ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://cdnjs.cloudflare.com', 'https://cdn.socket.io'],
                    'style-src':    ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://cdnjs.cloudflare.com', 'https://fonts.googleapis.com'],
                    'font-src':     ["'self'", 'https://fonts.gstatic.com', 'https://cdnjs.cloudflare.com', 'data:'],
                    'connect-src':  ["'self'", 'ws:', 'wss:', 'https://*.tile.openstreetmap.org'],
                    'worker-src':   ["'self'", 'blob:'],
                    'manifest-src': ["'self'"],
                    'frame-ancestors': ["'self'"],
                },
            },
            crossOriginEmbedderPolicy: false,
            crossOriginResourcePolicy: { policy: 'cross-origin' },
        })
    );
    app.use(cors({ origin: true, credentials: true }));
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: true, limit: '1mb' }));
    if (process.env.NODE_ENV !== 'test' && process.env.VERCEL !== '1') app.use(morgan('dev'));
    app.use(attachUser);

    // --- API ---
    app.get('/api/health', (_req, res) => {
        res.json({
            ok: true,
            service: 'lnct-bus-tracker',
            runtime: process.env.VERCEL === '1' ? 'vercel-serverless' : 'standalone',
            realtime: io ? 'socket.io' : 'polling',
            time: new Date().toISOString(),
        });
    });

    app.use('/api/auth',          authRoutes);
    app.use('/api/buses',         busesRoutes);
    app.use('/api/routes',        routesRoutes);
    app.use('/api/locations',     locationsFactory(io));
    app.use('/api/trips',         tripsFactory(io));
    app.use('/api/notices',       noticesRoutesFactory(io));
    app.use('/api/subscriptions', subsRoutes);
    app.use('/api/admin',         adminRoutes);

    // --- Static frontend (served locally; on Vercel the CDN serves these first) ---
    const PUBLIC_DIR = path.join(__dirname, '..', 'public');
    app.use(
        express.static(PUBLIC_DIR, {
            setHeaders: (res, filePath) => {
                if (filePath.endsWith('.webmanifest') || filePath.endsWith('manifest.json')) {
                    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
                }
                if (filePath.endsWith('service-worker.js')) {
                    res.setHeader('Service-Worker-Allowed', '/');
                    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
                }
            },
        })
    );

    // --- 404 for unknown API paths ---
    app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

    // --- SPA-ish: send index.html for unknown non-API paths ---
    app.get(/^\/(?!api\/).*/, (req, res, next) => {
        const candidate = path.join(PUBLIC_DIR, req.path.endsWith('/') ? `${req.path}index.html` : req.path);
        res.sendFile(candidate, (err) => {
            if (err) res.sendFile(path.join(PUBLIC_DIR, 'index.html'), (err2) => { if (err2) next(err2); });
        });
    });

    // --- Error handler ---
    // eslint-disable-next-line no-unused-vars
    app.use((err, _req, res, _next) => {
        console.error('Unhandled error:', err);
        res.status(500).json({ error: 'Internal server error' });
    });

    return app;
}

module.exports = { buildApp };
