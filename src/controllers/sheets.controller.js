const fs = require('fs');
const fsp = fs.promises;
const Sheet = require('../models/sheet.model');
const { emptyResult, resolveImagePath, parseSheetImage } = require('../services/sheetParser.service');
const { isInputValidationError, describeError } = require('../utils/errors');

exports.getAll = async (req, res, next) => {
  try {
    res.json(await Sheet.getAll());
  } catch (err) {
    next(err);
  }
};

exports.getOne = async (req, res, next) => {
  try {
    const sheet = await Sheet.getById(req.params.id);
    if (!sheet) return res.status(404).json({ error: 'Not found' });
    res.json(sheet);
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const { owner, path } = req.body;
    if (!owner || !path) {
      return res.status(400).json({ error: 'owner and path are required' });
    }
    res.status(201).json(await Sheet.create(owner, path));
  } catch (err) {
    next(err);
  }
};

// POST /sheets/upload (multipart/form-data, campo "file").
// Il file e' gia' stato salvato su disco da multer (middleware/upload.js)
// quando questa funzione viene eseguita: qui creiamo solo il record DB
// collegato al file appena scritto.
exports.uploadSheet = async (req, res, next) => {
  try {
    if (!req.file) {
      const err = new Error('file is required (multipart/form-data, field "file")');
      err.statusCode = 400;
      err.response = { error: err.message };
      return next(err);
    }

    const owner = req.body.owner;
    if (!owner) {
      const err = new Error('owner is required');
      err.statusCode = 400;
      err.response = { error: err.message };
      return next(err);
    }

    let sheet;
    try {
      sheet = await Sheet.create(owner, req.file.path);
    } catch (dbErr) {
      // L'inserimento DB e' fallito: il file era gia' stato scritto su disco
      // da multer prima che questa funzione partisse. Lo rimuoviamo per non
      // lasciare file orfani senza un record collegato (operazione tutto-o-niente).
      await fsp.unlink(req.file.path).catch((unlinkErr) => {
        // Non blocchiamo la risposta se anche la cancellazione fallisce, ma
        // lo segnaliamo nell'errore cosi' finisce nel log (serve pulizia manuale).
        dbErr.cleanupFailed = true;
        dbErr.cleanupError = unlinkErr.message;
      });
      throw dbErr;
    }

    return res.status(201).json({
      sheet,
      file: {
        originalName: req.file.originalname,
        savedAs: req.file.filename,
        path: req.file.path,
        size: req.file.size
      }
    });
  } catch (err) {
    err.statusCode = err.statusCode || 500;
    return next(err);
  }
};

exports.parseSheet = async (req, res, next) => {
  try {
    const imagePath = resolveImagePath(req.query.filename || req.params.filename);
    const result = await parseSheetImage(imagePath);
    return res.json({
      parsed: result.parsed,
      layouts: result.layouts,
      audiveris: result.audiveris,
      sourceFiles: result.sourceFiles,
      warnings: result.warnings
    });
  } catch (err) {
    if (isInputValidationError(err)) {
      err.statusCode = 400;
      err.response = { error: err.message };
      return next(err);
    }
    err.statusCode = 500;
    err.response = {
      parsed: emptyResult,
      note: 'Audiveris failed or not configured',
      warnings: err.warnings,
      diagnostics: describeError(err)
    };
    return next(err);
  }
};

exports.parseSheetToFile = async (req, res, next) => {
  try {
    const imagePath = resolveImagePath(req.query.filename || req.params.filename);
    const result = await parseSheetImage(imagePath, {
      saveToFile: true,
      outputFile: req.query.outputFile
    });
    return res.status(201).json({
      savedTo: result.savedTo,
      sourceFiles: result.sourceFiles,
      layouts: result.payload.layouts,
      warnings: result.warnings,
      generatedAt: result.payload.generatedAt
    });
  } catch (err) {
    if (isInputValidationError(err)) {
      err.statusCode = 400;
      err.response = { error: err.message };
      return next(err);
    }
    err.statusCode = 500;
    err.response = {
      note: 'Audiveris failed or not configured',
      diagnostics: describeError(err)
    };
    return next(err);
  }
};