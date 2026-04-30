// ============================================
// Booking Reference Generator
// Produces e.g. "EVT-A3F9-2026"
// ============================================
const { v4: uuidv4 } = require('uuid');

function generateBookingRef() {
  const part = uuidv4().split('-')[0].toUpperCase();
  const year = new Date().getFullYear();
  return `EVT-${part}-${year}`;
}

module.exports = generateBookingRef;