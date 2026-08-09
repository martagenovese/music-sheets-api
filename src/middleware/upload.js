const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('../config/paths');

fs.mkdirSync(config.PDFS_DIR, { recursive: true });

// Rende il nome file sicuro: niente path traversal, niente caratteri strani.
// Antepone un timestamp per evitare collisioni tra upload con lo stesso nome.
const sanitizeFilename = (originalName) => {
  const ext = path.extname(originalName).toLowerCase();
  const base = path.basename(originalName, ext)
    .replace(/[^a-zA-Z0-9-_]/g, '_')
    .slice(0, 100);
  return `${Date.now()}-${base}${ext}`;
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.PDFS_DIR),
  filename: (req, file, cb) => cb(null, sanitizeFilename(file.originalname))
});

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!config.ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) {
    const err = new Error(`Estensione non supportata: ${ext}. Consentite: ${config.ALLOWED_UPLOAD_EXTENSIONS.join(', ')}`);
    err.statusCode = 400;
    err.response = { error: err.message };
    return cb(err);
  }
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB, adegua se serve
});

module.exports = upload;