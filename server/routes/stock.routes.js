const express = require('express');
const { pool, withTransaction } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { applyStockMovement } = require('../services/inventory');
const { HttpError, asyncHandler, toInt, toNumber, str } = require('../utils/http');

const router = express.Router();
router.use(authenticate);
const admin = requireRole('Admin');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// GET /api/stock/ingredients
router.get('/ingredients', asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, name, unit, stock, reorder_level, is_active, (stock <= reorder_level) AS low
     FROM ingredients ORDER BY name`
  );
  res.json(rows.map((r) => ({ ...r, is_active: !!r.is_active, low: !!r.low })));
}));

// POST /api/stock/ingredients  { name, unit, stock?, reorder_level? }
router.post('/ingredients', admin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 'name');
  const unit = str(b.unit, 'unit', { max: 20 });
  const stock = toNumber(b.stock ?? 0, 'stock');
  const reorder = toNumber(b.reorder_level ?? 0, 'reorder_level');

  const id = await withTransaction(async (conn) => {
    const [r] = await conn.query(
      'INSERT INTO ingredients (name, unit, stock, reorder_level) VALUES (?, ?, 0, ?)',
      [name, unit, reorder]
    );
    if (stock > 0) {
      await applyStockMovement(conn, [{ ingredient_id: r.insertId, quantity: stock }], {
        type: 'IN', reference: 'Opening stock', userId: req.user.id,
      });
    }
    return r.insertId;
  });
  res.status(201).json({ id });
}));

// PUT /api/stock/ingredients/:id  { name?, unit?, reorder_level?, is_active? }
// Stock itself only changes through sales, purchases and /adjust so the ledger stays honest.
router.put('/ingredients/:id', admin, asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const b = req.body || {};
  const [exists] = await pool.query('SELECT id FROM ingredients WHERE id = ?', [id]);
  if (!exists.length) throw new HttpError(404, 'Ingredient not found');

  const fields = [];
  const vals = [];
  if (b.name !== undefined) { fields.push('name = ?'); vals.push(str(b.name, 'name')); }
  if (b.unit !== undefined) { fields.push('unit = ?'); vals.push(str(b.unit, 'unit', { max: 20 })); }
  if (b.reorder_level !== undefined) { fields.push('reorder_level = ?'); vals.push(toNumber(b.reorder_level, 'reorder_level')); }
  if (b.is_active !== undefined) { fields.push('is_active = ?'); vals.push(b.is_active ? 1 : 0); }
  if (!fields.length) throw new HttpError(400, 'Nothing to update');

  await pool.query(`UPDATE ingredients SET ${fields.join(', ')} WHERE id = ?`, [...vals, id]);
  res.json({ ok: true });
}));

// GET /api/stock/ledger?ingredient_id=&type=&from=&to=&limit=
router.get('/ledger', admin, asyncHandler(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.query.ingredient_id) { where.push('t.ingredient_id = ?'); params.push(toInt(req.query.ingredient_id, 'ingredient_id', { min: 1 })); }
  if (req.query.type) {
    if (!['IN', 'OUT', 'ADJUSTMENT'].includes(req.query.type)) throw new HttpError(400, 'Invalid type');
    where.push('t.type = ?'); params.push(req.query.type);
  }
  if (req.query.from) {
    if (!DATE_RE.test(req.query.from)) throw new HttpError(400, 'from must be YYYY-MM-DD');
    where.push('t.created_at >= ?'); params.push(req.query.from);
  }
  if (req.query.to) {
    if (!DATE_RE.test(req.query.to)) throw new HttpError(400, 'to must be YYYY-MM-DD');
    where.push('t.created_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(req.query.to);
  }
  const limit = Math.min(toInt(req.query.limit ?? 100, 'limit', { min: 1 }), 500);

  const [rows] = await pool.query(
    `SELECT t.id, t.created_at, t.type, t.quantity, t.balance_after, t.reference,
            i.id AS ingredient_id, i.name AS ingredient, i.unit, u.name AS user
     FROM stock_transactions t
     JOIN ingredients i ON i.id = t.ingredient_id
     JOIN users u ON u.id = t.user_id
     WHERE ${where.join(' AND ')}
     ORDER BY t.id DESC LIMIT ?`,
    [...params, limit]
  );
  res.json(rows);
}));

// POST /api/stock/adjust  { ingredient_id, type?, quantity, reason }
// type 'IN' / 'OUT': quantity is positive. No type (ADJUSTMENT): quantity is signed, e.g. -50.
router.post('/adjust', admin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const type = b.type ?? 'ADJUSTMENT';
  if (!['IN', 'OUT', 'ADJUSTMENT'].includes(type)) throw new HttpError(400, 'Invalid type');
  const ingredientId = toInt(b.ingredient_id, 'ingredient_id', { min: 1 });
  const quantity = toNumber(b.quantity, 'quantity', { min: type === 'ADJUSTMENT' ? -1000000 : 0.01 });
  if (quantity === 0) throw new HttpError(400, 'quantity cannot be zero');
  const reason = str(b.reason, 'reason', { max: 200 });
  const label = { IN: 'Stock in', OUT: 'Stock out', ADJUSTMENT: 'Adjustment' }[type];

  await withTransaction((conn) =>
    applyStockMovement(conn, [{ ingredient_id: ingredientId, quantity }], {
      type,
      reference: `${label}: ${reason}`,
      userId: req.user.id,
    })
  );
  res.json({ ok: true });
}));

module.exports = router;
