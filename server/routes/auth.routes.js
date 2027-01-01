const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const { authenticate } = require('../middleware/auth');
const { HttpError, asyncHandler, str } = require('../utils/http');

const router = express.Router();

// POST /api/auth/login  { username, password }
router.post('/login', asyncHandler(async (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) throw new HttpError(400, 'Username and password are required');

  const [rows] = await pool.query(
    'SELECT id, name, username, password_hash, role, is_active FROM users WHERE username = ?',
    [username]
  );
  const user = rows[0];
  const ok = user && user.is_active && (await bcrypt.compare(String(password), user.password_hash));
  if (!ok) throw new HttpError(401, 'Invalid username or password');

  const payload = { id: user.id, name: user.name, username: user.username, role: user.role };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES || '8h' });
  res.json({ token, user: payload });
}));

// GET /api/auth/me
router.get('/me', authenticate, (req, res) => {
  const { id, name, username, role } = req.user;
  res.json({ id, name, username, role });
});

// POST /api/auth/change-password  { current_password, new_password }
router.post('/change-password', authenticate, asyncHandler(async (req, res) => {
  const current = str(req.body?.current_password, 'current_password', { max: 100 });
  const next = str(req.body?.new_password, 'new_password', { max: 100 });
  if (next.length < 6) throw new HttpError(400, 'New password must be at least 6 characters');

  const [rows] = await pool.query('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!rows[0] || !(await bcrypt.compare(current, rows[0].password_hash))) {
    throw new HttpError(401, 'Current password is incorrect');
  }
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(next, 10), req.user.id]);
  res.json({ ok: true });
}));

module.exports = router;
