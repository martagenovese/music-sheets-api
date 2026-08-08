const { logError } = require('../utils/serverLogger');

module.exports = (err, req, res, next) => {
  console.error(err);
  logError(err, req);

  const statusCode = err.statusCode || err.status || 500;
  const response = err.response || err.payload || null;

  if (response && typeof response === 'object') {
    return res.status(statusCode).json(response);
  }

  if (statusCode === 400) {
    return res.status(400).json({ error: err.message || 'Bad request' });
  }

  return res.status(500).json({
    error: 'Internal server error',
    message: err.message,
    warnings: err.warnings,
    diagnostics: err.diagnostics,
  });
};
