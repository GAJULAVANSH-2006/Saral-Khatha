const EXPENSE_CATEGORIES = [
  {
    category: 'Rent',
    keywords: ['rent', 'lease', 'landlord', 'premises', 'office space', 'godown', 'shop rent'],
  },
  {
    category: 'Staff',
    keywords: ['salary', 'salaries', 'payroll', 'wages', 'staff', 'employee', 'stipend', 'bonus', 'pf', 'esi'],
  },
  {
    category: 'Utilities',
    keywords: [
      'electricity', 'electric', 'power', 'water', 'internet', 'broadband', 'wifi', 'telecom',
      'mobile', 'recharge', 'airtel', 'jio', 'vi ', 'bsnl', 'gas', 'utility', 'utilities', 'mseb', 'bescom',
    ],
  },
  {
    category: 'Marketing',
    keywords: [
      'ads', 'advertising', 'marketing', 'campaign', 'meta', 'facebook', 'google ads',
      'promotion', 'banner', 'printing', 'brochure', 'social media', 'branding', 'seo',
    ],
  },
  {
    category: 'Logistics',
    keywords: [
      'freight', 'shipping', 'courier', 'delivery', 'transport', 'logistics', 'fuel', 'petrol',
      'diesel', 'toll', 'parking', 'uber', 'ola', 'rapido', 'porter', 'delhivery', 'dtdc', 'bluedart', 'fedex',
    ],
  },
  {
    category: 'Raw Material',
    keywords: [
      'raw material', 'material', 'steel', 'iron', 'wood', 'fabric', 'cloth', 'plastic',
      'cement', 'packaging', 'inventory', 'stock', 'wholesale', 'hardware', 'chemical', 'supplies',
    ],
  },
];

const GST_SLABS = [0, 5, 12, 18, 28];

const MONTH_MAP = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const SKIP_VENDOR_PATTERNS = [
  /^(tax\s+)?invoice$/i,
  /^receipt$/i,
  /^cash\s*memo$/i,
  /^bill$/i,
  /^estimate$/i,
  /^quotation$/i,
  /^credit\s*note$/i,
  /^debit\s*note$/i,
  /^original\s+for/i,
  /^duplicate\s+for/i,
  /^triplicate\s+for/i,
  /^gstin\b/i,
  /^pan\b/i,
  /^cin\b/i,
  /^date\b/i,
  /^invoice\s*(no|#|num)/i,
  /^bill\s*(no|#|num)/i,
  /^page\s+\d+/i,
  /^tel\b|^ph\b|^phone\b|^mob\b/i,
  /^[\d\s\-+/:.,₹]+$/,
];

const SUMMARY_LINE_PATTERN =
  /\b(sub\s*-?\s*total|subtotal|grand\s*total|total|cgst|sgst|igst|utgst|gst|tax|vat|cess|discount|round\s*off|rounding|balance|amount\s*paid|amount\s*due|net\s*payable|change|thank\s*you|terms|conditions|authorized|signatory|bank\s*details|ifsc|account\s*no|upi\s*id|description|particulars|item\s*name|qty|quantity|rate|price|hsn|sac)\b/i;

function cleanLines(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function parseAmountValue(raw) {
  if (!raw) return null;
  let cleaned = String(raw)
    .replace(/[₹$€£]/g, '')
    .replace(/\b(rs\.?|inr)\b/gi, '')
    .replace(/\s+/g, '')
    .replace(/,/g, '')
    .trim();

  // Fix common OCR confusion like trailing slash or letters
  cleaned = cleaned.replace(/[/-]+$/, '');

  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const num = Number.parseFloat(cleaned);
  if (!Number.isFinite(num) || num <= 0 || num > 100000000) return null;
  return Math.round(num * 100) / 100;
}

function extractAmounts(lines, fullText) {
  const priorityHigh =
    /(?:grand\s*total|net\s*payable|total\s*payable|amount\s*payable|total\s*amount|amount\s*paid|final\s*amount|invoice\s*total|bill\s*total|net\s*total|net\s*amount|total\s*due|balance\s*due)/i;
  const priorityMid = /\btotal\b/i;
  const excludeMid = /(?:sub\s*-?\s*total|subtotal|total\s*gst|total\s*tax|total\s*qty|total\s*quantity|total\s*items|total\s*discount)/i;
  const amountRegex = /(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:[,\s]\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;

  const findNumbersOnLine = (line) => {
    const nums = [];
    // Skip lines that look purely like phone numbers or GSTINs
    if (/\b(?:gstin|pan|ifsc|phone|mobile|mob|tel|pin|pincode)\b/i.test(line)) {
      const colonSplit = line.split(/total|amount|payable/i);
      if (colonSplit.length < 2) return nums;
    }
    let match;
    while ((match = amountRegex.exec(line)) !== null) {
      const candidate = match[1].replace(/\s/g, '');
      // Skip 10+ digit integer phone/ID numbers when no decimal point is present
      if (!candidate.includes('.') && candidate.replace(/,/g, '').length >= 9) continue;
      // Skip percentages
      const after = line.slice(match.index + match[0].length).trimStart();
      if (after.startsWith('%')) continue;
      const val = parseAmountValue(candidate);
      if (val !== null) nums.push(val);
    }
    amountRegex.lastIndex = 0;
    return nums;
  };

  let bestHigh = null;
  for (const line of lines) {
    if (priorityHigh.test(line)) {
      const nums = findNumbersOnLine(line);
      if (nums.length) {
        bestHigh = Math.max(bestHigh || 0, nums[nums.length - 1]);
      }
    }
  }
  if (bestHigh !== null) return bestHigh;

  let bestMid = null;
  for (const line of lines) {
    if (priorityMid.test(line) && !excludeMid.test(line)) {
      const nums = findNumbersOnLine(line);
      if (nums.length) {
        bestMid = Math.max(bestMid || 0, nums[nums.length - 1]);
      }
    }
  }
  if (bestMid !== null) return bestMid;

  // Priority 3: explicit currency markers
  const currencyRegex = /(?:₹|rs\.?|inr)\s*(\d{1,3}(?:,\d{2,3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi;
  const currencyVals = [];
  let cMatch;
  while ((cMatch = currencyRegex.exec(fullText)) !== null) {
    const val = parseAmountValue(cMatch[1]);
    if (val !== null) currencyVals.push(val);
  }
  if (currencyVals.length) return Math.max(...currencyVals);

  // Priority 4: largest decimal amount in text (e.g. 1,450.00)
  const decimalRegex = /\b(\d{1,3}(?:,\d{2,3})*\.\d{2}|\d+\.\d{2})\b/g;
  const decimalVals = [];
  let dMatch;
  while ((dMatch = decimalRegex.exec(fullText)) !== null) {
    const val = parseAmountValue(dMatch[1]);
    if (val !== null && val < 10000000) decimalVals.push(val);
  }
  if (decimalVals.length) return Math.max(...decimalVals);

  return null;
}

function toIsoDate(year, monthIndex, day) {
  let y = Number(year);
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  const m = Number(monthIndex);
  const d = Number(day);
  if (y < 2000 || y > 2100 || m < 0 || m > 11 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

function parseDateFromString(str) {
  if (!str) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  let m = str.match(/\b(20\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})\b/);
  if (m) {
    const iso = toIsoDate(m[1], Number(m[2]) - 1, m[3]);
    if (iso) return iso;
  }

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YY (Indian default order)
  m = str.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/);
  if (m) {
    let first = Number(m[1]);
    let second = Number(m[2]);
    let iso = toIsoDate(m[3], second - 1, first);
    if (!iso && first <= 12 && second <= 31) {
      iso = toIsoDate(m[3], first - 1, second);
    }
    if (iso) return iso;
  }

  // DD Mon YYYY / DD Month YYYY
  m = str.match(/\b(\d{1,2})[\s\-/.,]+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s\-/.,]+(\d{2,4})\b/i);
  if (m) {
    const monthIndex = MONTH_MAP[m[2].toLowerCase()];
    if (monthIndex !== undefined) {
      const iso = toIsoDate(m[3], monthIndex, m[1]);
      if (iso) return iso;
    }
  }

  // Mon DD, YYYY
  m = str.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s\-/.,]+(\d{1,2})[\s\-/.,]+(\d{2,4})\b/i);
  if (m) {
    const monthIndex = MONTH_MAP[m[1].toLowerCase()];
    if (monthIndex !== undefined) {
      const iso = toIsoDate(m[3], monthIndex, m[2]);
      if (iso) return iso;
    }
  }

  return null;
}

function extractDate(lines, fullText) {
  for (const line of lines) {
    if (/\b(due\s*date|payment\s*due|due\s*by|pay\s*by)\b/i.test(line)) continue;
    if (/\b(date|dated|bill\s*dt|inv\s*dt|invoice\s*date|txn\s*date|receipt\s*date)\b/i.test(line)) {
      const parsed = parseDateFromString(line);
      if (parsed) return parsed;
    }
  }
  return parseDateFromString(fullText);
}

function extractDueDate(lines) {
  for (const line of lines) {
    if (/\b(due\s*date|payment\s*due|due\s*by|pay\s*by)\b/i.test(line)) {
      const parsed = parseDateFromString(line);
      if (parsed) return parsed;
    }
  }
  return null;
}

function extractInvoiceNumber(text) {
  const match = text.match(
    /(?:invoice|inv|bill|receipt|order|voucher|memo)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-/]{1,24})/i
  );
  if (!match) return '';
  const candidate = match[1].trim();
  if (/^(date|dated|gst|tax|total)$/i.test(candidate)) return '';
  return candidate;
}

function extractGstin(text) {
  const match = text.match(/\b([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1})\b/);
  return match ? match[1] : '';
}

function snapGstSlab(rate) {
  if (!Number.isFinite(rate) || rate < 0) return 18;
  let closest = GST_SLABS[0];
  let minDiff = Math.abs(rate - closest);
  for (const slab of GST_SLABS) {
    const diff = Math.abs(rate - slab);
    if (diff < minDiff) {
      closest = slab;
      minDiff = diff;
    }
  }
  return closest;
}

function extractGstRate(text) {
  const cgst = text.match(/cgst\s*[@:]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i);
  const sgst = text.match(/sgst\s*[@:]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i);
  if (cgst && sgst) {
    return snapGstSlab(parseFloat(cgst[1]) + parseFloat(sgst[1]));
  }
  const igst = text.match(/igst\s*[@:]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i);
  if (igst) return snapGstSlab(parseFloat(igst[1]));

  const gst = text.match(/gst\s*[@:]?\s*(\d{1,2}(?:\.\d{1,2})?)\s*%/i);
  if (gst) return snapGstSlab(parseFloat(gst[1]));

  return 0;
}

function extractPaymentMode(text) {
  const lower = text.toLowerCase();
  if (
    /\b(upi|gpay|google\s*pay|phonepe|paytm|bhim|vpa)\b/.test(lower) ||
    /@(ybl|oksbi|okicici|okaxis|okhdfcbank|ibl|axl|paytm)\b/.test(lower)
  ) {
    return 'UPI';
  }
  if (/\b(neft|rtgs|imps|bank\s*transfer|net\s*banking|netbanking|wire|utr)\b/.test(lower)) {
    return 'Bank Transfer';
  }
  if (/\b(credit\s*card|debit\s*card|visa|mastercard|rupay|card\s*payment|pos)\b/.test(lower)) {
    return 'Card';
  }
  if (/\b(cheque|chq|check\s*no)\b/.test(lower)) {
    return 'Cheque';
  }
  if (/\b(cash|paid\s*by\s*cash)\b/.test(lower)) {
    return 'Cash';
  }
  return 'UPI';
}

function extractVendor(lines) {
  for (const line of lines) {
    const labeled = line.match(/^(?:vendor|merchant|seller|sold\s*by|billed\s*by|paid\s*to|from|supplier)\s*[:\-]\s*(.+)$/i);
    if (labeled && labeled[1].trim().length >= 2) {
      return labeled[1].trim().slice(0, 80);
    }
  }

  for (const line of lines.slice(0, 8)) {
    if (line.length < 3 || line.length > 70) continue;
    if (SKIP_VENDOR_PATTERNS.some((p) => p.test(line))) continue;
    if (SUMMARY_LINE_PATTERN.test(line)) continue;
    if (/\b\d{10}\b/.test(line)) continue; // phone number
    if (/@/.test(line) && !/pvt|ltd|llp/i.test(line)) continue; // email or UPI ID
    if (parseDateFromString(line)) continue;
    return line.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.)&]+$/g, '').trim().slice(0, 80);
  }
  return '';
}

function extractCustomerName(lines) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(/^(?:bill\s*to|billed\s*to|buyer|customer|client|party\s*name|to)\s*[:\-]?\s*(.*)$/i);
    if (!match) continue;
    const inlineVal = match[1].trim();
    if (inlineVal.length >= 2 && !/^(date|invoice|address|gstin)/i.test(inlineVal)) {
      return inlineVal.slice(0, 80);
    }
    if (i + 1 < lines.length) {
      const nextLine = lines[i + 1].trim();
      if (nextLine.length >= 2 && !SKIP_VENDOR_PATTERNS.some((p) => p.test(nextLine))) {
        return nextLine.slice(0, 80);
      }
    }
  }
  return '';
}

function inferExpenseCategory(text) {
  const lower = text.toLowerCase();
  let best = 'Miscellaneous';
  let bestScore = 0;

  for (const entry of EXPENSE_CATEGORIES) {
    let score = 0;
    for (const kw of entry.keywords) {
      if (lower.includes(kw)) score += kw.includes(' ') ? 2 : 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = entry.category;
    }
  }
  return best;
}

function inferTransactionType(text) {
  const lower = text.toLowerCase();
  if (/\b(received|credited|credit|deposit|inflow|payment\s*received)\b/.test(lower)) {
    return 'credit';
  }
  return 'debit';
}

function inferTransactionCategory(text, type) {
  const lower = text.toLowerCase().replace(/tax\s+invoice/g, '');
  if (/\b(salary|payroll|wages)\b/.test(lower)) return 'Salary';
  if (/\b(tds|income\s*tax|challan|tax\s*payment|gst\s*payment|gst\s*challan|gst\s*return)\b/.test(lower)) return 'Tax';
  if (/\b(loan|emi|repayment)\b/.test(lower)) return 'Loan';
  if (/\b(withdrawal|drawings)\b/.test(lower)) return 'Owner Withdrawal';
  if (type === 'credit') return 'Invoice Payment';
  return 'Expense';
}

function extractLineItems(lines, totalAmount, gstRate) {
  const items = [];

  for (const line of lines) {
    if (items.length >= 15) break;
    if (SUMMARY_LINE_PATTERN.test(line)) continue;
    if (parseDateFromString(line)) continue;

    // Pattern 1: "Item Name 2 x 500 1000" or "Item Name 2 x 500.00 = 1000.00"
    let m = line.match(
      /^(.{3,55}?)\s+(\d+(?:\.\d+)?)\s*[xX*×]\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*=?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)?$/
    );
    if (m) {
      const description = m[1].replace(/^[\d.)\-\s]+/, '').trim();
      const qty = Math.max(1, Math.round(parseFloat(m[2])));
      const rate = parseAmountValue(m[3]);
      if (description.length >= 2 && rate !== null) {
        items.push({ description, qty, rate, gstRate: gstRate || 0 });
        continue;
      }
    }

    // Pattern 2: "Item Name   2   500.00   1,000.00"
    m = line.match(
      /^(.{3,55}?)\s+(\d{1,4})\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)\s+(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)$/
    );
    if (m) {
      const description = m[1].replace(/^[\d.)\-\s]+/, '').trim();
      const qty = Math.max(1, Math.round(parseFloat(m[2])));
      const rate = parseAmountValue(m[3]);
      const amt = parseAmountValue(m[4]);
      if (description.length >= 2 && rate !== null && amt !== null) {
        const expected = qty * rate;
        // Sanity check that qty * rate roughly matches amount (within 2%)
        if (Math.abs(expected - amt) <= Math.max(1, expected * 0.02)) {
          items.push({ description, qty, rate, gstRate: gstRate || 0 });
        }
      }
    }
  }

  if (items.length > 0) return items;

  if (totalAmount && totalAmount > 0) {
    const rate =
      gstRate > 0 ? Math.round((totalAmount / (1 + gstRate / 100)) * 100) / 100 : totalAmount;
    return [
      {
        description: 'Scanned invoice item',
        qty: 1,
        rate,
        gstRate: gstRate || 0,
      },
    ];
  }

  return [];
}

function parseOcrText(rawText, target = 'expense') {
  const normalized = String(rawText || '').trim();
  const lines = cleanLines(normalized);

  const amount = extractAmounts(lines, normalized);
  const date = extractDate(lines, normalized) || new Date().toISOString().slice(0, 10);
  const dueDate = extractDueDate(lines) || '';
  const vendor = extractVendor(lines);
  const customerName = extractCustomerName(lines);
  const invoiceNumber = extractInvoiceNumber(normalized);
  const gstin = extractGstin(normalized);
  const gstRate = extractGstRate(normalized);
  const paymentMode = extractPaymentMode(normalized);
  const category = inferExpenseCategory(normalized);
  const txnType = inferTransactionType(normalized);
  const txnCategory = inferTransactionCategory(normalized, txnType);

  const descriptionParts = [];
  if (vendor) descriptionParts.push(vendor);
  if (invoiceNumber) descriptionParts.push(`#${invoiceNumber}`);
  const expenseDescription = descriptionParts.length
    ? `Bill from ${descriptionParts.join(' ')}`
    : `${category} expense (OCR scan)`;

  const notesParts = [];
  if (invoiceNumber) notesParts.push(`Scanned Ref: ${invoiceNumber}`);
  if (gstin) notesParts.push(`GSTIN: ${gstin}`);
  if (vendor) notesParts.push(`Issuer: ${vendor}`);

  const parsed = {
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
      category,
      description: expenseDescription,
      amount: amount ?? '',
      vendor,
      paymentMode,
      date,
    },
    invoice: {
      invoiceNumber,
      customerName,
      issueDate: date,
      dueDate,
      lineItems: extractLineItems(lines, amount, gstRate),
      notes: notesParts.join(' | '),
    },
    transaction: {
      type: txnType,
      category: txnCategory,
      description: descriptionParts.length
        ? `${txnType === 'credit' ? 'Payment from' : 'Payment to'} ${descriptionParts.join(' ')}`
        : `${txnCategory} (OCR scan)`,
      amount: amount ?? '',
      paymentMode,
      date,
    },
  };

  return {
    target,
    ...parsed,
  };
}

module.exports = {
  parseOcrText,
};
