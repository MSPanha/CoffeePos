# Then4 CSMS – Coffee Shop Management System

Complete reference for the **backend API** and its database, written so a developer (or an AI assistant) can build or adapt a frontend without reading the server code.

- **Backend:** Node.js 20+, Express 5, `mysql2` (promise pool), MariaDB/MySQL, JWT auth, `zod` validation
- **Frontend (existing):** React 18 + Vite, plain CSS "dark glass" theme, native `fetch` wrapper
- **Database:** `csms_db` (InnoDB, utf8mb4), created by `schema.sql`
- **Roles:** `Admin`, `Cashier`

```
then4-csms/
├── schema.sql                 # drops + recreates csms_db, creates tables/views, seeds demo data
├── server/
│   ├── server.js              # app setup: helmet, morgan, cors, rate limits, routes, error handler
│   ├── config/db.js           # mysql2 pool + withTransaction() helper
│   ├── middleware/auth.js     # authenticate (JWT), requireRole(...)
│   ├── services/inventory.js  # calculateUsage(), applyStockMovement() (stock + ledger)
│   ├── utils/http.js          # HttpError, asyncHandler, input helpers
│   ├── utils/validate.js      # zod schemas for login and checkout
│   └── routes/                # auth, users, product, sale, stock, purchase
└── client/                    # React (Vite) frontend
```

---

## 1. Run it

```bash
# database (MariaDB on Void Linux: service is "mysqld")
sudo mariadb < schema.sql          # WARNING: drops and recreates csms_db
sudo mariadb -e "CREATE USER IF NOT EXISTS 'csms_user'@'localhost' IDENTIFIED BY 'yourpass'; GRANT ALL PRIVILEGES ON csms_db.* TO 'csms_user'@'localhost'; FLUSH PRIVILEGES;"

# backend
cd server
cp .env.example .env               # then edit it
npm install
npm run dev                        # node --watch server.js   (restart manually after .env changes)

# frontend
cd ../client && npm install && npm run dev      # http://localhost:5173
```

### Environment variables (`server/.env`)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | API port. **The Vite proxy in this project expects `5000`.** |
| `NODE_ENV` | – | `production` switches request logging to `combined` |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MariaDB location |
| `DB_USER` / `DB_PASSWORD` | – | Database login (`csms_user`) |
| `DB_NAME` | `csms_db` | Database name |
| `DB_TIMEZONE` | `+07:00` | Session time zone (Cambodia). Used for `CURDATE()`, "today" and date filters |
| `JWT_SECRET` | **required** | Server exits at start if missing |
| `JWT_EXPIRES` | `8h` | Token lifetime |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Comma-separated list of allowed CORS origins |
| `ALLOW_NEGATIVE_STOCK` | `false` | `true` lets checkout push stock below zero instead of rejecting the sale |
| `LOGIN_RATE_LIMIT` | `10` | Failed logins allowed per 15 min per IP |

### Frontend connection (Vite)

`client/vite.config.js` proxies `/api/*` to `http://localhost:5000`, so the browser calls relative URLs such as `fetch('/api/products')`. For a deployed build set `VITE_API_URL` (e.g. `https://api.example.com`) and add the site's origin to `CLIENT_ORIGIN`.

---

## 2. API conventions

- **Base path:** all routes start with `/api`. Bodies are JSON (`Content-Type: application/json`, max 100 kB).
- **Auth header:** `Authorization: Bearer <token>` on every route except `POST /api/auth/login` and `GET /api/health`.
- **Error format (always):** `{ "error": "Human readable message" }`. The key is **`error`**, not `message`. A frontend should read `data.error` (the existing `client.js` reads `data.message || data.error`).
- **Status codes**

| Code | Meaning |
|---|---|
| 200 / 201 | OK / created |
| 400 | Validation failed (zod messages look like `items.0.quantity: Invalid input: expected number, received string`) |
| 401 | Missing, invalid or expired token; or wrong login |
| 403 | Role not allowed (`{"error":"Forbidden"}`) |
| 404 | Unknown route or record |
| 409 | Conflict: duplicate (`That record already exists`), in use, or **not enough stock** |
| 429 | Rate limited |
| 500 | `{"error":"Internal server error"}`. The real cause is printed in the server terminal |

- **Numbers:** money and quantities come back as JSON **numbers** (`decimalNumbers` is on), never strings. Send numbers, not strings, in request bodies (zod rejects `"5"` for numeric fields on login/checkout).
- **Booleans:** `is_active`, `is_optional`, `low` are returned as `true/false`.
- **Dates:** `created_at` etc. are ISO-8601 UTC strings (`2026-12-22T03:15:00.000Z`); format them with the browser's locale. Date filters (`from`, `to`) are `YYYY-MM-DD` interpreted in the server time zone (`+07:00`), inclusive on both ends.
- **Soft delete:** there are **no DELETE endpoints**. Products, variants, ingredients, suppliers and users are deactivated with `is_active: false`.
- **Rate limits:** login = 10 *failed* attempts / 15 min / IP (successful logins don't count, 429 `Too many login attempts. Try again in a few minutes.`); everything under `/api` = 300 requests / min.
- **Roles:** unless marked **Admin**, a route is open to any logged-in user (Admin or Cashier).

---

## 3. Endpoints

### Health
| | |
|---|---|
| `GET /api/health` | No auth. `{ "status": "ok" }` (500 if the database is unreachable) |

### Auth
| Endpoint | Body | Response |
|---|---|---|
| `POST /api/auth/login` | `{ "username": "admin", "password": "admin123" }` | `{ "token": "<jwt>", "user": { "id", "name", "username", "role" } }`. 401 `Invalid username or password` (also for deactivated users) |
| `GET /api/auth/me` | – | `{ "id", "name", "username", "role" }` (read from the token, not the database) |
| `POST /api/auth/change-password` | `{ "current_password", "new_password" }` (new ≥ 6 chars) | `{ "ok": true }`. 401 if the current password is wrong |

The JWT payload is `{ id, name, username, role, iat, exp }`. A deactivated user's existing token keeps working until it expires.

### Users (Admin)
| Endpoint | Body | Response |
|---|---|---|
| `GET /api/users` | – | `[{ id, name, username, role, is_active, created_at }]` |
| `POST /api/users` | `{ name, username, password (≥6), role? = "Cashier" }` | 201 `{ id, name, username, role, is_active: true }`. 409 if the username exists |
| `PUT /api/users/:id` | any of `{ name, role, is_active, password }` | `{ ok: true }`. You cannot deactivate or demote **yourself** (400) |

### Products

Reads are open to any user; **writes are Admin**. A cashier's `GET /api/products` returns only active products and active variants.

`GET /api/products` (add `?all=1` as Admin to include inactive products and variants) returns the full POS menu in one call:

```json
[{
  "id": 1, "category_id": 1, "category": "Hot Coffee", "name": "Cappuccino",
  "image_url": null, "is_active": true,
  "variants": [
    { "id": 1, "product_id": 1, "name": "Small", "price": 3, "is_active": true },
    { "id": 2, "product_id": 1, "name": "Large", "price": 3.8, "is_active": true }
  ],
  "modifier_groups": [
    { "id": 1, "name": "Milk Type", "is_optional": false, "min_select": 1, "max_select": 1,
      "options": [ { "id": 1, "group_id": 1, "name": "Fresh milk", "price": 0 },
                   { "id": 2, "group_id": 1, "name": "Oat milk",   "price": 0.5 } ] },
    { "id": 3, "name": "Coffee Extras", "is_optional": true, "min_select": 0, "max_select": 3,
      "options": [ { "id": 6, "group_id": 3, "name": "Extra shot", "price": 0.75 } ] }
  ]
}]
```

| Endpoint | Auth | Body → Response |
|---|---|---|
| `GET /api/products/categories` | any | `[{ id, name }]` |
| `POST /api/products/categories` | Admin | `{ name }` → 201 `{ id, name }` |
| `PUT /api/products/categories/:id` | Admin | `{ name }` → `{ ok: true }` |
| `GET /api/products/modifiers` | any | `[{ id, name, is_optional, min_select, max_select, options: [{ id, group_id, name, price }] }]` (all groups, for admin forms) |
| `GET /api/products/variants/:id/recipe` | any | `[{ ingredient_id, name, unit, quantity }]` |
| `POST /api/products` | Admin | `{ category_id, name, image_url?, variants: [{ name, price, recipe?: [{ ingredient_id, quantity }] }], modifier_group_ids?: [] }` → 201 `{ id }` (at least one variant required) |
| `PUT /api/products/:id` | Admin | any of `{ name, category_id, image_url, is_active, modifier_group_ids }` → `{ ok: true }`. `modifier_group_ids` **replaces** the whole list |
| `POST /api/products/:id/variants` | Admin | `{ name, price, recipe? }` → 201 `{ id }` |
| `PUT /api/products/variants/:id` | Admin | any of `{ name, price, is_active, recipe }` → `{ ok: true }`. `recipe` **replaces** the whole recipe |

Validation: `price` ≥ 0 (rounded to 2 decimals); recipe `quantity` ≥ 0.01; one entry per ingredient per recipe; variant names unique per product.

### Sales / POS

**`POST /api/sales`: checkout** (any user)

```json
{
  "order_type": "Dine-in",              // "Dine-in" | "Takeaway"  (default "Dine-in")
  "discount": 0,                        // dollars, number >= 0, cannot exceed the subtotal
  "items": [
    { "variant_id": 1, "quantity": 2, "modifier_option_ids": [2, 6] }
  ],
  "payment": { "method": "Cash", "received_amount": 10 }   // or { "method": "QR" }
}
```

Response 201: `{ "id": 12, "subtotal": 8.5, "discount": 0, "total": 8.5, "payment": { "method": "Cash", "received_amount": 10, "change": 1.5 } }`

Rules, all enforced by the server inside **one database transaction** (sale, lines, payment, stock deduction and ledger succeed or fail together):
1. **Prices always come from the database.** Client-sent prices are ignored. Line price = variant price + sum of selected modifier option prices; subtotal = Σ line price × quantity (computed in cents).
2. Variants and products must be active, else 400 `Item <id> is not available`.
3. Modifier options must belong to a group linked to that product (`product_modifier_groups`), else 400 `Option <id> is not available for <product>`.
4. **Group rules:** for every group linked to the product, the number of chosen options must be between `min_select` and `max_select`: 400 `<product>: please choose <group>` or `<product>: too many <group> options`. Duplicate option ids in one line are collapsed, so "2× extra shot" is **not** possible (use the line `quantity`).
5. Cash: `received_amount` required and ≥ total (400 `Cash received is less than the total`). QR: received = total.
6. **Stock:** ingredients are deducted from the recipe (see §5). If any ingredient would go below zero: 409 `Not enough Oat milk in stock (have 100, need 240)` and nothing is saved (unless `ALLOW_NEGATIVE_STOCK=true`).
7. Limits: ≤ 100 items per sale, `quantity` ≤ 100 per line, ≤ 20 options per line.

| Endpoint | Auth | Response |
|---|---|---|
| `GET /api/sales?from=&to=&status=&limit=` | any (cashiers see **only their own** sales) | `[{ id, created_at, order_type, subtotal, discount, total, status, cashier, method }]`, newest first. `status` = `Completed` or `Voided`; `limit` default 50, max 500 |
| `GET /api/sales/summary` | Admin | see below |
| `GET /api/sales/:id` | any (cashier: own sales only, else 404) | see below |
| `POST /api/sales/:id/void` | Admin | body `{ reason }` → `{ ok: true }`. Marks the sale `Voided` and **returns the ingredients to stock**; 409 if already voided |

`GET /api/sales/summary` (today = server time zone):
```json
{
  "today": { "orders": 3, "revenue": 12.5, "discounts": 0 },
  "top_products": [ { "name": "Cappuccino", "qty": 4, "revenue": 12 } ],       // today, top 5 by quantity
  "last_7_days": [ { "sale_date": "2026-12-21T17:00:00.000Z", "orders": 3, "total": 12.5 } ],  // only days that have sales
  "low_stock": [ { "id": 3, "name": "Oat milk", "unit": "ml", "stock": 900, "reorder_level": 1000 } ]
}
```
Voided sales are excluded from revenue and the last-7-days chart. `sale_date` is a DATE serialized as an ISO timestamp, so convert it to a local date in the browser and fill in missing days with 0.

`GET /api/sales/:id`:
```json
{ "id": 5, "created_at": "...", "order_type": "Dine-in", "subtotal": 3.5, "discount": 0, "total": 3.5,
  "status": "Completed", "void_reason": null, "voided_at": null, "user_id": 2, "cashier": "Sokha Chan",
  "items": [ { "id": 9, "variant_id": 1, "quantity": 1, "unit_price": 3, "product": "Cappuccino", "variant": "Small",
               "modifiers": [ { "sale_detail_id": 9, "name": "Oat milk", "price": 0.5 } ] } ],
  "payment": { "method": "Cash", "amount": 3.5, "received_amount": 5, "change_amount": 1.5 } }
```
`unit_price` is the **variant price only**. Line total on a receipt = `(unit_price + Σ modifier.price) × quantity`. Modifier prices are snapshotted at sale time.

### Stock / Ingredients
| Endpoint | Auth | Body → Response |
|---|---|---|
| `GET /api/stock/ingredients` | any | `[{ id, name, unit, stock, reorder_level, is_active, low }]` where `low = stock <= reorder_level` |
| `POST /api/stock/ingredients` | Admin | `{ name, unit, stock?, reorder_level? }` → 201 `{ id }`. Opening `stock` is written to the ledger as `IN` "Opening stock" |
| `PUT /api/stock/ingredients/:id` | Admin | any of `{ name, unit, reorder_level, is_active }` → `{ ok: true }`. **Stock itself cannot be edited here** |
| `GET /api/stock/ledger?ingredient_id=&type=&from=&to=&limit=` | Admin | `[{ id, created_at, type, quantity, balance_after, reference, ingredient_id, ingredient, unit, user }]`, newest first; `type` = `IN`/`OUT`/`ADJUSTMENT`; limit default 100, max 500 |
| `POST /api/stock/adjust` | Admin | `{ ingredient_id, quantity (signed, non-zero), reason }` → `{ ok: true }`. 409 if it would go below zero |

### Purchasing
| Endpoint | Auth | Body → Response |
|---|---|---|
| `GET /api/purchases/suppliers` | any | `[{ id, name, phone, address, is_active }]` |
| `POST /api/purchases/suppliers` | Admin | `{ name, phone?, address? }` → 201 `{ id }` |
| `PUT /api/purchases/suppliers/:id` | Admin | any of `{ name, phone, address, is_active }` → `{ ok: true }` |
| `GET /api/purchases?status=` | any | `[{ id, status, note, created_at, received_at, supplier, created_by, total }]`, newest first (max 100). `status` = `Ordered`/`Partial`/`Received` |
| `GET /api/purchases/:id` | any | `{ id, status, note, created_at, received_at, supplier, items: [{ id, ingredient_id, ingredient, unit, quantity, received_quantity, unit_cost }] }` |
| `POST /api/purchases` | Admin | `{ supplier_id, note?, items: [{ ingredient_id, quantity, unit_cost }] }` → 201 `{ id }`. One line per ingredient. Stock is **not** changed yet |
| `POST /api/purchases/:id/receive` | Admin | `{ items?: [{ detail_id, quantity }] }` → `{ ok: true, status }`. Omit `items` to receive everything outstanding. Adds stock (ledger `IN`, reference `PO #n`) and sets status `Partial` or `Received`. Cannot receive more than ordered; 409 if already `Received` |

---

## 4. Database

`schema.sql` creates 18 tables, 2 views and demo data. It is the source of truth for exact column types, keys and constraints (give this file to anyone who needs column-level detail). It starts with `DROP DATABASE IF EXISTS csms_db; CREATE DATABASE csms_db …`, so importing it **wipes the database**; remove the DROP line before using it on real data.

### 4.1 How the backend connects (`server/config/db.js`)

The server uses one shared **mysql2 promise pool**. Nothing else in the code opens its own connection.

```js
mysql.createPool({
  host: DB_HOST, port: DB_PORT, user: DB_USER, password: DB_PASSWORD, database: DB_NAME,
  waitForConnections: true, connectionLimit: 10,
  charset: 'utf8mb4',
  decimalNumbers: true,   // DECIMAL columns come back as JS numbers, not strings
  timezone: DB_TIMEZONE,  // '+07:00': how JS Dates are read and written
});
pool.pool.on('connection', c => c.query(`SET time_zone = '${DB_TIMEZONE}'`));  // CURDATE(), NOW() follow Cambodia time
```

- **Credentials:** a dedicated MariaDB user (`csms_user`) with `ALL PRIVILEGES` on `csms_db` only, never `root`. Create it with the commands in §1.
- **Where it connects:** `localhost:3306` by default (socket or TCP on the same machine). MariaDB on Void Linux runs as the runit service `mysqld`.
- **Queries:** always parameterized with `?` placeholders (`pool.query(sql, [values])`), never string-concatenated, so values are escaped by the driver. `query()` is used instead of `execute()` because the code relies on `WHERE id IN (?)` with arrays and bulk `INSERT … VALUES ?`, which `execute()` does not support.
- **Transactions:** `withTransaction(async (conn) => { … })` takes one connection from the pool, runs `BEGIN`, commits when the function returns and **rolls back on any thrown error**. Used by checkout, void, purchase creation/receiving, stock adjustments and product saves.
- **Row locking:** stock changes use `SELECT … FROM ingredients WHERE id IN (…) ORDER BY id FOR UPDATE`, so two simultaneous checkouts cannot both spend the same stock. Rows are locked in id order to avoid deadlocks.
- **Health check:** `GET /api/health` runs `SELECT 1`. A 500 there means the database is unreachable or the credentials are wrong; the exact MariaDB error is printed in the server terminal.
- **Env changes need a manual restart.** `node --watch` reloads on code changes, not on `.env` changes.

### 4.2 Connection troubleshooting

| Symptom (server terminal) | Cause and fix |
|---|---|
| `ER_ACCESS_DENIED_ERROR … using password: YES` | Wrong `DB_USER`/`DB_PASSWORD` in `server/.env`, the user does not exist, or the server was not restarted after editing `.env` |
| `ECONNREFUSED 127.0.0.1:3306` | MariaDB is not running: `sudo sv start mysqld` (check with `sudo sv status mysqld`) |
| `ER_BAD_DB_ERROR: Unknown database 'csms_db'` | `schema.sql` was never imported, or `DB_NAME` is wrong |
| `ER_NO_SUCH_TABLE` | Partial or old import: re-import `schema.sql` |
| `ER_DUP_ENTRY` (API 409) | Importing twice without the DROP line; or inserting a duplicate username, product name, recipe line, etc. |
| `JWT_SECRET is missing` | `server/.env` is missing or has no `JWT_SECRET`; the server exits at start |
| Browser shows only "Request failed with status 500" and the backend terminal is quiet | Backend not running on the port the Vite proxy expects (5000) |

Quick manual check from a shell:

```bash
mariadb -u csms_user -p csms_db -e "SELECT id, username, role FROM users;"
cd server && node -e "require('./config/db').pool.query('SELECT 1').then(()=>console.log('DB OK')).catch(e=>console.log(e.code,'-',e.message)).finally(()=>process.exit())"
```

### 4.3 Tables

| Table | Purpose / key columns |
|---|---|
| `users` | `username` (unique), `password_hash` (bcrypt), `role` Admin/Cashier, `is_active` |
| `categories` | `name` unique |
| `ingredients` | `unit` ('g','ml','pcs'), `stock`, `reorder_level`, `is_active` |
| `products` | `category_id`, `name`, `image_url`, `is_active` |
| `product_variants` | `product_id`, `name` (Small/Large/Regular…), `price`, `is_active`; unique (product, name) |
| `recipes` | Bill of materials: `variant_id`, `ingredient_id`, `quantity`; unique (variant, ingredient) |
| `modifier_groups` | `name`, `min_select`, `max_select`, `is_optional` |
| `modifier_options` | `group_id`, `name`, `price` (extra charge), `is_active` |
| `modifier_adjustments` | Ingredient effect of an option: `option_id`, `variant_id` (**NULL = every variant**), `ingredient_id`, signed `quantity_delta` |
| `product_modifier_groups` | Which groups the POS offers for which product |
| `sales` | `user_id`, `order_type`, `subtotal`, `discount`, `total`, `status` Completed/Voided, `void_reason`, `voided_by`, `voided_at`, `created_at` |
| `sale_details` | `sale_id`, `variant_id`, `quantity`, `unit_price` (snapshot) |
| `sale_detail_modifiers` | `sale_detail_id`, `option_id`, `price` (snapshot) |
| `payments` | `sale_id`, `method` Cash/QR, `amount`, `received_amount`, `change_amount` (generated) |
| `stock_transactions` | Ledger: `ingredient_id`, `type` IN/OUT/ADJUSTMENT, `quantity`, `balance_after`, `reference`, `user_id`, `created_at` |
| `suppliers`, `purchase_orders`, `purchase_order_details` | Purchasing; details hold `quantity`, `received_quantity`, `unit_cost` |

Views: `v_low_stock` (active ingredients with `stock <= reorder_level`) and `v_daily_sales` (completed sales grouped by date).

**Conventions**
- Ledger quantities: `IN` and `OUT` are stored **positive**; `ADJUSTMENT` is **signed**. `balance_after` is the stock after that entry.
- Prices are snapshotted on sale lines and modifiers, so editing a price never rewrites old receipts.
- Foreign keys use `RESTRICT` where deleting would destroy history. That's why nothing is hard-deleted.

### 4.4 Seed data (after `schema.sql`)

- **Users:** `admin` / `admin123` (Admin, "Mam Sopiron"); `sokha` / `cashier123` (Cashier, "Sokha Chan"). Change these.
- **Categories:** Hot Coffee, Iced Coffee, Tea, Smoothie, Bakery.
- **Products (variants, price):** Cappuccino (Small 3.00, Large 3.80), Iced Latte (3.25, 4.00), Americano (2.50, 3.20), Matcha Latte (3.50, 4.30), Milk Tea (2.50, 3.20), Mango Smoothie (Regular 4.00), Butter Croissant (Regular 2.20). Every variant has a recipe.
- **Modifier groups:** Milk Type (required, choose 1: Fresh milk 0.00, Oat milk +0.50), Sugar Level (required, choose 1: Normal, Less, No sugar, all 0.00), Coffee Extras (optional, up to 3: Extra shot +0.75, Extra syrup +0.25).
- **Group → product links:** Milk Type on Cappuccino, Iced Latte, Matcha Latte, Milk Tea; Sugar Level on Matcha Latte, Milk Tea, Mango Smoothie; Coffee Extras on Cappuccino, Iced Latte, Americano. **So the POS must send one option for each *required* group** or the API returns 400.
- 10 ingredients, 2 suppliers, opening stock rows in the ledger.

---

## 5. Stock logic (how ingredients are deducted)

For each cart line, per unit sold:

```
usage = recipe(variant)  +  Σ modifier_adjustments of chosen options
        where adjustment.variant_id IS NULL OR adjustment.variant_id = line.variant_id
total_usage = usage × line.quantity     (summed across lines, per ingredient)
```

Only ingredients with positive net usage are deducted. Example: Cappuccino Small (9 g espresso, 120 ml fresh milk, 1 cup) with **Oat milk** (−120 ml fresh milk, +120 ml oat milk) and **Extra shot** (+9 g espresso), ×2 → 36 g espresso, 240 ml oat milk, 2 cups, 0 ml fresh milk.

Each deduction locks the ingredient rows (`SELECT … FOR UPDATE`, in id order), updates `ingredients.stock` and appends a `stock_transactions` row (`OUT`, reference `Sale #<id>`). Voiding a sale re-runs the same calculation using the **current** recipes and writes `IN` rows (reference `Void sale #<id>`). Receiving a purchase writes `IN` rows (reference `PO #<id>`).

---

## 6. Guidance for building a frontend

1. **Session:** `POST /api/auth/login`, then store `token` and `user` (the existing client uses `localStorage` keys `csms_token` and `csms_user`). Send the bearer token on every call. On a 401 (not from login) clear the session and return to the login screen.
2. **Role gating:** show Dashboard, Product, Purchase and Users only to `Admin`. Cashiers get Sale (POS and their own history) and Profile. The server enforces this, so the UI only needs to hide what would return 403.
3. **POS screen:** load `GET /api/products` once. Group by `category`. When a product is tapped, show a size selector from `variants`, then one control per entry in `modifier_groups`. A group with `max_select = 1` is a dropdown or radio (preselect the first option when `min_select >= 1`), and a group with `max_select > 1` is checkboxes limited to `max_select`. Price preview = variant price + selected option prices. Then `POST /api/sales`; on success show the receipt from `GET /api/sales/:id`.
4. **Show server errors verbatim:** messages such as `Not enough Oat milk in stock …` are written for cashiers.
5. **Admin product form:** `GET /api/products?all=1`, categories, modifiers and ingredients. To edit: `PUT /api/products/:id`, then `PUT` or `POST` each variant (recipe included). "Delete" a variant with `PUT …/variants/:id { is_active: false }`.
6. **Dashboard:** one `GET /api/sales/summary`, plus `GET /api/stock/ingredients` for stock health, plus `GET /api/sales?from=today&to=today` for the cash/QR and dine-in/takeaway splits.
7. **Currency:** USD, 2 decimals; unit costs on purchases use 4 decimals.

---

## 7. Known limitations

- No discount presets or promo codes (only a manual dollar `discount` per sale); no discounts table.
- No refunds other than whole-sale void; one payment per sale (the table could hold more).
- Modifier extras cannot be quantity > 1 per line; modifier groups and options are managed in SQL, not through the API.
- No image upload (`image_url` is just a string); no pagination beyond `limit`.
- Tokens cannot be revoked before they expire.
- Void uses the recipes as they are *now*, not as they were at sale time.
- No Manager role (the original project document lists one).
- Timestamps depend on the MariaDB session time zone; set `DB_TIMEZONE` and, ideally, `default-time-zone='+07:00'` in the MariaDB config.

## 8. Quick tests (curl)

```bash
TOKEN=$(curl -s -X POST localhost:5000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"admin123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

curl -s localhost:5000/api/products -H "Authorization: Bearer $TOKEN"
curl -s localhost:5000/api/sales/summary -H "Authorization: Bearer $TOKEN"

curl -s -X POST localhost:5000/api/sales -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"order_type":"Takeaway","items":[{"variant_id":1,"quantity":1,"modifier_option_ids":[1]}],"payment":{"method":"Cash","received_amount":5}}'
```
