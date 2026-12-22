import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api/client';
import OcrDropzone from '../components/OcrDropzone';

const EXPENSE_CATEGORIES = ['Rent', 'Staff', 'Utilities', 'Marketing', 'Logistics', 'Raw Material', 'Miscellaneous'];
const TXN_CATEGORIES = ['Invoice Payment', 'Expense', 'Salary', 'Tax', 'Loan', 'Owner Withdrawal', 'Other'];
const PAYMENT_MODES = ['Cash', 'UPI', 'Bank Transfer', 'Card', 'Cheque'];
const fmt = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;

export default function ScanBill() {
  const navigate = useNavigate();
  const [target, setTarget] = useState('expense');
  const [customers, setCustomers] = useState([]);
  const [scanData, setScanData] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  const today = new Date().toISOString().slice(0, 10);

  const [expenseForm, setExpenseForm] = useState({
    category: 'Miscellaneous',
    description: '',
    amount: '',
    vendor: '',
    paymentMode: 'UPI',
    date: today,
    receipt: '',
  });

  const [invoiceForm, setInvoiceForm] = useState({
    customer: '',
    dueDate: '',
    lineItems: [{ description: '', qty: 1, rate: 0, gstRate: 18 }],
    notes: '',
    status: 'draft',
  });

  const [txnForm, setTxnForm] = useState({
    type: 'debit',
    category: 'Expense',
    description: '',
    amount: '',
    paymentMode: 'UPI',
    date: today,
  });

  useEffect(() => {
    api.get('/customers')
      .then((res) => setCustomers(res.data?.data || []))
      .catch(() => {});
  }, []);

  const matchCustomer = (name) => {
    if (!name || !customers.length) return '';
    const needle = name.toLowerCase();
    const found = customers.find(
      (c) => c.name.toLowerCase().includes(needle) || needle.includes(c.name.toLowerCase())
    );
    return found?._id || '';
  };

  const handleExtracted = (data) => {
    setScanData(data);
    setFeedback({ type: '', message: '' });

    const exp = data.parsed?.expense;
    if (exp) {
      setExpenseForm({
        category: EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : 'Miscellaneous',
        description: exp.description || '',
        amount: exp.amount ?? '',
        vendor: exp.vendor || '',
        paymentMode: PAYMENT_MODES.includes(exp.paymentMode) ? exp.paymentMode : 'UPI',
        date: exp.date || today,
        receipt: data.receiptUrl || '',
      });
    }

    const inv = data.parsed?.invoice;
    if (inv) {
      setInvoiceForm({
        customer: matchCustomer(inv.customerName),
        dueDate: inv.dueDate || '',
        lineItems:
          inv.lineItems?.length > 0
            ? inv.lineItems
            : [{ description: 'Scanned invoice item', qty: 1, rate: 0, gstRate: 18 }],
        notes: inv.notes || '',
        status: 'draft',
      });
    }

    const txn = data.parsed?.transaction;
    if (txn) {
      setTxnForm({
        type: txn.type === 'credit' ? 'credit' : 'debit',
        category: TXN_CATEGORIES.includes(txn.category) ? txn.category : 'Expense',
        description: txn.description || '',
        amount: txn.amount ?? '',
        paymentMode: PAYMENT_MODES.includes(txn.paymentMode) ? txn.paymentMode : 'UPI',
        date: txn.date || today,
      });
    }
  };

  const setLine = (i, field, val) => {
    setInvoiceForm((f) => {
      const li = [...f.lineItems];
      li[i] = {
        ...li[i],
        [field]: field === 'qty' || field === 'rate' || field === 'gstRate' ? Number(val) : val,
      };
      return { ...f, lineItems: li };
    });
  };

  const addLine = () =>
    setInvoiceForm((f) => ({
      ...f,
      lineItems: [...f.lineItems, { description: '', qty: 1, rate: 0, gstRate: 18 }],
    }));

  const removeLine = (i) =>
    setInvoiceForm((f) => ({
      ...f,
      lineItems: f.lineItems.filter((_, j) => j !== i),
    }));

  const saveRecord = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFeedback({ type: '', message: '' });

    try {
      if (target === 'expense') {
        await api.post('/expenses', expenseForm);
        setFeedback({ type: 'success', message: 'Expense saved from OCR scan.' });
        setTimeout(() => navigate('/expenses'), 700);
      } else if (target === 'invoice') {
        await api.post('/invoices', invoiceForm);
        setFeedback({ type: 'success', message: 'Invoice created from OCR scan.' });
        setTimeout(() => navigate('/invoices'), 700);
      } else {
        await api.post('/transactions', txnForm);
        setFeedback({ type: 'success', message: 'Transaction recorded from OCR scan.' });
        setTimeout(() => navigate('/transactions'), 700);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.response?.data?.message || 'Failed to save record. Please check the fields.',
      });
    } finally {
      setSaving(false);
    }
  };

  const subtotal = invoiceForm.lineItems.reduce((s, i) => s + i.qty * i.rate, 0);
  const gstTotal = invoiceForm.lineItems.reduce((s, i) => s + i.qty * i.rate * (i.gstRate / 100), 0);
  const common = scanData?.parsed?.common;

  return (
    <>
      <div className="page-header">
        <div className="page-title">OCR Scanner</div>
        <div className="page-sub">
          Extract text and structured accounting fields from bills, receipts, and invoices
        </div>
      </div>

      <div className="page-body">
        <div className="entity-tabs" style={{ marginBottom: 20 }}>
          {[
            { id: 'expense', label: 'Expense Receipt' },
            { id: 'invoice', label: 'Invoice / Bill' },
            { id: 'transaction', label: 'Payment Slip' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`entity-tab${target === t.id ? ' active' : ''}`}
              onClick={() => {
                setTarget(t.id);
                setFeedback({ type: '', message: '' });
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="card card-pad" style={{ marginBottom: 20 }}>
          <OcrDropzone
            target={target}
            onExtracted={handleExtracted}
            title={`Drop a ${target === 'invoice' ? 'bill, invoice, or PDF' : target === 'transaction' ? 'payment receipt, slip, or PDF' : 'receipt image or PDF'} here`}
            subtitle="Supports PNG, JPG, WEBP, BMP, TIFF images and PDFs up to 10 MB"
          />
        </div>

        {scanData && (
          <div className="ocr-grid">
            <div className="card card-pad">
              <div className="card-header">
                <div className="card-title">
                  Review &amp; Save as {target === 'expense' ? 'Expense' : target === 'invoice' ? 'Invoice' : 'Transaction'}
                </div>
                <span className="badge badge-sent">Confidence {scanData.confidence}%</span>
              </div>

              <form onSubmit={saveRecord} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {target === 'expense' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div className="form-group">
                        <label className="form-label">Category *</label>
                        <select
                          className="input"
                          value={expenseForm.category}
                          onChange={(e) => setExpenseForm((f) => ({ ...f, category: e.target.value }))}
                        >
                          {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Date *</label>
                        <input
                          className="input"
                          type="date"
                          value={expenseForm.date}
                          onChange={(e) => setExpenseForm((f) => ({ ...f, date: e.target.value }))}
                          required
                        />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Description *</label>
                      <input
                        className="input"
                        value={expenseForm.description}
                        onChange={(e) => setExpenseForm((f) => ({ ...f, description: e.target.value }))}
                        required
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div className="form-group">
                        <label className="form-label">Amount (₹) *</label>
                        <input
                          className="input"
                          type="number"
                          step="0.01"
                          min={0}
                          value={expenseForm.amount}
                          onChange={(e) => setExpenseForm((f) => ({ ...f, amount: e.target.value }))}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Payment mode</label>
                        <select
                          className="input"
                          value={expenseForm.paymentMode}
                          onChange={(e) => setExpenseForm((f) => ({ ...f, paymentMode: e.target.value }))}
                        >
                          {PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Vendor</label>
                      <input
                        className="input"
                        value={expenseForm.vendor}
                        onChange={(e) => setExpenseForm((f) => ({ ...f, vendor: e.target.value }))}
                      />
                    </div>
                  </>
                )}

                {target === 'invoice' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div className="form-group">
                        <label className="form-label">Customer *</label>
                        <select
                          className="input"
                          value={invoiceForm.customer}
                          onChange={(e) => setInvoiceForm((f) => ({ ...f, customer: e.target.value }))}
                          required
                        >
                          <option value="">Select customer</option>
                          {customers.map((c) => (
                            <option key={c._id} value={c._id}>{c.name}</option>
                          ))}
                        </select>
                        {!invoiceForm.customer && common?.customerName && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--ink-400)' }}>
                            Detected party: <strong>{common.customerName}</strong>
                          </span>
                        )}
                      </div>
                      <div className="form-group">
                        <label className="form-label">Due date</label>
                        <input
                          className="input"
                          type="date"
                          value={invoiceForm.dueDate}
                          onChange={(e) => setInvoiceForm((f) => ({ ...f, dueDate: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div>
                      <div className="form-label" style={{ marginBottom: 8 }}>Extracted line items</div>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Description</th>
                              <th>Qty</th>
                              <th>Rate (₹)</th>
                              <th>GST %</th>
                              <th>Amount</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {invoiceForm.lineItems.map((li, i) => (
                              <tr key={i}>
                                <td style={{ padding: '6px 8px' }}>
                                  <input
                                    className="input"
                                    value={li.description}
                                    onChange={(e) => setLine(i, 'description', e.target.value)}
                                    style={{ padding: '7px 10px', width: '100%' }}
                                    required
                                  />
                                </td>
                                <td style={{ padding: '6px 8px' }}>
                                  <input
                                    className="input"
                                    type="number"
                                    min={1}
                                    value={li.qty}
                                    onChange={(e) => setLine(i, 'qty', e.target.value)}
                                    style={{ padding: '7px 10px', width: 64 }}
                                  />
                                </td>
                                <td style={{ padding: '6px 8px' }}>
                                  <input
                                    className="input"
                                    type="number"
                                    step="0.01"
                                    min={0}
                                    value={li.rate}
                                    onChange={(e) => setLine(i, 'rate', e.target.value)}
                                    style={{ padding: '7px 10px', width: 96 }}
                                  />
                                </td>
                                <td style={{ padding: '6px 8px' }}>
                                  <select
                                    className="input"
                                    value={li.gstRate}
                                    onChange={(e) => setLine(i, 'gstRate', e.target.value)}
                                    style={{ padding: '7px 10px', width: 72 }}
                                  >
                                    {[0, 5, 12, 18, 28].map((r) => <option key={r}>{r}</option>)}
                                  </select>
                                </td>
                                <td style={{ padding: '6px 8px', fontWeight: 600 }}>{fmt(li.qty * li.rate)}</td>
                                <td style={{ padding: '6px 8px' }}>
                                  <button type="button" className="btn btn-danger btn-icon btn-sm" onClick={() => removeLine(i)}>×</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={addLine}>
                        + Add line
                      </button>
                      <div style={{ textAlign: 'right', marginTop: 10, fontSize: '0.88rem', color: 'var(--ink-600)' }}>
                        Subtotal: <strong>{fmt(subtotal)}</strong> · GST: <strong>{fmt(gstTotal)}</strong> · Total:{' '}
                        <strong style={{ color: 'var(--ink-900)' }}>{fmt(subtotal + gstTotal)}</strong>
                      </div>
                    </div>

                    <div className="form-group">
                      <label className="form-label">Notes</label>
                      <textarea
                        className="input"
                        rows={2}
                        value={invoiceForm.notes}
                        onChange={(e) => setInvoiceForm((f) => ({ ...f, notes: e.target.value }))}
                      />
                    </div>
                  </>
                )}

                {target === 'transaction' && (
                  <>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {['credit', 'debit'].map((t) => (
                        <button
                          key={t}
                          type="button"
                          className={`btn ${txnForm.type === t ? 'btn-primary' : 'btn-ghost'}`}
                          style={{ flex: 1 }}
                          onClick={() => setTxnForm((f) => ({ ...f, type: t }))}
                        >
                          {t === 'credit' ? '+ Credit (Money In)' : '− Debit (Money Out)'}
                        </button>
                      ))}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div className="form-group">
                        <label className="form-label">Category</label>
                        <select
                          className="input"
                          value={txnForm.category}
                          onChange={(e) => setTxnForm((f) => ({ ...f, category: e.target.value }))}
                        >
                          {TXN_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                        </select>
                      </div>
                      <div className="form-group">
                        <label className="form-label">Date *</label>
                        <input
                          className="input"
                          type="date"
                          value={txnForm.date}
                          onChange={(e) => setTxnForm((f) => ({ ...f, date: e.target.value }))}
                          required
                        />
                      </div>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Description *</label>
                      <input
                        className="input"
                        value={txnForm.description}
                        onChange={(e) => setTxnForm((f) => ({ ...f, description: e.target.value }))}
                        required
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <div className="form-group">
                        <label className="form-label">Amount (₹) *</label>
                        <input
                          className="input"
                          type="number"
                          step="0.01"
                          min={0}
                          value={txnForm.amount}
                          onChange={(e) => setTxnForm((f) => ({ ...f, amount: e.target.value }))}
                          required
                        />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Payment mode</label>
                        <select
                          className="input"
                          value={txnForm.paymentMode}
                          onChange={(e) => setTxnForm((f) => ({ ...f, paymentMode: e.target.value }))}
                        >
                          {PAYMENT_MODES.map((m) => <option key={m}>{m}</option>)}
                        </select>
                      </div>
                    </div>
                  </>
                )}

                {feedback.message && (
                  <div className={`ocr-feedback ${feedback.type === 'error' ? 'error' : 'success'}`}>
                    {feedback.message}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Saving…' : `Save ${target}`}
                  </button>
                </div>
              </form>
            </div>

            <div className="card card-pad">
              <div className="card-title" style={{ marginBottom: 12 }}>Detected metadata</div>
              <div className="ocr-meta-list">
                <div><span>Amount</span><strong>{common?.amount ? fmt(common.amount) : '—'}</strong></div>
                <div><span>Date</span><strong>{common?.date || '—'}</strong></div>
                <div><span>Vendor / Issuer</span><strong>{common?.vendor || '—'}</strong></div>
                <div><span>Invoice / Ref #</span><strong>{common?.invoiceNumber || '—'}</strong></div>
                <div><span>GSTIN</span><strong>{common?.gstin || '—'}</strong></div>
                <div><span>GST Rate</span><strong>{common?.gstRate ? `${common.gstRate}%` : '—'}</strong></div>
                <div><span>Payment Mode</span><strong>{common?.paymentMode || '—'}</strong></div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
