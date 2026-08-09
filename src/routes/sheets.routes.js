const express = require('express');
const sheetsController = require('../controllers/sheets.controller');
const upload = require('../middleware/upload');

const router = express.Router();

router.get('/', sheetsController.getAll);
router.get('/parse', sheetsController.parseSheet);
router.get('/parse-to-file', sheetsController.parseSheetToFile);
router.post('/upload', upload.single('file'), sheetsController.uploadSheet);
router.get('/:id', sheetsController.getOne);
router.post('/', sheetsController.create);

module.exports = router;