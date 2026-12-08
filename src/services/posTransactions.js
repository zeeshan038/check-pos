// src/services/posTransactions.js
// Atomic Firestore transactions for sales, edits, cancellations, payments, and advances.
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  getBatchRemainingGrams,
  getSaleWeightGrams,
  gramsToMans,
  calculateSaleTotalPaisa,
  calculateCostPaisa,
  calculateProfitPaisa,
  paisaToRupees,
  computeStockStatus,
  getPakistanDateKey,
  formatDisplayDate,
} from '../utils/posCalculations';

export async function executeSaleTransaction({
  shopkeeperId,
  shopkeeperName,
  batchDocId,
  weightGrams,
  ratePerMan,
  paymentStatus,
  paymentMethod,
  dueDate = null,
  notes = '',
}) {
  if (!batchDocId) throw new Error('Stock batch is required.');
  if (!Number.isFinite(weightGrams) || weightGrams <= 0) {
    throw new Error('Sale weight must be greater than zero.');
  }
  if (!Number.isFinite(Number(ratePerMan)) || Number(ratePerMan) <= 0) {
    throw new Error('Selling rate must be greater than zero.');
  }

  const businessDate = getPakistanDateKey();
  const formattedDate = formatDisplayDate(businessDate);
  const batchRef = doc(db, 'inventoryBatches', batchDocId);
  const saleRef = doc(collection(db, 'sales'));

  const isNewShopkeeper = !shopkeeperId;
  const shopRef = isNewShopkeeper
    ? doc(collection(db, 'shopkeepers'))
    : doc(db, 'shopkeepers', shopkeeperId);

  return runTransaction(db, async (transaction) => {
    const batchSnap = await transaction.get(batchRef);
    if (!batchSnap.exists()) {
      throw new Error('Selected inventory batch no longer exists.');
    }
    const batchData = batchSnap.data();
    const currentRemainingGrams = getBatchRemainingGrams(batchData);

    if (weightGrams > currentRemainingGrams) {
      throw new Error(
        `Insufficient stock. Available: ${gramsToMans(currentRemainingGrams).toFixed(2)} Mans.`
      );
    }

    let shopData = {
      name: shopkeeperName.trim(),
      phone: '',
      totalSales: 0,
      totalPaid: 0,
      totalAdvances: 0,
    };

    if (!isNewShopkeeper) {
      const shopSnap = await transaction.get(shopRef);
      if (!shopSnap.exists()) {
        throw new Error('Selected shopkeeper no longer exists.');
      }
      shopData = shopSnap.data();
    }

    const costPerMan = Number(batchData.price || 0);
    const totalPaisa = calculateSaleTotalPaisa(weightGrams, ratePerMan);
    const costPaisa = calculateCostPaisa(weightGrams, costPerMan);
    const profitPaisa = calculateProfitPaisa(totalPaisa, costPaisa);

    const totalRupees = paisaToRupees(totalPaisa);
    const costRupees = paisaToRupees(costPaisa);
    const profitRupees = paisaToRupees(profitPaisa);
    const weightMans = gramsToMans(weightGrams);

    const newRemainingGrams = currentRemainingGrams - weightGrams;
    const newRemainingMans = gramsToMans(newRemainingGrams);
    const newStatus = computeStockStatus(newRemainingGrams);

    const oldTotalSales = Number(shopData.totalSales || 0);
    const oldTotalPaid = Number(shopData.totalPaid || 0);
    const oldTotalAdvances = Number(shopData.totalAdvances || 0);
    const oldPending = Number((oldTotalSales + oldTotalAdvances - oldTotalPaid).toFixed(2));

    const updatedSales = Number((oldTotalSales + totalRupees).toFixed(2));
    const receivedAmount = paymentStatus === 'Paid' ? totalRupees : 0;
    const updatedPaid = Number((oldTotalPaid + receivedAmount).toFixed(2));
    const newBalance = Number((updatedSales + oldTotalAdvances - updatedPaid).toFixed(2));

    // 1. Write Sale
    transaction.set(saleRef, {
      shopkeeperId: shopRef.id,
      shopkeeperName: shopData.name,
      batchId: batchData.id,
      batchDocId: batchRef.id,
      weightGrams,
      weight: weightMans.toString(),
      rate: Number(ratePerMan),
      costPrice: costPerMan,
      totalPaisa,
      total: totalRupees,
      costPaisa,
      costTotal: costRupees,
      profitPaisa,
      profit: profitRupees,
      paymentStatus,
      paymentMethod: paymentStatus === 'Paid' ? paymentMethod : null,
      dueDate: paymentStatus === 'Pending' && dueDate ? dueDate : null,
      notes: notes || '',
      businessDate,
      date: formattedDate,
      createdAt: serverTimestamp(),
    });

    // 2. Update Inventory Batch
    transaction.update(batchRef, {
      remainingGrams: newRemainingGrams,
      remaining: newRemainingMans.toString(),
      status: newStatus,
    });

    // 3. Create or Update Shopkeeper
    if (isNewShopkeeper) {
      transaction.set(shopRef, {
        name: shopData.name,
        phone: '',
        totalSales: updatedSales,
        totalPaid: updatedPaid,
        totalAdvances: 0,
        balance: newBalance,
        createdAt: serverTimestamp(),
      });
    } else {
      transaction.update(shopRef, {
        totalSales: updatedSales,
        totalPaid: updatedPaid,
        balance: newBalance,
      });
    }

    return {
      saleId: saleRef.id,
      shopkeeperId: shopRef.id,
      shopkeeperName: shopData.name,
      shopkeeperPhone: shopData.phone || '',
      weight: weightMans,
      weightGrams,
      rate: Number(ratePerMan),
      total: totalRupees,
      paymentStatus,
      paymentMethod: paymentStatus === 'Paid' ? paymentMethod : null,
      date: formattedDate,
      oldPending,
      totalPending: newBalance,
      receivedAmount,
    };
  });
}

export async function executeCancelSaleTransaction(sale, batchDocId) {
  if (!sale?.id) throw new Error('Invalid sale record.');
  const saleRef = doc(db, 'sales', sale.id);
  const auditRef = doc(collection(db, 'auditLogs'));
  const targetBatchDocId = sale.batchDocId || batchDocId;

  return runTransaction(db, async (transaction) => {
    const saleSnap = await transaction.get(saleRef);
    if (!saleSnap.exists()) {
      throw new Error('Sale already deleted.');
    }

    const saleWeightGrams = getSaleWeightGrams(sale);
    const saleTotal = Number(sale.total || 0);

    if (targetBatchDocId) {
      const batchRef = doc(db, 'inventoryBatches', targetBatchDocId);
      const batchSnap = await transaction.get(batchRef);
      if (batchSnap.exists()) {
        const currentRemainingGrams = getBatchRemainingGrams(batchSnap.data());
        const newRemainingGrams = currentRemainingGrams + saleWeightGrams;
        transaction.update(batchRef, {
          remainingGrams: newRemainingGrams,
          remaining: gramsToMans(newRemainingGrams).toString(),
          status: computeStockStatus(newRemainingGrams),
        });
      }
    }

    if (sale.shopkeeperId) {
      const shopRef = doc(db, 'shopkeepers', sale.shopkeeperId);
      const shopSnap = await transaction.get(shopRef);
      if (shopSnap.exists()) {
        const s = shopSnap.data();
        const updatedSales = Number((Number(s.totalSales || 0) - saleTotal).toFixed(2));
        const updatedPaid =
          sale.paymentStatus === 'Paid'
            ? Number((Number(s.totalPaid || 0) - saleTotal).toFixed(2))
            : Number(s.totalPaid || 0);
        const updatedBalance = Number(
          (updatedSales + Number(s.totalAdvances || 0) - updatedPaid).toFixed(2)
        );
        transaction.update(shopRef, {
          totalSales: updatedSales,
          totalPaid: updatedPaid,
          balance: updatedBalance,
        });
      }
    }

    transaction.set(auditRef, {
      action: 'SALE_CANCELLED',
      saleId: sale.id,
      batchId: sale.batchId || '',
      shopkeeperName: sale.shopkeeperName || '',
      previousTotal: saleTotal,
      previousWeightGrams: saleWeightGrams,
      businessDate: getPakistanDateKey(),
      createdAt: serverTimestamp(),
    });

    transaction.delete(saleRef);
  });
}

export async function executeEditSaleTransaction(
  originalSale,
  batchDocId,
  { weightGrams, ratePerMan, paymentStatus, paymentMethod, notes = '' }
) {
  if (!originalSale?.id) throw new Error('Invalid sale record.');
  if (!Number.isFinite(weightGrams) || weightGrams <= 0) {
    throw new Error('Weight must be greater than zero.');
  }
  if (!Number.isFinite(Number(ratePerMan)) || Number(ratePerMan) <= 0) {
    throw new Error('Rate must be greater than zero.');
  }

  const saleRef = doc(db, 'sales', originalSale.id);
  const auditRef = doc(collection(db, 'auditLogs'));
  const targetBatchDocId = originalSale.batchDocId || batchDocId;

  return runTransaction(db, async (transaction) => {
    const saleSnap = await transaction.get(saleRef);
    if (!saleSnap.exists()) throw new Error('Sale no longer exists.');

    const oldWeightGrams = getSaleWeightGrams(originalSale);
    const weightDiffGrams = weightGrams - oldWeightGrams;
    const oldTotal = Number(originalSale.total || 0);
    const oldPaidAmount = originalSale.paymentStatus === 'Paid' ? oldTotal : 0;

    let costPerMan = Number(originalSale.costPrice || 0);

    if (targetBatchDocId) {
      const batchRef = doc(db, 'inventoryBatches', targetBatchDocId);
      const batchSnap = await transaction.get(batchRef);
      if (batchSnap.exists()) {
        const batchData = batchSnap.data();
        if (!costPerMan) costPerMan = Number(batchData.price || 0);
        const currentRemainingGrams = getBatchRemainingGrams(batchData);
        const newRemainingGrams = currentRemainingGrams - weightDiffGrams;
        if (newRemainingGrams < 0) {
          throw new Error(
            `Insufficient stock for increase. Available: ${gramsToMans(currentRemainingGrams).toFixed(2)} Mans.`
          );
        }
        transaction.update(batchRef, {
          remainingGrams: newRemainingGrams,
          remaining: gramsToMans(newRemainingGrams).toString(),
          status: computeStockStatus(newRemainingGrams),
        });
      }
    }

    const totalPaisa = calculateSaleTotalPaisa(weightGrams, ratePerMan);
    const costPaisa = calculateCostPaisa(weightGrams, costPerMan);
    const profitPaisa = calculateProfitPaisa(totalPaisa, costPaisa);
    const newTotal = paisaToRupees(totalPaisa);
    const newPaidAmount = paymentStatus === 'Paid' ? newTotal : 0;

    if (originalSale.shopkeeperId) {
      const shopRef = doc(db, 'shopkeepers', originalSale.shopkeeperId);
      const shopSnap = await transaction.get(shopRef);
      if (shopSnap.exists()) {
        const s = shopSnap.data();
        const updatedSales = Number(
          (Number(s.totalSales || 0) + (newTotal - oldTotal)).toFixed(2)
        );
        const updatedPaid = Number(
          (Number(s.totalPaid || 0) + (newPaidAmount - oldPaidAmount)).toFixed(2)
        );
        const updatedBalance = Number(
          (updatedSales + Number(s.totalAdvances || 0) - updatedPaid).toFixed(2)
        );
        transaction.update(shopRef, {
          totalSales: updatedSales,
          totalPaid: updatedPaid,
          balance: updatedBalance,
        });
      }
    }

    transaction.update(saleRef, {
      weightGrams,
      weight: gramsToMans(weightGrams).toString(),
      rate: Number(ratePerMan),
      costPrice: costPerMan,
      totalPaisa,
      total: newTotal,
      costPaisa,
      costTotal: paisaToRupees(costPaisa),
      profitPaisa,
      profit: paisaToRupees(profitPaisa),
      paymentStatus,
      paymentMethod: paymentStatus === 'Paid' ? paymentMethod : null,
      notes,
      editedAt: serverTimestamp(),
    });

    transaction.set(auditRef, {
      action: 'SALE_EDITED',
      saleId: originalSale.id,
      batchId: originalSale.batchId || '',
      shopkeeperName: originalSale.shopkeeperName || '',
      previousTotal: oldTotal,
      newTotal,
      previousWeightGrams: oldWeightGrams,
      newWeightGrams: weightGrams,
      businessDate: getPakistanDateKey(),
      createdAt: serverTimestamp(),
    });
  });
}

export async function executePaymentOrAdvanceTransaction({
  shopkeeperId,
  type, // 'receive' | 'advance'
  amount,
  paymentMethod = 'Cash',
  note = '',
}) {
  const numAmount = Number(amount);
  if (!shopkeeperId) throw new Error('Shopkeeper ID is required.');
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }

  const shopRef = doc(db, 'shopkeepers', shopkeeperId);
  const paymentRef = doc(collection(db, 'payments'));
  const businessDate = getPakistanDateKey();
  const formattedDate = formatDisplayDate(businessDate);

  return runTransaction(db, async (transaction) => {
    const shopSnap = await transaction.get(shopRef);
    if (!shopSnap.exists()) {
      throw new Error('Shopkeeper not found.');
    }
    const s = shopSnap.data();
    const totalSales = Number(s.totalSales || 0);
    const totalPaid = Number(s.totalPaid || 0);
    const totalAdvances = Number(s.totalAdvances || 0);
    const oldPending = Number((totalSales + totalAdvances - totalPaid).toFixed(2));

    let newTotalPaid = totalPaid;
    let newTotalAdvances = totalAdvances;

    if (type === 'receive') {
      newTotalPaid = Number((totalPaid + numAmount).toFixed(2));
    } else if (type === 'advance') {
      newTotalAdvances = Number((totalAdvances + numAmount).toFixed(2));
    } else {
      throw new Error('Invalid transaction type.');
    }

    const newBalance = Number((totalSales + newTotalAdvances - newTotalPaid).toFixed(2));

    transaction.update(shopRef, {
      totalPaid: newTotalPaid,
      totalAdvances: newTotalAdvances,
      balance: newBalance,
    });

    transaction.set(paymentRef, {
      shopkeeperId,
      type,
      amount: type === 'receive' ? numAmount : -numAmount,
      rawAmount: numAmount,
      note: note.trim(),
      paymentMethod,
      businessDate,
      date: formattedDate,
      createdAt: serverTimestamp(),
    });

    return {
      type,
      shopkeeperName: s.name,
      shopkeeperPhone: s.phone || '',
      amount: numAmount,
      oldPending,
      totalPending: newBalance,
      date: formattedDate,
      note: note.trim(),
      paymentMethod,
    };
  });
}
