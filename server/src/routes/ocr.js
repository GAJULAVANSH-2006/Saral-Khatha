const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const config = require('../config/env');
const { protect } = require('../middleware/auth');
const { getOcrCapabilities, processDocument } = require('../services/ocr.service');

const router = express.Router();

fs.mkdirSync(config.uploadsDir, { recursive: true });

const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/bmp',
  'image/tiff',
]);

const ALLOWED_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tiff', '.tif']);

function isPdfUpload(file) {
  const ext = path.extname(file?.originalname || '').toLowerCase();
  return file?.mimetype === 'application/pdf' || ext === '.pdf';
}

function resolveMimeType(file) {
  if (file?.mimetype && (ALLOWED_IMAGE_MIME.has(file.mimetype) || file.mimetype === 'application/pdf')) {
    return file.mimetype === 'image/jpg' ? 'image/jpeg' : file.mimetype;
  }
  const ext = path.extname(file?.originalname || '').toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.bmp') return 'image/bmp';
  if (ext === '.tif' || ext === '.tiff') return 'image/tiff';
  return 'image/png';
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, config.uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXT.has(ext) || ext === '.pdf' ? ext : '.png';
    cb(null, `ocr-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (
      ALLOWED_IMAGE_MIME.has(file.mimetype) ||
      ALLOWED_IMAGE_EXT.has(ext) ||
      isPdfUpload(file)
    ) {
      return cb(null, true);
    }
    const err = new Error('Only image files (PNG, JPG, WEBP, BMP, TIFF) and PDFs are supported');
    err.statusCode = 400;
    return cb(err);
  },
});

// GET /api/ocr/status - report capabilities without exposing backend engine details
router.get('/status', protect, (req, res) => {
  res.json({
    success: true,
    data: getOcrCapabilities(),
  });
});

// POST /api/ocr/scan
router.post('/scan', protect, upload.single('file'), async (req, res, next) => {
  const target = ['expense', 'invoice', 'transaction'].includes(req.body?.target)
    ? req.body.target
    : 'expense';

  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Please upload a receipt, invoice image, or PDF' });
  }

  try {
    const result = await processDocument({
      filePath: req.file.path,
      mimeType: resolveMimeType(req.file),
      isPdf: isPdfUpload(req.file),
      target,
    });

    return res.json({
      success: true,
      data: {
        target,
        receiptUrl: `/uploads/${req.file.filename}`,
        fileName: req.file.originalname,
        confidence: result.confidence,
        rawText: result.rawText,
        parsed: result.parsed,
      },
    });
  } catch (err) {
    fs.unlink(req.file.path, () => {});
    return next(err);
  }
});

module.exports = router;
