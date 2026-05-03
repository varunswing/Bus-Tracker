#!/usr/bin/env node
// Applies the Postgres schema to whichever DATABASE_URL is currently set.
// Safe to run multiple times.

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const db = require('./db');

async function main() {
    if (!db.DATABASE_URL) {
        console.error('\n[db:init] DATABASE_URL is not set. See README → "Quick start with Neon".');
        process.exit(1);
    }

    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');

    console.log(`[db:init] Applying schema to ${safeHost(db.DATABASE_URL)}`);
    try {
        // Wrap in an explicit transaction for cleaner rollback on error.
        await db.withTx(async (client) => {
            await client.query(sql);
        });
        console.log('[db:init] Schema applied successfully.');
    } catch (err) {
        console.error('[db:init] Failed:', err.message);
        process.exit(1);
    } finally {
        await db.pool.end();
    }
}

function safeHost(url) {
    try { return new URL(url).host; } catch { return '<masked>'; }
}

main();
