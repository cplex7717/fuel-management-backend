const express = require('express');
const multer = require('multer');
const path = require('path');
const { pool } = require('../db/database');

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, '..', 'uploads')),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `voucher_${Date.now()}${ext}`);
  },
});
const upload = multer({ storage });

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

// GET /api/vouchers/pending-for-station/:stationId
router.get('/pending-for-station/:stationId', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT * FROM vouchers WHERE station_id = $1 AND status IN ('issued', 'reissued') ORDER BY issued_at ASC`,
    [req.params.stationId]
  );
  res.json({ vouchers: rows.map(voucherToJson) });
});

// GET /api/vouchers/by-code/:code
router.get('/by-code/:code', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM vouchers WHERE UPPER(code) = UPPER($1)', [req.params.code]);
  if (rows.length === 0) return res.status(404).json({ error: 'No voucher found with that code.' });
  res.json({ voucher: voucherToJson(rows[0]) });
});

// GET /api/vouchers  (Manager: all vouchers, for reports)
router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM vouchers ORDER BY issued_at DESC');
  res.json({ vouchers: rows.map(voucherToJson) });
});

// POST /api/vouchers/:id/accept
router.post('/:id/accept', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM vouchers WHERE id = $1', [req.params.id]);
  const voucher = rows[0];
  if (!voucher) return res.status(404).json({ error: 'Voucher not found.' });

  await pool.query("UPDATE vouchers SET status = 'accepted' WHERE id = $1", [req.params.id]);
  await pool.query("UPDATE requests SET status = 'station_accepted' WHERE id = $1", [voucher.request_id]);

  res.json({ message: 'Accepted.' });
});

// POST /api/vouchers/:id/decline
router.post('/:id/decline', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM vouchers WHERE id = $1', [req.params.id]);
  const voucher = rows[0];
  if (!voucher) return res.status(404).json({ error: 'Voucher not found.' });

  await pool.query("UPDATE vouchers SET status = 'declined_by_station' WHERE id = $1", [req.params.id]);
  await pool.query("UPDATE requests SET status = 'rerouted' WHERE id = $1", [voucher.request_id]);

  res.json({ message: 'Declined.' });
});

// POST /api/vouchers/:id/redeem  (multipart/form-data with a 'photo' file field)
router.post('/:id/redeem', upload.single('photo'), async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM vouchers WHERE id = $1', [req.params.id]);
  const voucher = rows[0];
  if (!voucher) return res.status(404).json({ error: 'Voucher not found.' });
  if (voucher.status === 'redeemed') {
    return res.status(400).json({ error: 'This voucher has already been redeemed.' });
  }

  const { mileage, quantitySupplied, chargePerLitre, redeemedBy, driverReport } = req.body;
  const now = new Date().toISOString();
  const imageUrl = req.file ? `/uploads/${req.file.filename}` : null;

  await pool.query(
    `UPDATE vouchers SET status = 'redeemed', mileage = $1, quantity_supplied = $2, charge_per_litre = $3,
      voucher_image_url = $4, redeemed_at = $5, redeemed_by = $6, driver_report = $7
     WHERE id = $8`,
    [Number(mileage), Number(quantitySupplied), Number(chargePerLitre), imageUrl, now, redeemedBy, driverReport || null, req.params.id]
  );

  await pool.query("UPDATE requests SET status = 'fulfilled' WHERE id = $1", [voucher.request_id]);

  const updated = await pool.query('SELECT * FROM vouchers WHERE id = $1', [req.params.id]);
  res.json({ voucher: voucherToJson(updated.rows[0]) });
});

module.exports = router;
