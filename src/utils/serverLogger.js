const fs = require('fs');
const path = require('path');

const LOG_DIR = path.join(__dirname, '..', '..', 'logs');

const ensureLogDir = async () => {
  await fs.promises.mkdir(LOG_DIR, { recursive: true });
};

const formatTimestamp = () => new Date().toISOString();

const writeLog = async (fileName, message) => {
  await ensureLogDir();
  const logPath = path.join(LOG_DIR, fileName);
  await fs.promises.appendFile(logPath, `${message}\n`, 'utf8');
};

const logServerEvent = (message) => {
  writeLog('server.log', `[${formatTimestamp()}] ${message}`).catch((err) => {
    console.error('Failed to write server log:', err);
  });
};

const logRequest = (req, res) => {
  const shouldSkip = req.originalUrl.startsWith('/sheets/parse');
  if (shouldSkip) {
    return;
  }

  const startedAt = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - startedAt;
    writeLog(
      'access.log',
      `[${formatTimestamp()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms`
    ).catch((err) => {
      console.error('Failed to write access log:', err);
    });
  });
};

const logError = (err, req) => {
  const requestLine = req ? `${req.method} ${req.originalUrl}` : 'unknown request';
  const diagnostics = err && err.diagnostics ? `\nDiagnostics: ${JSON.stringify(err.diagnostics, null, 2)}` : '';
  const warnings = err && err.warnings ? `\nWarnings: ${JSON.stringify(err.warnings, null, 2)}` : '';
  const stack = err && err.stack ? `\nStack: ${err.stack}` : '';
  const payload = [
    `[${formatTimestamp()}] ${requestLine}`,
    `Message: ${err && err.message ? err.message : 'Unknown error'}`,
    diagnostics,
    warnings,
    stack,
  ].filter(Boolean).join('\n');

  // Log the error to the console immediately for visibility
  writeLog('error.log', payload).catch((writeErr) => {
    console.error('Failed to write error log:', writeErr);
  });
};

module.exports = {
  logServerEvent,
  logRequest,
  logError,
  ensureLogDir,
};
