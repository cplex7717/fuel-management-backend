const { Pool } = require('pg');

// ---------------------------------------------------------------------
// Connection: uses a single DATABASE_URL environment variable, which is
// exactly what Supabase, Render, Railway, Neon etc. all give you when
// you create a Postgres database on their free tier.
//
// Locally, set it in a .env file or your terminal, e.g.:
//   DATABASE_URL=postgresql://postgres:password@localhost:5432/fuel_app
//
// On Supabase: Project Settings -> Database -> Connection string (URI)
// ---------------------------------------------------------------------
const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.error('ERROR: DATABASE_URL environment variable is not set.');
  console.error('Set it to your Postgres connection string before starting the server.');
  process.exit(1);
}

const pool = new Pool({
  connectionString,
  ssl: connectionString.includes('localhost') ? false : { rejectUnauthorized: false },
});

// ---------------------------------------------------------------------
// Schema setup — runs once at startup. Safe to run every time the
// server starts: CREATE TABLE IF NOT EXISTS won't touch existing data.
// ---------------------------------------------------------------------
async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      company_id TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      role TEXT NOT NULL,
      supervisor_id TEXT,
      station_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      password TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      contact_phone TEXT,
      manager_id TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS requests (
      id TEXT PRIMARY KEY,
      driver_id TEXT NOT NULL,
      driver_name TEXT NOT NULL,
      liters_requested DOUBLE PRECISION NOT NULL,
      vehicle_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      request_type TEXT NOT NULL DEFAULT 'refuel',
      requested_station_id TEXT NOT NULL,
      current_station_id TEXT NOT NULL,
      station_changed_by_manager INTEGER NOT NULL DEFAULT 0,
      station_history TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending',
      approved_by TEXT,
      requested_at TEXT NOT NULL,
      approved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      request_id TEXT NOT NULL,
      driver_id TEXT NOT NULL,
      station_id TEXT NOT NULL,
      liters DOUBLE PRECISION NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued',
      issued_at TEXT NOT NULL,
      mileage DOUBLE PRECISION,
      quantity_supplied DOUBLE PRECISION,
      charge_per_litre DOUBLE PRECISION,
      voucher_image_url TEXT,
      redeemed_at TEXT,
      redeemed_by TEXT,
      driver_report TEXT
    );

    CREATE TABLE IF NOT EXISTS otp_codes (
      company_id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `);

  // Migration safety net: add driver_report if an older table exists without it.
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'vouchers' AND column_name = 'driver_report'
      ) THEN
        ALTER TABLE vouchers ADD COLUMN driver_report TEXT;
      END IF;
    END $$;
  `);

  // Migration safety net: add request_type if an older table exists without it.
  await pool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'requests' AND column_name = 'request_type'
      ) THEN
        ALTER TABLE requests ADD COLUMN request_type TEXT NOT NULL DEFAULT 'refuel';
      END IF;
    END $$;
  `);

  // Seed data — only runs if the users table is empty.
  const { rows } = await pool.query('SELECT COUNT(*) AS count FROM users');
  if (Number(rows[0].count) === 0) {
    const now = new Date().toISOString();

    await pool.query(
      `INSERT INTO stations (id, name, location, contact_phone, manager_id, is_active) VALUES
       ('s001', 'Accra Central Station', 'Accra', NULL, 'u003', 1),
       ('s002', 'Kumasi Ridge Station', 'Kumasi', NULL, NULL, 1),
       ('s003', 'Takoradi Harbour Station', 'Takoradi', NULL, NULL, 1)`
    );

    const users = [
      ['u001', 'DRV-001', 'Kwame Mensah', 'kwame.mensah@example.com', '+233201234567', 'driver', 'u002', null],
      ['u002', 'OPM-001', 'Ama Boateng', 'ama.boateng@example.com', '+233209876543', 'operational_manager', null, null],
      ['u003', 'STN-001', 'Kofi Asante', 'kofi.asante@example.com', '+233207654321', 'station_manager', null, 's001'],
      ['u004', 'MGR-001', 'Efua Owusu', 'efua.owusu@example.com', '+233551122334', 'manager', null, null],
      ['u005', 'ADM-001', 'Yaw Darko', 'yaw.darko@example.com', '+233244556677', 'admin', null, null],
      ['u006', 'DRV-002', 'Abena Owusu', 'abena.owusu@example.com', '+233202345678', 'driver', 'u002', null],
    ];

    for (const [id, companyId, name, email, phone, role, supervisorId, stationId] of users) {
      await pool.query(
        `INSERT INTO users (id, company_id, name, email, phone, role, supervisor_id, station_id, is_active, password, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 'password123', $9)`,
        [id, companyId, name, email, phone, role, supervisorId, stationId, now]
      );
    }

    console.log('Database seeded with 6 test users and 3 stations.');
  }

  const licenseRow = await pool.query("SELECT value FROM settings WHERE key = 'license_activated'");
  if (licenseRow.rows.length === 0) {
    await pool.query("INSERT INTO settings (key, value) VALUES ('license_activated', 'false')");
  }
}

module.exports = { pool, initSchema };
