import { useState, useRef, useEffect } from 'react';
import api from '../api/client';

const CONFIDENCE_META = (score) => {
  if (score >= 80) return { label: `High (${score}%)`, cls: 'ocr-conf-high' };
  if (score >= 50) return { label: `Medium (${score}%)`, cls: 'ocr-conf-mid' };
  return { label: `Low (${score}%)`, cls: 'ocr-conf-low' };
};

const isPdfFile = (file) =>
  file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');

export default function OcrDropzone({
  target = 'expense',
  onExtracted,
  compact = false,
  title = 'Scan receipt, bill, or PDF',
  subtitle = 'Upload a PNG, JPG, WEBP image or PDF (max 10 MB) to auto-fill fields',
}) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [showRaw, setShowRaw] = useState(false);
  const [supportsPdf, setSupportsPdf] = useState(true);

  useEffect(() => {
    let active = true;
    api.get('/ocr/status')
      .then((res) => {
        if (active && typeof res.data?.data?.supportsPdf === 'boolean') {
          setSupportsPdf(res.data.data.supportsPdf);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const processFile = async (file) => {
    if (!file) return;
    const isPdf = isPdfFile(file);
    if (!file.type.startsWith('image/') && !isPdf) {
      setError('Please select an image file (PNG, JPG, WEBP, BMP, TIFF) or PDF.');
      return;
    }
    if (isPdf && !supportsPdf) {
      setError('PDF scanning is currently unavailable. Please upload a PNG or JPG image.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('File must be 10 MB or smaller.');
      return;
    }

    setError('');
    setScanning(true);
    setResult(null);

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (isPdf) {
      setPreviewUrl('');
    } else {
      const localUrl = URL.createObjectURL(file);
      setPreviewUrl(localUrl);
    }

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('target', target);

      const res = await api.post('/ocr/scan', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      const payload = res.data?.data;
      if (payload) {
        setResult(payload);
        onExtracted?.(payload);
      }
    } catch (err) {
      setError(
        err.response?.data?.message ||
          'Could not extract text from this document. Please try a clearer image.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = '';
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) processFile(file);
  };

  const clear = (e) => {
    e.stopPropagation();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setResult(null);
    setError('');
    setShowRaw(false);
  };

  const conf = result ? CONFIDENCE_META(result.confidence || 0) : null;
  const resultIsPdf = /\.pdf$/i.test(result?.fileName || '');

  return (
    <div className={`ocr-box${compact ? ' ocr-box-compact' : ''}`}>
      <div
        className={`ocr-dropzone${dragging ? ' dragging' : ''}${scanning ? ' scanning' : ''}${result ? ' done' : ''}`}
        onClick={() => !scanning && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            if (!scanning) inputRef.current?.click();
          }
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept={supportsPdf ? 'image/*,application/pdf,.pdf' : 'image/*'}
          className="sr-only"
          onChange={handleFileChange}
        />

        {scanning ? (
          <div className="ocr-status">
            <span className="ocr-spinner" aria-hidden="true" />
            <div>
              <div className="ocr-title">Reading document…</div>
              <div className="ocr-sub">Extracting amount, date, vendor, line items, and GST details</div>
            </div>
          </div>
        ) : result ? (
          <div className="ocr-result-row">
            {resultIsPdf ? (
              <div className="ocr-pdf-thumb" aria-hidden="true">PDF</div>
            ) : (
              previewUrl && <img src={previewUrl} alt="Scanned document" className="ocr-thumb" />
            )}
            <div className="ocr-result-info">
              <div className="ocr-title">
                Extracted from <span className="ocr-filename">{result.fileName}</span>
              </div>
              <div className="ocr-meta">
                {conf && <span className={`ocr-conf-badge ${conf.cls}`}>{conf.label}</span>}
                {result.parsed?.common?.amount ? (
                  <span className="ocr-chip">₹{Number(result.parsed.common.amount).toLocaleString('en-IN')}</span>
                ) : null}
                {result.parsed?.common?.date ? (
                  <span className="ocr-chip">{result.parsed.common.date}</span>
                ) : null}
                {result.parsed?.common?.gstin ? (
                  <span className="ocr-chip">GSTIN</span>
                ) : null}
              </div>
            </div>
            <div className="ocr-actions" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => inputRef.current?.click()}
              >
                Rescan
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={clear} title="Remove scan">
                ×
              </button>
            </div>
          </div>
        ) : (
          <div className="ocr-prompt">
            <div className="ocr-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 7V5a2 2 0 0 1 2-2h2" />
                <path d="M16 3h2a2 2 0 0 1 2 2v2" />
                <path d="M20 17v2a2 2 0 0 1-2 2h-2" />
                <path d="M8 21H6a2 2 0 0 1-2-2v-2" />
                <line x1="7" y1="12" x2="17" y2="12" />
              </svg>
            </div>
            <div className="ocr-text">
              <div className="ocr-title">{title}</div>
              <div className="ocr-sub">{subtitle}</div>
            </div>
            <span className="btn btn-outline btn-sm">Choose file</span>
          </div>
        )}
      </div>

      {error && <div className="ocr-error">{error}</div>}

      {result && result.rawText && (
        <div className="ocr-raw-wrap">
          <button
            type="button"
            className="ocr-raw-toggle"
            onClick={() => setShowRaw((v) => !v)}
          >
            {showRaw ? 'Hide extracted text' : 'View extracted text'}
          </button>
          {showRaw && <pre className="ocr-raw-text">{result.rawText}</pre>}
        </div>
      )}
    </div>
  );
}
