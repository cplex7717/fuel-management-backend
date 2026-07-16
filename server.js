const express = require('express');
const cors = require('cors');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const { initSchema } = require('./db/database');

const authRoutes = require('./routes/auth');
const stationRoutes = require('./routes/stations');
const requestRoutes = require('./routes/requests');
const voucherRoutes = require('./routes/vouchers');
const reportsApiRoutes = require('./routes/reports_api');


const app = express();
const PORT = process.env.PORT || 3000;

// Ensure the uploads folder exists (for voucher photos)
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

app.use(cors()); // Allows your Flutter app (running on a different port/origin) to call this server
app.use(express.json());
app.use(session({
  secret: 'fuel-management-reports-secret', // fine for local/testing use
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 8 * 60 * 60 * 1000 }, // 8 hour login session
}));
app.use('/uploads', express.static(uploadsDir)); // Serves uploaded voucher photos

app.use('/api/auth', authRoutes);
app.use('/api/stations', stationRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/vouchers', voucherRoutes);
app.use('/api/reports', reportsApiRoutes);

app.get('/api/status', (req, res) => {
  res.json({ message: 'Fuel Management App backend is running.' });
});

// ---------------------------------------------------------------------
// Serves the Flutter web build (put the contents of `flutter build web`
// into the `public` folder) so any user role can use the full app from
// a plain browser at the server's root URL — not just the /reports pages.
// ---------------------------------------------------------------------
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

// Fallback for Flutter web's client-side routing: any GET request that
// isn't an API/reports/uploads path and doesn't match a real file gets
// index.html, so the Flutter app can handle the route itself.
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/reports') || req.path.startsWith('/uploads')) {
    return next();
  }
  const indexPath = path.join(publicDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send('Flutter web build not found yet. Run "flutter build web" and copy build/web contents into the backend\'s public folder.');
  }
});

async function start() {
  await initSchema();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Fuel Management backend running on http://localhost:${PORT}`);
    console.log(`Accessible on your local network at http://<your-ip-address>:${PORT}`);
  });
}

start().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
