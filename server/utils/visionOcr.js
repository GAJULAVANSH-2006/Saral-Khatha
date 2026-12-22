const fs = require('fs');

const EXPENSE_CATEGORIES = [
  'Rent',
  'Staff',
  'Utilities',
  'Marketing',
  'Logistics',
  'Raw Material',
  'Miscellaneous',
];

const TXN_CATEGORIES = [
  'Invoice Payment',
  'Expense',
  'Salary',
  'Tax',
  'Loan',
  'Owner Withdrawal',
  'Other',
];

const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'];
const GST_SLABS = [0, 5, 12, 18, 28];

const PLACEHOLDER_KEYS = new Set([
  'your_gemini_api_key_here',
  'your_api_key_here',
  'placeholder',
]);

function getVisionConfig() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const model = (process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite').trim();
  const rawMode = (process.env.OCR_MODE || 'hybrid').trim().toLowerCase();
  const mode = ['hybrid', 'vision', 'local'].includes(rawMode) ? rawMode : 'hybrid';
  const configured = Boolean(apiKey) && !PLACEHOLDER_KEYS.has(apiKey.toLowerCase());
  return { apiKey, model, mode, configured };
}

function isVisionConfigured() {
  return getVisionConfig().configured;
}

function snapEnum(value, allowed, fallback) {
  if (!value) return fallback;
  const match = allowed.find((item) => item.toLowerCase() === String(value).trim().toLowerCase());
  return match || fallback;
}

function snapGstSlab(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  let closest = GST_SLABS[0];
  let minDiff = Math.abs(num - closest);
  for (const slab of GST_SLABS) {
    const diff = Math.abs(num - slab);
    if (diff < minDiff) {
      closest = slab;
      minDiff = diff;
    }
  }
  return closest;
}

function sanitizeDate(value, fallback = '') {
  if (!value) return fallback;
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const dt = new Date(`${str}T00:00:00Z`);
    if (!Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === str) {
      return str;
    }
  }
  return fallback;
}

function sanitizeAmount(value) {
  if (value === null || value === undefined || value === '') return null;
  const cleaned = String(value).replace(/[₹$,\s]/g, '');
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

function sanitizeLineItems(items, fallbackAmount, defaultGstRate) {
  const normalized = [];
  if (Array.isArray(items)) {
    for (const item of items.slice(0, 30)) {
      const description = String(item?.description || '').trim();
      const qty = Math.max(1, Number(item?.qty) || 1);
      const rate = sanitizeAmount(item?.rate);
      if (!description || rate === null) continue;
      normalized.push({
        description: description.slice(0, 120),
        qty: Math.round(qty * 100) / 100,
        rate,
        gstRate: snapGstSlab(item?.gstRate ?? defaultGstRate),
      });
    }
  }
  if (normalized.length > 0) return normalized;
  if (fallbackAmount && fallbackAmount > 0) {
    const rate =
      defaultGstRate > 0
        ? Math.round((fallbackAmount / (1 + defaultGstRate / 100)) * 100) / 100
        : fallbackAmount;
    return [
      {
        description: 'Scanned invoice item',
        qty: 1,
        rate,
        gstRate: defaultGstRate,
      },
    ];
  }
  return [];
}

function normalizeVisionPayload(rawJson, target) {
  const today = new Date().toISOString().slice(0, 10);
  const c = rawJson?.common || {};
  const amount = sanitizeAmount(c.amount ?? rawJson?.expense?.amount ?? rawJson?.transaction?.amount);
  const date = sanitizeDate(c.date ?? rawJson?.expense?.date ?? rawJson?.transaction?.date, today);
  const dueDate = sanitizeDate(c.dueDate ?? rawJson?.invoice?.dueDate, '');
  const vendor = String(c.vendor ?? rawJson?.expense?.vendor ?? '').trim().slice(0, 100);
  const customerName = String(c.customerName ?? rawJson?.invoice?.customerName ?? '').trim().slice(0, 100);
  const invoiceNumber = String(c.invoiceNumber ?? rawJson?.invoice?.invoiceNumber ?? '').trim().slice(0, 40);
  const gstin = String(c.gstin ?? '').trim().toUpperCase().slice(0, 20);
  const gstRate = snapGstSlab(c.gstRate);
  const paymentMode = snapEnum(
    c.paymentMode ?? rawJson?.expense?.paymentMode ?? rawJson?.transaction?.paymentMode,
    PAYMENT_MODES,
    'UPI'
  );

  const exp = rawJson?.expense || {};
  const expCategory = snapEnum(exp.category, EXPENSE_CATEGORIES, 'Miscellaneous');
  const expDescription =
    String(exp.description || '').trim() ||
    (vendor ? `Bill from ${vendor}${invoiceNumber ? ` #${invoiceNumber}` : ''}` : `${expCategory} expense`);

  const txn = rawJson?.transaction || {};
  const txnType = String(txn.type || '').toLowerCase() === 'credit' ? 'credit' : 'debit';
  const txnCategory = snapEnum(
    txn.category,
    TXN_CATEGORIES,
    txnType === 'credit' ? 'Invoice Payment' : 'Expense'
  );
  const txnDescription =
    String(txn.description || '').trim() ||
    (vendor
      ? `${txnType === 'credit' ? 'Payment from' : 'Payment to'} ${vendor}${invoiceNumber ? ` #${invoiceNumber}` : ''}`
      : txnCategory);

  const inv = rawJson?.invoice || {};
  const notesParts = [];
  if (invoiceNumber) notesParts.push(`Ref: ${invoiceNumber}`);
  if (gstin) notesParts.push(`GSTIN: ${gstin}`);
  if (vendor) notesParts.push(`Issuer: ${vendor}`);
  const notes = String(inv.notes || '').trim() || notesParts.join(' | ');

  const rawConfidence = Number(rawJson?.confidence);
  const confidence = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(100, Math.round(rawConfidence)))
    : 85;

  return {
    rawText: String(rawJson?.rawText || '').trim(),
    confidence,
    parsed: {
      target,
      common: {
        amount,
        date,
        dueDate,
        vendor,
        customerName,
        invoiceNumber,
        gstin,
        gstRate,
        paymentMode,
      },
      expense: {
        category: expCategory,
        description: expDescription.slice(0, 160),
        amount: sanitizeAmount(exp.amount) ?? amount ?? '',
        vendor: String(exp.vendor || vendor).trim().slice(0, 100),
        paymentMode: snapEnum(exp.paymentMode, PAYMENT_MODES, paymentMode),
        date: sanitizeDate(exp.date, date),
      },
      invoice: {
        invoiceNumber,
        customerName,
        issueDate: sanitizeDate(inv.issueDate, date),
        dueDate: sanitizeDate(inv.dueDate, dueDate),
        lineItems: sanitizeLineItems(inv.lineItems, amount, gstRate),
        notes: notes.slice(0, 300),
      },
      transaction: {
        type: txnType,
        category: txnCategory,
        description: txnDescription.slice(0, 160),
        amount: sanitizeAmount(txn.amount) ?? amount ?? '',
        paymentMode: snapEnum(txn.paymentMode, PAYMENT_MODES, paymentMode),
        date: sanitizeDate(txn.date, date),
      },
    },
  };
}

function buildPrompt(target) {
  return `You are an accurate OCR and accounting extraction engine for Indian SMB invoices, GST bills, thermal receipts, and UPI/bank payment slips.
Read EVERY visible word, number, rupee amount, date, GSTIN, line item, and payment detail carefully—even if the document is angled, shadowed, crumpled, faded, or scanned.
Primary document intent: "${target}".

Return ONLY valid JSON matching this exact shape (use empty string "" or null when genuinely absent—never invent fake values):
{
  "rawText": "verbatim readable text from the document preserving lines",
  "confidence": 0-100 integer estimating how accurately you read the document,
  "common": {
    "amount": number or null (grand total / net payable / amount paid),
    "date": "YYYY-MM-DD" or "",
    "dueDate": "YYYY-MM-DD" or "",
    "vendor": "seller / issuer / merchant name",
    "customerName": "buyer / billed-to party name",
    "invoiceNumber": "invoice/bill/receipt number",
    "gstin": "15-char Indian GSTIN if present",
    "gstRate": number (total GST percent: 0, 5, 12, 18, or 28; sum CGST+SGST if split),
    "paymentMode": one of ["Cash","UPI","Bank Transfer","Card","Cheque"]
  },
  "expense": {
    "category": one of ["Rent","Staff","Utilities","Marketing","Logistics","Raw Material","Miscellaneous"],
    "description": "short clear description",
    "amount": number or null,
    "vendor": "vendor name",
    "paymentMode": one of ["Cash","UPI","Bank Transfer","Card","Cheque"],
    "date": "YYYY-MM-DD" or ""
  },
  "invoice": {
    "invoiceNumber": "string",
    "customerName": "string",
    "issueDate": "YYYY-MM-DD" or "",
    "dueDate": "YYYY-MM-DD" or "",
    "lineItems": [{ "description": "string", "qty": number, "rate": number, "gstRate": number }],
    "notes": "concise metadata like Ref/GSTIN/Issuer"
  },
  "transaction": {
    "type": "credit" or "debit",
    "category": one of ["Invoice Payment","Expense","Salary","Tax","Loan","Owner Withdrawal","Other"],
    "description": "short clear description",
    "amount": number or null,
    "paymentMode": one of ["Cash","UPI","Bank Transfer","Card","Cheque"],
    "date": "YYYY-MM-DD" or ""
  }
}`;
}

function parseJsonResponse(text) {
  const trimmed = String(text || '').trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  return JSON.parse(unfenced);
}

async function extractWithVision(filePath, mimeType, target = 'expense') {
  const { apiKey, model, configured } = getVisionConfig();
  if (!configured) {
    const err = new Error('GEMINI_API_KEY is not configured');
    err.code = 'VISION_NOT_CONFIGURED';
    throw err;
  }

  const fileBuffer = await fs.promises.readFile(filePath);
  const base64Data = fileBuffer.toString('base64');
  const safeMime = mimeType || 'image/png';

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(35000),
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: buildPrompt(target) },
            { inline_data: { mime_type: safeMime, data: base64Data } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) detail = errBody.error.message;
    } catch {}
    const err = new Error(`Vision AI request failed: ${detail}`);
    err.statusCode = response.status >= 400 && response.status < 500 ? response.status : 502;
    throw err;
  }

  const data = await response.json();
  const rawTextPart = data?.candidates?.[0]?.content?.parts
    ?.map((p) => p?.text || '')
    .join('')
    .trim();

  if (!rawTextPart) {
    throw new Error('Vision AI returned an empty response');
  }

  const json = parseJsonResponse(rawTextPart);
  return {
    ...normalizeVisionPayload(json, target),
    provider: 'gemini-vision',
    model,
  };
}

module.exports = {
  getVisionConfig,
  isVisionConfigured,
  extractWithVision,
  normalizeVisionPayload,
};
