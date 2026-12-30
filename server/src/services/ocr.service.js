const os = require('os');
const { createWorker } = require('tesseract.js');
const { parseOcrText } = require('../utils/ocrParser');
const { getVisionConfig, extractWithVision } = require('./vision.service');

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

function getOcrCapabilities() {
  const { mode, configured } = getVisionConfig();
  return {
    supportsPdf: configured && mode !== 'local',
  };
}

async function processDocument({ filePath, mimeType, isPdf, target }) {
  const { mode, configured } = getVisionConfig();

  // Try Vision AI first in hybrid or vision mode
  if (mode !== 'local' && configured) {
    try {
      const visionResult = await extractWithVision(filePath, mimeType, target);
      return {
        confidence: visionResult.confidence,
        rawText: visionResult.rawText,
        parsed: visionResult.parsed,
      };
    } catch (visionErr) {
      console.warn('[OCR] Primary engine failed:', visionErr.message);
      if (mode === 'vision') {
        const err = new Error('Could not process this document right now. Please try again.');
        err.statusCode = 502;
        throw err;
      }
      if (isPdf) {
        const err = new Error('Could not process this PDF right now. Please try again or upload a PNG/JPG image.');
        err.statusCode = 502;
        throw err;
      }
      // Seamless fallback to offline Tesseract OCR
      const { text, confidence } = await runTesseract(filePath);
      return {
        confidence,
        rawText: text.trim(),
        parsed: parseOcrText(text, target),
      };
    }
  }

  if (mode === 'vision' && !configured) {
    const err = new Error('Document scanning is currently unavailable.');
    err.statusCode = 503;
    throw err;
  }

  if (isPdf) {
    const err = new Error('PDF scanning is currently unavailable. Please upload a PNG or JPG image.');
    err.statusCode = 400;
    throw err;
  }

  const { text, confidence } = await runTesseract(filePath);
  return {
    confidence,
    rawText: text.trim(),
    parsed: parseOcrText(text, target),
  };
}

module.exports = {
  getOcrCapabilities,
  processDocument,
};
