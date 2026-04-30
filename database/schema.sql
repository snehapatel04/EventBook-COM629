-- EVENT MANAGEMENT BOOKING SYSTEM
-- Database Schema - PostgreSQL

DROP TABLE IF EXISTS payments CASCADE;
DROP TABLE IF EXISTS bookings CASCADE;
DROP TABLE IF EXISTS events CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS waitlist CASCADE;
DROP TABLE IF EXISTS event_reviews CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;

-- USERS TABLE

CREATE TABLE users (
    id              SERIAL PRIMARY KEY,
    name            VARCHAR(100)        NOT NULL,
    email           VARCHAR(150)        UNIQUE NOT NULL,
    password_hash   VARCHAR(255)        NOT NULL,
    role            VARCHAR(20)         NOT NULL DEFAULT 'attendee'
                        CHECK (role IN ('admin', 'organiser', 'attendee')),
    phone           VARCHAR(20),
    bio             TEXT,
    avatar_url      VARCHAR(500),
    is_active       BOOLEAN             NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMP           NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP           NOT NULL DEFAULT NOW()
);


-- EVENTS TABLE

CREATE TABLE events (
    id              SERIAL PRIMARY KEY,
    organiser_id    INTEGER             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title           VARCHAR(200)        NOT NULL,
    description     TEXT,
    category        VARCHAR(50)         DEFAULT 'general'
                        CHECK (category IN ('conference', 'workshop', 'concert',
                                            'sports', 'networking', 'general')),
    venue           VARCHAR(200)        NOT NULL,
    location        VARCHAR(200),
    event_date      DATE                NOT NULL,
    start_time      TIME                NOT NULL,
    end_time        TIME,
    capacity        INTEGER             NOT NULL CHECK (capacity > 0),
    price           NUMERIC(10, 2)      NOT NULL DEFAULT 0.00,
    image_url       VARCHAR(500),
    tags            TEXT,
    is_featured     BOOLEAN             NOT NULL DEFAULT FALSE,
    status          VARCHAR(20)         NOT NULL DEFAULT 'published'
                        CHECK (status IN ('draft', 'published', 'cancelled', 'completed')),
    created_at      TIMESTAMP           NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP           NOT NULL DEFAULT NOW()
);

-- BOOKINGS TABLE
-- Duplicate prevention handled in backend logic

CREATE TABLE bookings (
    id              SERIAL PRIMARY KEY,
    event_id        INTEGER             NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    attendee_id     INTEGER             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seats           INTEGER             NOT NULL DEFAULT 1 CHECK (seats > 0),
    status          VARCHAR(20)         NOT NULL DEFAULT 'confirmed'
                        CHECK (status IN ('pending', 'confirmed', 'cancelled')),
    booking_ref     VARCHAR(20)         UNIQUE NOT NULL,
    total_price     NUMERIC(10, 2)      NOT NULL DEFAULT 0.00,
    special_requests TEXT,
    booked_at       TIMESTAMP           NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP           NOT NULL DEFAULT NOW()
);


-- PAYMENTS TABLE

CREATE TABLE payments (
    id              SERIAL PRIMARY KEY,
    booking_id      INTEGER             NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    amount          NUMERIC(10, 2)      NOT NULL,
    currency        VARCHAR(5)          NOT NULL DEFAULT 'GBP',
    status          VARCHAR(20)         NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'completed', 'failed', 'refunded')),
    payment_method  VARCHAR(50)         DEFAULT 'card',
    card_last_four  VARCHAR(4),
    card_brand      VARCHAR(20),
    stripe_ref      VARCHAR(255),
    paid_at         TIMESTAMP,
    created_at      TIMESTAMP           NOT NULL DEFAULT NOW()
);


-- WAITLIST TABLE (Advanced Feature)
-- When event is full, users can join waitlist

CREATE TABLE waitlist (
    id              SERIAL PRIMARY KEY,
    event_id        INTEGER             NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id         INTEGER             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    seats_wanted    INTEGER             NOT NULL DEFAULT 1,
    position        INTEGER             NOT NULL,
    status          VARCHAR(20)         NOT NULL DEFAULT 'waiting'
                        CHECK (status IN ('waiting', 'notified', 'converted', 'expired')),
    joined_at       TIMESTAMP           NOT NULL DEFAULT NOW(),
    UNIQUE (event_id, user_id)
);


-- EVENT REVIEWS TABLE (Advanced Feature)
-- Attendees can rate and review events after

CREATE TABLE event_reviews (
    id              SERIAL PRIMARY KEY,
    event_id        INTEGER             NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id         INTEGER             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rating          INTEGER             NOT NULL CHECK (rating BETWEEN 1 AND 5),
    review_text     TEXT,
    created_at      TIMESTAMP           NOT NULL DEFAULT NOW(),
    UNIQUE (event_id, user_id)
);


-- NOTIFICATIONS TABLE (Advanced Feature)
-- In-app notifications for users

CREATE TABLE notifications (
    id              SERIAL PRIMARY KEY,
    user_id         INTEGER             NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type            VARCHAR(50)         NOT NULL,
    title           VARCHAR(200)        NOT NULL,
    message         TEXT                NOT NULL,
    is_read         BOOLEAN             NOT NULL DEFAULT FALSE,
    related_id      INTEGER,
    created_at      TIMESTAMP           NOT NULL DEFAULT NOW()
);

-- INDEXES

CREATE INDEX idx_events_organiser   ON events(organiser_id);
CREATE INDEX idx_events_date        ON events(event_date);
CREATE INDEX idx_events_status      ON events(status);
CREATE INDEX idx_events_category    ON events(category);
CREATE INDEX idx_events_featured    ON events(is_featured);
CREATE INDEX idx_bookings_event     ON bookings(event_id);
CREATE INDEX idx_bookings_attendee  ON bookings(attendee_id);
CREATE INDEX idx_bookings_ref       ON bookings(booking_ref);
CREATE INDEX idx_waitlist_event     ON waitlist(event_id);
CREATE INDEX idx_notifications_user ON notifications(user_id);
CREATE INDEX idx_reviews_event      ON event_reviews(event_id);

-- AUTO-UPDATE TIMESTAMP FUNCTION

CREATE OR REPLACE FUNCTION update_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated
    BEFORE UPDATE ON users
    FOR EACH ROW EXECUTE FUNCTION update_timestamp();

CREATE TRIGGER trg_events_updated
    BEFORE UPDATE ON events
    FOR EACH ROW EXECUTE FUNCTION update_timestamp();

CREATE TRIGGER trg_bookings_updated
    BEFORE UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION update_timestamp();


-- SEED DATA
-- ALL passwords = "password"

INSERT INTO users (name, email, password_hash, role, phone, bio) VALUES
('Admin User',      'admin@eventbook.com',  '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'admin',     '+44 7000 000001', 'System administrator'),
('Alice Organiser', 'alice@eventbook.com',  '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'organiser', '+44 7000 000002', 'Professional event organiser based in Southampton'),
('Bob Attendee',    'bob@eventbook.com',    '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'attendee',  '+44 7000 000003', 'Tech enthusiast and regular event goer'),
('Carol Attendee',  'carol@eventbook.com',  '$2b$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2.uheWG/igi', 'attendee',  '+44 7000 000004', 'Loves networking and learning new skills');

-- Events (all linked to alice@eventbook.com as organiser)
INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Tech Innovation Summit 2026',
  'A full-day conference exploring AI, cloud computing, and modern web development trends. Featuring 20 industry speakers, panel discussions, and networking sessions. Lunch and refreshments included.',
  'conference', 'Southampton Guildhall', 'Southampton, UK',
  '2026-06-15', '09:00', '17:00', 200, 49.99, TRUE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Web Development Workshop',
  'Hands-on workshop covering React, Node.js and PostgreSQL. Suitable for intermediate developers looking to build full-stack applications. All materials provided.',
  'workshop', 'Solent University Room A101', 'Southampton, UK',
  '2026-05-20', '10:00', '16:00', 30, 25.00, FALSE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Summer Networking Evening',
  'Informal networking evening for tech professionals and students in the Southampton area. Great opportunity to meet like-minded people. Refreshments provided.',
  'networking', 'The Harbour Hotel', 'Southampton, UK',
  '2026-07-01', '18:30', '21:00', 80, 0.00, FALSE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Photography Masterclass',
  'Learn professional photography techniques from award-winning industry experts. Covers composition, lighting, and post-processing. Bring your own camera.',
  'workshop', 'Southampton Arts Centre', 'Southampton, UK',
  '2026-08-10', '11:00', '15:00', 25, 35.00, FALSE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Startup Pitch Night',
  'Watch 10 exciting startups pitch their ideas to a panel of investors and industry experts. Networking drinks included. Great for entrepreneurs and investors alike.',
  'networking', 'Platform Southampton', 'Southampton, UK',
  '2026-09-05', '18:00', '21:30', 120, 10.00, TRUE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Live Jazz & Blues Night',
  'An unforgettable evening of live jazz and blues music featuring local and national artists. Full bar service and food available. Dress code: smart casual.',
  'concert', 'The Joiners Southampton', 'Southampton, UK',
  '2026-07-18', '19:30', '23:00', 150, 15.00, TRUE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  '5K Charity Fun Run',
  'Join us for a 5K charity run around Southampton Common raising money for local food banks. All fitness levels welcome. Race T-shirt and medal included in entry fee.',
  'sports', 'Southampton Common', 'Southampton, UK',
  '2026-06-28', '09:00', '12:00', 300, 5.00, FALSE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'AI & Machine Learning Bootcamp',
  'Intensive two-day bootcamp covering Python for ML, TensorFlow, neural networks, and real-world AI applications. Certificate of completion provided.',
  'workshop', 'Solent University Lab B204', 'Southampton, UK',
  '2026-10-03', '09:00', '17:00', 40, 75.00, TRUE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Digital Marketing Masterclass',
  'Learn SEO, social media strategy, paid advertising and content marketing from industry experts. Ideal for small business owners and marketing professionals.',
  'workshop', 'Southampton Science Park', 'Southampton, UK',
  '2026-11-12', '09:30', '16:30', 50, 45.00, FALSE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

INSERT INTO events (organiser_id, title, description, category, venue, location, event_date, start_time, end_time, capacity, price, is_featured, status)
SELECT id,
  'Community Sports Day',
  'Free community sports day featuring football, tennis, badminton and more. Open to all ages and abilities. Bring the whole family!',
  'sports', 'St Marys Stadium Grounds', 'Southampton, UK',
  '2026-08-22', '10:00', '16:00', 500, 0.00, FALSE, 'published'
FROM users WHERE email = 'alice@eventbook.com';

-- Verify seed worked
SELECT id, title, price, status, is_featured FROM events ORDER BY id;
SELECT id, name, email, role FROM users ORDER BY id;