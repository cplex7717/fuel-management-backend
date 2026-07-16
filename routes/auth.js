const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/database');

const router = express.Router();

function userToJson(row) {
  return {
    id: row.id,
    company_id: row.company_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    supervisor_id: row.supervisor_id,
    station_id: row.station_id,
    is_active: !!row.is_active,
    created_at: row.created_at,
  };
}

// POST /api/auth/login
router.post('/login', async (req, res) => {
  const { companyId, password } = req.body;
  if (!companyId || !password) {
    return res.status(400).json({ error: 'companyId and password are required.' });
  }

  const { rows } = await pool.query('SELECT * FROM users WHERE company_id = $1', [companyId.trim()]);
  const user = rows[0];
  if (!user) {
    return res.status(404).json({ error: 'No account found with that Company ID.' });
  }
  if (user.password !== password) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated.' });
  }

  res.json({ user: userToJson(user) });
});

// POST /api/auth/send-otp
router.post('/send-otp', async (req, res) => {
  const { companyId, contact } = req.body;
  const { rows } = await pool.query('SELECT * FROM users WHERE company_id = $1', [companyId?.trim()]);
  const user = rows[0];
  if (!user) {
    return res.status(404).json({ error: 'No account found with that Company ID.' });
  }
  if (user.email !== contact?.trim() && user.phone !== contact?.trim()) {
    return res.status(400).json({ error: 'That phone/email does not match our records.' });
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  await pool.query(
    `INSERT INTO otp_codes (company_id, code, expires_at) VALUES ($1, $2, $3)
     ON CONFLICT (company_id) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at`,
    [user.company_id, code, expiresAt]
  );

  console.log(`MOCK OTP for ${user.company_id}: ${code}`);
  res.json({ message: 'OTP sent.' });
});

// POST /api/auth/verify-otp
router.post('/verify-otp', async (req, res) => {
  const { companyId, otp } = req.body;
  const { rows } = await pool.query('SELECT * FROM otp_codes WHERE company_id = $1', [companyId?.trim()]);
  const row = rows[0];

  if (!row || row.code !== otp?.trim()) {
    return res.status(400).json({ error: 'Invalid or expired code.' });
  }
  if (new Date(row.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Code has expired.' });
  }

  res.json({ message: 'OTP verified.' });
});

// POST /api/auth/reset-password
router.post('/reset-password', async (req, res) => {
  const { companyId, newPassword } = req.body;
  const { rows } = await pool.query('SELECT * FROM users WHERE company_id = $1', [companyId?.trim()]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Account no longer exists.' });
  }

  await pool.query('UPDATE users SET password = $1 WHERE company_id = $2', [newPassword, companyId.trim()]);
  await pool.query('DELETE FROM otp_codes WHERE company_id = $1', [companyId.trim()]);

  res.json({ message: 'Password reset successfully.' });
});

// GET /api/auth/users  (Admin: list all)
router.get('/users', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM users');
  res.json({ users: rows.map(userToJson) });
});

// GET /api/auth/users/drivers-for-supervisor/:supervisorId
router.get('/users/drivers-for-supervisor/:supervisorId', async (req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM users WHERE role = 'driver' AND supervisor_id = $1",
    [req.params.supervisorId]
  );
  res.json({ users: rows.map(userToJson) });
});

// POST /api/auth/users  (Admin: create new user)
router.post('/users', async (req, res) => {
  const { companyId, name, email, phone, role, supervisorId, stationId, password } = req.body;

  if (!password || password.trim().length < 4) {
    return res.status(400).json({ error: 'Password must be at least 4 characters.' });
  }

  const existing = await pool.query('SELECT id FROM users WHERE company_id = $1', [companyId?.trim()]);
  if (existing.rows.length > 0) {
    return res.status(409).json({ error: 'A user with this Company ID already exists.' });
  }

  const id = uuidv4();
  const now = new Date().toISOString();

  await pool.query(
    `INSERT INTO users (id, company_id, name, email, phone, role, supervisor_id, station_id, is_active, password, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $10)`,
    [id, companyId.trim(), name.trim(), email.trim(), phone || null, role, supervisorId || null, stationId || null, password.trim(), now]
  );

  const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
  res.status(201).json({ user: userToJson(rows[0]) });
});

// PATCH /api/auth/users/:id/active
router.patch('/users/:id/active', async (req, res) => {
  const { isActive } = req.body;
  const result = await pool.query('UPDATE users SET is_active = $1 WHERE id = $2', [isActive ? 1 : 0, req.params.id]);
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'User not found.' });
  }
  res.json({ message: 'Updated.' });
});

module.exports = router;
