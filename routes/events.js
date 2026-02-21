import express from "express";
import { pool } from "../db.js";
import jwt from "jsonwebtoken";
import { v4 as uuid } from "uuid";
import sgMail from "@sendgrid/mail";

sgMail.setApiKey(process.env.SENDGRID_API_KEY);


const router = express.Router();

/**
 * GET /api/events
 * query: search, category, city
 */
router.get("/", async (req, res) => {
  try {
    const { search = "", category = "All", city = "All" } = req.query;

    let q = `SELECT * FROM events WHERE 1=1`;
    const params = [];
    let i = 1;

    if (search.trim()) {
      q += ` AND (LOWER(title) LIKE $${i} OR LOWER(artist) LIKE $${i} OR LOWER(city) LIKE $${i})`;
      params.push(`%${search.toLowerCase()}%`);
      i++;
    }

    if (category !== "All") {
      q += ` AND category=$${i}`;
      params.push(category);
      i++;
    }

    if (city !== "All") {
      q += ` AND city=$${i}`;
      params.push(city);
      i++;
    }

    q += ` ORDER BY created_at DESC`;

    const result = await pool.query(q, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch events" });
  }
});

/**
 * GET /api/events/cities  (dynamic)
 */
router.get("/cities", async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT DISTINCT city FROM events ORDER BY city ASC"
    );
    res.json(result.rows.map((r) => r.city));
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch cities" });
  }
});

/**
 * GET /api/events/:id
 */
router.get("/:id", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM events WHERE id=$1", [
      req.params.id
    ]);
    if (result.rows.length === 0)
      return res.status(404).json({ message: "Event not found" });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ message: "Failed to fetch event" });
  }
});

/**
 * GET /api/events/nearby?lat=..&lng=..&radius=20
 * Simple distance calc (Haversine)
 */
router.get("/nearby/list", async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const radius = Number(req.query.radius || 20);

    if (!lat || !lng) {
      return res.status(400).json({ message: "lat and lng required" });
    }

    const result = await pool.query(
      `SELECT * FROM events
       WHERE latitude IS NOT NULL AND longitude IS NOT NULL`
    );

    const toRad = (x) => (x * Math.PI) / 180;

    const events = result.rows
      .map((e) => {
        const R = 6371;
        const dLat = toRad(e.latitude - lat);
        const dLng = toRad(e.longitude - lng);
        const a =
          Math.sin(dLat / 2) ** 2 +
          Math.cos(toRad(lat)) *
            Math.cos(toRad(e.latitude)) *
            Math.sin(dLng / 2) ** 2;
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const dist = R * c;

        return { ...e, distance_km: dist };
      })
      .filter((e) => e.distance_km <= radius)
      .sort((a, b) => a.distance_km - b.distance_km);

    res.json(events);
  } catch (err) {
    res.status(500).json({ message: "Nearby fetch failed" });
  }
});

router.post("/:id/book", async (req, res) => {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : null;

    if (!token) {
      return res.status(401).json({ message: "Login required" });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ message: "Invalid or expired token" });
    }

    const userId = decoded.id;
    const eventId = req.params.id;
    const qty = Number(req.body.qty || 1);

    if (!qty || qty < 1 || qty > 10) {
      return res.status(400).json({ message: "Invalid qty (1 to 10)" });
    }

    // Get event
    const ev = await pool.query("SELECT * FROM events WHERE id=$1", [eventId]);
    if (ev.rows.length === 0) {
      return res.status(404).json({ message: "Event not found" });
    }

    const event = ev.rows[0];

    if (event.available_tickets < qty) {
      return res.status(400).json({ message: "Not enough tickets available" });
    }

    const total = Number(event.ticket_price) * qty;
    const bookingId = uuid();

    // Insert booking
    const booking = await pool.query(
      `INSERT INTO bookings (id, user_id, event_id, qty, total_price)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [bookingId, userId, eventId, qty, total]
    );

    // Reduce tickets
    await pool.query(
      `UPDATE events
       SET available_tickets = available_tickets - $1
       WHERE id=$2`,
      [qty, eventId]
    );

    // ✅ GET USER EMAIL
    // Get user name also
const userRes = await pool.query(
  "SELECT email, name FROM users WHERE id=$1",
  [userId]
);

const user = userRes.rows[0];

await sgMail.send({
  to: user.email,
  from: process.env.FROM_EMAIL,
  subject: `🎟️ Ticket Confirmation - ${event.title}`,
  html: `
    <div style="font-family:Arial;padding:20px">
      <h2>🎉 Booking Confirmed!</h2>

      <img src="${event.poster_url}" width="300" style="border-radius:12px"/>

      <h3>${event.title}</h3>

      <p><b>Name:</b> ${user.name}</p>
      <p><b>Category:</b> ${event.category}</p>
      <p><b>Artist/Host:</b> ${event.artist}</p>
      <p><b>Location:</b> ${event.address}, ${event.city}</p>
      <p><b>Date:</b> ${event.event_date}</p>
      <p><b>Time:</b> ${event.event_time}</p>
      <p><b>Quantity:</b> ${qty}</p>
      <p><b>Total Paid:</b> ₹${total}</p>

      <hr/>
      <p>Thank you for booking with <b>EventHub</b> ❤️</p>
    </div>
  `
});
    res.json({ message: "Booking successful", booking: booking.rows[0] });

  } catch (err) {
    console.log(err);
    res.status(500).json({ message: "Booking failed" });
  }
});
export default router;
