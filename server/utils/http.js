class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Lets async route handlers throw; errors reach the error middleware. */
const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

function toInt(value, name, { min = null } = {}) {
  const n = Number(value);
  if (value === null || value === '' || !Number.isInteger(n) || (min !== null && n < min)) {
    throw new HttpError(400, `${name} must be a whole number${min !== null ? ` >= ${min}` : ''}`);
  }
  return n;
}

/** Number rounded to 2 decimals. */
function toNumber(value, name, { min = 0 } = {}) {
  const n = Number(value);
  if (value === null || value === '' || value === undefined || !Number.isFinite(n) || n < min) {
    throw new HttpError(400, `${name} must be a number >= ${min}`);
  }
  return Math.round(n * 100) / 100;
}

function str(value, name, { max = 100, required = true } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    if (required) throw new HttpError(400, `${name} is required`);
    return null;
  }
  const s = String(value).trim();
  if (s.length > max) throw new HttpError(400, `${name} must be at most ${max} characters`);
  return s;
}

module.exports = { HttpError, asyncHandler, toInt, toNumber, str };
