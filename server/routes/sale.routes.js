const express = require('express');
const { pool, withTransaction } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { calculateUsage, applyStockMovement } = require('../services/inventory');
const { HttpError, asyncHandler, toInt, toNumber, str } = require('../utils/http');

const router = express.Router();
router.use(authenticate);

const ALLOW_NEGATIVE = process.env.ALLOW_NEGATIVE_STOCK === 'true';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const cents = (n) => Math.round(n * 100);

function parseItems(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new HttpError(400, 'Cart is empty');
  return raw.map((i) => {
    const optionIds = Array.isArray(i.modifier_option_ids) ? i.modifier_option_ids : [];
    return {
      variant_id: toInt(i.variant_id, 'variant_id', { min: 1 }),
      quantity: toInt(i.quantity, 'quantity', { min: 1 }),
      option_ids: [...new Set(optionIds.map((o) => toInt(o, 'modifier option id', { min: 1 })))],
    };
  });
}

// ---------------------------------------------------------------------
// POST /api/sales  -- POS checkout
// {
//   order_type: 'Dine-in' | 'Takeaway',
//   discount: 0,
//   items: [{ variant_id, quantity, modifier_option_ids: [] }],
//   payment: { method: 'Cash' | 'QR', received_amount }
// }
// Everything (sale, lines, payment, stock deduction, ledger) is one transaction.
// Prices always come from the database, never from the client.
// ---------------------------------------------------------------------
router.post('/', asyncHandler(async (req, res) => {
  const b = req.body || {};
  const items = parseItems(b.items);

  const orderType = b.order_type ?? 'Dine-in';
  if (!['Dine-in', 'Takeaway'].includes(orderType)) throw new HttpError(400, 'order_type must be Dine-in or Takeaway');
  const discount = toNumber(b.discount ?? 0, 'discount');
  const method = b.payment?.method;
  if (!['Cash', 'QR'].includes(method)) throw new HttpError(400, 'payment.method must be Cash or QR');

  const result = await withTransaction(async (conn) => {
    // --- load variants ---
    const variantIds = [...new Set(items.map((i) => i.variant_id))];
    const [variants] = await conn.query(
      `SELECT v.id, v.price, v.product_id, p.name AS product_name
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.id IN (?) AND v.is_active = TRUE AND p.is_active = TRUE`,
      [variantIds]
    );
    const variantMap = new Map(variants.map((v) => [v.id, v]));
    for (const id of variantIds) {
      if (!variantMap.has(id)) throw new HttpError(400, `Item ${id} is not available`);
    }

    // --- load modifier options ---
    const optionIds = [...new Set(items.flatMap((i) => i.option_ids))];
    const optionMap = new Map();
    if (optionIds.length) {
      const [opts] = await conn.query(
        'SELECT id, group_id, price FROM modifier_options WHERE id IN (?) AND is_active = TRUE',
        [optionIds]
      );
      opts.forEach((o) => optionMap.set(o.id, o));
      for (const id of optionIds) {
        if (!optionMap.has(id)) throw new HttpError(400, `Modifier option ${id} is not available`);
      }
    }

    // --- validate modifier selections against each product's groups ---
    const productIds = [...new Set(variants.map((v) => v.product_id))];
    const [links] = await conn.query(
      'SELECT product_id, group_id FROM product_modifier_groups WHERE product_id IN (?)',
      [productIds]
    );
    const allowed = new Map();
    links.forEach((l) => {
      if (!allowed.has(l.product_id)) allowed.set(l.product_id, new Set());
      allowed.get(l.product_id).add(l.group_id);
    });
    const groupIds = [...new Set(links.map((l) => l.group_id))];
    const groupMap = new Map();
    if (groupIds.length) {
      const [gs] = await conn.query(
        'SELECT id, name, min_select, max_select FROM modifier_groups WHERE id IN (?)',
        [groupIds]
      );
      gs.forEach((g) => groupMap.set(g.id, g));
    }
    for (const it of items) {
      const v = variantMap.get(it.variant_id);
      const groups = allowed.get(v.product_id) || new Set();
      const counts = new Map();
      for (const oid of it.option_ids) {
        const o = optionMap.get(oid);
        if (!groups.has(o.group_id)) throw new HttpError(400, `Option ${oid} is not available for ${v.product_name}`);
        counts.set(o.group_id, (counts.get(o.group_id) || 0) + 1);
      }
      for (const gid of groups) {
        const g = groupMap.get(gid);
        const n = counts.get(gid) || 0;
        if (n < g.min_select) throw new HttpError(400, `${v.product_name}: please choose ${g.name}`);
        if (n > g.max_select) throw new HttpError(400, `${v.product_name}: too many ${g.name} options`);
      }
    }

    // --- totals (in cents to avoid float errors) ---
    let subtotalC = 0;
    for (const it of items) {
      const v = variantMap.get(it.variant_id);
      const modsC = it.option_ids.reduce((s, oid) => s + cents(optionMap.get(oid).price), 0);
      subtotalC += (cents(v.price) + modsC) * it.quantity;
    }
    const discountC = cents(discount);
    if (discountC > subtotalC) throw new HttpError(400, 'Discount cannot exceed the subtotal');
    const totalC = subtotalC - discountC;
    const subtotal = subtotalC / 100;
    const total = totalC / 100;

    // --- payment ---
    let received;
    if (method === 'QR') {
      received = total;
    } else {
      received = toNumber(b.payment?.received_amount, 'payment.received_amount');
      if (cents(received) < totalC) throw new HttpError(400, 'Cash received is less than the total');
    }

    // --- write sale ---
    const [s] = await conn.query(
      'INSERT INTO sales (user_id, order_type, subtotal, discount, total) VALUES (?, ?, ?, ?, ?)',
      [req.user.id, orderType, subtotal, discount, total]
    );
    const saleId = s.insertId;

    for (const it of items) {
      const v = variantMap.get(it.variant_id);
      const [d] = await conn.query(
        'INSERT INTO sale_details (sale_id, variant_id, quantity, unit_price) VALUES (?, ?, ?, ?)',
        [saleId, it.variant_id, it.quantity, v.price]
      );
      if (it.option_ids.length) {
        await conn.query('INSERT INTO sale_detail_modifiers (sale_detail_id, option_id, price) VALUES ?', [
          it.option_ids.map((oid) => [d.insertId, oid, optionMap.get(oid).price]),
        ]);
      }
    }

    await conn.query(
      'INSERT INTO payments (sale_id, method, amount, received_amount, user_id) VALUES (?, ?, ?, ?, ?)',
      [saleId, method, total, received, req.user.id]
    );

    // --- deduct stock + ledger ---
    const usage = await calculateUsage(conn, items);
    await applyStockMovement(conn, usage, {
      type: 'OUT',
      reference: `Sale #${saleId}`,
      userId: req.user.id,
      allowNegative: ALLOW_NEGATIVE,
    });

    return { id: saleId, subtotal, discount, total, payment: { method, received_amount: received, change: Math.round((received - total) * 100) / 100 } };
  });

  res.status(201).json(result);
}));

// ---------------------------------------------------------------------
// GET /api/sales/summary  -- admin dashboard numbers
// ---------------------------------------------------------------------
router.get('/summary', requireRole('Admin'), asyncHandler(async (req, res) => {
  const [[today]] = await pool.query(
    `SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS revenue, COALESCE(SUM(discount), 0) AS discounts
     FROM sales
     WHERE status = 'Completed' AND created_at >= CURDATE() AND created_at < CURDATE() + INTERVAL 1 DAY`
  );
  const [topProducts] = await pool.query(
    `SELECT p.name, SUM(sd.quantity) AS qty, SUM(sd.quantity * sd.unit_price) AS revenue
     FROM sale_details sd
     JOIN sales s ON s.id = sd.sale_id
     JOIN product_variants v ON v.id = sd.variant_id
     JOIN products p ON p.id = v.product_id
     WHERE s.status = 'Completed' AND s.created_at >= CURDATE() AND s.created_at < CURDATE() + INTERVAL 1 DAY
     GROUP BY p.id, p.name ORDER BY qty DESC LIMIT 5`
  );
  const [last7] = await pool.query(
    `SELECT sale_date, orders, total FROM v_daily_sales
     WHERE sale_date >= CURDATE() - INTERVAL 6 DAY ORDER BY sale_date`
  );
  const [lowStock] = await pool.query('SELECT id, name, unit, stock, reorder_level FROM v_low_stock ORDER BY name');
  res.json({ today, top_products: topProducts, last_7_days: last7, low_stock: lowStock });
}));

// ---------------------------------------------------------------------
// GET /api/sales?from=YYYY-MM-DD&to=YYYY-MM-DD&status=Completed&limit=50
// Cashiers only see their own sales.
// ---------------------------------------------------------------------
router.get('/', asyncHandler(async (req, res) => {
  const where = ['1=1'];
  const params = [];
  if (req.user.role !== 'Admin') { where.push('s.user_id = ?'); params.push(req.user.id); }
  if (req.query.from) {
    if (!DATE_RE.test(req.query.from)) throw new HttpError(400, 'from must be YYYY-MM-DD');
    where.push('s.created_at >= ?'); params.push(req.query.from);
  }
  if (req.query.to) {
    if (!DATE_RE.test(req.query.to)) throw new HttpError(400, 'to must be YYYY-MM-DD');
    where.push('s.created_at < DATE_ADD(?, INTERVAL 1 DAY)'); params.push(req.query.to);
  }
  if (req.query.status) {
    if (!['Completed', 'Voided'].includes(req.query.status)) throw new HttpError(400, 'Invalid status');
    where.push('s.status = ?'); params.push(req.query.status);
  }
  const limit = Math.min(toInt(req.query.limit ?? 50, 'limit', { min: 1 }), 500);

  const [rows] = await pool.query(
    `SELECT s.id, s.created_at, s.order_type, s.subtotal, s.discount, s.total, s.status,
            u.name AS cashier, p.method
     FROM sales s
     JOIN users u ON u.id = s.user_id
     LEFT JOIN payments p ON p.sale_id = s.id
     WHERE ${where.join(' AND ')}
     ORDER BY s.id DESC LIMIT ?`,
    [...params, limit]
  );
  res.json(rows);
}));

// ---------------------------------------------------------------------
// GET /api/sales/:id  -- receipt detail
// ---------------------------------------------------------------------
router.get('/:id', asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const [sales] = await pool.query(
    `SELECT s.id, s.created_at, s.order_type, s.subtotal, s.discount, s.total, s.status,
            s.void_reason, s.voided_at, s.user_id, u.name AS cashier
     FROM sales s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    [id]
  );
  const sale = sales[0];
  if (!sale || (req.user.role !== 'Admin' && sale.user_id !== req.user.id)) throw new HttpError(404, 'Sale not found');

  const [lines] = await pool.query(
    `SELECT sd.id, sd.variant_id, sd.quantity, sd.unit_price, p.name AS product, v.name AS variant
     FROM sale_details sd
     JOIN product_variants v ON v.id = sd.variant_id
     JOIN products p ON p.id = v.product_id
     WHERE sd.sale_id = ? ORDER BY sd.id`,
    [id]
  );
  const [mods] = lines.length
    ? await pool.query(
        `SELECT sdm.sale_detail_id, o.name, sdm.price
         FROM sale_detail_modifiers sdm JOIN modifier_options o ON o.id = sdm.option_id
         WHERE sdm.sale_detail_id IN (?)`,
        [lines.map((l) => l.id)]
      )
    : [[]];
  const [payments] = await pool.query(
    'SELECT method, amount, received_amount, change_amount FROM payments WHERE sale_id = ?',
    [id]
  );

  res.json({
    ...sale,
    items: lines.map((l) => ({ ...l, modifiers: mods.filter((m) => m.sale_detail_id === l.id) })),
    payment: payments[0] || null,
  });
}));

// ---------------------------------------------------------------------
// POST /api/sales/:id/void  { reason }  -- admin; returns ingredients to stock
// ---------------------------------------------------------------------
router.post('/:id/void', requireRole('Admin'), asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const reason = str(req.body?.reason, 'reason', { max: 255 });

  await withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT id, status FROM sales WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) throw new HttpError(404, 'Sale not found');
    if (rows[0].status === 'Voided') throw new HttpError(409, 'Sale is already voided');

    const [details] = await conn.query('SELECT id, variant_id, quantity FROM sale_details WHERE sale_id = ?', [id]);
    const [mods] = details.length
      ? await conn.query('SELECT sale_detail_id, option_id FROM sale_detail_modifiers WHERE sale_detail_id IN (?)', [details.map((d) => d.id)])
      : [[]];
    const items = details.map((d) => ({
      variant_id: d.variant_id,
      quantity: d.quantity,
      option_ids: mods.filter((m) => m.sale_detail_id === d.id).map((m) => m.option_id),
    }));

    const usage = await calculateUsage(conn, items);
    await applyStockMovement(conn, usage, {
      type: 'IN',
      reference: `Void sale #${id}`,
      userId: req.user.id,
      allowNegative: true,
    });
    await conn.query(
      "UPDATE sales SET status = 'Voided', void_reason = ?, voided_by = ?, voided_at = NOW() WHERE id = ?",
      [reason, req.user.id, id]
    );
  });

  res.json({ ok: true });
}));

module.exports = router;
