import express from "express";
import { pool } from "../db.js";
import { auth } from "../middleware/auth.js";
import { adminOnly } from "../middleware/admin.js";
import { v4 as uuid } from "uuid";

const router = express.Router();

/**
 * POST /api/admin/events
 */
router.post("/events", auth, adminOnly, async (req, res) => {
  try {
    const {
      title,
      category,
      artist,
      address,
      city,
      latitude,
      longitude,
      event_date,
      event_time,
      ticket_price,
      available_tickets,
      poster_url
    } = req.body;

    if (
      !title ||
      !category ||
      !artist ||
      !address ||
      !city ||
      !event_date ||
      !event_time ||
      !ticket_price ||
      !available_tickets ||
      !poster_url
    ) {
      return res.status(400).json({ message: "All fields required" });
    }

    const id = uuid();

    await pool.query(
      `
      INSERT INTO events (
        id,title,category,artist,address,city,latitude,longitude,
        event_date,event_time,ticket_price,available_tickets,poster_url
      )
      VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,
        $9,$10,$11,$12,$13
      )
      `,
      [
        id,
        title,
        category,
        artist,
        address,
        city,
        latitude || null,
        longitude || null,
        event_date,
        event_time,
        Number(ticket_price),
        Number(available_tickets),
        poster_url
      ]
    );

    res.json({ message: "Event added", id });
  } catch (err) {
    res.status(500).json({ message: "Failed to add event" });
  }
});

/**
 * DELETE /api/admin/events/:id
 */
router.delete("/events/:id", auth, adminOnly, async (req, res) => {
  try {
    await pool.query("DELETE FROM events WHERE id=$1", [req.params.id]);
    res.json({ message: "Event deleted" });
  } catch (err) {
    res.status(500).json({ message: "Delete failed" });
  }
});

export default router;
