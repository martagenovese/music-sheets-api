const Sheet = require('../models/sheet.model');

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
