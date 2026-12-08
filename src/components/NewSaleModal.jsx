import { useState } from 'react';
import {
  X,
  Banknote,
  Scale,
  CheckCircle,
  AlertCircle,
  Plus,
  ChevronDown,
  Layers,
} from 'lucide-react';
import {
  mansToGrams,
  kgToGrams,
  gramsToMans,
  gramsToKg,
  getBatchRemainingGrams,
  calculateSaleTotalPaisa,
  paisaToRupees,
} from '../utils/posCalculations';

export default function NewSaleModal({ onClose, onSave, batches, shopkeepers, initialBatchId = '' }) {
  const availableBatches = batches.filter(b => getBatchRemainingGrams(b) > 0);

  const [form, setForm] = useState({
    shopkeeper: '',
    batchId: initialBatchId || '',
    weight: '',
    weightUnit: 'Man',
    rate: '',
    paymentStatus: 'Paid',
    paymentMethod: 'Cash',
    dueDate: '',
    notes: '',
  });
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const weightGrams =
    form.weight && !isNaN(form.weight) && parseFloat(form.weight) > 0
      ? form.weightUnit === 'KG'
        ? kgToGrams(form.weight)
        : mansToGrams(form.weight)
      : 0;

  const total =
    weightGrams > 0 && form.rate && !isNaN(form.rate) && parseFloat(form.rate) > 0
      ? paisaToRupees(calculateSaleTotalPaisa(weightGrams, parseFloat(form.rate)))
      : 0;

  const selectedBatch = batches.find(b => b.id === form.batchId || b._id === form.batchId);
  const maxGrams = selectedBatch ? getBatchRemainingGrams(selectedBatch) : Infinity;

  function handleChange(field, value) {
    setForm(prev => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors(prev => ({ ...prev, [field]: '' }));
    if (submitError) setSubmitError('');
  }

  function validate() {
    const e = {};
    if (!form.shopkeeper.trim()) e.shopkeeper = 'Select a shopkeeper';
    if (!form.batchId) e.batchId = 'Select a stock batch';
    if (!form.weight || isNaN(form.weight) || weightGrams <= 0)
      e.weight = 'Enter valid weight';
    else if (weightGrams > maxGrams)
      e.weight = `Max available: ${gramsToMans(maxGrams).toFixed(2)} Mans (${gramsToKg(maxGrams).toFixed(1)} KG)`;
    if (!form.rate || isNaN(form.rate) || parseFloat(form.rate) <= 0)
      e.rate = 'Enter valid rate';
    return e;
  }

  async function handleSubmit() {
    if (isSubmitting) return;
    const e = validate();
    if (Object.keys(e).length > 0) { setErrors(e); return; }
    setIsSubmitting(true);
    setSubmitError('');
    try {
      await onSave({ ...form, weightGrams, total });
    } catch (err) {
      setSubmitError(err?.message || 'Failed to record sale. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box" onClick={e => e.stopPropagation()}>

        {/* ── Header ── */}
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-icon"><Banknote size={20} /></div>
            <div>
              <h2 className="modal-title">New Sale</h2>
              <p className="modal-subtitle">Record a chicken sale to shopkeeper</p>
            </div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={20} /></button>
        </div>

        {/* ── Body ── */}
        <div className="modal-body">

          {/* Row 1: Shopkeeper + Batch */}
          <div className="modal-row">
            <div className="modal-field">
              <label className="modal-label">Shopkeeper <span className="req">*</span></label>
              <div className={`modal-input-wrap ${errors.shopkeeper ? 'has-error' : ''}`}>
                <input
                  className="modal-input"
                  type="text"
                  list="shopkeepers-datalist"
                  placeholder="Select or enter shopkeeper name"
                  value={form.shopkeeper}
                  onChange={e => handleChange('shopkeeper', e.target.value)}
                />
                <datalist id="shopkeepers-datalist">
                  {shopkeepers.map(s => (
                    <option key={s.id} value={s.name} />
                  ))}
                </datalist>
              </div>
              {errors.shopkeeper && <span className="field-error">{errors.shopkeeper}</span>}
            </div>

            <div className="modal-field">
              <label className="modal-label">Stock Batch <span className="req">*</span></label>
              <div className={`modal-select-wrap ${errors.batchId ? 'has-error' : ''}`}>
                <select
                  className="modal-select"
                  value={form.batchId}
                  onChange={e => handleChange('batchId', e.target.value)}
                >
                  <option value="">— Select Batch —</option>
                  {availableBatches.map(b => (
                    <option key={b.id} value={b.id}>
                      {b.id} · {b.supplier} ({b.remaining} Mans left)
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} className="select-arrow" />
              </div>
              {errors.batchId && <span className="field-error">{errors.batchId}</span>}
              {selectedBatch && (
                <div className="batch-info-pill">
                  <Layers size={12} />
                  {selectedBatch.remaining} Mans available from {selectedBatch.supplier}
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Weight + Rate */}
          <div className="modal-row">
            <div className="modal-field">
              <div className="flex items-center justify-between mb-1">
                <label className="modal-label" style={{ marginBottom: 0 }}>Weight ({form.weightUnit}) <span className="req">*</span></label>
                <div className="flex gap-1">
                  {['Man', 'KG'].map(unit => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => handleChange('weightUnit', unit)}
                      style={{
                        padding: '2px 8px',
                        fontSize: '0.7rem',
                        borderRadius: '4px',
                        border: '1px solid #3f3f46',
                        background: form.weightUnit === unit ? '#3b82f6' : 'transparent',
                        color: form.weightUnit === unit ? '#fff' : '#a1a1aa',
                        cursor: 'pointer',
                      }}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>
              <div className={`modal-input-wrap ${errors.weight ? 'has-error' : ''}`}>
                <Scale size={16} className="input-icon" />
                <input
                  className="modal-input"
                  type="number"
                  min="0"
                  step={form.weightUnit === 'KG' ? '1' : '0.25'}
                  placeholder={form.weightUnit === 'KG' ? 'e.g. 40' : 'e.g. 5'}
                  value={form.weight}
                  onChange={e => handleChange('weight', e.target.value)}
                />
                <span className="input-suffix">{form.weightUnit}</span>
              </div>
              {weightGrams > 0 && (
                <span className="text-xs text-secondary" style={{ marginTop: '4px', display: 'block' }}>
                  = {gramsToMans(weightGrams).toFixed(2)} Mans ({gramsToKg(weightGrams).toFixed(1)} KG)
                </span>
              )}
              {errors.weight && <span className="field-error">{errors.weight}</span>}
            </div>

            <div className="modal-field">
              <label className="modal-label">Rate / Man (₨) <span className="req">*</span></label>
              <div className={`modal-input-wrap ${errors.rate ? 'has-error' : ''}`}>
                <span className="input-prefix">₨</span>
                <input
                  className="modal-input"
                  type="number"
                  min="0"
                  step="100"
                  placeholder="e.g. 12000"
                  value={form.rate}
                  onChange={e => handleChange('rate', e.target.value)}
                />
              </div>
              {errors.rate && <span className="field-error">{errors.rate}</span>}
            </div>
          </div>

          {/* Total Banner */}
          <div className={`total-banner ${total > 0 ? 'total-active' : ''}`}>
            <span className="total-label">Total Amount</span>
            <span className="total-value">
              {total > 0 ? `₨ ${total.toLocaleString()}` : '—'}
            </span>
          </div>

          {/* Payment Status */}
          <div className="modal-field">
            <label className="modal-label">Payment Status</label>
            <div className="payment-toggle">
              <button
                className={`pay-btn ${form.paymentStatus === 'Paid' ? 'pay-active-paid' : ''}`}
                onClick={() => handleChange('paymentStatus', 'Paid')}
              >
                <CheckCircle size={16} /> Paid
              </button>
              <button
                className={`pay-btn ${form.paymentStatus === 'Pending' ? 'pay-active-pending' : ''}`}
                onClick={() => handleChange('paymentStatus', 'Pending')}
              >
                <AlertCircle size={16} /> Pending / Udhaar
              </button>
            </div>
          </div>

          {/* Payment Method (if Paid) */}
          {form.paymentStatus === 'Paid' && (
            <div className="modal-field">
              <label className="modal-label">Payment Method</label>
              <div className="payment-toggle">
                <button
                  className={`pay-btn ${form.paymentMethod === 'Cash' ? 'pay-active-paid' : ''}`}
                  onClick={() => handleChange('paymentMethod', 'Cash')}
                  style={{ opacity: form.paymentMethod === 'Cash' ? 1 : 0.6 }}
                >
                  Cash
                </button>
                <button
                  className={`pay-btn ${form.paymentMethod === 'Bank Transfer' ? 'pay-active-paid' : ''}`}
                  onClick={() => handleChange('paymentMethod', 'Bank Transfer')}
                  style={{ opacity: form.paymentMethod === 'Bank Transfer' ? 1 : 0.6 }}
                >
                  Bank Transfer
                </button>
              </div>
            </div>
          )}

          {form.paymentStatus === 'Pending' && (
            <div className="modal-field">
              <label className="modal-label">Due Date <span className="optional">(optional)</span></label>
              <input
                type="date"
                className="modal-input"
                style={{ width: '100%', padding: '10px 12px' }}
                value={form.dueDate}
                onChange={e => handleChange('dueDate', e.target.value)}
              />
            </div>
          )}

          {submitError && (
            <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', color: '#ef4444', fontSize: '0.85rem' }}>
              {submitError}
            </div>
          )}

          {/* Notes */}
          <div className="modal-field">
            <label className="modal-label">Notes <span className="optional">(optional)</span></label>
            <textarea
              className="modal-textarea"
              placeholder="Any special instructions or remarks..."
              rows={2}
              value={form.notes}
              onChange={e => handleChange('notes', e.target.value)}
            />
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="modal-footer">
          <button className="modal-cancel" onClick={onClose} disabled={isSubmitting}>Cancel</button>
          <button className="modal-submit" onClick={handleSubmit} disabled={isSubmitting}>
            <Plus size={18} /> {isSubmitting ? 'Saving...' : 'Record Sale'}
          </button>
        </div>
      </div>
    </div>
  );
}
