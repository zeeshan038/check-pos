// src/utils/posCalculations.js
// Centralized weight, currency, profit, ledger, and Pakistan timezone date utilities.

export const MAN_IN_KG = 40;
export const KG_IN_GRAMS = 1000;
export const MAN_IN_GRAMS = MAN_IN_KG * KG_IN_GRAMS; // 40,000 grams
export const LOW_STOCK_THRESHOLD_GRAMS = 20 * MAN_IN_GRAMS; // 20 Mans

// ── Weight Conversions (stored internally as integer grams) ─────────────────

export function mansToGrams(mans) {
  const n = Number(mans);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * MAN_IN_GRAMS);
}

export function kgToGrams(kg) {
  const n = Number(kg);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * KG_IN_GRAMS);
}

export function gramsToMans(grams) {
  const n = Number(grams);
  if (!Number.isFinite(n)) return 0;
  return Number((n / MAN_IN_GRAMS).toFixed(4));
}

export function gramsToKg(grams) {
  const n = Number(grams);
  if (!Number.isFinite(n)) return 0;
  return Number((n / KG_IN_GRAMS).toFixed(2));
}

export function getBatchWeightGrams(batch) {
  if (!batch) return 0;
  if (typeof batch.weightGrams === 'number' && Number.isFinite(batch.weightGrams)) {
    return Math.round(batch.weightGrams);
  }
  return mansToGrams(batch.weight || 0);
}

export function getBatchRemainingGrams(batch) {
  if (!batch) return 0;
  if (typeof batch.remainingGrams === 'number' && Number.isFinite(batch.remainingGrams)) {
    return Math.round(batch.remainingGrams);
  }
  return mansToGrams(batch.remaining || 0);
}

export function getSaleWeightGrams(sale) {
  if (!sale) return 0;
  if (typeof sale.weightGrams === 'number' && Number.isFinite(sale.weightGrams)) {
    return Math.round(sale.weightGrams);
  }
  return mansToGrams(sale.weight || 0);
}

export function formatMans(grams) {
  return `${Number(gramsToMans(grams).toFixed(2))} Mans`;
}

export function formatWeightDual(grams) {
  const mans = Number(gramsToMans(grams).toFixed(2));
  const kg = Number(gramsToKg(grams).toFixed(1));
  return `${mans} Mans (${kg} KG)`;
}

// ── Currency Precision (integer paisa: 1 PKR = 100 paisa) ───────────────────

export function rupeesToPaisa(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function paisaToRupees(paisa) {
  const n = Number(paisa);
  if (!Number.isFinite(n)) return 0;
  return Number((n / 100).toFixed(2));
}

export function calculateSaleTotalPaisa(weightGrams, ratePerManRupees) {
  const ratePaisa = rupeesToPaisa(ratePerManRupees);
  if (weightGrams <= 0 || ratePaisa <= 0) return 0;
  return Math.round((weightGrams / MAN_IN_GRAMS) * ratePaisa);
}

export function calculateCostPaisa(weightGrams, costPerManRupees) {
  const costPaisa = rupeesToPaisa(costPerManRupees);
  if (weightGrams <= 0 || costPaisa <= 0) return 0;
  return Math.round((weightGrams / MAN_IN_GRAMS) * costPaisa);
}

export function calculateProfitPaisa(totalPaisa, costPaisa) {
  return totalPaisa - costPaisa;
}

export function formatPKR(rupees) {
  const n = Number(rupees);
  if (!Number.isFinite(n)) return '₨ 0';
  return `₨ ${Math.round(n).toLocaleString('en-PK')}`;
}

// ── Stock Status ────────────────────────────────────────────────────────────

export function computeStockStatus(remainingGrams) {
  if (remainingGrams <= 0) return 'Sold Out';
  if (remainingGrams <= LOW_STOCK_THRESHOLD_GRAMS) return 'Low';
  return 'In Stock';
}

// ── Shopkeeper Khata / Ledger ───────────────────────────────────────────────

export function computeShopkeeperLedger(shopkeeper) {
  const totalSales = Number(shopkeeper?.totalSales || 0);
  const rawPaid = Number(shopkeeper?.totalPaid || 0);
  const rawAdvances = Number(shopkeeper?.totalAdvances || 0);

  // Legacy compatibility: older code stored advances as negative totalPaid
  const totalAdvances = rawAdvances === 0 && rawPaid < 0 ? Math.abs(rawPaid) : rawAdvances;
  const totalPaid = rawAdvances === 0 && rawPaid < 0 ? 0 : rawPaid;

  const netBalance = Number((totalSales + totalAdvances - totalPaid).toFixed(2));
  const pendingBalance = netBalance > 0 ? netBalance : 0;
  const customerCredit = netBalance < 0 ? Number(Math.abs(netBalance).toFixed(2)) : 0;

  return {
    totalSales,
    totalPaid,
    totalAdvances,
    netBalance,
    pendingBalance,
    customerCredit,
  };
}

// ── Pakistan Timezone (Asia/Karachi) Business Date Utilities ────────────────

const PK_TIMEZONE = 'Asia/Karachi';

export function getPakistanDateKey(dateInput = new Date()) {
  const d = dateInput?.toDate ? dateInput.toDate() : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: PK_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function formatDisplayDate(dateInput = new Date()) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    const [y, m, d] = dateInput.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: PK_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(utcDate);
  }
  const d = dateInput?.toDate ? dateInput.toDate() : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: PK_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

const MONTH_MAP = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

export function parseSaleBusinessDateKey(sale) {
  if (sale?.businessDate && /^\d{4}-\d{2}-\d{2}$/.test(sale.businessDate)) {
    return sale.businessDate;
  }
  if (sale?.createdAt?.toDate) {
    return getPakistanDateKey(sale.createdAt);
  }
  if (typeof sale?.date === 'string') {
    const parts = sale.date.trim().split(/\s+/);
    if (parts.length === 3) {
      const day = parts[0].padStart(2, '0');
      const month = MONTH_MAP[parts[1].toLowerCase().slice(0, 3)];
      const year = parts[2];
      if (month && /^\d{4}$/.test(year)) {
        return `${year}-${month}-${day}`;
      }
    }
  }
  return '';
}
