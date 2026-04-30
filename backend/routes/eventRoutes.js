// ============================================
// Event Routes — CRUD + Search + Availability
// + Media Gallery + Video Preview
// + Past Event Highlights
// + Organiser Event Cancellation
// Author: Snehaben Patel | COM629 AE2
// ============================================
const express = require('express');
const router  = express.Router();
const path    = require('path');
const fs      = require('fs');
const multer  = require('multer');
const { body, validationResult } = require('express-validator');
const db      = require('../config/db');
const { authenticate, authorise } = require('../middleware/auth');

// ── Multer config ─────────────────────────────
// Uploads folder is outside OneDrive to avoid sync/permission conflicts
const UPLOAD_DIR = 'C:\\EventBookUploads\\events';

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    cb(null, UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
    cb(null, `event-${unique}${path.extname(file.originalname)}`);
  },
});

const fileFilter = (req, file, cb) => {
  const allowed = ['image/jpeg','image/jpg','image/png','image/webp','image/gif'];
  if (allowed.includes(file.mimetype)) cb(null, true);
  else cb(new Error('Only image files allowed'), false);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
});

// ── GET /api/events/organiser/my-events ──────
// MUST be before /:id
router.get(
  '/organiser/my-events',
  authenticate,
  authorise('organiser', 'admin'),
  async (req, res) => {
    try {
      const result = await db.query(
        `SELECT
           e.*,
           COUNT(DISTINCT b.id) AS total_bookings,
           COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats       ELSE 0 END), 0) AS total_seats_booked,
           COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.total_price ELSE 0 END), 0) AS total_revenue,
           e.capacity - COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats ELSE 0 END), 0) AS seats_available,
           COUNT(DISTINCT w.id) AS waitlist_count
         FROM events e
         LEFT JOIN bookings b ON b.event_id = e.id
         LEFT JOIN waitlist  w ON w.event_id = e.id AND w.status = 'waiting'
         WHERE e.organiser_id = $1
         GROUP BY e.id
         ORDER BY e.event_date DESC`,
        [req.user.id]
      );
      res.json(result.rows);
    } catch (err) {
      console.error('My events error:', err);
      res.status(500).json({ message: 'Server error.' });
    }
  }
);

// ── GET /api/events/featured ─────────────────
router.get('/featured', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT
         e.id, e.title, e.description, e.category, e.venue,
         e.location, e.event_date, e.start_time, e.end_time,
         e.capacity, e.price, e.image_url, e.is_featured,
         u.name AS organiser_name,
         e.capacity - COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats ELSE 0 END), 0) AS seats_available,
         ROUND(COALESCE(AVG(r.rating), 0), 1) AS avg_rating,
         COUNT(DISTINCT r.id) AS review_count
       FROM events e
       JOIN users u ON u.id = e.organiser_id
       LEFT JOIN bookings b ON b.event_id = e.id
       LEFT JOIN event_reviews r ON r.event_id = e.id
       WHERE e.status = 'published' AND e.is_featured = TRUE
         AND e.event_date >= CURRENT_DATE
       GROUP BY e.id, u.name
       ORDER BY e.event_date ASC
       LIMIT 6`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('Featured events error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── GET /api/events ──────────────────────────
router.get('/', async (req, res) => {
  const { category, search, date, price_max, page = 1, limit = 12 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);

  try {
    const conditions = ["e.status = 'published'"];
    const params = [];
    let p = 1;

    if (category && category !== 'all') {
      conditions.push(`e.category = $${p++}`);
      params.push(category);
    }
    if (search && search.trim() !== '') {
      conditions.push(
        `(e.title ILIKE $${p} OR e.description ILIKE $${p+1} OR e.venue ILIKE $${p+2})`
      );
      params.push(`%${search.trim()}%`, `%${search.trim()}%`, `%${search.trim()}%`);
      p += 3;
    }
    if (date && date.trim() !== '') {
      conditions.push(`e.event_date = $${p++}`);
      params.push(date);
    }
    if (price_max && !isNaN(parseFloat(price_max))) {
      conditions.push(`e.price <= $${p++}`);
      params.push(parseFloat(price_max));
    }

    const whereClause = 'WHERE ' + conditions.join(' AND ');

    const countResult = await db.query(
      `SELECT COUNT(DISTINCT e.id) FROM events e ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].count);

    const result = await db.query(
      `SELECT
         e.id, e.title, e.description, e.category, e.venue,
         e.location, e.event_date, e.start_time, e.end_time,
         e.capacity, e.price, e.image_url, e.is_featured, e.status,
         u.name AS organiser_name,
         u.id   AS organiser_id,
         e.capacity - COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats ELSE 0 END), 0) AS seats_available,
         ROUND(COALESCE(AVG(r.rating), 0), 1) AS avg_rating,
         COUNT(DISTINCT r.id) AS review_count
       FROM events e
       JOIN users u ON u.id = e.organiser_id
       LEFT JOIN bookings b ON b.event_id = e.id
       LEFT JOIN event_reviews r ON r.event_id = e.id
       ${whereClause}
       GROUP BY e.id, u.name, u.id
       ORDER BY e.is_featured DESC, e.event_date ASC
       LIMIT $${p} OFFSET $${p+1}`,
      [...params, parseInt(limit), offset]
    );

    res.json({
      events: result.rows,
      pagination: {
        total,
        page:       parseInt(page),
        limit:      parseInt(limit),
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (err) {
    console.error('Get events error:', err);
    res.status(500).json({ message: 'Server error fetching events.' });
  }
});

// ── GET /api/events/:id ──────────────────────
router.get('/:id', async (req, res) => {
  const eventId = parseInt(req.params.id);
  if (isNaN(eventId)) return res.status(400).json({ message: 'Invalid event ID.' });

  try {
    const result = await db.query(
      `SELECT
         e.*,
         u.name  AS organiser_name,
         u.email AS organiser_email,
         e.capacity - COALESCE(SUM(CASE WHEN b.status='confirmed' THEN b.seats ELSE 0 END), 0) AS seats_available,
         ROUND(COALESCE(AVG(r.rating), 0), 1) AS avg_rating,
         COUNT(DISTINCT r.id) AS review_count
       FROM events e
       JOIN users u ON u.id = e.organiser_id
       LEFT JOIN bookings b ON b.event_id = e.id
       LEFT JOIN event_reviews r ON r.event_id = e.id
       WHERE e.id = $1
       GROUP BY e.id, u.name, u.email`,
      [eventId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Event not found.' });
    }

    const reviews = await db.query(
      `SELECT r.id, r.rating, r.review_text, r.created_at, u.name AS reviewer_name
       FROM event_reviews r
       JOIN users u ON u.id = r.user_id
       WHERE r.event_id = $1
       ORDER BY r.created_at DESC`,
      [eventId]
    );

    const media = await db.query(
      `SELECT * FROM event_media
       WHERE event_id = $1
       ORDER BY is_past_event ASC, display_order ASC`,
      [eventId]
    );

    res.json({
      ...result.rows[0],
      reviews: reviews.rows,
      media:   media.rows,
    });
  } catch (err) {
    console.error('Get event error:', err);
    res.status(500).json({ message: 'Server error fetching event.' });
  }
});

// ── POST /api/events ─────────────────────────
router.post(
  '/',
  authenticate,
  authorise('organiser', 'admin'),
  [
    body('title').trim().notEmpty().withMessage('Title is required'),
    body('venue').trim().notEmpty().withMessage('Venue is required'),
    body('event_date').isDate().withMessage('Valid event date required'),
    body('start_time').notEmpty().withMessage('Start time is required'),
    body('capacity').isInt({ min: 1 }).withMessage('Capacity must be at least 1'),
    body('price').isFloat({ min: 0 }).withMessage('Price must be 0 or more'),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });

    const {
      title, description, category, venue, location,
      event_date, start_time, end_time, capacity, price,
      image_url, tags, is_featured, video_url, past_event_note,
    } = req.body;

    try {
      const result = await db.query(
        `INSERT INTO events
           (organiser_id, title, description, category, venue, location,
            event_date, start_time, end_time, capacity, price,
            image_url, tags, is_featured, video_url, past_event_note)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         RETURNING *`,
        [
          req.user.id, title, description || null,
          category || 'general', venue, location || null,
          event_date, start_time, end_time || null,
          parseInt(capacity), parseFloat(price) || 0,
          image_url || null, tags || null, is_featured || false,
          video_url || null, past_event_note || null,
        ]
      );

      await db.query(
        `INSERT INTO notifications (user_id, type, title, message, related_id)
         VALUES ($1,'event_created','Event Created',$2,$3)`,
        [req.user.id, `Your event "${title}" has been published.`, result.rows[0].id]
      );

      res.status(201).json({ message: 'Event created successfully.', event: result.rows[0] });
    } catch (err) {
      console.error('Create event error:', err);
      res.status(500).json({ message: 'Server error creating event.' });
    }
  }
);

// ── PUT /api/events/:id ──────────────────────
router.put('/:id', authenticate, authorise('organiser', 'admin'), async (req, res) => {
  const eventId = parseInt(req.params.id);
  if (isNaN(eventId)) return res.status(400).json({ message: 'Invalid event ID.' });

  const {
    title, description, category, venue, location,
    event_date, start_time, end_time, capacity, price,
    status, tags, video_url, past_event_note,
  } = req.body;

  try {
    const check = await db.query('SELECT organiser_id FROM events WHERE id=$1', [eventId]);
    if (check.rows.length === 0) return res.status(404).json({ message: 'Event not found.' });
    if (check.rows[0].organiser_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorised.' });
    }

    const result = await db.query(
      `UPDATE events SET
         title           = COALESCE($1,  title),
         description     = COALESCE($2,  description),
         category        = COALESCE($3,  category),
         venue           = COALESCE($4,  venue),
         location        = COALESCE($5,  location),
         event_date      = COALESCE($6,  event_date),
         start_time      = COALESCE($7,  start_time),
         end_time        = COALESCE($8,  end_time),
         capacity        = COALESCE($9,  capacity),
         price           = COALESCE($10, price),
         status          = COALESCE($11, status),
         tags            = COALESCE($12, tags),
         video_url       = COALESCE($13, video_url),
         past_event_note = COALESCE($14, past_event_note)
       WHERE id = $15
       RETURNING *`,
      [title, description, category, venue, location,
       event_date, start_time, end_time, capacity, price,
       status, tags, video_url, past_event_note, eventId]
    );

    res.json({ message: 'Event updated.', event: result.rows[0] });
  } catch (err) {
    console.error('Update event error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── DELETE /api/events/:id ───────────────────
router.delete('/:id', authenticate, authorise('organiser', 'admin'), async (req, res) => {
  const eventId = parseInt(req.params.id);
  if (isNaN(eventId)) return res.status(400).json({ message: 'Invalid event ID.' });

  try {
    const check = await db.query('SELECT organiser_id FROM events WHERE id=$1', [eventId]);
    if (check.rows.length === 0) return res.status(404).json({ message: 'Event not found.' });
    if (check.rows[0].organiser_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorised.' });
    }
    await db.query('DELETE FROM events WHERE id=$1', [eventId]);
    res.json({ message: 'Event deleted.' });
  } catch (err) {
    console.error('Delete event error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── PUT /api/events/:id/cancel ────────────────
// Organiser cancels an event:
// 1. Marks event as cancelled
// 2. Cancels all confirmed bookings
// 3. Marks all payments as refunded
// 4. Sends notification to every affected attendee
router.put(
  '/:id/cancel',
  authenticate,
  authorise('organiser', 'admin'),
  async (req, res) => {
    const eventId = parseInt(req.params.id);
    if (isNaN(eventId)) return res.status(400).json({ message: 'Invalid event ID.' });

    const { cancellation_reason } = req.body;

    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');

      // Check ownership
      const eventCheck = await client.query(
        'SELECT * FROM events WHERE id = $1 FOR UPDATE',
        [eventId]
      );
      if (eventCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Event not found.' });
      }

      const event = eventCheck.rows[0];

      if (event.organiser_id !== req.user.id && req.user.role !== 'admin') {
        await client.query('ROLLBACK');
        return res.status(403).json({ message: 'Not authorised to cancel this event.' });
      }

      if (event.status === 'cancelled') {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'Event is already cancelled.' });
      }

      // Step 1 — Cancel the event
      await client.query(
        `UPDATE events SET status = 'cancelled' WHERE id = $1`,
        [eventId]
      );

      // Step 2 — Get all confirmed bookings for this event
      const bookingsResult = await client.query(
        `SELECT b.*, u.name AS attendee_name, u.email AS attendee_email
         FROM bookings b
         JOIN users u ON u.id = b.attendee_id
         WHERE b.event_id = $1 AND b.status = 'confirmed'`,
        [eventId]
      );
      const affectedBookings = bookingsResult.rows;

      // Step 3 — Cancel all confirmed bookings
      await client.query(
        `UPDATE bookings SET status = 'cancelled'
         WHERE event_id = $1 AND status = 'confirmed'`,
        [eventId]
      );

      // Step 4 — Refund all payments
      await client.query(
        `UPDATE payments SET status = 'refunded'
         WHERE booking_id IN (
           SELECT id FROM bookings WHERE event_id = $1
         )`,
        [eventId]
      );

      // Step 5 — Notify every affected attendee
      for (const booking of affectedBookings) {
        const reason = cancellation_reason
          ? ` Reason: ${cancellation_reason}`
          : '';
        await client.query(
          `INSERT INTO notifications
             (user_id, type, title, message, related_id)
           VALUES ($1, 'event_cancelled', 'Event Cancelled', $2, $3)`,
          [
            booking.attendee_id,
            `Unfortunately, "${event.title}" has been cancelled by the organiser.${reason} Your booking (${booking.booking_ref}) has been automatically cancelled and your payment refunded.`,
            eventId,
          ]
        );
      }

      // Step 6 — Notify organiser themselves
      await client.query(
        `INSERT INTO notifications
           (user_id, type, title, message, related_id)
         VALUES ($1, 'event_cancelled', 'Event Cancelled', $2, $3)`,
        [
          req.user.id,
          `You have cancelled "${event.title}". ${affectedBookings.length} booking(s) were automatically cancelled and refunded.`,
          eventId,
        ]
      );

      await client.query('COMMIT');

      res.json({
        message: `Event "${event.title}" cancelled successfully.`,
        affected_bookings: affectedBookings.length,
        refunds_processed: affectedBookings.filter(b => parseFloat(b.total_price) > 0).length,
      });

    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Cancel event error:', err);
      res.status(500).json({ message: 'Server error cancelling event.' });
    } finally {
      client.release();
    }
  }
);

// ── POST /api/events/:id/media ────────────────
router.post(
  '/:id/media',
  authenticate,
  authorise('organiser', 'admin'),
  upload.array('photos', 10),
  async (req, res) => {
    const eventId = parseInt(req.params.id);
    if (isNaN(eventId)) return res.status(400).json({ message: 'Invalid event ID.' });

    try {
      const check = await db.query('SELECT organiser_id FROM events WHERE id=$1', [eventId]);
      if (check.rows.length === 0) return res.status(404).json({ message: 'Event not found.' });
      if (check.rows[0].organiser_id !== req.user.id && req.user.role !== 'admin') {
        return res.status(403).json({ message: 'Not authorised.' });
      }

      const { is_past_event = false, captions = [] } = req.body;
      const files = req.files;
      if (!files || files.length === 0) {
        return res.status(400).json({ message: 'No files uploaded.' });
      }

      const orderResult = await db.query(
        `SELECT COALESCE(MAX(display_order),0) AS max_order FROM event_media WHERE event_id=$1`,
        [eventId]
      );
      let order = parseInt(orderResult.rows[0].max_order);

      const inserted = [];
      for (let i = 0; i < files.length; i++) {
        const file    = files[i];
        const caption = Array.isArray(captions) ? captions[i] : captions;
        // Store URL path so frontend can load via /uploads/events/filename
        const url     = `/uploads/events/${file.filename}`;
        const result  = await db.query(
          `INSERT INTO event_media
             (event_id, media_type, url, caption, is_past_event, display_order, uploaded_by)
           VALUES ($1,'image',$2,$3,$4,$5,$6)
           RETURNING *`,
          [eventId, url, caption || null, is_past_event === 'true', ++order, req.user.id]
        );
        inserted.push(result.rows[0]);
      }

      res.status(201).json({ message: `${inserted.length} photo(s) uploaded.`, media: inserted });
    } catch (err) {
      console.error('Media upload error:', err);
      res.status(500).json({ message: 'Server error uploading media.' });
    }
  }
);

// ── POST /api/events/:id/video ────────────────
router.post('/:id/video', authenticate, authorise('organiser', 'admin'), async (req, res) => {
  const eventId = parseInt(req.params.id);
  if (isNaN(eventId)) return res.status(400).json({ message: 'Invalid event ID.' });

  const { video_url, past_event_note, is_past_event = false, caption } = req.body;
  if (!video_url) return res.status(400).json({ message: 'video_url is required.' });

  let embedUrl = video_url;
  const ytMatch    = video_url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  const vimeoMatch = video_url.match(/vimeo\.com\/(\d+)/);
  if (ytMatch)    embedUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
  if (vimeoMatch) embedUrl = `https://player.vimeo.com/video/${vimeoMatch[1]}`;

  try {
    const check = await db.query('SELECT organiser_id FROM events WHERE id=$1', [eventId]);
    if (check.rows.length === 0) return res.status(404).json({ message: 'Event not found.' });
    if (check.rows[0].organiser_id !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorised.' });
    }

    const mediaResult = await db.query(
      `INSERT INTO event_media
         (event_id, media_type, url, caption, is_past_event, display_order, uploaded_by)
       VALUES ($1,'video',$2,$3,$4,0,$5)
       RETURNING *`,
      [eventId, embedUrl, caption || 'Event Preview', is_past_event === 'true', req.user.id]
    );

    if (past_event_note) {
      await db.query(
        `UPDATE events SET past_event_note=$1 WHERE id=$2`,
        [past_event_note, eventId]
      );
    }

    res.status(201).json({ message: 'Video added.', media: mediaResult.rows[0], embed_url: embedUrl });
  } catch (err) {
    console.error('Video add error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── DELETE /api/events/:id/media/:mediaId ─────
router.delete('/:id/media/:mediaId', authenticate, authorise('organiser', 'admin'), async (req, res) => {
  try {
    const media = await db.query('SELECT * FROM event_media WHERE id=$1', [req.params.mediaId]);
    if (media.rows.length === 0) return res.status(404).json({ message: 'Media not found.' });
    if (media.rows[0].media_type === 'image') {
      // Delete from new uploads location outside OneDrive
      const filename = path.basename(media.rows[0].url);
      const filePath = path.join(UPLOAD_DIR, filename);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    await db.query('DELETE FROM event_media WHERE id=$1', [req.params.mediaId]);
    res.json({ message: 'Media deleted.' });
  } catch (err) {
    console.error('Delete media error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── POST /api/events/:id/reviews ─────────────
router.post('/:id/reviews', authenticate, authorise('attendee'), async (req, res) => {
  const eventId = parseInt(req.params.id);
  const { rating, review_text } = req.body;
  if (!rating || rating < 1 || rating > 5) {
    return res.status(400).json({ message: 'Rating must be between 1 and 5.' });
  }
  try {
    const attended = await db.query(
      `SELECT id FROM bookings WHERE event_id=$1 AND attendee_id=$2 AND status='confirmed'`,
      [eventId, req.user.id]
    );
    if (attended.rows.length === 0) {
      return res.status(403).json({ message: 'You can only review events you have booked.' });
    }
    const result = await db.query(
      `INSERT INTO event_reviews (event_id, user_id, rating, review_text)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (event_id, user_id)
       DO UPDATE SET rating=$3, review_text=$4
       RETURNING *`,
      [eventId, req.user.id, rating, review_text || null]
    );
    res.status(201).json({ message: 'Review submitted.', review: result.rows[0] });
  } catch (err) {
    console.error('Review error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── POST /api/events/:id/waitlist ─────────────
router.post('/:id/waitlist', authenticate, authorise('attendee'), async (req, res) => {
  const eventId = parseInt(req.params.id);
  const { seats_wanted = 1 } = req.body;
  try {
    const posResult = await db.query(
      `SELECT COALESCE(MAX(position),0)+1 AS next_pos FROM waitlist WHERE event_id=$1`,
      [eventId]
    );
    const position = posResult.rows[0].next_pos;
    await db.query(
      `INSERT INTO waitlist (event_id, user_id, seats_wanted, position)
       VALUES ($1,$2,$3,$4) ON CONFLICT (event_id, user_id) DO NOTHING`,
      [eventId, req.user.id, seats_wanted, position]
    );
    await db.query(
      `INSERT INTO notifications (user_id, type, title, message, related_id)
       VALUES ($1,'waitlist_joined','Added to Waitlist',$2,$3)`,
      [req.user.id, `You are #${position} on the waitlist.`, eventId]
    );
    res.status(201).json({ message: `Added to waitlist at position #${position}.`, position });
  } catch (err) {
    console.error('Waitlist error:', err);
    res.status(500).json({ message: 'Server error.' });
  }
});

// ── GET /api/events/:id/waitlist-position ─────
router.get('/:id/waitlist-position', authenticate, async (req, res) => {
  const eventId = parseInt(req.params.id);
  try {
    const result = await db.query(
      `SELECT position, status, joined_at FROM waitlist WHERE event_id=$1 AND user_id=$2`,
      [eventId, req.user.id]
    );
    if (result.rows.length === 0) return res.json({ on_waitlist: false });
    res.json({ on_waitlist: true, ...result.rows[0] });
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
});

module.exports = router;