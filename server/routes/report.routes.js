const express = require('express');
const { withTransaction } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HttpError, asyncHandler } = require('../utils/http');

const router = express.Router();
router.use(authenticate, requireRole('Admin'));

const DAY = 86400000;
const isDate = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
const money = (n) => Math.round(Number(n) * 100) / 100;

// GET /api/reports?from=YYYY-MM-DD&to=YYYY-MM-DD  (both days included)
router.get('/', asyncHandler(async (req, res) => {
  const { from, to } = req.query;
  if (!isDate(from) || !isDate(to)) throw new HttpError(400, 'Choose a valid From and To date');
  if (from > to) throw new HttpError(400, 'From date must be on or before To date');
  if ((new Date(to) - new Date(from)) / DAY > 365) throw new HttpError(400, 'Choose a range of one year or less');

  const range = [from, to];
  const between = (col) => `${col} >= ? AND ${col} < DATE_ADD(?, INTERVAL 1 DAY)`;

  // One transaction, so every table on the page describes the same moment
  const report = await withTransaction(async (conn) => {
    const q = async (sql) => (await conn.query(sql, range))[0];

    const orders = await q(
      `SELECT s.id, DATE_FORMAT(s.created_at, '%Y-%m-%d %H:%i') AS time, u.name AS cashier, s.order_type,
              p.method, s.subtotal, s.discount, s.total, s.status
       FROM sales s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN payments p ON p.sale_id = s.id
       WHERE ${between('s.created_at')}
       ORDER BY s.id`
    );
    // Line revenue = (item price + modifier prices) x quantity, before order discounts
    const products = await q(
      `SELECT p.name, v.name AS variant, SUM(sd.quantity) AS qty,
              SUM(sd.quantity * (sd.unit_price + COALESCE(m.extra, 0))) AS revenue
       FROM sales s
       JOIN sale_details sd ON sd.sale_id = s.id
       JOIN product_variants v ON v.id = sd.variant_id
       JOIN products p ON p.id = v.product_id
       LEFT JOIN (SELECT sale_detail_id, SUM(price) AS extra FROM sale_detail_modifiers GROUP BY sale_detail_id) m
              ON m.sale_detail_id = sd.id
       WHERE s.status = 'Completed' AND ${between('s.created_at')}
       GROUP BY v.id, p.name, v.name
       ORDER BY qty DESC, revenue DESC`
    );
    const purchases = await q(
      `SELECT po.id, DATE_FORMAT(po.created_at, '%Y-%m-%d') AS date, s.name AS supplier, po.status,
              ROUND(COALESCE(SUM(d.quantity * d.unit_cost), 0), 2) AS total
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN purchase_order_details d ON d.po_id = po.id
       WHERE ${between('po.created_at')}
       GROUP BY po.id, po.created_at, s.name, po.status
       ORDER BY po.id`
    );
    return { orders, products, purchases };
  });

  const done = report.orders.filter((o) => o.status === 'Completed');
  const voided = report.orders.filter((o) => o.status === 'Voided');
  const sum = (rows, key) => money(rows.reduce((t, r) => t + Number(r[key]), 0));

  const group = (key) => {
    const map = new Map();
    for (const o of done) {
      const name = key(o);
      const g = map.get(name) || { name, orders: 0, discount: 0, total: 0 };
      g.orders += 1;
      g.discount = money(g.discount + Number(o.discount));
      g.total = money(g.total + Number(o.total));
      map.set(name, g);
    }
    return [...map.values()];
  };

  const net = sum(done, 'total');
  res.json({
    from,
    to,
    summary: {
      orders: done.length,
      gross: sum(done, 'subtotal'),
      discounts: sum(done, 'discount'),
      net,
      average: done.length ? money(net / done.length) : 0,
      voided_orders: voided.length,
      voided_total: sum(voided, 'total'),
      purchases: sum(report.purchases, 'total'),
    },
    daily: group((o) => o.time.slice(0, 10)).sort((a, b) => a.name.localeCompare(b.name)),
    methods: group((o) => o.method || 'Unknown'),
    types: group((o) => o.order_type),
    products: report.products.map((p) => ({ ...p, qty: Number(p.qty), revenue: money(p.revenue) })),
    purchases: report.purchases,
    orders: report.orders,
  });
}));

module.exports = router;
