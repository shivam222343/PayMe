import { paiseToInrDecimalString } from '@payme/shared';
import { prisma } from '../config/prisma';
import { getMerchantExpenseSummary } from './expense.service';
import {
  DateRangePreset,
  formatIstDateKey,
  formatIstMonthKey,
  getIstDayBoundsUtc,
  IST_OFFSET_MS,
  resolveDateRangeBounds,
} from '../utils/dateRange';
import { buildSimpleFinancialPdf } from '../utils/pdfReport';

export const PROFIT_ESTIMATE_DISCLAIMER =
  'Estimated profit equals recognized net revenue (UPI + Cash minus refunds) minus recorded expenses. It is an operational estimate and not audited accounting profit.';

export async function getDailyAnalytics(merchantId: string, days = 7) {
  const { startUtc: todayStart, endUtc: todayEnd } = getIstDayBoundsUtc();
  const windowStart = new Date(todayStart.getTime() - (days - 1) * 24 * 60 * 60 * 1000);

  const [transactions, expenses] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
        createdAt: { gte: windowStart, lt: todayEnd },
      },
      select: {
        amountPaise: true,
        refundedAmountPaise: true,
        paymentMethod: true,
        createdAt: true,
      },
    }),
    prisma.expense.findMany({
      where: {
        merchantId,
        deletedAt: null,
        expenseDate: { gte: windowStart, lt: todayEnd },
      },
      select: {
        amountPaise: true,
        expenseDate: true,
      },
    }),
  ]);

  const buckets = new Map<
    string,
    {
      date: string;
      upiPaise: number;
      cashPaise: number;
      refundedPaise: number;
      netRevenuePaise: number;
      expensesPaise: number;
      estimatedProfitPaise: number;
    }
  >();

  for (let i = 0; i < days; i += 1) {
    const dayDate = new Date(windowStart.getTime() + i * 24 * 60 * 60 * 1000);
    const key = formatIstDateKey(dayDate);
    buckets.set(key, {
      date: key,
      upiPaise: 0,
      cashPaise: 0,
      refundedPaise: 0,
      netRevenuePaise: 0,
      expensesPaise: 0,
      estimatedProfitPaise: 0,
    });
  }

  for (const txn of transactions) {
    const key = formatIstDateKey(txn.createdAt);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (txn.paymentMethod === 'UPI') bucket.upiPaise += txn.amountPaise;
    else if (txn.paymentMethod === 'CASH') bucket.cashPaise += txn.amountPaise;
    bucket.refundedPaise += txn.refundedAmountPaise;
  }

  for (const exp of expenses) {
    const key = formatIstDateKey(exp.expenseDate);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.expensesPaise += exp.amountPaise;
  }

  const series = Array.from(buckets.values()).map((b) => {
    const netRevenuePaise = b.upiPaise + b.cashPaise - b.refundedPaise;
    return {
      ...b,
      netRevenuePaise,
      estimatedProfitPaise: netRevenuePaise - b.expensesPaise,
    };
  });

  return {
    days,
    series,
    disclaimer: PROFIT_ESTIMATE_DISCLAIMER,
  };
}

export async function getMonthlyAnalytics(merchantId: string, months = 6) {
  const istNow = new Date(Date.now() + IST_OFFSET_MS);
  const currentYear = istNow.getUTCFullYear();
  const currentMonth = istNow.getUTCMonth();

  const startMonthUtc = new Date(
    Date.UTC(currentYear, currentMonth - (months - 1), 1) - IST_OFFSET_MS,
  );
  const { endUtc: todayEnd } = getIstDayBoundsUtc();

  const [transactions, expenses] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
        createdAt: { gte: startMonthUtc, lt: todayEnd },
      },
      select: {
        amountPaise: true,
        refundedAmountPaise: true,
        paymentMethod: true,
        createdAt: true,
      },
    }),
    prisma.expense.findMany({
      where: {
        merchantId,
        deletedAt: null,
        expenseDate: { gte: startMonthUtc, lt: todayEnd },
      },
      select: {
        amountPaise: true,
        expenseDate: true,
      },
    }),
  ]);

  const buckets = new Map<
    string,
    {
      month: string;
      upiPaise: number;
      cashPaise: number;
      refundedPaise: number;
      netRevenuePaise: number;
      expensesPaise: number;
      estimatedProfitPaise: number;
    }
  >();

  for (let i = months - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(currentYear, currentMonth - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    buckets.set(key, {
      month: key,
      upiPaise: 0,
      cashPaise: 0,
      refundedPaise: 0,
      netRevenuePaise: 0,
      expensesPaise: 0,
      estimatedProfitPaise: 0,
    });
  }

  for (const txn of transactions) {
    const key = formatIstMonthKey(txn.createdAt);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    if (txn.paymentMethod === 'UPI') bucket.upiPaise += txn.amountPaise;
    else if (txn.paymentMethod === 'CASH') bucket.cashPaise += txn.amountPaise;
    bucket.refundedPaise += txn.refundedAmountPaise;
  }

  for (const exp of expenses) {
    const key = formatIstMonthKey(exp.expenseDate);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.expensesPaise += exp.amountPaise;
  }

  const series = Array.from(buckets.values()).map((b) => {
    const netRevenuePaise = b.upiPaise + b.cashPaise - b.refundedPaise;
    return {
      ...b,
      netRevenuePaise,
      estimatedProfitPaise: netRevenuePaise - b.expensesPaise,
    };
  });

  return {
    months,
    series,
    disclaimer: PROFIT_ESTIMATE_DISCLAIMER,
  };
}

export async function getRevenueAnalytics(
  merchantId: string,
  range: DateRangePreset = 'month',
  from?: string,
  to?: string,
) {
  const dateBounds = resolveDateRangeBounds(range, from, to);

  const txns = await prisma.transaction.findMany({
    where: {
      merchantId,
      status: { in: ['SUCCESS', 'REFUNDED'] },
      ...(dateBounds ? { createdAt: dateBounds } : {}),
    },
    select: {
      amountPaise: true,
      refundedAmountPaise: true,
      paymentMethod: true,
      status: true,
    },
  });

  let upiGrossPaise = 0;
  let cashGrossPaise = 0;
  let refundedPaise = 0;
  let upiCount = 0;
  let cashCount = 0;
  let successCount = 0;

  for (const t of txns) {
    if (t.paymentMethod === 'UPI') {
      upiGrossPaise += t.amountPaise;
      upiCount += 1;
    } else if (t.paymentMethod === 'CASH') {
      cashGrossPaise += t.amountPaise;
      cashCount += 1;
    }
    refundedPaise += t.refundedAmountPaise;
    if (t.status === 'SUCCESS') successCount += 1;
  }

  const grossRevenuePaise = upiGrossPaise + cashGrossPaise;
  const netRevenuePaise = grossRevenuePaise - refundedPaise;
  const averageTransactionPaise =
    txns.length > 0 ? Math.round(grossRevenuePaise / txns.length) : 0;

  return {
    range,
    upiGrossPaise,
    cashGrossPaise,
    grossRevenuePaise,
    refundedPaise,
    netRevenuePaise,
    upiCount,
    cashCount,
    successCount,
    totalCount: txns.length,
    averageTransactionPaise,
  };
}

export async function getProfitLossReport(
  merchantId: string,
  range: DateRangePreset = 'month',
  from?: string,
  to?: string,
) {
  const [revenue, expenses] = await Promise.all([
    getRevenueAnalytics(merchantId, range, from, to),
    getMerchantExpenseSummary(merchantId, range, from, to),
  ]);

  const estimatedProfitPaise = revenue.netRevenuePaise - expenses.totalExpensesPaise;

  return {
    range,
    revenue,
    expenses,
    estimatedProfitPaise,
    estimatedProfitInr: paiseToInrDecimalString(estimatedProfitPaise),
    isProfitable: estimatedProfitPaise >= 0,
    disclaimer: PROFIT_ESTIMATE_DISCLAIMER,
  };
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export async function exportMerchantFinancialReport(
  merchantId: string,
  format: 'csv' | 'pdf',
  range: DateRangePreset = 'month',
  from?: string,
  to?: string,
) {
  const dateBounds = resolveDateRangeBounds(range, from, to);

  const [merchant, pnl, txns, expenses] = await Promise.all([
    prisma.merchant.findUnique({ where: { id: merchantId } }),
    getProfitLossReport(merchantId, range, from, to),
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
        ...(dateBounds ? { createdAt: dateBounds } : {}),
      },
      include: { paymentOrder: { select: { orderReference: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    }),
    prisma.expense.findMany({
      where: {
        merchantId,
        deletedAt: null,
        ...(dateBounds ? { expenseDate: dateBounds } : {}),
      },
      include: { category: true },
      orderBy: { expenseDate: 'desc' },
      take: 200,
    }),
  ]);

  const businessName = merchant?.businessName ?? 'PayMe Merchant';

  if (format === 'csv') {
    const rows: string[][] = [
      ['PayMe Financial Statement', businessName, `Range: ${range}`],
      ['Gross Revenue (INR)', paiseToInrDecimalString(pnl.revenue.grossRevenuePaise)],
      ['UPI Gross (INR)', paiseToInrDecimalString(pnl.revenue.upiGrossPaise)],
      ['Cash Gross (INR)', paiseToInrDecimalString(pnl.revenue.cashGrossPaise)],
      ['Refunded (INR)', paiseToInrDecimalString(pnl.revenue.refundedPaise)],
      ['Net Revenue (INR)', paiseToInrDecimalString(pnl.revenue.netRevenuePaise)],
      ['Total Expenses (INR)', pnl.expenses.totalExpensesInr],
      ['Estimated Profit (INR)', pnl.estimatedProfitInr],
      ['Disclaimer', PROFIT_ESTIMATE_DISCLAIMER],
      [],
      ['Section', 'Date (UTC)', 'Reference / Category', 'Method', 'Status', 'Amount (INR)', 'Refunded (INR)', 'Notes'],
    ];

    for (const t of txns) {
      rows.push([
        'COLLECTION',
        t.createdAt.toISOString(),
        t.paymentOrder?.orderReference ?? t.providerTransactionReference ?? t.id,
        t.paymentMethod,
        t.status,
        paiseToInrDecimalString(t.amountPaise),
        paiseToInrDecimalString(t.refundedAmountPaise),
        '',
      ]);
    }

    for (const e of expenses) {
      rows.push([
        'EXPENSE',
        e.expenseDate.toISOString(),
        e.category.name,
        'EXPENSE',
        'RECORDED',
        paiseToInrDecimalString(e.amountPaise),
        '0.00',
        e.description ?? '',
      ]);
    }

    const csvString = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    return {
      contentType: 'text/csv; charset=utf-8',
      filename: `payme-report-${range}.csv`,
      buffer: Buffer.from(csvString, 'utf8'),
    };
  }

  const pdfLines: string[] = [
    `PayMe Financial Statement - ${businessName}`,
    `Period: ${range.toUpperCase()}   Generated: ${new Date().toISOString()}`,
    '------------------------------------------------------------------------',
    `Gross Collections : Rs. ${paiseToInrDecimalString(pnl.revenue.grossRevenuePaise)} (UPI: Rs. ${paiseToInrDecimalString(pnl.revenue.upiGrossPaise)} | Cash: Rs. ${paiseToInrDecimalString(pnl.revenue.cashGrossPaise)})`,
    `Refunds           : Rs. ${paiseToInrDecimalString(pnl.revenue.refundedPaise)}`,
    `Net Revenue       : Rs. ${paiseToInrDecimalString(pnl.revenue.netRevenuePaise)}`,
    `Total Expenses    : Rs. ${pnl.expenses.totalExpensesInr}`,
    `Estimated Profit  : Rs. ${pnl.estimatedProfitInr}`,
    '',
    'Note: Estimated profit is net revenue minus recorded expenses (not audited profit).',
    '',
    'Expense Breakdown by Category:',
  ];

  if (pnl.expenses.categories.length === 0) {
    pdfLines.push('  No expenses recorded in this period.');
  } else {
    for (const cat of pnl.expenses.categories) {
      pdfLines.push(`  - ${cat.categoryName}: Rs. ${cat.totalInr} (${cat.sharePercent}%)`);
    }
  }

  pdfLines.push('', `Recent Verified Collections (${txns.length}):`);
  for (const t of txns.slice(0, 25)) {
    const ref = t.paymentOrder?.orderReference ?? t.providerTransactionReference ?? t.id;
    pdfLines.push(
      `  ${formatIstDateKey(t.createdAt)} | ${t.paymentMethod} | ${t.status} | Rs. ${paiseToInrDecimalString(t.amountPaise)} | ${ref}`,
    );
  }

  pdfLines.push('', `Recent Expenses (${expenses.length}):`);
  for (const e of expenses.slice(0, 25)) {
    pdfLines.push(
      `  ${formatIstDateKey(e.expenseDate)} | ${e.category.name} | Rs. ${paiseToInrDecimalString(e.amountPaise)} | ${e.description ?? ''}`,
    );
  }

  const pdfBuffer = buildSimpleFinancialPdf(pdfLines);
  return {
    contentType: 'application/pdf',
    filename: `payme-report-${range}.pdf`,
    buffer: pdfBuffer,
  };
}
