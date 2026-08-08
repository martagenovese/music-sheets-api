const express = require('express');
const router = express.Router();
const controller = require('../controllers/sheets.controller');
router.get('/', controller.getAll);
router.get('/parse/jinglebells', controller.parseJinglebells);
router.get('/parse/jinglebells/file', controller.parseJinglebellsToFile);
router.get('/:id', controller.getOne);
router.post('/', controller.create);

module.exports = router;
