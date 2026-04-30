const express = require("express");
const router = express.Router();
const pool = require("../db");

// book event
router.post("/book", async (req, res) => {
 try {
   const { user_id, event_id } = req.body;

   const booking = await pool.query(
     "INSERT INTO bookings(user_id,event_id,status) VALUES($1,$2,'confirmed') RETURNING *",
     [user_id, event_id]
   );

   res.json(booking.rows[0]);
 } catch (err) {
   console.error(err.message);
 }
});

module.exports = router;