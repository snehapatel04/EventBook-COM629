// ============================================
// Booking Routes
// - Free events: book instantly
// - Paid events: require payment details
// - Notifications on booking/cancellation
// - Waitlist promotion on cancellation
// Author: Snehaben Patel | COM629 AE2
// ============================================
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticate, authorise } = require('../middleware/auth');
const generateBookingRef = require('../utils/generateRef');
const nodemailer = require('nodemailer');
require('dotenv').config();

// ── Email transporter ─────────────────────────
const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: parseInt(process.env.EMAIL_PORT),
  auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
});

async function sendConfirmationEmail(toEmail, toName, event, booking) {
  try {
    await transporter.sendMail({
      from: `"EventBook" <${process.env.EMAIL_USER}>`,
      to: toEmail,
      subject: `Booking Confirmed: ${event.title}`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
          <div style="background:#6366f1;padding:24px;border-radius:8px 8px 0 0;">
            <h1 style="color:white;margin:0;">🎟️ Booking Confirmed!</h1>
          </div>
          <div style="background:#f8fafc;padding:24px;border-radius:0 0 8px 8px;">
            <p>Hi <strong>${toName}</strong>,</p>
            <p>Your booking for <strong>${event.title}</strong> is confirmed.</p>
            <table style="width:100%;border-collapse:collapse;margin:16px 0;">
              <tr style="background:#e0e7ff;"><td style="padding:10px;font-weight:bold;">Reference</td><td style="padding:10px;font-family:monospace;">${booking.booking_ref}</td></tr>
              <tr><td style="padding:10px;font-weight:bold;">Date</td><td style="padding:10px;">${new Date(event.event_date).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</td></tr>
              <tr style="background:#e0e7ff;"><td style="padding:10px;font-weight:bold;">Venue</td><td style="padding:10px;">${event.venue}</td></tr>
              <tr><td style="padding:10px;font-weight:bold;">Seats</td><td style="padding:10px;">${booking.seats}</td></tr>
              <tr style="background:#e0e7ff;"><td style="padding:10px;font-weight:bold;">Total</td><td style="padding:10px;color:#6366f1;font-weight:bold;">${parseFloat(booking.total_price)===0?'FREE':'£'+parseFloat(booking.total_price).toFixed(2)}</td></tr>
            </table>
            <p style="color:#64748b;font-size:0.9rem;">Thank you for booking with EventBook!</p>
          </div>
        </div>`,
    });
  } catch (e) {
    console.error('Email error (non-fatal):', e.message);
  }
}

function validateCardDetails(cardDetails) {
  const { card_number, expiry_month, expiry_year, cvv, cardholder_name } = cardDetails;
  if (!cardholder_name || cardholder_name.trim().length < 2) return 'Cardholder name is required.';
  const clean = card_number.replace(/\s/g, '');
  if (!/^\d{16}$/.test(clean)) return 'Card number must be 16 digits.';
  const month = parseInt(expiry_month);
  const year  = parseInt(expiry_year);
  if (isNaN(month) || month < 1 || month > 12) return 'Invalid expiry month.';
  const fullYear = year < 100 ? 2000 + year : year;
  const now = new Date();
  if (fullYear < now.getFullYear() || (fullYear === now.getFullYear() && month < now.getMonth() + 1))
    return 'Card has expired.';
  if (!/^\d{3,4}$/.test(cvv)) return 'CVV must be 3 or 4 digits.';
  if (clean.startsWith('0000')) return 'Card was declined. Please use a different card.';
  return null;
}

function detectCardBrand(number) {
  const n = number.replace(/\s/g, '');
  if (/^4/.test(n))          return 'Visa';
  if (/^5[1-5]/.test(n))     return 'Mastercard';
  if (/^3[47]/.test(n))      return 'Amex';
  if (/^6(?:011|5)/.test(n)) return 'Discover';
  return 'Card';
}

// ── GET /api/bookings/dashboard/stats ────────
// Must be before /:id routes
router.get('/dashboard/stats', authenticate, authorise('organiser', 'admin'), async (req, res) => {
  try {
    const stats = await db.query(
      `SELECT
         COUNT(DISTINCT e.id)                                              AS total_events,
         COUNT(DISTINCT b.id)                                              AS total_bookings,
         COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.total_price ELSE 0 END), 0) AS total_revenue,
         COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats       ELSE 0 END), 0) AS total_attendees,
         COUNT(DISTINCT CASE WHEN b.status='cancelled' THEN b.id END)     AS cancelled_bookings
       FROM events e
       LEFT JOIN bookings b ON b.event_id = e.id
       WHERE e.organiser_id = $1`,
      [req.user.id]
    );

    const recentBookings = await db.query(
      `SELECT
         b.booking_ref, b.seats, b.total_price, b.booked_at, b.status,
         u.name AS attendee_name,
         e.title AS event_title, e.event_date
       FROM bookings b
       JOIN users u ON u.id = b.attendee_id
       JOIN events e ON e.id = b.event_id
       WHERE e.organiser_id = $1
       ORDER BY b.booked_at DESC
       LIMIT 8`,
      [req.user.id]
    );

    // Revenue by event for chart
    const revenueByEvent = await db.query(
      `SELECT
         e.title,
         COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.total_price ELSE 0 END), 0) AS revenue,
         COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats ELSE 0 END), 0) AS attendees
       FROM events e
       LEFT JOIN bookings b ON b.event_id = e.id
       WHERE e.organiser_id = $1
       GROUP BY e.id, e.title
       ORDER BY revenue DESC
       LIMIT 6`,
      [req.user.id]
    );

    res.json({
      stats:          stats.rows[0],
      recentBookings: recentBookings.rows,
      revenueByEvent: revenueByEvent.rows,
    });
  } catch (err) {
    console.error('Dashboard stats error:', err);
    res.status(500).json({ message: 'Server error fetching dashboard stats.' });
  }
});

// ── GET /api/bookings/my-bookings ────────────
router.get('/my-bookings', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT
         b.id, b.booking_ref, b.seats, b.status,
         b.total_price, b.booked_at, b.special_requests,
         e.id AS event_id, e.title AS event_title, e.event_date,
         e.start_time, e.venue, e.location, e.category, e.image_url,
         p.card_last_four, p.card_brand, p.status AS payment_status,
         CASE WHEN er.id IS NOT NULL THEN true ELSE false END AS has_reviewed
       FROM bookings b
       JOIN events e ON e.id = b.event_id
       LEFT JOIN payments p ON p.booking_id = b.id
       LEFT JOIN event_reviews er ON er.event_id = e.id AND er.user_id = b.attendee_id
       WHERE b.attendee_id = $1
       ORDER BY b.booked_at DESC`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error('My bookings error:', err);
    res.status(500).json({ message: 'Server error fetching bookings.' });
  }
});

// ── GET /api/bookings/notifications ──────────
// Get unread notifications for current user
router.get('/notifications', authenticate, async (req, res) => {
  try {
    const result = await db.query(
      `SELECT * FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 20`,
      [req.user.id]
    );
    const unreadCount = result.rows.filter(n => !n.is_read).length;
    res.json({ notifications: result.rows, unread_count: unreadCount });
  } catch (err) {
    res.status(500).json({ message: 'Server error fetching notifications.' });
  }
});

// ── PUT /api/bookings/notifications/read-all ─
router.put('/notifications/read-all', authenticate, async (req, res) => {
  try {
    await db.query(
      `UPDATE notifications SET is_read = TRUE WHERE user_id = $1`,
      [req.user.id]
    );
    res.json({ message: 'All notifications marked as read.' });
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── GET /api/bookings/event/:eventId ─────────
router.get('/event/:eventId', authenticate, authorise('organiser', 'admin'), async (req, res) => {
  try {
    const eventCheck = await db.query('SELECT organiser_id FROM events WHERE id = $1', [req.params.eventId]);
    if (eventCheck.rows.length === 0) return res.status(404).json({ message: 'Event not found.' });
    if (eventCheck.rows[0].organiser_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorised.' });
    }

    const result = await db.query(
      `SELECT
         b.id, b.booking_ref, b.seats, b.status,
         b.total_price, b.booked_at, b.special_requests,
         u.name AS attendee_name, u.email AS attendee_email, u.phone,
         p.card_brand, p.card_last_four, p.status AS payment_status
       FROM bookings b
       JOIN users u ON u.id = b.attendee_id
       LEFT JOIN payments p ON p.booking_id = b.id
       WHERE b.event_id = $1
       ORDER BY b.booked_at ASC`,
      [req.params.eventId]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('Event bookings error:', err);
    res.status(500).json({ message: 'Server error fetching event bookings.' });
  }
});

// ── POST /api/bookings ───────────────────────
// Main booking endpoint
router.post('/', authenticate, authorise('attendee', 'admin'), async (req, res) => {
  const { event_id, seats = 1, card_details, special_requests } = req.body;

  if (!event_id) return res.status(400).json({ message: 'event_id is required.' });
  const seatsNum = parseInt(seats);
  if (isNaN(seatsNum) || seatsNum < 1) return res.status(400).json({ message: 'seats must be a positive integer.' });
  if (seatsNum > 10) return res.status(400).json({ message: 'Maximum 10 seats per booking.' });

  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');

    const eventResult = await client.query(
      `SELECT * FROM events WHERE id = $1 AND status = 'published' FOR UPDATE`,
      [event_id]
    );
    if (eventResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Event not found or not available.' });
    }

    const event = eventResult.rows[0];
    const isPaid = parseFloat(event.price) > 0;

    if (isPaid) {
      if (!card_details) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'Payment details are required for paid events.', requires_payment: true });
      }
      const cardError = validateCardDetails(card_details);
      if (cardError) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: cardError });
      }
    }

    // Check for existing active booking
    const existingBooking = await client.query(
      `SELECT id, seats FROM bookings WHERE event_id=$1 AND attendee_id=$2 AND status='confirmed'`,
      [event_id, req.user.id]
    );
    if (existingBooking.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: `You already have an active booking for this event (${existingBooking.rows[0].seats} seat(s)). Cancel it first to rebook.`,
      });
    }

    // Check seats available
    const seatsResult = await client.query(
      `SELECT COALESCE(SUM(seats),0) AS booked FROM bookings WHERE event_id=$1 AND status='confirmed'`,
      [event_id]
    );
    const seatsAvailable = event.capacity - parseInt(seatsResult.rows[0].booked);
    if (seatsNum > seatsAvailable) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: `Only ${seatsAvailable} seat(s) available.`,
        seats_available: seatsAvailable,
      });
    }

    // Create booking
    const booking_ref = generateBookingRef();
    const total_price = parseFloat(event.price) * seatsNum;

    const bookingResult = await client.query(
      `INSERT INTO bookings (event_id, attendee_id, seats, status, booking_ref, total_price, special_requests)
       VALUES ($1,$2,$3,'confirmed',$4,$5,$6) RETURNING *`,
      [event_id, req.user.id, seatsNum, booking_ref, total_price, special_requests || null]
    );
    const booking = bookingResult.rows[0];

    // Create payment record
    const cardLastFour = isPaid ? card_details.card_number.replace(/\s/g,'').slice(-4) : null;
    const cardBrand    = isPaid ? detectCardBrand(card_details.card_number) : null;

    await client.query(
      `INSERT INTO payments (booking_id, amount, currency, status, payment_method, card_last_four, card_brand, paid_at)
       VALUES ($1,$2,'GBP','completed','card',$3,$4,$5)`,
      [booking.id, total_price, cardLastFour, cardBrand, new Date()]
    );

    // Create notification
    await client.query(
      `INSERT INTO notifications (user_id, type, title, message, related_id)
       VALUES ($1,'booking_confirmed','Booking Confirmed',$2,$3)`,
      [
        req.user.id,
        `Your booking for "${event.title}" is confirmed. Ref: ${booking_ref}`,
        event_id,
      ]
    );

    await client.query('COMMIT');

    // Send email (non-blocking)
    const userResult = await db.query('SELECT name, email FROM users WHERE id=$1', [req.user.id]);
    const user = userResult.rows[0];
    sendConfirmationEmail(user.email, user.name, event, booking);

    res.status(201).json({
      message: isPaid
        ? `Payment successful! Booking confirmed for ${seatsNum} seat(s).`
        : `Booking confirmed for ${seatsNum} seat(s)!`,
      booking: {
        ...booking,
        event_title:    event.title,
        event_date:     event.event_date,
        venue:          event.venue,
        card_last_four: cardLastFour,
        card_brand:     cardBrand,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Booking error:', err);
    res.status(500).json({ message: 'Server error processing booking.' });
  } finally {
    client.release();
  }
});

// ── PUT /api/bookings/:id/cancel ─────────────
router.put('/:id/cancel', authenticate, async (req, res) => {
  try {
    const check = await db.query('SELECT * FROM bookings WHERE id=$1', [req.params.id]);
    if (check.rows.length === 0) return res.status(404).json({ message: 'Booking not found.' });

    const booking = check.rows[0];
    if (booking.attendee_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorised to cancel this booking.' });
    }
    if (booking.status === 'cancelled') {
      return res.status(400).json({ message: 'Booking is already cancelled.' });
    }

    const eventResult = await db.query('SELECT event_date, title FROM events WHERE id=$1', [booking.event_id]);
    const event = eventResult.rows[0];
    const hoursUntil = (new Date(event.event_date) - new Date()) / (1000 * 60 * 60);
    if (hoursUntil < 24) {
      return res.status(400).json({ message: 'Cancellations not allowed within 24 hours of the event.' });
    }

    // Cancel booking
    const result = await db.query(
      `UPDATE bookings SET status='cancelled' WHERE id=$1 RETURNING *`,
      [req.params.id]
    );

    // Refund payment
    await db.query(`UPDATE payments SET status='refunded' WHERE booking_id=$1`, [req.params.id]);

    // Notify user
    await db.query(
      `INSERT INTO notifications (user_id, type, title, message, related_id)
       VALUES ($1,'booking_cancelled','Booking Cancelled',$2,$3)`,
      [
        req.user.id,
        `Your booking for "${event.title}" has been cancelled. Ref: ${booking.booking_ref}`,
        booking.event_id,
      ]
    );

    // Check waitlist and notify next person
    const waitlistNext = await db.query(
      `SELECT w.*, u.name, u.email FROM waitlist w
       JOIN users u ON u.id = w.user_id
       WHERE w.event_id=$1 AND w.status='waiting'
       ORDER BY w.position ASC LIMIT 1`,
      [booking.event_id]
    );

    if (waitlistNext.rows.length > 0) {
      const next = waitlistNext.rows[0];
      await db.query(
        `UPDATE waitlist SET status='notified' WHERE id=$1`,
        [next.id]
      );
      await db.query(
        `INSERT INTO notifications (user_id, type, title, message, related_id)
         VALUES ($1,'waitlist_available','Spot Available!',$2,$3)`,
        [
          next.user_id,
          `A spot opened up for "${event.title}"! Log in and book now before it fills up.`,
          booking.event_id,
        ]
      );
    }

    res.json({ message: 'Booking cancelled successfully.', booking: result.rows[0] });
  } catch (err) {
    console.error('Cancel booking error:', err);
    res.status(500).json({ message: 'Server error cancelling booking.' });
  }
});

module.exports = router;