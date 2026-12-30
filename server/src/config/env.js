const path = require('path');
const dotenv = require('dotenv');

const SERVER_ROOT = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const rawOcrMode = (process.env.OCR_MODE || 'hybrid').trim().toLowerCase();

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5001,
  mongoUri: (process.env.MONGO_URI || '').trim(),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpire: process.env.JWT_EXPIRE || '30d',
  uploadsDir: path.join(SERVER_ROOT, 'uploads'),
  ocr: {
    mode: ['hybrid', 'vision', 'local'].includes(rawOcrMode) ? rawOcrMode : 'hybrid',
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim(),
  },
};

module.exports = config;
