const express = require('express');

const router = express.Router();

// Health check
router.get('/health', (req, res) => {
  res.json({ success: true, status: 'ok' });
});

// Feature routes
router.use('/auth', require('./auth'));
router.use('/dashboard', require('./dashboard'));
router.use('/invoices', require('./invoices'));
router.use('/expenses', require('./expenses'));
router.use('/customers', require('./customers'));
router.use('/transactions', require('./transactions'));
router.use('/custom-fields', require('./customFields'));
router.use('/ocr', require('./ocr'));

module.exports = router;
