// Vercel serverless function entrypoint.
// All /api/* requests (and anything not matching a static file) are routed
// here by vercel.json. We simply hand the request off to the Express app.
// Socket.IO is NOT attached here — Vercel serverless doesn't support
// long-lived WebSocket connections; the frontend falls back to polling.

const { buildApp } = require('../backend/app');

const app = buildApp(null);

module.exports = app;
module.exports.default = app;
