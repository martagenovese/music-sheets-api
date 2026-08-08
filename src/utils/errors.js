const { summarizeAudiverisLog } = require('../services/audiveris/runner');

// Distingue gli errori di "input invalido" (400, colpa di chi chiama)
// da tutto il resto (fallimento di Audiveris/parsing, 500).
const isInputValidationError = (err) => {
  const message = err && typeof err.message === 'string' ? err.message : null;
  if (!message) {
    return false;
  }
  return message === 'filename is required'
    || message.includes('must be inside')
    || message.startsWith('File not found');
};

// Estrae un diagnostico leggibile da qualunque forma di errore possa
// arrivare qui: Error normale, o l'oggetto di rigetto di runAudiveris
// ({ err, stdout, stderr, used }).
const describeError = (err) => {
  if (err && err.err && (err.stdout !== undefined || err.stderr !== undefined)) {
    return {
      message: err.err && err.err.message ? err.err.message : 'Audiveris execution failed',
      exitCode: err.err && err.err.code,
      command: err.used,
      logExcerpt: summarizeAudiverisLog(err.stdout),
      stderr: err.stderr && err.stderr.length > 2000 ? `${err.stderr.slice(0, 2000)}... (troncato)` : err.stderr
    };
  }
  if (err instanceof Error) {
    return { message: err.message, stack: err.stack };
  }
  return { message: 'Unknown error', raw: err };
};

module.exports = {
  isInputValidationError,
  describeError
};