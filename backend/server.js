// ============================================
// EventBook — Main Server Entry Point
// ============================================
const express = require('express');
const cors    = require('cors');
const path    = require('path');
const rateLimit = require('express-rate-limit');
require('dotenv').config();

const authRoutes    = require('./routes/authRoutes');
const eventRoutes   = require('./routes/eventRoutes');
const bookingRoutes = require('./routes/bookingRoutes');

const app = express();

// ── CORS ──────────────────────────────────────
app.use(cors({
  origin: [
    'http://localhost:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3000',
    'http://127.0.0.1:3001',
  ],
  credentials: true,
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Serve uploaded images as static files ─────
// Photos are stored outside OneDrive to avoid sync/permission conflicts.
// They are served at /uploads/events/<filename> as before,
// so no changes are needed in EventDetail.js or anywhere else.
app.use('/uploads/events', express.static('C:\\EventBookUploads\\events'));

// ── Rate Limiting ─────────────────────────────
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { message: 'Too many requests.' },
});
app.use('/api/', limiter);

// ── Routes ────────────────────────────────────
app.use('/api/auth',     authRoutes);
app.use('/api/events',   eventRoutes);
app.use('/api/bookings', bookingRoutes);

// ── Root ──────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    message: '🎟️ EventBook API',
    status: 'running',
    version: '1.0.0',
    endpoints: {
      auth:     '/api/auth',
      events:   '/api/events',
      bookings: '/api/bookings',
      health:   '/api/health',
    },
  });
});

// ── Health Check ──────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// ── 404 ───────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ message: 'Route not found.' });
});

// ── Error Handler ─────────────────────────────
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.stack);
  res.status(500).json({ message: 'Internal server error.' });
});

// ── Start ─────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 EventBook server running on port ${PORT}`);
  console.log(`📡 Environment: ${process.env.NODE_ENV}`);
  console.log(`📁 Uploads served at: http://localhost:${PORT}/uploads/events`);
});

module.exports = app;


