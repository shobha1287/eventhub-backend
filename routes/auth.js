import express from "express";
import { pool } from "../db.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { v4 as uuid } from "uuid";
import sgMail from "@sendgrid/mail";

sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const router = express.Router();

/**
 * POST /api/auth/signup
 */
router.post("/signup", async (req, res) => {
  try {
    const { name, email, password } = req.body;

    if (!name || !email || !password)
      return res.status(400).json({ message: "All fields required" });

    const existing = await pool.query("SELECT id FROM users WHERE email=$1", [
      email.toLowerCase()
    ]);

    if (existing.rows.length > 0) {
      return res.status(409).json({ message: "Account already exists" });
    }

    const hash = await bcrypt.hash(password, 10);
    const userId = uuid();
    const token = uuid();

    await pool.query(
      `INSERT INTO users (id, name, email, password_hash, role, is_verified, verification_token)
       VALUES ($1,$2,$3,$4,'user',false,$5)`,
      [userId, name, email.toLowerCase(), hash, token]
    );

    const verifyLink = `${process.env.API_URL}/api/auth/verify?token=${token}`;

    await sgMail.send({
      to: email,
      from: process.env.FROM_EMAIL,
      subject: "Verify your EventHub account",
      html: `
        <div style="font-family:Arial;padding:16px">
          <h2>Welcome to EventHub 🎉</h2>
          <p>Please verify your email to activate your account.</p>
          <a href="${verifyLink}" style="display:inline-block;background:#6d28d9;color:white;padding:12px 16px;border-radius:10px;text-decoration:none;">
            Verify Email
          </a>
          <p style="margin-top:16px;color:#666">If you didn't sign up, ignore this email.</p>
        </div>
      `
    });

    res.json({
      message: "Confirmation email sent. Please verify to login."
    });
  } catch (err) {
    console.log(err);
    res.status(500).json({ message: "Signup failed" });
  }
});

/**
 * GET /api/auth/verify?token=...
 */
router.get("/verify", async (req, res) => {
  try {
    const token = String(req.query.token || "").trim();
    if (!token) return res.status(400).json({ message: "Token required" });

    const user = await pool.query(
      "SELECT id FROM users WHERE verification_token=$1",
      [token]
    );

    if (user.rows.length === 0) {
      return res.status(400).json({ message: "Invalid or expired token" });
    }

    await pool.query(
  `UPDATE users
   SET is_verified=true, verification_token=NULL
   WHERE id=$1`,
  [user.rows[0].id]
);

    return res.redirect(`${process.env.APP_URL}/index.html?verified=1`);
  } catch (err) {
    res.status(500).json({ message: "Verification failed" });
  }
});

/**
 * POST /api/auth/login
 */
router.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password)
      return res.status(400).json({ message: "Email and password required" });

    const result = await pool.query("SELECT * FROM users WHERE email=$1", [
      email.toLowerCase()
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "No account exists" });
    }

    const user = result.rows[0];

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ message: "Invalid password" });

    if (!user.is_verified) {
      return res
        .status(403)
        .json({ message: "Please verify your email before login" });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });
  } catch (err) {
    res.status(500).json({ message: "Login failed" });
  }
});

export default router;
