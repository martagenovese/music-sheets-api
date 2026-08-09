const Sheet = require('../models/sheet.model');
const { emptyResult, resolveImagePath, parseSheetImage } = require('../services/sheetParser.service');
const { isInputValidationError, describeError } = require('../utils/errors');
const { sanitizePublicResponse, sanitizeResponsePaths } = require('../utils/responsePaths');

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

exports.parseSheet = async (req, res, next) => {
  try {
    const imagePath = resolveImagePath(req.query.filename || req.params.filename);
    const result = await parseSheetImage(imagePath);
    return res.json(sanitizePublicResponse({
      parsed: result.parsed,
      layouts: result.layouts,
      audiveris: result.audiveris,
      warnings: result.warnings
    }));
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
      warnings: sanitizePublicResponse(err.warnings),
      diagnostics: sanitizePublicResponse(describeError(err))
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
    return res.status(201).json(sanitizePublicResponse({
      layouts: result.payload.layouts,
      warnings: result.warnings,
      audiveris: result.audiveris,
      generatedAt: result.payload.generatedAt
    }));
  } catch (err) {
    if (isInputValidationError(err)) {
      err.statusCode = 400;
      err.response = { error: err.message };
      return next(err);
    }
    err.statusCode = 500;
    err.response = {
      note: 'Audiveris failed or not configured',
      diagnostics: sanitizePublicResponse(describeError(err))
    };
    return next(err);
  }
};