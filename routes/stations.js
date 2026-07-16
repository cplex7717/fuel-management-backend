const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/database');

const router = express.Router();

function stationToJson(row) {
  return {
    id: row.id,
    name: row.name,
    location: row.location,
    contact_phone: row.contact_phone,
    manager_id: row.manager_id,
    is_active: !!row.is_active,
  };
}

// GET /api/stations
router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM stations');
  res.json({ stations: rows.map(stationToJson) });
});

// POST /api/stations  (Admin: add new station)
router.post('/', async (req, res) => {
  const { name, location, contactPhone, managerId } = req.body;
  const id = uuidv4();

  await pool.query(
    `INSERT INTO stations (id, name, location, contact_phone, manager_id, is_active)
     VALUES ($1, $2, $3, $4, $5, 1)`,
    [id, name.trim(), location.trim(), contactPhone || null, managerId || null]
  );

  const { rows } = await pool.query('SELECT * FROM stations WHERE id = $1', [id]);
  res.status(201).json({ station: stationToJson(rows[0]) });
});

// PATCH /api/stations/:id/active
router.patch('/:id/active', async (req, res) => {
  const { isActive } = req.body;
  const result = await pool.query('UPDATE stations SET is_active = $1 WHERE id = $2', [isActive ? 1 : 0, req.params.id]);
  if (result.rowCount === 0) {
    return res.status(404).json({ error: 'Station not found.' });
  }
  res.json({ message: 'Updated.' });
});

module.exports = router;
