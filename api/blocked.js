// Returned whenever a client tries to fetch a path we explicitly protect via
// `redirects` in vercel.json (e.g. /backend/*, /.env). Raw Node handler so
// it never throws during cold-start (no Express surface area).

module.exports = (_req, res) => {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'Not found' }));
};
module.exports.default = module.exports;
