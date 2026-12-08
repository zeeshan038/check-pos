// src/pages/Sales.jsx
import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, Edit2, X } from 'lucide-react';
import GlobalHeader from '../components/GlobalHeader';
import { useApp }   from '../context/AppContext';
import { db } from '../firebase';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { executeCancelSaleTransaction, executeEditSaleTransaction } from '../services/posTransactions';
import {
  getSaleWeightGrams,
  gramsToMans,
  gramsToKg,
  mansToGrams,
  formatPKR,
} from '../utils/posCalculations';

export default function Sales() {
  const { openSaleModal, globalSearchQuery } = useApp();
  const [salesData, setSalesData] = useState([]);
  const [inventoryBatches, setInventoryBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingSale, setEditingSale] = useState(null);
  const [editWeight, setEditWeight] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editStatus, setEditStatus] = useState('Paid');
  const [editMethod, setEditMethod] = useState('Cash');
  const [editError, setEditError] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  useEffect(() => {
    const qSales = query(collection(db, 'sales'), orderBy('createdAt', 'desc'));
    const unsubSales = onSnapshot(qSales, (snapshot) => {
      const sales = [];
      snapshot.forEach((doc) => {
        sales.push({ id: doc.id, ...doc.data() });
      });
      setSalesData(sales);
      setLoading(false);
    });

    const qBatches = query(collection(db, 'inventoryBatches'), orderBy('createdAt', 'desc'));
    const unsubBatches = onSnapshot(qBatches, (snapshot) => {
      const batches = [];
      snapshot.forEach((doc) => {
        batches.push({ _id: doc.id, id: doc.id, ...doc.data() });
      });
      setInventoryBatches(batches);
    });

    return () => {
      unsubSales();
      unsubBatches();
    };
  }, []);

  const filteredSales = salesData.filter(sale => {
    if (!globalSearchQuery) return true;
    const q = globalSearchQuery.toLowerCase();
    return (
      (sale.shopkeeperName && sale.shopkeeperName.toLowerCase().includes(q)) ||
      (sale.date && sale.date.toLowerCase().includes(q)) ||
      (sale.paymentStatus && sale.paymentStatus.toLowerCase().includes(q))
    );
  });

  const handleDeleteSale = async (sale) => {
    if (!window.confirm("Are you sure you want to cancel this sale? This will atomically restore stock, rollback the shopkeeper's ledger, and log an audit record.")) {
      return;
    }
    try {
      const batch = inventoryBatches.find(b => b.id === sale.batchId || b._id === sale.batchDocId);
      await executeCancelSaleTransaction(sale, batch?._id);
    } catch (e) {
      console.error("Error deleting sale:", e);
      alert(e?.message || "Failed to delete sale.");
    }
  };

  const openEditModal = (sale) => {
    setEditingSale(sale);
    setEditWeight(gramsToMans(getSaleWeightGrams(sale)).toString());
    setEditRate((sale.rate || '').toString());
    setEditStatus(sale.paymentStatus || 'Paid');
    setEditMethod(sale.paymentMethod || 'Cash');
    setEditError('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingSale || isSavingEdit) return;
    setIsSavingEdit(true);
    setEditError('');
    try {
      const batch = inventoryBatches.find(b => b.id === editingSale.batchId || b._id === editingSale.batchDocId);
      await executeEditSaleTransaction(editingSale, batch?._id, {
        weightGrams: mansToGrams(editWeight),
        ratePerMan: parseFloat(editRate),
        paymentStatus: editStatus,
        paymentMethod: editMethod,
        notes: editingSale.notes || '',
      });
      setEditingSale(null);
    } catch (err) {
      setEditError(err?.message || 'Failed to update sale.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  return (
    <div className="animate-fade-in">
      <GlobalHeader title="Sales" subtitle="Recent Transactions" />

      <div className="floating-card p-0" style={{ padding: '0 24px' }}>
        <div className="flex justify-between items-center py-4 border-b border-[#27272a]">
          <h3 className="font-bold text-lg">Sales Records</h3>
          <button
            className="action-btn"
            style={{ backgroundColor: 'var(--accent-primary)', color: '#fff' }}
            onClick={openSaleModal}
          >
            <Plus size={18} />
            <span>New Sale</span>
          </button>
        </div>

        {loading && (
          <div style={{ padding: '48px', textAlign: 'center', color: '#52525b' }}>
            <div className="modal-spinner" style={{ margin: '0 auto 12px', width: '28px', height: '28px' }} />
            <p>Loading sales...</p>
          </div>
        )}

        {!loading && filteredSales.length === 0 && (
          <div style={{ padding: '48px', textAlign: 'center', color: '#71717a' }}>
            <p>No sales found.</p>
          </div>
        )}

        {/* Desktop table */}
        {!loading && filteredSales.length > 0 && (
          <div className="data-table-container desktop-only">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date &amp; Time</th>
                  <th>Shopkeeper</th>
                  <th>Weight</th>
                  <th>Cost / Man</th>
                  <th>Rate / Man</th>
                  <th>Total Amount</th>
                  <th>Profit</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredSales.map((sale) => {
                  const batch = inventoryBatches.find(b => b.id === sale.batchId || b._id === sale.batchDocId);
                  const wGrams = getSaleWeightGrams(sale);
                  const costPerMan = typeof sale.costPrice === 'number' && sale.costPrice > 0
                    ? sale.costPrice
                    : (batch ? parseFloat(batch.price || 0) : 0);
                  const profit = typeof sale.profit === 'number'
                    ? sale.profit
                    : (costPerMan > 0 ? parseFloat(sale.total || 0) - (costPerMan * gramsToMans(wGrams)) : 0);
                  
                  return (
                  <tr key={sale.id}>
                    <td className="text-secondary">{sale.date}</td>
                    <td className="font-bold text-primary">{sale.shopkeeperName}</td>
                    <td>
                      <div>{gramsToMans(wGrams).toFixed(2)} Mans</div>
                      <div className="text-xs text-secondary">{gramsToKg(wGrams).toFixed(1)} KG</div>
                    </td>
                    <td className="text-secondary">{costPerMan > 0 ? formatPKR(costPerMan) : '—'}</td>
                    <td>{formatPKR(sale.rate)}</td>
                    <td className="font-bold text-accent">{formatPKR(sale.total)}</td>
                    <td className="font-bold" style={{ color: profit >= 0 ? '#22c55e' : '#ef4444' }}>{formatPKR(profit)}</td>
                    <td>
                      <span className={`badge ${sale.paymentStatus === 'Paid' ? 'badge-success' : 'badge-warning'}`}>
                        {sale.paymentStatus}
                      </span>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => openEditModal(sale)}
                          className="text-secondary hover:text-accent transition-colors p-1"
                          title="Edit Sale"
                        >
                          <Edit2 size={16} />
                        </button>
                        <button 
                          onClick={() => handleDeleteSale(sale)}
                          className="text-secondary hover:text-danger transition-colors p-1"
                          title="Cancel Sale"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Mobile cards */}
        {!loading && filteredSales.length > 0 && (
          <div className="mobile-card-list pb-4 pt-4">
          {filteredSales.map((sale) => {
            const batch = inventoryBatches.find(b => b.id === sale.batchId);
            const costPerMan = batch ? parseFloat(batch.price || 0) : parseFloat(sale.rate || 0);
            const cost = costPerMan * parseFloat(sale.weight || 0);
            const profit = parseFloat(sale.total || 0) - cost;
            
            return (
            <div key={sale.id} className="floating-card" style={{ padding: '16px', boxShadow: 'none', background: '#18181b' }}>
              <div className="flex justify-between items-center mb-2">
                <span className="text-xs text-secondary">{sale.date}</span>
                <div className="flex items-center gap-3">
                  <span className={`badge ${sale.paymentStatus === 'Paid' ? 'badge-success' : 'badge-warning'}`}>
                    {sale.paymentStatus}
                  </span>
                  <button 
                    onClick={() => handleDeleteSale(sale)}
                    className="text-secondary hover:text-danger transition-colors"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
              <h3 className="font-bold mb-3 text-primary">{sale.shopkeeperName}</h3>
              <div className="grid-cols-2 text-sm mt-3 pt-3" style={{ borderTop: 'var(--border-subtle)' }}>
                <div>
                  <p className="text-xs text-secondary">Weight</p>
                  <p className="text-primary">{sale.weight} Mans</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-secondary">Rate/Man</p>
                  <p className="text-primary">₨ {parseFloat(sale.rate).toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-xs text-secondary mt-2">Total</p>
                  <p className="font-bold text-accent text-lg">₨ {parseFloat(sale.total).toLocaleString()}</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-secondary mt-2">Profit</p>
                  <p className="font-bold text-lg" style={{ color: '#22c55e' }}>₨ {parseFloat(profit).toLocaleString()}</p>
                </div>
              </div>
            </div>
            );
          })}
          </div>
        )}
      </div>

      {editingSale && createPortal(
        <div className="modal-overlay" onClick={() => setEditingSale(null)}>
          <div className="modal-box" style={{ maxWidth: '460px' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 className="modal-title">Edit Sale — {editingSale.shopkeeperName}</h2>
              </div>
              <button className="modal-close" onClick={() => setEditingSale(null)}><X size={20} /></button>
            </div>
            <form onSubmit={handleSaveEdit} className="modal-body">
              <div className="modal-row">
                <div className="modal-field">
                  <label className="modal-label">Weight (Mans)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    className="modal-input"
                    value={editWeight}
                    onChange={e => setEditWeight(e.target.value)}
                  />
                </div>
                <div className="modal-field">
                  <label className="modal-label">Selling Rate / Man (₨)</label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    required
                    className="modal-input"
                    value={editRate}
                    onChange={e => setEditRate(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-field">
                <label className="modal-label">Payment Status</label>
                <div className="payment-toggle">
                  <button
                    type="button"
                    className={`pay-btn ${editStatus === 'Paid' ? 'pay-active-paid' : ''}`}
                    onClick={() => setEditStatus('Paid')}
                  >
                    Paid
                  </button>
                  <button
                    type="button"
                    className={`pay-btn ${editStatus === 'Pending' ? 'pay-active-pending' : ''}`}
                    onClick={() => setEditStatus('Pending')}
                  >
                    Pending
                  </button>
                </div>
              </div>
              {editStatus === 'Paid' && (
                <div className="modal-field">
                  <label className="modal-label">Payment Method</label>
                  <select
                    className="modal-select"
                    value={editMethod}
                    onChange={e => setEditMethod(e.target.value)}
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                  </select>
                </div>
              )}
              {editError && (
                <div style={{ color: '#ef4444', fontSize: '0.85rem' }}>{editError}</div>
              )}
              <div className="modal-footer">
                <button type="button" className="modal-cancel" onClick={() => setEditingSale(null)}>Cancel</button>
                <button type="submit" className="modal-submit" disabled={isSavingEdit}>
                  {isSavingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
