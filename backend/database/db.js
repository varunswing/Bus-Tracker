// Postgres client — works with Neon (serverless) and any standard Postgres.
// Uses @neondatabase/serverless Pool which is drop-in compatible with pg.Pool
// but far better for serverless environments (Vercel, Netlify) because it
// uses WebSocket-over-HTTPS to reach Neon and cleans up after each request.
//
// Usage:
//   const db = require('./db');
//   const { rows } = await db.query('SELECT $1::int AS n', [1]);
//   // Transactions:
//   await db.withTx(async (client) => {
//       await client.query('INSERT ...');
//       await client.query('UPDATE ...');
//   });

const { Pool, neonConfig } = require('@neondatabase/serverless');
let ws;
try { ws = require('ws'); neonConfig.webSocketConstructor = ws; } catch { /* not needed when using fetch transport */ }

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
    console.error('\n\x1b[31m[db] DATABASE_URL is not set.\x1b[0m');
    console.error('   Create a free Neon project at https://neon.tech and copy the connection string into .env:');
    console.error('   DATABASE_URL=postgresql://user:pass@ep-xxx.region.aws.neon.tech/dbname?sslmode=require\n');
    // Don't throw synchronously — allow tools like `--help` to still work.
}

const pool = new Pool({
    connectionString: DATABASE_URL,
    // Safe defaults; connection string usually carries sslmode=require for Neon.
    ssl: DATABASE_URL && /neon\.tech|render\.com|heroku|supabase/.test(DATABASE_URL)
        ? { rejectUnauthorized: false }
        : undefined,
});

async function query(text, params) {
    return pool.query(text, params);
}

async function getClient() {
    return pool.connect();
}

async function withTx(fn) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
    } catch (err) {
        try { await client.query('ROLLBACK'); } catch {}
        throw err;
    } finally {
        client.release();
    }
}

async function one(text, params) {
    const { rows } = await pool.query(text, params);
    return rows[0] || null;
}

async function many(text, params) {
    const { rows } = await pool.query(text, params);
    return rows;
}

module.exports = {
    query,
    getClient,
    withTx,
    one,
    many,
    pool,
    DATABASE_URL,
};
