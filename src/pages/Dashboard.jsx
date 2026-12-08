// src/pages/Dashboard.jsx
import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp, AlertCircle, Wallet, Scale, Package, Plus, Calendar, DollarSign, Banknote
} from 'lucide-react';
import {
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, BarChart, Bar, Legend,
} from 'recharts';
import { collection, onSnapshot, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';

import GlobalHeader from '../components/GlobalHeader';
import { useApp } from '../context/AppContext';
import {
  getPakistanDateKey,
  parseSaleBusinessDateKey,
  getSaleWeightGrams,
  getBatchWeightGrams,
  getBatchRemainingGrams,
  gramsToMans,
  gramsToKg,
  computeShopkeeperLedger,
  computeStockStatus,
  calculateCostPaisa,
  paisaToRupees,
  formatPKR,
} from '../utils/posCalculations';

const PRESET_OPTIONS = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'last7', label: 'Last 7 Days' },
  { id: 'thisMonth', label: 'This Month' },
  { id: 'lastMonth', label: 'Last Month' },
  { id: 'thisYear', label: 'This Year' },
  { id: 'allTime', label: 'All Time' },
  { id: 'custom', label: 'Custom Range' },
];

function shiftDateKey(dateKey, deltaDays) {
  const d = new Date(`${dateKey}T12:00:00+05:00`);
  d.setDate(d.getDate() + deltaDays);
  return getPakistanDateKey(d);
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { openSaleModal, shopkeepers, globalSearchQuery } = useApp();

  const todayKey = getPakistanDateKey();
  const [datePreset, setDatePreset] = useState('today');
  const [customFrom, setCustomFrom] = useState(todayKey);
  const [customTo, setCustomTo] = useState(todayKey);

  const [salesData, setSalesData] = useState([]);
  const [paymentsData, setPaymentsData] = useState([]);
  const [inventoryBatches, setInventoryBatches] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const qSales = query(collection(db, 'sales'), orderBy('createdAt', 'desc'));
    const unsubSales = onSnapshot(qSales, (snapshot) => {
      const sales = [];
      snapshot.forEach((docSnap) => sales.push({ id: docSnap.id, ...docSnap.data() }));
      setSalesData(sales);
      setLoading(false);
    });

    const qPayments = query(collection(db, 'payments'), orderBy('createdAt', 'desc'));
    const unsubPayments = onSnapshot(qPayments, (snapshot) => {
      const payments = [];
      snapshot.forEach((docSnap) => payments.push({ id: docSnap.id, ...docSnap.data() }));
      setPaymentsData(payments);
    });

    const qBatches = query(collection(db, 'inventoryBatches'), orderBy('createdAt', 'desc'));
    const unsubBatches = onSnapshot(qBatches, (snapshot) => {
      const batches = [];
      snapshot.forEach((docSnap) => batches.push({ id: docSnap.id, ...docSnap.data() }));
      setInventoryBatches(batches);
    });

    return () => {
      unsubSales();
      unsubPayments();
      unsubBatches();
    };
  }, []);

  const dateRange = useMemo(() => {
    const [yStr, mStr] = todayKey.split('-');
    const year = Number(yStr);
    const month = Number(mStr);

    switch (datePreset) {
      case 'today':
        return { startKey: todayKey, endKey: todayKey, label: 'Today' };
      case 'yesterday': {
        const yKey = shiftDateKey(todayKey, -1);
        return { startKey: yKey, endKey: yKey, label: 'Yesterday' };
      }
      case 'last7':
        return { startKey: shiftDateKey(todayKey, -6), endKey: todayKey, label: 'Last 7 Days' };
      case 'thisMonth':
        return { startKey: `${yStr}-${mStr}-01`, endKey: todayKey, label: 'This Month' };
      case 'lastMonth': {
        const prevMonth = month === 1 ? 12 : month - 1;
        const prevYear = month === 1 ? year - 1 : year;
        const pmStr = String(prevMonth).padStart(2, '0');
        const lastDay = new Date(prevYear, prevMonth, 0).getDate();
        return {
          startKey: `${prevYear}-${pmStr}-01`,
          endKey: `${prevYear}-${pmStr}-${String(lastDay).padStart(2, '0')}`,
          label: 'Last Month',
        };
      }
      case 'thisYear':
        return { startKey: `${yStr}-01-01`, endKey: todayKey, label: 'This Year' };
      case 'allTime':
        return { startKey: '', endKey: todayKey, label: 'All Time' };
      case 'custom': {
        const s = customFrom || todayKey;
        const e = customTo || todayKey;
        const startKey = s <= e ? s : e;
        const endKey = s <= e ? e : s;
        const label = startKey === endKey ? startKey.slice(5) : `${startKey.slice(5)} – ${endKey.slice(5)}`;
        return { startKey, endKey, label };
      }
      default:
        return { startKey: todayKey, endKey: todayKey, label: 'Today' };
    }
  }, [datePreset, customFrom, customTo, todayKey]);

  const batchPriceMap = useMemo(() => {
    const map = {};
    inventoryBatches.forEach(b => {
      map[b.id] = Number(b.price || 0);
    });
    return map;
  }, [inventoryBatches]);

  const getSaleFinancials = (sale) => {
    const total = Number(sale.total || 0);
    if (typeof sale.profit === 'number' && Number.isFinite(sale.profit)) {
      return { total, profit: sale.profit };
    }
    const weightGrams = getSaleWeightGrams(sale);
    const costPerMan =
      typeof sale.costPrice === 'number' && sale.costPrice > 0
        ? sale.costPrice
        : batchPriceMap[sale.batchId] ?? 0;
    const costRupees = paisaToRupees(calculateCostPaisa(weightGrams, costPerMan));
    const profit = costPerMan > 0 ? Number((total - costRupees).toFixed(2)) : 0;
    return { total, profit };
  };

  const inPeriod = (key) => {
    if (!key) return datePreset === 'allTime';
    if (dateRange.startKey && key < dateRange.startKey) return false;
    if (dateRange.endKey && key > dateRange.endKey) return false;
    return true;
  };

  const filteredSales = useMemo(() => {
    return salesData.filter(s => inPeriod(parseSaleBusinessDateKey(s)));
  }, [salesData, dateRange, datePreset]);

  const isHistoricalEnd = dateRange.endKey < todayKey;

  const stats = useMemo(() => {
    let periodSales = 0;
    let periodCashReceived = 0;
    let periodProfit = 0;
    let soldWeightGrams = 0;

    filteredSales.forEach(sale => {
      const { total, profit } = getSaleFinancials(sale);
      periodSales += total;
      periodProfit += profit;
      if (sale.paymentStatus === 'Paid') {
        periodCashReceived += total;
      }
      soldWeightGrams += getSaleWeightGrams(sale);
    });

    paymentsData.forEach(p => {
      const isReceive = p.type === 'receive' || (!p.type && Number(p.amount) > 0);
      if (!isReceive) return;
      const pKey = parseSaleBusinessDateKey(p);
      if (inPeriod(pKey)) {
        periodCashReceived += Math.abs(Number(p.rawAmount ?? p.amount ?? 0));
      }
    });

    // Historical Outstanding Khata as of dateRange.endKey
    let outstandingKhata = 0;
    if (!isHistoricalEnd) {
      shopkeepers.forEach(s => {
        const { pendingBalance } = computeShopkeeperLedger(s);
        outstandingKhata += pendingBalance;
      });
    } else {
      const netByShop = {};
      salesData.forEach(s => {
        const k = parseSaleBusinessDateKey(s);
        if (!k || k > dateRange.endKey || !s.shopkeeperId) return;
        const tot = Number(s.total || 0);
        netByShop[s.shopkeeperId] = (netByShop[s.shopkeeperId] || 0) + tot;
        if (s.paymentStatus === 'Paid') {
          netByShop[s.shopkeeperId] -= tot;
        }
      });
      paymentsData.forEach(p => {
        const k = parseSaleBusinessDateKey(p);
        if (!k || k > dateRange.endKey || !p.shopkeeperId) return;
        // receive reduces debt, advance (negative amount) increases debt
        netByShop[p.shopkeeperId] = (netByShop[p.shopkeeperId] || 0) - Number(p.amount || 0);
      });
      Object.values(netByShop).forEach(bal => {
        if (bal > 0) outstandingKhata += bal;
      });
    }

    // Historical Available Stock as of dateRange.endKey
    let availableStockText = '';
    let availableStockKgText = '';
    if (!isHistoricalEnd) {
      const totalRemainingGrams = inventoryBatches.reduce(
        (sum, b) => sum + getBatchRemainingGrams(b),
        0
      );
      availableStockText = `${gramsToMans(totalRemainingGrams).toFixed(1)} Mans`;
      availableStockKgText = `${gramsToKg(totalRemainingGrams).toFixed(0)} KG`;
    } else {
      const allBatchesHaveDate = inventoryBatches.every(b => Boolean(parseSaleBusinessDateKey(b)));
      if (!allBatchesHaveDate) {
        availableStockText = 'Unavailable';
        availableStockKgText = 'Insufficient historical data';
      } else {
        const purchasedGrams = inventoryBatches
          .filter(b => parseSaleBusinessDateKey(b) <= dateRange.endKey)
          .reduce((sum, b) => sum + getBatchWeightGrams(b), 0);
        const soldGrams = salesData
          .filter(s => {
            const k = parseSaleBusinessDateKey(s);
            return k && k <= dateRange.endKey;
          })
          .reduce((sum, s) => sum + getSaleWeightGrams(s), 0);
        const remGrams = Math.max(0, purchasedGrams - soldGrams);
        availableStockText = `${gramsToMans(remGrams).toFixed(1)} Mans`;
        availableStockKgText = `${gramsToKg(remGrams).toFixed(0)} KG`;
      }
    }

    return {
      totalSales: formatPKR(periodSales),
      cashReceived: formatPKR(periodCashReceived),
      outstandingKhata: formatPKR(outstandingKhata),
      grossProfit: formatPKR(periodProfit),
      availableStock: availableStockText,
      availableStockKg: availableStockKgText,
      soldWeight: `${gramsToMans(soldWeightGrams).toFixed(1)} Mans`,
      periodLabel: dateRange.label,
    };
  }, [filteredSales, salesData, paymentsData, inventoryBatches, shopkeepers, dateRange, isHistoricalEnd, batchPriceMap]);

  // Chart synchronized with global date filter
  const chartData = useMemo(() => {
    const buckets = [];

    if (datePreset === 'thisYear' || datePreset === 'allTime') {
      const yearStr = dateRange.endKey.slice(0, 4);
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      for (let m = 1; m <= 12; m++) {
        const mStr = String(m).padStart(2, '0');
        buckets.push({ key: `${yearStr}-${mStr}`, name: monthNames[m - 1], sales: 0, profit: 0 });
      }
      filteredSales.forEach(sale => {
        const k = parseSaleBusinessDateKey(sale);
        const bucket = buckets.find(b => b.key === k.slice(0, 7));
        if (bucket) {
          const { total, profit } = getSaleFinancials(sale);
          bucket.sales = Number((bucket.sales + total).toFixed(2));
          bucket.profit = Number((bucket.profit + profit).toFixed(2));
        }
      });
      return buckets;
    }

    const start = dateRange.startKey || todayKey;
    const end = dateRange.endKey || todayKey;
    const startDate = new Date(`${start}T12:00:00+05:00`);
    const endDate = new Date(`${end}T12:00:00+05:00`);
    const diffDays = Math.min(62, Math.max(0, Math.round((endDate - startDate) / 86400000)));

    for (let i = 0; i <= diffDays; i++) {
      const k = shiftDateKey(start, i);
      buckets.push({ key: k, name: k.slice(5), sales: 0, profit: 0 });
    }

    filteredSales.forEach(sale => {
      const k = parseSaleBusinessDateKey(sale);
      const bucket = buckets.find(b => b.key === k);
      if (bucket) {
        const { total, profit } = getSaleFinancials(sale);
        bucket.sales = Number((bucket.sales + total).toFixed(2));
        bucket.profit = Number((bucket.profit + profit).toFixed(2));
      }
    });

    return buckets;
  }, [filteredSales, datePreset, dateRange, todayKey, batchPriceMap]);

  const lowStockBatches = useMemo(() => {
    return inventoryBatches.filter(b => {
      const remGrams = getBatchRemainingGrams(b);
      const status = computeStockStatus(remGrams);
      return status === 'Low' || status === 'Sold Out';
    });
  }, [inventoryBatches]);

  const overdueSales = useMemo(() => {
    return salesData.filter(
      s => s.paymentStatus === 'Pending' && s.dueDate && s.dueDate < dateRange.endKey
    );
  }, [salesData, dateRange.endKey]);

  const formatYAxis = (v) => {
    if (v === 0) return '₨0';
    if (Math.abs(v) >= 1000000) return `₨${(v / 1000000).toFixed(1)}M`;
    if (Math.abs(v) >= 1000) return `₨${(v / 1000).toFixed(0)}k`;
    return `₨${v}`;
  };

  return (
    <div className="animate-fade-in">
      <GlobalHeader
        title="Dashboard"
        subtitle="Business Overview"
      />

      {/* ── Global Date Filter Bar ── */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '10px',
            backgroundColor: '#121214',
            border: '1px solid #27272a',
            borderRadius: '10px',
            padding: '6px 12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Calendar size={15} style={{ color: '#60a5fa' }} />
            <select
              value={datePreset}
              onChange={(e) => setDatePreset(e.target.value)}
              style={{
                backgroundColor: 'transparent',
                border: 'none',
                outline: 'none',
                color: '#fafafa',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
                colorScheme: 'dark',
              }}
            >
              {PRESET_OPTIONS.map(opt => (
                <option key={opt.id} value={opt.id} style={{ background: '#18181b', color: '#fafafa' }}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {datePreset === 'custom' && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                borderLeft: '1px solid #27272a',
                paddingLeft: '10px',
              }}
            >
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                style={{
                  backgroundColor: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  color: '#fafafa',
                  fontSize: '0.78rem',
                  outline: 'none',
                  colorScheme: 'dark',
                }}
              />
              <span style={{ color: '#71717a', fontSize: '0.78rem' }}>→</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                style={{
                  backgroundColor: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: '6px',
                  padding: '4px 8px',
                  color: '#fafafa',
                  fontSize: '0.78rem',
                  outline: 'none',
                  colorScheme: 'dark',
                }}
              />
            </div>
          )}
        </div>

        <button
          className="action-btn"
          style={{
            backgroundColor: 'var(--accent-primary)',
            color: '#fff',
            padding: '8px 16px',
            fontSize: '0.82rem',
            borderRadius: '10px',
          }}
          onClick={() => openSaleModal()}
        >
          <Plus size={16} />
          <span>New Sale</span>
        </button>
      </div>

      {/* ── KPI Cards ── */}
      <div className="grid-stats">
        <div className="floating-card">
          <div className="stat-card-header">
            <p className="text-sm text-secondary">Total Sales ({stats.periodLabel})</p>
            <div className="stat-icon text-success"><TrendingUp size={16} /></div>
          </div>
          <h2 className="text-2xl text-success">
            {loading ? <span className="modal-spinner" style={{ width: 20, height: 20, borderColor: '#10b981' }} /> : stats.totalSales}
          </h2>
          <p className="text-xs text-secondary mt-1">{stats.soldWeight} sold</p>
        </div>

        <div className="floating-card">
          <div className="stat-card-header">
            <p className="text-sm text-secondary">Cash Received ({stats.periodLabel})</p>
            <div className="stat-icon text-accent"><Banknote size={16} /></div>
          </div>
          <h2 className="text-2xl text-accent">
            {loading ? <span className="modal-spinner" style={{ width: 20, height: 20, borderColor: '#3b82f6' }} /> : stats.cashReceived}
          </h2>
        </div>

        <div className="floating-card">
          <div className="stat-card-header">
            <p className="text-sm text-secondary">Gross Profit ({stats.periodLabel})</p>
            <div className="stat-icon text-success" style={{ color: '#22c55e' }}><DollarSign size={16} /></div>
          </div>
          <h2 className="text-2xl" style={{ color: '#22c55e' }}>
            {loading ? <span className="modal-spinner" style={{ width: 20, height: 20 }} /> : stats.grossProfit}
          </h2>
        </div>

        <div className="floating-card" style={{ borderColor: 'rgba(239, 68, 68, 0.3)' }}>
          <div className="stat-card-header">
            <p className="text-sm text-secondary">
              Outstanding Khata {isHistoricalEnd ? `(as of ${dateRange.endKey})` : ''}
            </p>
            <div className="stat-icon text-danger"><Wallet size={16} /></div>
          </div>
          <h2 className="text-2xl text-danger">{stats.outstandingKhata}</h2>
        </div>

        <div className="floating-card">
          <div className="stat-card-header">
            <p className="text-sm text-secondary">
              Available Stock {isHistoricalEnd ? `(as of ${dateRange.endKey})` : ''}
            </p>
            <div className="stat-icon text-primary"><Scale size={16} /></div>
          </div>
          <h2 className="text-2xl">{stats.availableStock}</h2>
          <p className="text-xs text-secondary mt-1">{stats.availableStockKg}</p>
        </div>
      </div>

      {/* ── Grouped BarChart: Sales vs Gross Profit ── */}
      <div className="floating-card" style={{ marginTop: '24px' }}>
        <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
          <div>
            <h3 className="font-bold text-xl">Sales & Gross Profit</h3>
            <p className="text-xs text-secondary">Showing: {stats.periodLabel}</p>
          </div>
        </div>

        <div style={{ width: '100%', height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#27272a" vertical={false} />
              <XAxis dataKey="name" stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis stroke="#71717a" fontSize={12} tickLine={false} axisLine={false} tickFormatter={formatYAxis} />
              <Tooltip
                cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                contentStyle={{
                  backgroundColor: '#18181b',
                  border: '1px solid #27272a',
                  borderRadius: '10px',
                  color: '#fafafa',
                  fontSize: '0.85rem',
                }}
                formatter={(value, name) => [
                  formatPKR(value),
                  name === 'sales' ? 'Total Sales' : 'Gross Profit',
                ]}
              />
              <Legend
                formatter={(value) => (value === 'sales' ? 'Total Sales' : 'Gross Profit')}
                wrapperStyle={{ fontSize: '0.8rem', paddingTop: '12px' }}
              />
              <Bar dataKey="sales" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
              <Bar dataKey="profit" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={32} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* ── Alerts & Recent Sales ── */}
      <div className="dashboard-grid" style={{ marginTop: '24px' }}>
        <div className="floating-card" style={{ padding: '24px' }}>
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-lg">Inventory & Overdue Alerts</h3>
            <span className="text-xs text-secondary">
              {lowStockBatches.length + overdueSales.length} active
            </span>
          </div>

          <div className="flex flex-col gap-3">
            {lowStockBatches.map(b => {
              const remGrams = getBatchRemainingGrams(b);
              const status = computeStockStatus(remGrams);
              return (
                <div
                  key={b.id}
                  onClick={() => navigate(`/inventory/${b.id}`)}
                  className="alert-item cursor-pointer"
                  style={{
                    backgroundColor: status === 'Sold Out' ? 'rgba(239,68,68,0.06)' : 'rgba(245,158,11,0.06)',
                    borderColor: status === 'Sold Out' ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.2)',
                  }}
                >
                  <Package size={18} className={status === 'Sold Out' ? 'text-danger' : 'text-warning'} />
                  <div className="flex-1">
                    <div className="font-semibold text-sm text-primary">
                      Batch {b.id} ({b.supplier}) — {status}
                    </div>
                    <div className="text-xs text-secondary">
                      {gramsToMans(remGrams).toFixed(2)} Mans ({gramsToKg(remGrams).toFixed(1)} KG) remaining
                    </div>
                  </div>
                </div>
              );
            })}

            {overdueSales.slice(0, 5).map(s => (
              <div
                key={s.id}
                className="alert-item"
                style={{
                  backgroundColor: 'rgba(239,68,68,0.06)',
                  borderColor: 'rgba(239,68,68,0.2)',
                }}
              >
                <AlertCircle size={18} className="text-danger" />
                <div className="flex-1">
                  <div className="font-semibold text-sm text-primary">
                    Overdue: {s.shopkeeperName} ({formatPKR(s.total)})
                  </div>
                  <div className="text-xs text-secondary">Due date: {s.dueDate}</div>
                </div>
              </div>
            ))}

            {lowStockBatches.length === 0 && overdueSales.length === 0 && (
              <p className="text-sm text-secondary py-6 text-center">
                No low-stock batches or overdue payments.
              </p>
            )}
          </div>
        </div>

        <div className="floating-card" style={{ padding: '24px' }}>
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold text-lg">Recent Sales ({stats.periodLabel})</h3>
            <button
              onClick={() => navigate('/sales')}
              className="text-xs text-accent hover:underline"
            >
              View All
            </button>
          </div>
          {loading ? (
            <p className="text-sm text-secondary py-6 text-center">Loading sales...</p>
          ) : filteredSales.length === 0 ? (
            <p className="text-sm text-secondary py-6 text-center">
              No sales recorded in this period.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredSales
                .filter(s => {
                  if (!globalSearchQuery) return true;
                  const q = globalSearchQuery.toLowerCase();
                  return (
                    (s.shopkeeperName && s.shopkeeperName.toLowerCase().includes(q)) ||
                    (s.batchId && s.batchId.toLowerCase().includes(q))
                  );
                })
                .slice(0, 5)
                .map(s => (
                  <div
                    key={s.id}
                    className="flex justify-between items-center py-2 border-b border-[#27272a] last:border-b-0"
                  >
                    <div>
                      <div className="font-semibold text-sm text-primary">{s.shopkeeperName}</div>
                      <div className="text-xs text-secondary">
                        {s.date} · {gramsToMans(getSaleWeightGrams(s)).toFixed(2)} Mans · {s.batchId}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-bold text-sm text-primary">{formatPKR(s.total)}</div>
                      <span className={`text-xs ${s.paymentStatus === 'Paid' ? 'text-success' : 'text-warning'}`}>
                        {s.paymentStatus}
                      </span>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
