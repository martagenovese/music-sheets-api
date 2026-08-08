const express = require('express');
const router = express.Router();
const sheetController = require('../controllers/sheets.controller');

router.get('/', sheetController.getAll);
router.get('/parse', sheetController.parseSheet);
router.get('/parse-to-file', sheetController.parseSheetToFile);
router.get('/:id', sheetController.getOne);
router.post('/', sheetController.create);

module.exports = router;
