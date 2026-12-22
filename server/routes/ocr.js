const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { createWorker } = require('tesseract.js');
const { protect } = require('../middleware/auth');
const { parseOcrText } = require('../utils/ocrParser');
const { getVisionConfig, extractWithVision } = require('../utils/visionOcr');

const router = express.Router();

const UPLOADS_DIR = path.join(__dirname, '../uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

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
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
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

// Lazily initialize a single reusable Tesseract worker and serialize jobs.
let workerPromise = null;
let jobQueue = Promise.resolve();

function resolveLocalLangPath() {
  try {
    const engPkg = require('@tesseract.js-data/eng');
    if (engPkg && engPkg.langPath) return engPkg.langPath;
  } catch {}
  return undefined;
}

async function getWorker() {
  if (!workerPromise) {
    const langPath = resolveLocalLangPath();
    const options = langPath
      ? { langPath, gzip: true, cachePath: os.tmpdir() }
      : { cachePath: os.tmpdir() };
    workerPromise = createWorker('eng', 1, options).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

function runTesseract(filePath) {
  const next = jobQueue.then(async () => {
    const worker = await getWorker();
    const result = await worker.recognize(filePath);
    return {
      text: result?.data?.text || '',
      confidence: Math.round(result?.data?.confidence || 0),
    };
  });
  jobQueue = next.catch(() => {});
  return next;
}

// GET /api/ocr/status - report capabilities without exposing backend engine details
router.get('/status', protect, (req, res) => {
  const { mode, configured } = getVisionConfig();
  res.json({
    success: true,
    data: {
      supportsPdf: configured && mode !== 'local',
    },
  });
});

// POST /api/ocr/scan - Hybrid OCR (Gemini Vision AI primary, offline Tesseract fallback)
router.post('/scan', protect, upload.single('file'), async (req, res, next) => {
  const target = ['expense', 'invoice', 'transaction'].includes(req.body?.target)
    ? req.body.target
    : 'expense';

  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Please upload a receipt, invoice image, or PDF' });
  }

  const { mode, configured } = getVisionConfig();
  const isPdf = isPdfUpload(req.file);
  const mimeType = resolveMimeType(req.file);

  try {
    // Try Vision AI first in hybrid or vision mode
    if (mode !== 'local' && configured) {
      try {
        const visionResult = await extractWithVision(req.file.path, mimeType, target);
        return res.json({
          success: true,
          data: {
            target,
            receiptUrl: `/uploads/${req.file.filename}`,
            fileName: req.file.originalname,
            confidence: visionResult.confidence,
            rawText: visionResult.rawText,
            parsed: visionResult.parsed,
          },
        });
      } catch (visionErr) {
        console.warn('[OCR] Primary engine failed:', visionErr.message);
        if (mode === 'vision') {
          return res.status(502).json({
            success: false,
            message: 'Could not process this document right now. Please try again.',
          });
        }
        // Cannot fall back to Tesseract for raw PDFs
        if (isPdf) {
          fs.unlink(req.file.path, () => {});
          return res.status(502).json({
            success: false,
            message: 'Could not process this PDF right now. Please try again or upload a PNG/JPG image.',
          });
        }

        // Seamless fallback to offline Tesseract OCR
        const { text, confidence } = await runTesseract(req.file.path);
        const parsed = parseOcrText(text, target);
        return res.json({
          success: true,
          data: {
            target,
            receiptUrl: `/uploads/${req.file.filename}`,
            fileName: req.file.originalname,
            confidence,
            rawText: text.trim(),
            parsed,
          },
        });
      }
    }

    // Vision-only mode requires configuration
    if (mode === 'vision' && !configured) {
      fs.unlink(req.file.path, () => {});
      return res.status(503).json({
        success: false,
        message: 'Document scanning is currently unavailable.',
      });
    }

    // PDFs require primary cloud engine
    if (isPdf) {
      fs.unlink(req.file.path, () => {});
      return res.status(400).json({
        success: false,
        message: 'PDF scanning is currently unavailable. Please upload a PNG or JPG image.',
      });
    }

    // Local offline Tesseract OCR
    const { text, confidence } = await runTesseract(req.file.path);
    const parsed = parseOcrText(text, target);

    return res.json({
      success: true,
      data: {
        target,
        receiptUrl: `/uploads/${req.file.filename}`,
        fileName: req.file.originalname,
        confidence,
        rawText: text.trim(),
        parsed,
      },
    });
  } catch (err) {
    fs.unlink(req.file.path, () => {});
    return next(err);
  }
});

module.exports = router;
