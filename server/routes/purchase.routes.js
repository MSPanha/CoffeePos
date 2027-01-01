const express = require('express');
const { pool, withTransaction } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { applyStockMovement, round2 } = require('../services/inventory');
const { HttpError, asyncHandler, toInt, toNumber, str } = require('../utils/http');

const router = express.Router();
router.use(authenticate);
const admin = requireRole('Admin');

// ---------- suppliers ----------
router.get('/suppliers', asyncHandler(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name, phone, address, is_active FROM suppliers ORDER BY name');
  res.json(rows.map((s) => ({ ...s, is_active: !!s.is_active })));
}));

router.post('/suppliers', admin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 'name');
  const phone = str(b.phone, 'phone', { max: 50, required: false });
  const address = str(b.address, 'address', { max: 255, required: false });
  const [r] = await pool.query('INSERT INTO suppliers (name, phone, address) VALUES (?, ?, ?)', [name, phone, address]);
  res.status(201).json({ id: r.insertId });
}));

router.put('/suppliers/:id', admin, asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const b = req.body || {};
  const fields = [];
  const vals = [];
  if (b.name !== undefined) { fields.push('name = ?'); vals.push(str(b.name, 'name')); }
  if (b.phone !== undefined) { fields.push('phone = ?'); vals.push(str(b.phone, 'phone', { max: 50, required: false })); }
  if (b.address !== undefined) { fields.push('address = ?'); vals.push(str(b.address, 'address', { max: 255, required: false })); }
  if (b.is_active !== undefined) { fields.push('is_active = ?'); vals.push(b.is_active ? 1 : 0); }
  if (!fields.length) throw new HttpError(400, 'Nothing to update');
  await pool.query(`UPDATE suppliers SET ${fields.join(', ')} WHERE id = ?`, [...vals, id]);
  res.json({ ok: true });
}));

// ---------- purchase orders ----------
// GET /api/purchases?status=Ordered
router.get('/', asyncHandler(async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.status) {
    if (!['Ordered', 'Partial', 'Received'].includes(req.query.status)) throw new HttpError(400, 'Invalid status');
    where = 'WHERE po.status = ?';
    params.push(req.query.status);
  }
  const [rows] = await pool.query(
    `SELECT po.id, po.status, po.note, po.created_at, po.received_at,
            s.name AS supplier, u.name AS created_by,
            ROUND(COALESCE(SUM(d.quantity * d.unit_cost), 0), 2) AS total
     FROM purchase_orders po
     JOIN suppliers s ON s.id = po.supplier_id
     JOIN users u ON u.id = po.user_id
     LEFT JOIN purchase_order_details d ON d.po_id = po.id
     ${where}
     GROUP BY po.id, s.name, u.name
     ORDER BY po.id DESC LIMIT 100`,
    params
  );
  res.json(rows);
}));

// GET /api/purchases/:id
router.get('/:id', asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const [pos] = await pool.query(
    `SELECT po.id, po.status, po.note, po.created_at, po.received_at, s.name AS supplier
     FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id WHERE po.id = ?`,
    [id]
  );
  if (!pos.length) throw new HttpError(404, 'Purchase order not found');
  const [items] = await pool.query(
    `SELECT d.id, d.ingredient_id, i.name AS ingredient, i.unit, d.quantity, d.received_quantity, d.unit_cost
     FROM purchase_order_details d JOIN ingredients i ON i.id = d.ingredient_id
     WHERE d.po_id = ? ORDER BY d.id`,
    [id]
  );
  res.json({ ...pos[0], items });
}));

// POST /api/purchases  { supplier_id, note?, items: [{ ingredient_id, quantity, unit_cost }] }
router.post('/', admin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const supplierId = toInt(b.supplier_id, 'supplier_id', { min: 1 });
  const note = str(b.note, 'note', { max: 255, required: false });
  if (!Array.isArray(b.items) || !b.items.length) throw new HttpError(400, 'Add at least one item');

  const seen = new Set();
  const lines = b.items.map((i) => {
    const ingredientId = toInt(i.ingredient_id, 'ingredient_id', { min: 1 });
    if (seen.has(ingredientId)) throw new HttpError(400, 'Each ingredient can appear only once per order');
    seen.add(ingredientId);
    return [
      ingredientId,
      toNumber(i.quantity, 'quantity', { min: 0.01 }),
      Math.round(Number(i.unit_cost) * 10000) / 10000,
    ];
  });
  lines.forEach((l) => {
    if (!Number.isFinite(l[2]) || l[2] < 0) throw new HttpError(400, 'unit_cost must be a number >= 0');
  });

  const id = await withTransaction(async (conn) => {
    const [po] = await conn.query(
      'INSERT INTO purchase_orders (supplier_id, user_id, note) VALUES (?, ?, ?)',
      [supplierId, req.user.id, note]
    );
    await conn.query(
      'INSERT INTO purchase_order_details (po_id, ingredient_id, quantity, unit_cost) VALUES ?',
      [lines.map((l) => [po.insertId, l[0], l[1], l[2]])]
    );
    return po.insertId;
  });
  res.status(201).json({ id });
}));

// POST /api/purchases/:id/receive
// { items?: [{ detail_id, quantity }] }   -- omit items to receive everything still outstanding
router.post('/:id/receive', admin, asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const body = req.body || {};

  const status = await withTransaction(async (conn) => {
    const [pos] = await conn.query('SELECT id, status FROM purchase_orders WHERE id = ? FOR UPDATE', [id]);
    if (!pos.length) throw new HttpError(404, 'Purchase order not found');
    if (pos[0].status === 'Received') throw new HttpError(409, 'Purchase order is already fully received');

    const [details] = await conn.query(
      'SELECT id, ingredient_id, quantity, received_quantity FROM purchase_order_details WHERE po_id = ? FOR UPDATE',
      [id]
    );
    const byId = new Map(details.map((d) => [d.id, d]));

    const requested = Array.isArray(body.items)
      ? body.items.map((i) => ({ detail_id: toInt(i.detail_id, 'detail_id', { min: 1 }), quantity: toNumber(i.quantity, 'quantity', { min: 0.01 }) }))
      : details
          .filter((d) => d.quantity > d.received_quantity)
          .map((d) => ({ detail_id: d.id, quantity: round2(d.quantity - d.received_quantity) }));
    if (!requested.length) throw new HttpError(400, 'Nothing to receive');

    const movements = [];
    const seen = new Set();
    for (const r of requested) {
      const d = byId.get(r.detail_id);
      if (!d) throw new HttpError(400, `Line ${r.detail_id} does not belong to this order`);
      if (seen.has(r.detail_id)) throw new HttpError(400, `Line ${r.detail_id} listed twice`);
      seen.add(r.detail_id);
      if (round2(d.received_quantity + r.quantity) > d.quantity) {
        throw new HttpError(400, `Line ${r.detail_id}: cannot receive more than ordered`);
      }
      await conn.query('UPDATE purchase_order_details SET received_quantity = received_quantity + ? WHERE id = ?', [r.quantity, d.id]);
      movements.push({ ingredient_id: d.ingredient_id, quantity: r.quantity });
    }

    await applyStockMovement(conn, movements, { type: 'IN', reference: `PO #${id}`, userId: req.user.id });

    const [[left]] = await conn.query(
      'SELECT COUNT(*) AS open_lines FROM purchase_order_details WHERE po_id = ? AND received_quantity < quantity',
      [id]
    );
    const next = left.open_lines === 0 ? 'Received' : 'Partial';
    await conn.query(
      'UPDATE purchase_orders SET status = ?, received_at = IF(? = \'Received\', NOW(), NULL) WHERE id = ?',
      [next, next, id]
    );
    return next;
  });

  res.json({ ok: true, status });
}));

module.exports = router;
