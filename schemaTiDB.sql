-- =====================================================================
-- THEN4 CSMS - Coffee Shop Management System
-- TiDB / MySQL 8.0 Production Schema (InnoDB, utf8mb4)
-- =====================================================================

CREATE DATABASE IF NOT EXISTS csms_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE csms_db;
SET time_zone = '+07:00';

-- 1. Users
CREATE TABLE users (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    username      VARCHAR(50)  NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role          ENUM('Admin', 'Cashier') NOT NULL DEFAULT 'Cashier',
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. Categories
CREATE TABLE categories (
    id   INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(100) NOT NULL UNIQUE
) ENGINE=InnoDB;

-- 3. Ingredients & inventory
CREATE TABLE ingredients (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(100) NOT NULL UNIQUE,
    unit          VARCHAR(20)  NOT NULL,
    stock         DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    reorder_level DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    is_active     BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

-- 4. Products & variants
CREATE TABLE products (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    category_id INT NOT NULL,
    name        VARCHAR(100) NOT NULL,
    image_url   VARCHAR(255) NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_product_name (category_id, name),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE product_variants (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    product_id INT NOT NULL,
    name       VARCHAR(50) NOT NULL,
    price      DECIMAL(10,2) NOT NULL,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_variant_name (product_id, name),
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT chk_variant_price CHECK (price >= 0)
) ENGINE=InnoDB;

-- 5. Recipes
CREATE TABLE recipes (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    variant_id    INT NOT NULL,
    ingredient_id INT NOT NULL,
    quantity      DECIMAL(10,2) NOT NULL,
    UNIQUE KEY uq_recipe (variant_id, ingredient_id),
    INDEX idx_recipes_ingredient (ingredient_id),
    FOREIGN KEY (variant_id)    REFERENCES product_variants(id) ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)      ON DELETE RESTRICT,
    CONSTRAINT chk_recipe_qty CHECK (quantity > 0)
) ENGINE=InnoDB;

-- 6. Modifiers
CREATE TABLE modifier_groups (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    name        VARCHAR(50) NOT NULL UNIQUE,
    is_optional BOOLEAN NOT NULL DEFAULT FALSE,
    min_select  TINYINT UNSIGNED NOT NULL DEFAULT 0,
    max_select  TINYINT UNSIGNED NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE modifier_options (
    id        INT AUTO_INCREMENT PRIMARY KEY,
    group_id  INT NOT NULL,
    name      VARCHAR(50) NOT NULL,
    price     DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE KEY uq_option_name (group_id, name),
    FOREIGN KEY (group_id) REFERENCES modifier_groups(id) ON DELETE CASCADE,
    CONSTRAINT chk_option_price CHECK (price >= 0)
) ENGINE=InnoDB;

CREATE TABLE modifier_adjustments (
    id             INT AUTO_INCREMENT PRIMARY KEY,
    option_id      INT NOT NULL,
    variant_id     INT NULL,
    ingredient_id  INT NOT NULL,
    quantity_delta DECIMAL(10,2) NOT NULL,
    UNIQUE KEY uq_adjust (option_id, variant_id, ingredient_id),
    INDEX idx_adjust_variant (variant_id),
    INDEX idx_adjust_ingredient (ingredient_id),
    FOREIGN KEY (option_id)     REFERENCES modifier_options(id)  ON DELETE CASCADE,
    FOREIGN KEY (variant_id)    REFERENCES product_variants(id)  ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)       ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE product_modifier_groups (
    product_id INT NOT NULL,
    group_id   INT NOT NULL,
    PRIMARY KEY (product_id, group_id),
    INDEX idx_pmg_group (group_id),
    FOREIGN KEY (product_id) REFERENCES products(id)        ON DELETE CASCADE,
    FOREIGN KEY (group_id)   REFERENCES modifier_groups(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 7. Sales & POS transactions
CREATE TABLE sales (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    user_id     INT NOT NULL,
    order_type  ENUM('Dine-in', 'Takeaway') NOT NULL DEFAULT 'Dine-in',
    subtotal    DECIMAL(10,2) NOT NULL,
    discount    DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    total       DECIMAL(10,2) NOT NULL,
    status      ENUM('Completed', 'Voided') NOT NULL DEFAULT 'Completed',
    void_reason VARCHAR(255) NULL,
    voided_by   INT NULL,
    voided_at   TIMESTAMP NULL DEFAULT NULL,
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_sales_created (created_at),
    INDEX idx_sales_user (user_id, created_at),
    INDEX idx_sales_voided_by (voided_by),
    FOREIGN KEY (user_id)   REFERENCES users(id),
    FOREIGN KEY (voided_by) REFERENCES users(id),
    CONSTRAINT chk_sale_amounts CHECK (subtotal >= 0 AND discount >= 0 AND total >= 0 AND total = subtotal - discount)
) ENGINE=InnoDB;

CREATE TABLE sale_details (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    sale_id    INT NOT NULL,
    variant_id INT NOT NULL,
    quantity   INT NOT NULL,
    unit_price DECIMAL(10,2) NOT NULL,
    INDEX idx_sale_details_sale (sale_id),
    INDEX idx_sale_details_variant (variant_id),
    FOREIGN KEY (sale_id)    REFERENCES sales(id) ON DELETE CASCADE,
    FOREIGN KEY (variant_id) REFERENCES product_variants(id),
    CONSTRAINT chk_sale_qty CHECK (quantity > 0)
) ENGINE=InnoDB;

CREATE TABLE sale_detail_modifiers (
    id             INT AUTO_INCREMENT PRIMARY KEY,
    sale_detail_id INT NOT NULL,
    option_id      INT NOT NULL,
    price          DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    INDEX idx_sdm_detail (sale_detail_id),
    INDEX idx_sdm_option (option_id),
    FOREIGN KEY (sale_detail_id) REFERENCES sale_details(id)     ON DELETE CASCADE,
    FOREIGN KEY (option_id)      REFERENCES modifier_options(id)
) ENGINE=InnoDB;

CREATE TABLE payments (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    sale_id         INT NOT NULL,
    method          ENUM('Cash', 'QR') NOT NULL,
    amount          DECIMAL(10,2) NOT NULL,
    received_amount DECIMAL(10,2) NOT NULL,
    change_amount   DECIMAL(10,2) GENERATED ALWAYS AS (received_amount - amount) STORED,
    user_id         INT NOT NULL,
    created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_payments_sale (sale_id),
    INDEX idx_payments_user (user_id),
    FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id),
    CONSTRAINT chk_payment CHECK (amount >= 0 AND received_amount >= amount)
) ENGINE=InnoDB;

-- 8. Inventory ledger
CREATE TABLE stock_transactions (
    id            INT AUTO_INCREMENT PRIMARY KEY,
    ingredient_id INT NOT NULL,
    type          ENUM('IN', 'OUT', 'ADJUSTMENT') NOT NULL,
    quantity      DECIMAL(12,2) NOT NULL,
    balance_after DECIMAL(12,2) NULL,
    reference     VARCHAR(255) NULL,
    user_id       INT NOT NULL,
    created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_stock_tx (ingredient_id, created_at),
    INDEX idx_stock_tx_user (user_id),
    FOREIGN KEY (ingredient_id) REFERENCES ingredients(id),
    FOREIGN KEY (user_id)       REFERENCES users(id)
) ENGINE=InnoDB;

-- 9. Suppliers & purchasing
CREATE TABLE suppliers (
    id        INT AUTO_INCREMENT PRIMARY KEY,
    name      VARCHAR(100) NOT NULL,
    phone     VARCHAR(50) NULL,
    address   VARCHAR(255) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
) ENGINE=InnoDB;

CREATE TABLE purchase_orders (
    id          INT AUTO_INCREMENT PRIMARY KEY,
    supplier_id INT NOT NULL,
    user_id     INT NOT NULL,
    status      ENUM('Ordered', 'Partial', 'Received') NOT NULL DEFAULT 'Ordered',
    note        VARCHAR(255) NULL,
    created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    received_at TIMESTAMP NULL DEFAULT NULL,
    INDEX idx_po_status (status, created_at),
    INDEX idx_po_supplier (supplier_id),
    INDEX idx_po_user (user_id),
    FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
    FOREIGN KEY (user_id)     REFERENCES users(id)
) ENGINE=InnoDB;

CREATE TABLE purchase_order_details (
    id                INT AUTO_INCREMENT PRIMARY KEY,
    po_id             INT NOT NULL,
    ingredient_id     INT NOT NULL,
    quantity          DECIMAL(12,2) NOT NULL,
    received_quantity DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    unit_cost         DECIMAL(10,4) NOT NULL,
    UNIQUE KEY uq_po_ingredient (po_id, ingredient_id),
    INDEX idx_pod_ingredient (ingredient_id),
    FOREIGN KEY (po_id)         REFERENCES purchase_orders(id) ON DELETE CASCADE,
    FOREIGN KEY (ingredient_id) REFERENCES ingredients(id),
    CONSTRAINT chk_po_qty CHECK (quantity > 0 AND received_quantity >= 0 AND received_quantity <= quantity)
) ENGINE=InnoDB;

-- 10. Views
CREATE VIEW v_low_stock AS
SELECT id, name, unit, stock, reorder_level
FROM ingredients
WHERE is_active = TRUE AND stock <= reorder_level;

CREATE VIEW v_daily_sales AS
SELECT DATE(created_at) AS sale_date,
       COUNT(*)         AS orders,
       SUM(subtotal)    AS subtotal,
       SUM(discount)    AS discount,
       SUM(total)       AS total
FROM sales
WHERE status = 'Completed'
GROUP BY DATE(created_at);

-- SEED DATA
INSERT INTO users (name, username, password_hash, role) VALUES
('Mam Sopiron', 'admin', '$2b$10$tFTsg47hD/J/pPBfMQwtf.py.AduNsiWraPuUqQsKQsL68jtKuqfm', 'Admin'),
('Sokha Chan',  'sokha', '$2b$10$StLTG8ozh66vOLtmEUxT1uSshU.QVLpCcBP0z8gyP.4CfneV.5CMy', 'Cashier');
INSERT INTO categories (id, name) VALUES
(1, 'Hot Coffee'), (2, 'Iced Coffee'), (3, 'Tea'), (4, 'Smoothie'), (5, 'Bakery');
INSERT INTO ingredients (id, name, unit, stock, reorder_level) VALUES
(1,  'Espresso beans',  'g',   2000, 500),
(2,  'Fresh milk',      'ml',  6000, 1500),
(3,  'Oat milk',        'ml',  1200, 1000),
(4,  'Ice',             'g',   5000, 1000),
(5,  'Cups',            'pcs', 150,  50),
(6,  'Matcha powder',   'g',   100,  60),
(7,  'Croissant',       'pcs', 15,   6),
(8,  'Sugar syrup',     'ml',  1500, 300),
(9,  'Black tea leaves','g',   400,  100),
(10, 'Mango puree',     'ml',  3000, 800);
INSERT INTO products (id, category_id, name) VALUES
(1, 1, 'Cappuccino'),
(2, 2, 'Iced Latte'),
(3, 1, 'Americano'),
(4, 3, 'Matcha Latte'),
(5, 3, 'Milk Tea'),
(6, 4, 'Mango Smoothie'),
(7, 5, 'Butter Croissant');
INSERT INTO product_variants (id, product_id, name, price) VALUES
(1,  1, 'Small',   3.00),
(2,  1, 'Large',   3.80),
(3,  2, 'Small',   3.25),
(4,  2, 'Large',   4.00),
(5,  3, 'Small',   2.50),
(6,  3, 'Large',   3.20),
(7,  4, 'Small',   3.50),
(8,  4, 'Large',   4.30),
(9,  5, 'Small',   2.50),
(10, 5, 'Large',   3.20),
(11, 6, 'Regular', 4.00),
(12, 7, 'Regular', 2.20);
INSERT INTO recipes (variant_id, ingredient_id, quantity) VALUES
(1, 1, 9),  (1, 2, 120), (1, 5, 1),
(2, 1, 18), (2, 2, 180), (2, 5, 1),
(3, 1, 9),  (3, 2, 120), (3, 4, 100), (3, 5, 1),
(4, 1, 18), (4, 2, 180), (4, 4, 150), (4, 5, 1),
(5, 1, 9),  (5, 5, 1),
(6, 1, 18), (6, 5, 1),
(7, 6, 4),  (7, 2, 120), (7, 8, 10), (7, 5, 1),
(8, 6, 6),  (8, 2, 180), (8, 8, 15), (8, 5, 1),
(9, 9, 5),  (9, 2, 100), (9, 8, 15), (9, 5, 1),
(10, 9, 8), (10, 2, 150), (10, 8, 20), (10, 5, 1),
(11, 10, 150), (11, 4, 120), (11, 8, 15), (11, 5, 1),
(12, 7, 1);
INSERT INTO modifier_groups (id, name, is_optional, min_select, max_select) VALUES
(1, 'Milk Type',     FALSE, 1, 1),
(2, 'Sugar Level',   FALSE, 1, 1),
(3, 'Coffee Extras', TRUE,  0, 3);
INSERT INTO modifier_options (id, group_id, name, price) VALUES
(1, 1, 'Fresh milk',   0.00),
(2, 1, 'Oat milk',     0.50),
(3, 2, 'Normal sugar', 0.00),
(4, 2, 'Less sugar',   0.00),
(5, 2, 'No sugar',     0.00),
(6, 3, 'Extra shot',   0.75),
(7, 3, 'Extra syrup',  0.25);
INSERT INTO modifier_adjustments (option_id, variant_id, ingredient_id, quantity_delta)
SELECT 2, variant_id, 2, -quantity FROM recipes WHERE ingredient_id = 2;
INSERT INTO modifier_adjustments (option_id, variant_id, ingredient_id, quantity_delta)
SELECT 2, variant_id, 3, quantity FROM recipes WHERE ingredient_id = 2;
INSERT INTO modifier_adjustments (option_id, variant_id, ingredient_id, quantity_delta)
SELECT 4, variant_id, 8, -ROUND(quantity / 2, 2) FROM recipes WHERE ingredient_id = 8;
INSERT INTO modifier_adjustments (option_id, variant_id, ingredient_id, quantity_delta)
SELECT 5, variant_id, 8, -quantity FROM recipes WHERE ingredient_id = 8;
INSERT INTO modifier_adjustments (option_id, variant_id, ingredient_id, quantity_delta) VALUES
(6, NULL, 1, 9),
(7, NULL, 8, 10);
INSERT INTO product_modifier_groups (product_id, group_id) VALUES
(1, 1), (2, 1), (4, 1), (5, 1),
(4, 2), (5, 2), (6, 2),
(1, 3), (2, 3), (3, 3);
INSERT INTO suppliers (name, phone) VALUES
('Angkor Coffee Roasters', '012 345 678'),
('Siem Reap Dairy & Bakery', '098 765 432');
INSERT INTO stock_transactions (ingredient_id, type, quantity, balance_after, reference, user_id)
SELECT id, 'IN', stock, stock, 'Opening stock', 1 FROM ingredients;
-- RESET AUTO_INCREMENT COUNTERS FOR TiDB
ALTER TABLE categories AUTO_INCREMENT = 6;
ALTER TABLE ingredients AUTO_INCREMENT = 11;
ALTER TABLE products AUTO_INCREMENT = 8;
ALTER TABLE product_variants AUTO_INCREMENT = 13;
ALTER TABLE modifier_groups AUTO_INCREMENT = 4;
ALTER TABLE modifier_options AUTO_INCREMENT = 8;

