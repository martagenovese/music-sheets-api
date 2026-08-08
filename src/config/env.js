require('dotenv').config();

const toNumber = (value, fallback) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

module.exports = {
  server: {
    host: process.env.HOST || '0.0.0.0',
    port: toNumber(process.env.PORT, 3000),
  },
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: toNumber(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'appuser',
    password: process.env.DB_PASSWORD || 'changeme',
    name: process.env.DB_NAME || 'music_sheets',
    connectionLimit: toNumber(process.env.DB_CONNECTION_LIMIT, 10),
  },
};