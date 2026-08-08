const express = require('express');
const router = express.Router();
const sheetsRouter = require('./sheets.routes');

router.get('/health', (req, res) => res.json({ status: 'ok' }));
router.use('/sheets', sheetsRouter);

module.exports = router;
