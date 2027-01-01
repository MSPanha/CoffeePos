const express = require('express');
const bcrypt = require('bcryptjs');
const { pool } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HttpError, asyncHandler, toInt, str } = require('../utils/http');

const router = express.Router();
router.use(authenticate, requireRole('Admin'));

const ROLES = ['Admin', 'Cashier'];

function checkPassword(p) {
  const s = str(p, 'password', { max: 100 });
  if (s.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  return s;
}

// GET /api/users
router.get('/', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, name, username, role, is_active, created_at FROM users ORDER BY id'
  );
  res.json(rows.map((u) => ({ ...u, is_active: !!u.is_active })));
}));

// POST /api/users  { name, username, password, role }
router.post('/', asyncHandler(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 'name');
  const username = str(b.username, 'username', { max: 50 });
  const role = b.role || 'Cashier';
  if (!ROLES.includes(role)) throw new HttpError(400, 'role must be Admin or Cashier');
  const hash = await bcrypt.hash(checkPassword(b.password), 10);

  const [r] = await pool.query(
    'INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, ?)',
    [name, username, hash, role]
  );
  res.status(201).json({ id: r.insertId, name, username, role, is_active: true });
}));

// PUT /api/users/:id  { name?, role?, is_active?, password? }
router.put('/:id', asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const b = req.body || {};
  const [exists] = await pool.query('SELECT id FROM users WHERE id = ?', [id]);
  if (!exists.length) throw new HttpError(404, 'User not found');

  if (id === req.user.id && ((b.is_active !== undefined && !b.is_active) || (b.role !== undefined && b.role !== 'Admin'))) {
    throw new HttpError(400, 'You cannot deactivate or demote your own account');
  }

  const fields = [];
  const vals = [];
  if (b.name !== undefined) { fields.push('name = ?'); vals.push(str(b.name, 'name')); }
  if (b.role !== undefined) {
    if (!ROLES.includes(b.role)) throw new HttpError(400, 'role must be Admin or Cashier');
    fields.push('role = ?'); vals.push(b.role);
  }
  if (b.is_active !== undefined) { fields.push('is_active = ?'); vals.push(b.is_active ? 1 : 0); }
  if (b.password !== undefined) {
    fields.push('password_hash = ?'); vals.push(await bcrypt.hash(checkPassword(b.password), 10));
  }
  if (!fields.length) throw new HttpError(400, 'Nothing to update');

  await pool.query(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, [...vals, id]);
  res.json({ ok: true });
}));

module.exports = router;
