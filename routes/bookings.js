import express from "express";
import { pool } from "../db.js";
import { auth } from "../middleware/auth.js";
import { v4 as uuid } from "uuid";

const router = express.Router();

/**
 * POST /api/bookings
 * body: { eventId, qty }
 */
router.post("/", auth, async (req, res) => {
  const client = await pool.connect();

  try {
    const { eventId, qty } = req.body;
    const q = Number(qty);

    if (!eventId || !q || q < 1 || q > 10) {
      return res.status(400).json({ message: "Invalid booking data" });
    }

    await client.query("BEGIN");

    // lock event row to prevent overbooking
    const eventRes = await client.query(
      "SELECT * FROM events WHERE id=$1 FOR UPDATE",
      [eventId]
    );

    if (eventRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Event not found" });
    }

    const event = eventRes.rows[0];

    if (event.available_tickets < q) {
      await client.query("ROLLBACK");
      return res.status(400).json({ message: "Not enough tickets available" });
    }

    const total = event.ticket_price * q;

    await client.query(
      `UPDATE events
       SET available_tickets = available_tickets - $1
       WHERE id=$2`,
      [q, eventId]
    );

    const bookingId = uuid();

    await client.query(
      `INSERT INTO bookings (id, user_id, event_id, qty, total_price)
       VALUES ($1,$2,$3,$4,$5)`,
      [bookingId, req.user.id, eventId, q, total]
    );

    await client.query("COMMIT");

    res.json({ message: "Booking successful", bookingId });
  } catch (err) {
    await client.query("ROLLBACK");
    res.status(500).json({ message: "Booking failed" });
  } finally {
    client.release();
  }
});

/**
 * GET /api/bookings/my
 */
router.get("/my", auth, async (req, res) => {
  try {
    const result = await pool.query(
      `
      SELECT 
        b.id,
        b.qty,
        b.total_price,
        b.booked_at,
        e.title,
        e.category,
        e.artist,
        e.city,
        e.address,
        e.poster_url,
        e.event_date,
        e.event_time,
        e.ticket_price
      FROM bookings b
      JOIN events e ON e.id = b.event_id
      WHERE b.user_id=$1
      ORDER BY b.booked_at DESC
      `,
      [req.user.id]
    );

    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch history" });
  }
});

export default router;
