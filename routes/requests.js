const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../db/database');

const router = express.Router();

function requestToJson(row) {
  return {
    id: row.id,
    driver_id: row.driver_id,
    driver_name: row.driver_name,
    liters_requested: row.liters_requested,
    vehicle_id: row.vehicle_id,
    reason: row.reason,
    request_type: row.request_type,
    requested_station_id: row.requested_station_id,
    current_station_id: row.current_station_id,
    station_changed_by_manager: !!row.station_changed_by_manager,
    station_history: JSON.parse(row.station_history),
    status: row.status,
    approved_by: row.approved_by,
    requested_at: row.requested_at,
    approved_at: row.approved_at,
  };
}

function generateVoucherCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function voucherToJson(row) {
  return {
    id: row.id,
    code: row.code,
    request_id: row.request_id,
    driver_id: row.driver_id,
    station_id: row.station_id,
    liters: row.liters,
    status: row.status,
    issued_at: row.issued_at,
    mileage: row.mileage,
    quantity_supplied: row.quantity_supplied,
    charge_per_litre: row.charge_per_litre,
    voucher_image_url: row.voucher_image_url,
    redeemed_at: row.redeemed_at,
    redeemed_by: row.redeemed_by,
    driver_report: row.driver_report,
  };
}

// POST /api/requests  (Driver: submit new request)
router.post('/', async (req, res) => {
  const { driverId, driverName, litersRequested, vehicleId, reason, stationId, requestType } = req.body;
  const id = uuidv4();
  const now = new Date().toISOString();

  await pool.query(
    `INSERT INTO requests (id, driver_id, driver_name, liters_requested, vehicle_id, reason, request_type,
      requested_station_id, current_station_id, station_history, status, requested_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', $11)`,
    [id, driverId, driverName, litersRequested, vehicleId, reason, requestType || 'refuel', stationId, stationId, JSON.stringify([stationId]), now]
  );

  const { rows } = await pool.query('SELECT * FROM requests WHERE id = $1', [id]);
  res.status(201).json({ request: requestToJson(rows[0]) });
});

// GET /api/requests/driver/:driverId
router.get('/driver/:driverId', async (req, res) => {
  const { rows } = await pool.query(
    'SELECT * FROM requests WHERE driver_id = $1 ORDER BY requested_at DESC',
    [req.params.driverId]
  );
  res.json({ requests: rows.map(requestToJson) });
});

// GET /api/requests/pending?driverIds=id1,id2,id3
router.get('/pending', async (req, res) => {
  if (req.query.all === 'true') {
    const { rows } = await pool.query(`SELECT * FROM requests WHERE status = 'pending' ORDER BY requested_at ASC`);
    return res.json({ requests: rows.map(requestToJson) });
  }

  const driverIds = (req.query.driverIds || '').split(',').filter(Boolean);
  if (driverIds.length === 0) return res.json({ requests: [] });

  const { rows } = await pool.query(
    `SELECT * FROM requests WHERE status = 'pending' AND driver_id = ANY($1::text[]) ORDER BY requested_at ASC`,
    [driverIds]
  );
  res.json({ requests: rows.map(requestToJson) });
});

// GET /api/requests/rerouted?driverIds=id1,id2,id3  (or ?all=true for every driver)
router.get('/rerouted', async (req, res) => {
  if (req.query.all === 'true') {
    const { rows } = await pool.query(`SELECT * FROM requests WHERE status = 'rerouted' ORDER BY requested_at ASC`);
    return res.json({ requests: rows.map(requestToJson) });
  }

  const driverIds = (req.query.driverIds || '').split(',').filter(Boolean);
  if (driverIds.length === 0) return res.json({ requests: [] });

  const { rows } = await pool.query(
    `SELECT * FROM requests WHERE status = 'rerouted' AND driver_id = ANY($1::text[]) ORDER BY requested_at ASC`,
    [driverIds]
  );
  res.json({ requests: rows.map(requestToJson) });
});

// GET /api/requests/awaiting-station?driverIds=id1,id2,id3  (or ?all=true for every driver)
router.get('/awaiting-station', async (req, res) => {
  if (req.query.all === 'true') {
    const { rows } = await pool.query(
      `SELECT * FROM requests WHERE status IN ('station_pending', 'station_accepted') ORDER BY requested_at ASC`
    );
    return res.json({ requests: rows.map(requestToJson) });
  }

  const driverIds = (req.query.driverIds || '').split(',').filter(Boolean);
  if (driverIds.length === 0) return res.json({ requests: [] });

  const { rows } = await pool.query(
    `SELECT * FROM requests WHERE status IN ('station_pending', 'station_accepted') AND driver_id = ANY($1::text[]) ORDER BY requested_at ASC`,
    [driverIds]
  );
  res.json({ requests: rows.map(requestToJson) });
});

// GET /api/requests  (Manager: all requests, for reports)
router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM requests ORDER BY requested_at DESC');
  res.json({ requests: rows.map(requestToJson) });
});

// POST /api/requests/:id/approve
router.post('/:id/approve', async (req, res) => {
  const { approvedByManagerId, newStationId, newLiters } = req.body;
  const { rows } = await pool.query('SELECT * FROM requests WHERE id = $1', [req.params.id]);
  const request = rows[0];

  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (request.status !== 'pending') {
    return res.status(400).json({ error: 'This request has already been processed.' });
  }

  const finalStationId = newStationId || request.current_station_id;
  const stationChanged = newStationId && newStationId !== request.current_station_id;
  const history = JSON.parse(request.station_history);
  if (stationChanged) history.push(finalStationId);
  const now = new Date().toISOString();

  // Manager may optionally adjust the litres at approval time — if not
  // provided, the driver's originally requested amount is kept unchanged.
  const finalLiters = (newLiters !== undefined && newLiters !== null && newLiters !== '')
    ? Number(newLiters)
    : request.liters_requested;

  await pool.query(
    `UPDATE requests SET current_station_id = $1, station_changed_by_manager = $2, station_history = $3,
      status = 'station_pending', approved_by = $4, approved_at = $5, liters_requested = $6
     WHERE id = $7`,
    [finalStationId, stationChanged ? 1 : 0, JSON.stringify(history), approvedByManagerId, now, finalLiters, req.params.id]
  );

  const voucherId = uuidv4();
  const code = generateVoucherCode();
  await pool.query(
    `INSERT INTO vouchers (id, code, request_id, driver_id, station_id, liters, status, issued_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'issued', $7)`,
    [voucherId, code, request.id, request.driver_id, finalStationId, finalLiters, now]
  );

  const voucherResult = await pool.query('SELECT * FROM vouchers WHERE id = $1', [voucherId]);
  res.json({ voucher: voucherToJson(voucherResult.rows[0]) });
});

// POST /api/requests/:id/reject
router.post('/:id/reject', async (req, res) => {
  const { rejectedByManagerId } = req.body;
  const now = new Date().toISOString();

  const result = await pool.query(
    `UPDATE requests SET status = 'rejected', approved_by = $1, approved_at = $2 WHERE id = $3`,
    [rejectedByManagerId, now, req.params.id]
  );

  if (result.rowCount === 0) return res.status(404).json({ error: 'Request not found.' });
  res.json({ message: 'Rejected.' });
});

// POST /api/requests/:id/reroute
router.post('/:id/reroute', async (req, res) => {
  const { newStationId } = req.body;
  const { rows } = await pool.query('SELECT * FROM requests WHERE id = $1', [req.params.id]);
  const request = rows[0];

  if (!request) return res.status(404).json({ error: 'Request not found.' });
  if (request.status === 'fulfilled') {
    return res.status(400).json({ error: 'This request is already fulfilled and locked.' });
  }

  const history = JSON.parse(request.station_history);
  history.push(newStationId);
  const now = new Date().toISOString();

  await pool.query(
    `UPDATE requests SET current_station_id = $1, station_changed_by_manager = 1, station_history = $2, status = 'station_pending'
     WHERE id = $3`,
    [newStationId, JSON.stringify(history), req.params.id]
  );

  const voucherId = uuidv4();
  const code = generateVoucherCode();
  await pool.query(
    `INSERT INTO vouchers (id, code, request_id, driver_id, station_id, liters, status, issued_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'reissued', $7)`,
    [voucherId, code, request.id, request.driver_id, newStationId, request.liters_requested, now]
  );

  const voucherResult = await pool.query('SELECT * FROM vouchers WHERE id = $1', [voucherId]);
  res.json({ voucher: voucherToJson(voucherResult.rows[0]) });
});

module.exports = router;
