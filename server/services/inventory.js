const { HttpError } = require('../utils/http');

const round2 = (n) => Math.round(n * 100) / 100;

/**
 * Work out how much of each ingredient a list of order lines uses.
 * items: [{ variant_id, quantity, option_ids: [] }]
 * Returns [{ ingredient_id, quantity }] with quantity > 0.
 * Usage = recipe * qty + modifier adjustments * qty (adjustments with
 * variant_id NULL apply to every variant, otherwise only to that variant).
 */
async function calculateUsage(conn, items) {
  const usage = new Map();
  const add = (id, q) => usage.set(id, (usage.get(id) || 0) + q);

  for (const it of items) {
    const [recipe] = await conn.query(
      'SELECT ingredient_id, quantity FROM recipes WHERE variant_id = ?',
      [it.variant_id]
    );
    recipe.forEach((r) => add(r.ingredient_id, r.quantity * it.quantity));

    if (it.option_ids.length) {
      const [adj] = await conn.query(
        `SELECT ingredient_id, quantity_delta FROM modifier_adjustments
         WHERE option_id IN (?) AND (variant_id IS NULL OR variant_id = ?)`,
        [it.option_ids, it.variant_id]
      );
      adj.forEach((a) => add(a.ingredient_id, a.quantity_delta * it.quantity));
    }
  }

  return [...usage.entries()]
    .map(([ingredient_id, quantity]) => ({ ingredient_id, quantity: round2(quantity) }))
    .filter((m) => m.quantity > 0);
}

/**
 * Change stock and write the ledger, inside the caller's transaction.
 * type 'IN'  : +quantity   (quantity positive)
 * type 'OUT' : -quantity   (quantity positive)
 * type 'ADJUSTMENT': +/-quantity (quantity signed)
 * Rows are locked in id order to avoid deadlocks between concurrent checkouts.
 */
async function applyStockMovement(conn, movements, { type, reference, userId, allowNegative = false }) {
  const merged = new Map();
  for (const m of movements) {
    merged.set(m.ingredient_id, round2((merged.get(m.ingredient_id) || 0) + m.quantity));
  }
  const ids = [...merged.keys()].sort((a, b) => a - b);
  if (!ids.length) return;

  const [rows] = await conn.query(
    'SELECT id, name, stock FROM ingredients WHERE id IN (?) ORDER BY id FOR UPDATE',
    [ids]
  );
  const byId = new Map(rows.map((r) => [r.id, r]));

  const ledger = [];
  for (const id of ids) {
    const ing = byId.get(id);
    if (!ing) throw new HttpError(400, `Ingredient ${id} does not exist`);
    const qty = merged.get(id);
    if (qty === 0) continue;

    const delta = type === 'OUT' ? -qty : qty;
    const newStock = round2(ing.stock + delta);
    if (newStock < 0 && !allowNegative) {
      throw new HttpError(409, `Not enough ${ing.name} in stock (have ${ing.stock}, need ${round2(-delta)})`);
    }
    await conn.query('UPDATE ingredients SET stock = ? WHERE id = ?', [newStock, id]);
    ledger.push([id, type, qty, newStock, reference, userId]);
  }

  if (ledger.length) {
    await conn.query(
      'INSERT INTO stock_transactions (ingredient_id, type, quantity, balance_after, reference, user_id) VALUES ?',
      [ledger]
    );
  }
}

module.exports = { calculateUsage, applyStockMovement, round2 };
