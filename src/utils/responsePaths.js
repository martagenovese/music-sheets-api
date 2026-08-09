const path = require('path');

const APP_ROOT = path.resolve(__dirname, '..', '..');
const SENSITIVE_KEYS = new Set(['sourceFile', 'sourceFiles', 'savedTo', 'file', 'used', 'command']);

const scrubEmbeddedAbsolutePaths = (value) => value.replace(/[A-Za-z]:[\\/][^\s"'`<>|]+/g, (match) => path.basename(match));

const sanitizePath = (value) => {
  if (typeof value !== 'string' || !path.isAbsolute(value)) {
    return value;
  }

  const relativeToApp = path.relative(APP_ROOT, value);
  if (relativeToApp && !relativeToApp.startsWith('..') && !path.isAbsolute(relativeToApp)) {
    return relativeToApp;
  }

  return path.basename(value);
};

const sanitizeResponsePaths = (value) => {
  if (typeof value === 'string') {
    return sanitizePath(scrubEmbeddedAbsolutePaths(value));
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeResponsePaths);
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, sanitizeResponsePaths(item)])
    );
  }

  return sanitizePath(value);
};

const stripSensitiveResponseFields = (value) => {
  if (Array.isArray(value)) {
    return value.map(stripSensitiveResponseFields);
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !SENSITIVE_KEYS.has(key))
        .map(([key, item]) => [key, stripSensitiveResponseFields(item)])
    );
  }

  return value;
};

const sanitizePublicResponse = (value) => sanitizeResponsePaths(stripSensitiveResponseFields(value));

module.exports = {
  sanitizePublicResponse,
  sanitizeResponsePaths,
  stripSensitiveResponseFields
};