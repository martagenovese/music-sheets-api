const express = require('express');
const sheetsController = require('../controllers/sheets.controller');

const router = express.Router();

router.get('/', sheetsController.getAll);
router.get('/parse', sheetsController.parseSheet);
router.get('/parse-to-file', sheetsController.parseSheetToFile);
router.get('/:id', sheetsController.getOne);
router.post('/', sheetsController.create);

module.exports = router;