require('dotenv').config();
const mysql = require('mysql2/promise');

const TZ = process.env.DB_TIMEZONE || '+07:00';

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 4000,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'csms_db',
  timezone: TZ,
  charset: 'utf8mb4',
  decimalNumbers: true, // DECIMAL columns come back as numbers, not strings
  ssl: {
    minVersion: 'TLSv1.2',
    rejectUnauthorized: true
  },
  waitForConnections: true,
  connectionLimit: 10
});

// Make NOW() and stored times follow Cambodia time
pool.pool.on('connection', (c) => c.query('SET time_zone = ?', [TZ]));

// Run several queries as one transaction: all are saved, or none are
async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

module.exports = { pool, withTransaction };
