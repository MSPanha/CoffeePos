require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { pool } = require('./config/db');
const { HttpError, asyncHandler } = require('./utils/http');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is missing. Copy .env.example to .env and set it.');
  process.exit(1);
}

const app = express();
app.use(cors({ origin: (process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',') }));
app.use(express.json());

app.get('/api/health', asyncHandler(async (req, res) => {
  await pool.query('SELECT 1');
  res.json({ status: 'ok' });
}));

app.use('/api/auth', require('./routes/auth.routes'));
app.use('/api/users', require('./routes/users.routes'));
app.use('/api/products', require('./routes/product.routes'));
app.use('/api/sales', require('./routes/sale.routes'));
app.use('/api/stock', require('./routes/stock.routes'));
app.use('/api/purchases', require('./routes/purchase.routes'));
app.use('/api/reports', require('./routes/report.routes'));

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

// Central error handler
const DB_ERRORS = {
  ER_DUP_ENTRY: [409, 'That record already exists'],
  ER_NO_REFERENCED_ROW_2: [400, 'A referenced record does not exist'],
  ER_ROW_IS_REFERENCED_2: [409, 'This record is in use and cannot be removed'],
  ER_CHECK_CONSTRAINT_VIOLATED: [400, 'A value is outside the allowed range'],
  ER_CONSTRAINT_FAILED: [400, 'A value is outside the allowed range'],
};
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
  if (err.code && DB_ERRORS[err.code]) {
    const [status, error] = DB_ERRORS[err.code];
    return res.status(status).json({ error });
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`CSMS API listening on http://localhost:${port}`));
