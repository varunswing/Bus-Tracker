#!/usr/bin/env node
// Seeds realistic LNCT Bhopal data into a Postgres DB (Neon or equivalent).
// Idempotent: re-running updates existing rows instead of duplicating.

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const bcrypt = require('bcryptjs');
const db = require('./db');

const LNCT = { lat: 23.307, lng: 77.402 };

const ROUTES = [
    {
        code: 'R1',
        name: 'Route 1 — MP Nagar ↔ LNCT',
        description: 'Via Bittan Market & Roshanpura Square',
        start_point: 'MP Nagar Zone 1',
        end_point: 'LNCT Main Gate',
        start_lat: 23.2315, start_lng: 77.4355,
        end_lat: LNCT.lat, end_lng: LNCT.lng,
        distance_km: 14.5, duration_min: 55, color: '#2563eb',
        stops: [
            { order: 1, name: 'MP Nagar Zone 1',   lat: 23.2315, lng: 77.4355, eta_min: 0 },
            { order: 2, name: 'Bittan Market',     lat: 23.2429, lng: 77.4320, eta_min: 7 },
            { order: 3, name: 'Roshanpura Square', lat: 23.2603, lng: 77.4017, eta_min: 20 },
            { order: 4, name: 'Bhopal Junction',   lat: 23.2685, lng: 77.4057, eta_min: 26 },
            { order: 5, name: 'Karond Square',     lat: 23.2963, lng: 77.3902, eta_min: 42 },
            { order: 6, name: 'LNCT Main Gate',    lat: LNCT.lat, lng: LNCT.lng, eta_min: 55 },
        ],
    },
    {
        code: 'R2', name: 'Route 2 — Habibganj ↔ LNCT', description: 'Via Hoshangabad Road & New Market',
        start_point: 'Habibganj Railway Station', end_point: 'LNCT Main Gate',
        start_lat: 23.2306, start_lng: 77.4341, end_lat: LNCT.lat, end_lng: LNCT.lng,
        distance_km: 17.8, duration_min: 65, color: '#16a34a',
        stops: [
            { order: 1, name: 'Habibganj Station',  lat: 23.2306, lng: 77.4341, eta_min: 0 },
            { order: 2, name: 'BHEL Gate',          lat: 23.2499, lng: 77.4662, eta_min: 10 },
            { order: 3, name: 'Arera Colony',       lat: 23.2226, lng: 77.4267, eta_min: 18 },
            { order: 4, name: 'New Market',         lat: 23.2356, lng: 77.4050, eta_min: 26 },
            { order: 5, name: 'Polytechnic Square', lat: 23.2484, lng: 77.4015, eta_min: 33 },
            { order: 6, name: 'Karond Square',      lat: 23.2963, lng: 77.3902, eta_min: 52 },
            { order: 7, name: 'LNCT Main Gate',     lat: LNCT.lat, lng: LNCT.lng, eta_min: 65 },
        ],
    },
    {
        code: 'R3', name: 'Route 3 — Ayodhya Bypass ↔ LNCT', description: 'Via Anand Nagar & Piplani',
        start_point: 'Ayodhya Bypass Chouraha', end_point: 'LNCT Main Gate',
        start_lat: 23.2826, start_lng: 77.4653, end_lat: LNCT.lat, end_lng: LNCT.lng,
        distance_km: 12.2, duration_min: 45, color: '#f97316',
        stops: [
            { order: 1, name: 'Ayodhya Bypass',    lat: 23.2826, lng: 77.4653, eta_min: 0 },
            { order: 2, name: 'Anand Nagar',       lat: 23.2776, lng: 77.4497, eta_min: 8 },
            { order: 3, name: 'Piplani',           lat: 23.2559, lng: 77.4674, eta_min: 16 },
            { order: 4, name: 'Awadhpuri',         lat: 23.2568, lng: 77.4934, eta_min: 22 },
            { order: 5, name: 'Bairagarh Chichli', lat: 23.2860, lng: 77.3535, eta_min: 35 },
            { order: 6, name: 'LNCT Main Gate',    lat: LNCT.lat, lng: LNCT.lng, eta_min: 45 },
        ],
    },
    {
        code: 'R4', name: 'Route 4 — Kolar ↔ LNCT', description: 'Via Chunabhatti & Shahpura',
        start_point: 'Kolar Bypass', end_point: 'LNCT Main Gate',
        start_lat: 23.1678, start_lng: 77.4296, end_lat: LNCT.lat, end_lng: LNCT.lng,
        distance_km: 21.4, duration_min: 72, color: '#a855f7',
        stops: [
            { order: 1, name: 'Kolar Bypass',     lat: 23.1678, lng: 77.4296, eta_min: 0 },
            { order: 2, name: 'Chunabhatti',      lat: 23.1911, lng: 77.4185, eta_min: 12 },
            { order: 3, name: 'Shahpura Lake',    lat: 23.2036, lng: 77.4256, eta_min: 20 },
            { order: 4, name: 'Misrod',           lat: 23.1926, lng: 77.4605, eta_min: 28 },
            { order: 5, name: 'Bhopal Bus Stand', lat: 23.2667, lng: 77.4009, eta_min: 45 },
            { order: 6, name: 'LNCT Main Gate',   lat: LNCT.lat, lng: LNCT.lng, eta_min: 72 },
        ],
    },
    {
        code: 'R5', name: 'Route 5 — Bairagarh ↔ LNCT', description: 'Via Lalghati & Chiklod Road',
        start_point: 'Bairagarh', end_point: 'LNCT Main Gate',
        start_lat: 23.2828, start_lng: 77.3370, end_lat: LNCT.lat, end_lng: LNCT.lng,
        distance_km: 9.6, duration_min: 30, color: '#ef4444',
        stops: [
            { order: 1, name: 'Bairagarh Main',     lat: 23.2828, lng: 77.3370, eta_min: 0 },
            { order: 2, name: 'Lalghati',           lat: 23.2820, lng: 77.3587, eta_min: 8 },
            { order: 3, name: 'Halalpur Bus Stand', lat: 23.2955, lng: 77.3758, eta_min: 14 },
            { order: 4, name: 'Phanda Kalan',       lat: 23.3043, lng: 77.3930, eta_min: 22 },
            { order: 5, name: 'LNCT Main Gate',     lat: LNCT.lat, lng: LNCT.lng, eta_min: 30 },
        ],
    },
];

const DRIVERS = [
    { lnct_id: 'LNCT-DRV-101', name: 'Rajesh Kumar',     email: 'rajesh.driver@lnct.ac.in',  phone: '9876500011', password: 'Driver@1234', department: 'Transport' },
    { lnct_id: 'LNCT-DRV-102', name: 'Sanjay Verma',     email: 'sanjay.driver@lnct.ac.in',  phone: '9876500012', password: 'Driver@1234', department: 'Transport' },
    { lnct_id: 'LNCT-DRV-103', name: 'Mahesh Choudhary', email: 'mahesh.driver@lnct.ac.in',  phone: '9876500013', password: 'Driver@1234', department: 'Transport' },
    { lnct_id: 'LNCT-DRV-104', name: 'Mohammad Irfan',   email: 'irfan.driver@lnct.ac.in',   phone: '9876500014', password: 'Driver@1234', department: 'Transport' },
    { lnct_id: 'LNCT-DRV-105', name: 'Prakash Yadav',    email: 'prakash.driver@lnct.ac.in', phone: '9876500015', password: 'Driver@1234', department: 'Transport' },
];

const BUSES = [
    { number: 'LNCT-01', registration_no: 'MP-04-AB-1234', model: 'Tata LP 1512',   capacity: 52, color: '#2563eb' },
    { number: 'LNCT-02', registration_no: 'MP-04-AB-1235', model: 'Ashok Leyland',  capacity: 48, color: '#16a34a' },
    { number: 'LNCT-03', registration_no: 'MP-04-AB-1236', model: 'Tata Starbus',   capacity: 40, color: '#f97316' },
    { number: 'LNCT-04', registration_no: 'MP-04-AB-1237', model: 'Eicher Skyline', capacity: 45, color: '#a855f7' },
    { number: 'LNCT-05', registration_no: 'MP-04-AB-1238', model: 'Tata LP 1512',   capacity: 52, color: '#ef4444' },
];

const STUDENTS = [
    { lnct_id: '0126CS221123', name: 'Aditi Sharma',  email: 'aditi.sharma@lnct.ac.in',  phone: '9876511001', password: 'Student@1234', department: 'CSE', year: 2 },
    { lnct_id: '0126EC221045', name: 'Rahul Mishra',  email: 'rahul.mishra@lnct.ac.in',  phone: '9876511002', password: 'Student@1234', department: 'ECE', year: 2 },
    { lnct_id: '0126IT231078', name: 'Sneha Agrawal', email: 'sneha.agrawal@lnct.ac.in', phone: '9876511003', password: 'Student@1234', department: 'IT',  year: 1 },
];

async function upsertUser(client, { lnct_id, name, email, phone, password, role, department, year, emailVerified = true }) {
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await client.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
    if (rows.length) {
        await client.query(
            `UPDATE users SET lnct_id=$1, name=$2, phone=$3, password_hash=$4, role=$5,
                              department=$6, year=$7, is_active=TRUE, email_verified=$8, updated_at=NOW()
              WHERE id = $9`,
            [lnct_id, name, phone || null, hash, role, department || null, year || null, !!emailVerified, rows[0].id]
        );
        return rows[0].id;
    }
    const ins = await client.query(
        `INSERT INTO users (lnct_id, name, email, phone, password_hash, role, department, year, email_verified)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [lnct_id || null, name, email.toLowerCase(), phone || null, hash, role, department || null, year || null, !!emailVerified]
    );
    return ins.rows[0].id;
}

async function main() {
    if (!db.DATABASE_URL) {
        console.error('[db:seed] DATABASE_URL is not set.');
        process.exit(1);
    }

    const ADMIN_EMAIL    = (process.env.ADMIN_EMAIL || 'admin@lnct.ac.in').toLowerCase();
    const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Varun&Akash';

    console.log('[db:seed] Seeding demo data…');

    await db.withTx(async (client) => {
        // Admin
        await upsertUser(client, {
            lnct_id: 'LNCT-ADMIN-001',
            name: 'LNCT Transport Admin',
            email: ADMIN_EMAIL,
            password: ADMIN_PASSWORD,
            role: 'admin',
        });

        // Drivers
        const driverIds = {};
        for (const d of DRIVERS) {
            driverIds[d.lnct_id] = await upsertUser(client, { ...d, role: 'driver' });
        }

        // Routes
        const routeIds = {};
        for (const r of ROUTES) {
            const existing = await client.query('SELECT id FROM routes WHERE code = $1', [r.code]);
            if (existing.rows.length) {
                await client.query(
                    `UPDATE routes SET name=$1, description=$2, start_point=$3, end_point=$4,
                                       start_lat=$5, start_lng=$6, end_lat=$7, end_lng=$8,
                                       stops=$9::jsonb, distance_km=$10, duration_min=$11, color=$12,
                                       is_active=TRUE, updated_at=NOW()
                      WHERE id = $13`,
                    [r.name, r.description, r.start_point, r.end_point, r.start_lat, r.start_lng, r.end_lat, r.end_lng,
                     JSON.stringify(r.stops), r.distance_km, r.duration_min, r.color, existing.rows[0].id]
                );
                routeIds[r.code] = existing.rows[0].id;
            } else {
                const ins = await client.query(
                    `INSERT INTO routes (code, name, description, start_point, end_point,
                                         start_lat, start_lng, end_lat, end_lng,
                                         stops, distance_km, duration_min, color)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11,$12,$13)
                     RETURNING id`,
                    [r.code, r.name, r.description, r.start_point, r.end_point,
                     r.start_lat, r.start_lng, r.end_lat, r.end_lng,
                     JSON.stringify(r.stops), r.distance_km, r.duration_min, r.color]
                );
                routeIds[r.code] = ins.rows[0].id;
            }
        }

        // Buses
        const driverList = Object.values(driverIds);
        const routeList  = Object.values(routeIds);
        for (let i = 0; i < BUSES.length; i++) {
            const b = BUSES[i];
            const driver_id = driverList[i % driverList.length] || null;
            const route_id  = routeList[i % routeList.length] || null;

            const existing = await client.query('SELECT id FROM buses WHERE number = $1', [b.number]);
            if (existing.rows.length) {
                await client.query(
                    `UPDATE buses SET registration_no=$1, model=$2, capacity=$3, driver_id=$4, route_id=$5,
                                      color=$6, is_active=TRUE, status='idle', updated_at=NOW()
                      WHERE id=$7`,
                    [b.registration_no, b.model, b.capacity, driver_id, route_id, b.color, existing.rows[0].id]
                );
            } else {
                await client.query(
                    `INSERT INTO buses (number, registration_no, model, capacity, driver_id, route_id, color, status)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,'idle')`,
                    [b.number, b.registration_no, b.model, b.capacity, driver_id, route_id, b.color]
                );
            }
        }

        // Students
        for (const s of STUDENTS) {
            await upsertUser(client, { ...s, role: 'student', emailVerified: false });
        }

        // Welcome notice
        const hasNotice = await client.query("SELECT id FROM notices WHERE title = 'Welcome to LNCT Bus Tracker' LIMIT 1");
        if (hasNotice.rows.length === 0) {
            const admin = await client.query("SELECT id FROM users WHERE role = 'admin' LIMIT 1");
            await client.query(
                `INSERT INTO notices (title, body, audience, severity, author_id)
                 VALUES ($1, $2, 'all', 'info', $3)`,
                [
                    'Welcome to LNCT Bus Tracker',
                    'Track every LNCT Bhopal campus bus live. Students — follow your route for accurate ETAs. Drivers — tap "Start Trip" on the Driver Dashboard to broadcast your position. Stay safe!',
                    admin.rows[0]?.id || null,
                ]
            );
        }
    });

    const counts = {};
    for (const t of ['users', 'buses', 'routes', 'notices']) {
        counts[t] = (await db.one(`SELECT COUNT(*)::int AS n FROM ${t}`)).n;
    }
    console.log('[db:seed] Seeded:', counts);
    console.log('\nDemo credentials');
    console.log('  Admin    :', ADMIN_EMAIL, '/', ADMIN_PASSWORD);
    console.log('  Driver   : rajesh.driver@lnct.ac.in / Driver@1234');
    console.log('  Student  : aditi.sharma@lnct.ac.in / Student@1234');

    await db.pool.end();
}

main().catch((err) => { console.error('[db:seed] failed:', err); process.exit(1); });
