const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Health check
app.get('/api/health', (req, res) => {
  res.json({ success: true, status: 'ok' });
});

// Routes
app.use('/api/auth', require('../routes/auth'));
app.use('/api/dashboard', require('../routes/dashboard'));
app.use('/api/invoices', require('../routes/invoices'));
app.use('/api/expenses', require('../routes/expenses'));
app.use('/api/customers', require('../routes/customers'));
app.use('/api/transactions', require('../routes/transactions'));
app.use('/api/custom-fields', require('../routes/customFields'));
app.use('/api/ocr', require('../routes/ocr'));

// 404 handler
app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// Error handler
app.use(require('../middleware/errorHandler'));

module.exports = app;
