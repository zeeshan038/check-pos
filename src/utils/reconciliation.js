// src/utils/reconciliation.js
// Read-only reconciliation report for existing Firestore stock and ledger records.
// Does NOT modify any database records.

import {
  getBatchWeightGrams,
  getBatchRemainingGrams,
  getSaleWeightGrams,
  gramsToMans,
  computeShopkeeperLedger,
} from './posCalculations.js';

export function generateReconciliationReport({
  inventoryBatches = [],
  sales = [],
  shopkeepers = [],
  payments = [],
}) {
  const stockDiscrepancies = [];
  const ledgerDiscrepancies = [];

  // 1. Check inventoryBatches: stored remaining vs (weight - sum(sales))
  const soldGramsByBatch = {};
  sales.forEach(s => {
    if (!s.batchId) return;
    soldGramsByBatch[s.batchId] = (soldGramsByBatch[s.batchId] || 0) + getSaleWeightGrams(s);
  });

  inventoryBatches.forEach(b => {
    const purchasedGrams = getBatchWeightGrams(b);
    const storedRemainingGrams = getBatchRemainingGrams(b);
    const soldGrams = soldGramsByBatch[b.id] || 0;
    const expectedRemainingGrams = purchasedGrams - soldGrams;
    const diffGrams = storedRemainingGrams - expectedRemainingGrams;

    if (Math.abs(diffGrams) > 10 || expectedRemainingGrams < 0) {
      stockDiscrepancies.push({
        batchId: b.id,
        supplier: b.supplier || '',
        storedRemainingMans: gramsToMans(storedRemainingGrams),
        expectedRemainingMans: gramsToMans(expectedRemainingGrams),
        diffMans: gramsToMans(diffGrams),
        negativeStock: expectedRemainingGrams < 0,
      });
    }
  });

  // 2. Check shopkeepers: stored totalSales/totalPaid/balance vs sum(sales) & sum(payments)
  const salesTotalByShop = {};
  const paidSalesByShop = {};
  sales.forEach(s => {
    if (!s.shopkeeperId) return;
    const total = Number(s.total || 0);
    salesTotalByShop[s.shopkeeperId] = (salesTotalByShop[s.shopkeeperId] || 0) + total;
    if (s.paymentStatus === 'Paid') {
      paidSalesByShop[s.shopkeeperId] = (paidSalesByShop[s.shopkeeperId] || 0) + total;
    }
  });

  const paymentsByShop = {};
  payments.forEach(p => {
    if (!p.shopkeeperId) return;
    paymentsByShop[p.shopkeeperId] = (paymentsByShop[p.shopkeeperId] || 0) + Number(p.amount || 0);
  });

  shopkeepers.forEach(sk => {
    const ledger = computeShopkeeperLedger(sk);
    const expectedSales = Number((salesTotalByShop[sk.id] || 0).toFixed(2));
    const expectedNetPaid = Number(
      ((paidSalesByShop[sk.id] || 0) + (paymentsByShop[sk.id] || 0)).toFixed(2)
    );
    const expectedNetBalance = Number((expectedSales - expectedNetPaid).toFixed(2));
    const salesDiff = Number((ledger.totalSales - expectedSales).toFixed(2));
    const balanceDiff = Number((ledger.netBalance - expectedNetBalance).toFixed(2));

    if (Math.abs(salesDiff) > 0.01 || Math.abs(balanceDiff) > 0.01) {
      ledgerDiscrepancies.push({
        shopkeeperId: sk.id,
        name: sk.name,
        storedTotalSales: ledger.totalSales,
        expectedTotalSales: expectedSales,
        salesDiff,
        storedNetBalance: ledger.netBalance,
        expectedNetBalance,
        balanceDiff,
      });
    }
  });

  return {
    generatedAt: new Date().toISOString(),
    stockDiscrepancies,
    ledgerDiscrepancies,
    isClean: stockDiscrepancies.length === 0 && ledgerDiscrepancies.length === 0,
  };
}
