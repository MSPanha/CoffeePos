const express = require('express');
const { pool, withTransaction } = require('../config/db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HttpError, asyncHandler, toInt, toNumber, str } = require('../utils/http');

const router = express.Router();
router.use(authenticate);
const admin = requireRole('Admin');

// ---------- helpers ----------
async function saveRecipe(conn, variantId, recipe) {
  if (!Array.isArray(recipe)) throw new HttpError(400, 'recipe must be an array');
  const seen = new Set();
  const rows = recipe.map((r) => {
    const ingredientId = toInt(r.ingredient_id, 'ingredient_id', { min: 1 });
    if (seen.has(ingredientId)) throw new HttpError(400, 'Duplicate ingredient in recipe');
    seen.add(ingredientId);
    return [variantId, ingredientId, toNumber(r.quantity, 'recipe quantity', { min: 0.01 })];
  });
  await conn.query('DELETE FROM recipes WHERE variant_id = ?', [variantId]);
  if (rows.length) {
    await conn.query('INSERT INTO recipes (variant_id, ingredient_id, quantity) VALUES ?', [rows]);
  }
}

async function saveModifierGroups(conn, productId, groupIds) {
  if (!Array.isArray(groupIds)) throw new HttpError(400, 'modifier_group_ids must be an array');
  const ids = [...new Set(groupIds.map((g) => toInt(g, 'modifier group id', { min: 1 })))];
  await conn.query('DELETE FROM product_modifier_groups WHERE product_id = ?', [productId]);
  if (ids.length) {
    await conn.query('INSERT INTO product_modifier_groups (product_id, group_id) VALUES ?', [
      ids.map((g) => [productId, g]),
    ]);
  }
}

// ---------- categories ----------
router.get('/categories', asyncHandler(async (req, res) => {
  const [rows] = await pool.query('SELECT id, name FROM categories ORDER BY id');
  res.json(rows);
}));

router.post('/categories', admin, asyncHandler(async (req, res) => {
  const name = str(req.body?.name, 'name');
  const [r] = await pool.query('INSERT INTO categories (name) VALUES (?)', [name]);
  res.status(201).json({ id: r.insertId, name });
}));

router.put('/categories/:id', admin, asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  await pool.query('UPDATE categories SET name = ? WHERE id = ?', [str(req.body?.name, 'name'), id]);
  res.json({ ok: true });
}));

// ---------- modifier groups (for the admin product form) ----------
router.get('/modifiers', asyncHandler(async (req, res) => {
  const [groups] = await pool.query('SELECT id, name, is_optional, min_select, max_select FROM modifier_groups ORDER BY id');
  const [options] = await pool.query('SELECT id, group_id, name, price FROM modifier_options WHERE is_active = TRUE ORDER BY id');
  res.json(groups.map((g) => ({
    ...g,
    is_optional: !!g.is_optional,
    options: options.filter((o) => o.group_id === g.id),
  })));
}));

// ---------- variants ----------
router.get('/variants/:id/recipe', asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const [rows] = await pool.query(
    `SELECT r.ingredient_id, i.name, i.unit, r.quantity
     FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id
     WHERE r.variant_id = ? ORDER BY i.name`,
    [id]
  );
  res.json(rows);
}));

// PUT /api/products/variants/:id  { name?, price?, is_active?, recipe? }
router.put('/variants/:id', admin, asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const b = req.body || {};
  await withTransaction(async (conn) => {
    const [exists] = await conn.query('SELECT id FROM product_variants WHERE id = ?', [id]);
    if (!exists.length) throw new HttpError(404, 'Variant not found');

    const fields = [];
    const vals = [];
    if (b.name !== undefined) { fields.push('name = ?'); vals.push(str(b.name, 'name', { max: 50 })); }
    if (b.price !== undefined) { fields.push('price = ?'); vals.push(toNumber(b.price, 'price')); }
    if (b.is_active !== undefined) { fields.push('is_active = ?'); vals.push(b.is_active ? 1 : 0); }
    if (fields.length) await conn.query(`UPDATE product_variants SET ${fields.join(', ')} WHERE id = ?`, [...vals, id]);
    if (b.recipe !== undefined) await saveRecipe(conn, id, b.recipe);
  });
  res.json({ ok: true });
}));

// ---------- products ----------
// GET /api/products          -> active products with variants + modifier groups (POS)
// GET /api/products?all=1    -> admin: include inactive products/variants
router.get('/', asyncHandler(async (req, res) => {
  const all = req.query.all === '1' && req.user.role === 'Admin';

  const [products] = await pool.query(
    `SELECT p.id, p.category_id, c.name AS category, p.name, p.image_url, p.is_active
     FROM products p JOIN categories c ON c.id = p.category_id
     ${all ? '' : 'WHERE p.is_active = TRUE'}
     ORDER BY c.id, p.name`
  );
  if (!products.length) return res.json([]);
  const ids = products.map((p) => p.id);

  const [variants] = await pool.query(
    `SELECT id, product_id, name, price, is_active FROM product_variants
     WHERE product_id IN (?) ${all ? '' : 'AND is_active = TRUE'} ORDER BY price`,
    [ids]
  );
  const [links] = await pool.query(
    `SELECT pmg.product_id, g.id, g.name, g.is_optional, g.min_select, g.max_select
     FROM product_modifier_groups pmg JOIN modifier_groups g ON g.id = pmg.group_id
     WHERE pmg.product_id IN (?) ORDER BY g.id`,
    [ids]
  );
  const groupIds = [...new Set(links.map((g) => g.id))];
  const [options] = groupIds.length
    ? await pool.query(
        'SELECT id, group_id, name, price FROM modifier_options WHERE group_id IN (?) AND is_active = TRUE ORDER BY id',
        [groupIds]
      )
    : [[]];

  res.json(products.map((p) => ({
    ...p,
    is_active: !!p.is_active,
    variants: variants.filter((v) => v.product_id === p.id).map((v) => ({ ...v, is_active: !!v.is_active })),
    modifier_groups: links
      .filter((g) => g.product_id === p.id)
      .map((g) => ({
        id: g.id,
        name: g.name,
        is_optional: !!g.is_optional,
        min_select: g.min_select,
        max_select: g.max_select,
        options: options.filter((o) => o.group_id === g.id),
      })),
  })));
}));

// POST /api/products
// { category_id, name, image_url?, variants: [{ name, price, recipe: [{ingredient_id, quantity}] }], modifier_group_ids?: [] }
router.post('/', admin, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const categoryId = toInt(b.category_id, 'category_id', { min: 1 });
  const name = str(b.name, 'name');
  const imageUrl = str(b.image_url, 'image_url', { max: 255, required: false });
  if (!Array.isArray(b.variants) || !b.variants.length) throw new HttpError(400, 'At least one variant is required');

  const id = await withTransaction(async (conn) => {
    const [p] = await conn.query('INSERT INTO products (category_id, name, image_url) VALUES (?, ?, ?)', [categoryId, name, imageUrl]);
    for (const v of b.variants) {
      const [vr] = await conn.query(
        'INSERT INTO product_variants (product_id, name, price) VALUES (?, ?, ?)',
        [p.insertId, str(v.name, 'variant name', { max: 50 }), toNumber(v.price, 'price')]
      );
      if (v.recipe) await saveRecipe(conn, vr.insertId, v.recipe);
    }
    if (b.modifier_group_ids) await saveModifierGroups(conn, p.insertId, b.modifier_group_ids);
    return p.insertId;
  });
  res.status(201).json({ id });
}));

// PUT /api/products/:id  { name?, category_id?, image_url?, is_active?, modifier_group_ids? }
router.put('/:id', admin, asyncHandler(async (req, res) => {
  const id = toInt(req.params.id, 'id', { min: 1 });
  const b = req.body || {};
  await withTransaction(async (conn) => {
    const [exists] = await conn.query('SELECT id FROM products WHERE id = ?', [id]);
    if (!exists.length) throw new HttpError(404, 'Product not found');

    const fields = [];
    const vals = [];
    if (b.name !== undefined) { fields.push('name = ?'); vals.push(str(b.name, 'name')); }
    if (b.category_id !== undefined) { fields.push('category_id = ?'); vals.push(toInt(b.category_id, 'category_id', { min: 1 })); }
    if (b.image_url !== undefined) { fields.push('image_url = ?'); vals.push(str(b.image_url, 'image_url', { max: 255, required: false })); }
    if (b.is_active !== undefined) { fields.push('is_active = ?'); vals.push(b.is_active ? 1 : 0); }
    if (fields.length) await conn.query(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`, [...vals, id]);
    if (b.modifier_group_ids !== undefined) await saveModifierGroups(conn, id, b.modifier_group_ids);
  });
  res.json({ ok: true });
}));

// POST /api/products/:id/variants  { name, price, recipe? }
router.post('/:id/variants', admin, asyncHandler(async (req, res) => {
  const productId = toInt(req.params.id, 'id', { min: 1 });
  const b = req.body || {};
  const id = await withTransaction(async (conn) => {
    const [exists] = await conn.query('SELECT id FROM products WHERE id = ?', [productId]);
    if (!exists.length) throw new HttpError(404, 'Product not found');
    const [vr] = await conn.query(
      'INSERT INTO product_variants (product_id, name, price) VALUES (?, ?, ?)',
      [productId, str(b.name, 'name', { max: 50 }), toNumber(b.price, 'price')]
    );
    if (b.recipe) await saveRecipe(conn, vr.insertId, b.recipe);
    return vr.insertId;
  });
  res.status(201).json({ id });
}));

module.exports = router;
