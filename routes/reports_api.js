const express = require('express');
const ExcelJS = require('exceljs');
const { pool } = require('../db/database');

const router = express.Router();

function resolveDateRange(query) {
  const now = new Date();
  const preset = query.range || 'all';
  let from = query.from ? new Date(query.from) : null;
  let to = query.to ? new Date(query.to) : null;

  if (!from && !to) {
    if (preset === 'today') {
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    } else if (preset === 'week') {
      const day = now.getDay();
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - day);
      to = now;
    } else if (preset === 'month') {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = now;
    } else if (preset === 'year') {
      from = new Date(now.getFullYear(), 0, 1);
      to = now;
    }
  } else if (to) {
    to = new Date(to.getFullYear(), to.getMonth(), to.getDate(), 23, 59, 59);
  }

  return { from, to };
}

function inRangeFactory(from, to) {
  return (dateStr) => {
    if (!from && !to) return true;
    const d = new Date(dateStr);
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  };
}

// GET /api/reports/transactions/export?range=&from=&to=
router.get('/transactions/export', async (req, res) => {
  const { from, to } = resolveDateRange(req.query);
  const inRange = inRangeFactory(from, to);

  const allRequests = (await pool.query('SELECT * FROM requests')).rows;
  const allVouchers = (await pool.query('SELECT * FROM vouchers')).rows;
  const stations = (await pool.query('SELECT * FROM stations')).rows;
  const users = (await pool.query('SELECT * FROM users')).rows;

  const stationById = Object.fromEntries(stations.map(s => [s.id, s]));
  const userById = Object.fromEntries(users.map(u => [u.id, u]));
  const requestById = Object.fromEntries(allRequests.map(r => [r.id, r]));

  const redeemedVouchers = allVouchers
    .filter(v => v.status === 'redeemed' && inRange(v.redeemed_at))
    .sort((a, b) => new Date(b.redeemed_at) - new Date(a.redeemed_at));

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Fuel Management App';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Transaction Report');

  sheet.columns = [
    { header: 'Supplier Station', key: 'station', width: 22 },
    { header: 'Vehicle No', key: 'vehicle', width: 16 },
    { header: 'Mileage', key: 'mileage', width: 12 },
    { header: 'Quantity Requested', key: 'qtyRequested', width: 18 },
    { header: 'Fuel Issued By', key: 'issuedBy', width: 20 },
    { header: 'Fuel Received By', key: 'receivedBy', width: 20 },
    { header: 'Quantity Supplied', key: 'qtySupplied', width: 18 },
    { header: 'Charge Per Unit (GHS)', key: 'charge', width: 18 },
    { header: 'Price (GHS)', key: 'price', width: 14 },
    { header: 'Approved By', key: 'approvedBy', width: 20 },
    { header: 'Driver Report', key: 'driverReport', width: 30 },
    { header: 'Redeemed At', key: 'redeemedAt', width: 20 },
    { header: 'Photo', key: 'photo', width: 30 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEFEF' } };

  redeemedVouchers.forEach(v => {
    const request = requestById[v.request_id];
    const station = stationById[v.station_id];
    const approvedByUser = request && request.approved_by ? userById[request.approved_by] : null;
    const price = (v.quantity_supplied || 0) * (v.charge_per_litre || 0);

    sheet.addRow({
      station: station ? station.name : v.station_id,
      vehicle: request ? request.vehicle_id : '—',
      mileage: v.mileage ?? '',
      qtyRequested: request ? request.liters_requested : '',
      issuedBy: v.redeemed_by || '—',
      receivedBy: request ? request.driver_name : '—',
      qtySupplied: v.quantity_supplied ?? '',
      charge: v.charge_per_litre ?? '',
      price: Number(price.toFixed(2)),
      approvedBy: approvedByUser ? approvedByUser.name : (request?.approved_by || '—'),
      driverReport: v.driver_report || '—',
      redeemedAt: v.redeemed_at ? new Date(v.redeemed_at).toLocaleString() : '',
      photo: v.voucher_image_url
        ? { text: 'View Photo', hyperlink: `${req.protocol}://${req.get('host')}${v.voucher_image_url}` }
        : 'No photo',
    });
  });

  sheet.getColumn('photo').eachCell((cell, rowNumber) => {
    if (rowNumber > 1 && cell.value && cell.value.hyperlink) {
      cell.font = { color: { argb: 'FF1565C0' }, underline: true };
    }
  });

  const totalQty = redeemedVouchers.reduce((sum, v) => sum + (v.quantity_supplied || 0), 0);
  const totalPrice = redeemedVouchers.reduce((sum, v) => sum + ((v.quantity_supplied || 0) * (v.charge_per_litre || 0)), 0);

  sheet.addRow({});
  const totalsRow = sheet.addRow({
    qtySupplied: Number(totalQty.toFixed(1)),
    price: Number(totalPrice.toFixed(2)),
    issuedBy: 'TOTALS',
  });
  totalsRow.font = { bold: true };

  const filename = `transaction_report_${new Date().toISOString().split('T')[0]}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

  await workbook.xlsx.write(res);
  res.end();
});

module.exports = router;
