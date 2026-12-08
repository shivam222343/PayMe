import { paiseToInrDecimalString } from '@payme/shared';
import { PaymentMethod, PaymentOrderStatus, SOCKET_EVENTS } from '@payme/types';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { getPaymentProvider } from '../integrations/payment';
import { getSocketServer } from '../sockets';
import { getIstDayBoundsUtc, resolveDateRangeBounds } from '../utils/dateRange';
import { AppError } from '../utils/AppError';

export async function listMerchantTransactions(
  merchantId: string,
  filters: {
    page: number;
    limit: number;
    range: 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';
    from?: string;
    to?: string;
    search?: string;
    method?: PaymentMethod;
    status?: PaymentOrderStatus;
  },
) {
  const dateBounds = resolveDateRangeBounds(filters.range, filters.from, filters.to);
  const search = filters.search?.trim();

  const where: Prisma.TransactionWhereInput = {
    merchantId,
    ...(filters.method ? { paymentMethod: filters.method } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(dateBounds ? { createdAt: dateBounds } : {}),
    ...(search
      ? {
          OR: [
            { id: { contains: search, mode: 'insensitive' } },
            { providerTransactionReference: { contains: search, mode: 'insensitive' } },
            { paymentOrder: { orderReference: { contains: search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const skip = (filters.page - 1) * filters.limit;
  const [items, total] = await Promise.all([
    prisma.transaction.findMany({
      where,
      include: {
        paymentOrder: {
          select: {
            id: true,
            orderReference: true,
            description: true,
            spokenTranscript: true,
            source: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: filters.limit,
    }),
    prisma.transaction.count({ where }),
  ]);

  return {
    items: items.map((t) => ({
      ...t,
      amountInr: paiseToInrDecimalString(t.amountPaise),
      refundedAmountInr: paiseToInrDecimalString(t.refundedAmountPaise),
    })),
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
}

export async function getMerchantTransactionById(merchantId: string, transactionId: string) {
  const txn = await prisma.transaction.findFirst({
    where: { id: transactionId, merchantId },
    include: {
      paymentOrder: true,
    },
  });

  if (!txn) {
    throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
  }

  return {
    ...txn,
    amountInr: paiseToInrDecimalString(txn.amountPaise),
    refundedAmountInr: paiseToInrDecimalString(txn.refundedAmountPaise),
  };
}

export async function recordCashCollection(
  merchantId: string,
  userId: string,
  input: { amountPaise: number; description?: string },
) {
  const reference = `CASH_${Date.now().toString(36).toUpperCase()}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

  const txn = await prisma.$transaction(async (tx) => {
    const created = await tx.transaction.create({
      data: {
        merchantId,
        provider: 'cash_counter',
        providerTransactionReference: reference,
        amountPaise: input.amountPaise,
        paymentMethod: 'CASH',
        status: 'SUCCESS',
        paidAt: new Date(),
      },
    });

    await tx.auditLog.create({
      data: {
        userId,
        merchantId,
        action: 'CASH_COLLECTION_RECORDED',
        entityType: 'Transaction',
        entityId: created.id,
        metadata: {
          amountPaise: created.amountPaise,
          description: input.description ?? null,
          reference,
        },
      },
    });

    return created;
  });

  getSocketServer()?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, {
    merchantId,
  });

  return {
    ...txn,
    amountInr: paiseToInrDecimalString(txn.amountPaise),
  };
}

export async function refundMerchantTransaction(
  merchantId: string,
  userId: string,
  transactionId: string,
  input: { amountPaise?: number; reason: string },
) {
  const existing = await prisma.transaction.findFirst({
    where: { id: transactionId, merchantId },
  });

  if (!existing) {
    throw new AppError(404, 'TRANSACTION_NOT_FOUND', 'Transaction not found');
  }

  if (existing.status !== 'SUCCESS') {
    throw new AppError(
      409,
      'INVALID_REFUND_STATE',
      `Only SUCCESS transactions can be refunded (current status: ${existing.status})`,
    );
  }

  const remainingPaise = existing.amountPaise - existing.refundedAmountPaise;
  const refundAmount = input.amountPaise ?? remainingPaise;

  if (refundAmount <= 0 || refundAmount > remainingPaise) {
    throw new AppError(
      400,
      'INVALID_REFUND_AMOUNT',
      `Refund amount must be between ₹1 and ${paiseToInrDecimalString(remainingPaise)}`,
    );
  }

  let refundReference = `RFND_${Date.now().toString(36).toUpperCase()}`;
  if (existing.paymentMethod === 'UPI' && existing.providerTransactionReference) {
    const provider = getPaymentProvider(existing.provider ?? undefined);
    if (provider.isConfigured) {
      const providerRefund = await provider.processRefund({
        providerTransactionReference: existing.providerTransactionReference,
        amountPaise: refundAmount,
        reason: input.reason,
      });
      if (!providerRefund.accepted) {
        throw new AppError(502, 'PROVIDER_REFUND_FAILED', providerRefund.message);
      }
      if (providerRefund.refundReference) {
        refundReference = providerRefund.refundReference;
      }
    }
  }

  const nextRefundedTotal = existing.refundedAmountPaise + refundAmount;
  const nextStatus: PaymentOrderStatus =
    nextRefundedTotal >= existing.amountPaise ? 'REFUNDED' : 'SUCCESS';

  const updated = await prisma.$transaction(async (tx) => {
    const txn = await tx.transaction.update({
      where: { id: existing.id },
      data: {
        refundedAmountPaise: nextRefundedTotal,
        refundReference,
        refundedAt: new Date(),
        status: nextStatus,
      },
    });

    if (existing.paymentOrderId && nextStatus === 'REFUNDED') {
      await tx.paymentOrder.update({
        where: { id: existing.paymentOrderId },
        data: { status: 'REFUNDED' },
      });
    }

    await tx.auditLog.create({
      data: {
        userId,
        merchantId,
        action: 'TRANSACTION_REFUNDED',
        entityType: 'Transaction',
        entityId: txn.id,
        metadata: {
          refundAmountPaise: refundAmount,
          totalRefundedPaise: nextRefundedTotal,
          refundReference,
          reason: input.reason,
        },
      },
    });

    return txn;
  });

  getSocketServer()?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, {
    merchantId,
  });

  return {
    ...updated,
    amountInr: paiseToInrDecimalString(updated.amountPaise),
    refundedAmountInr: paiseToInrDecimalString(updated.refundedAmountPaise),
  };
}

export async function getMerchantPaymentSummary(merchantId: string) {
  const { startUtc: todayStart, endUtc: todayEnd } = getIstDayBoundsUtc();

  const [todaySuccessAndRefunded, allSuccessAndRefunded, todayPendingOrders] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
        createdAt: { gte: todayStart, lt: todayEnd },
      },
      select: {
        paymentMethod: true,
        amountPaise: true,
        refundedAmountPaise: true,
        status: true,
      },
    }),
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
      },
      select: {
        paymentMethod: true,
        amountPaise: true,
        refundedAmountPaise: true,
        status: true,
      },
    }),
    prisma.paymentOrder.count({
      where: {
        merchantId,
        status: { in: ['CREATED', 'PENDING', 'PROCESSING'] },
        expiresAt: { gt: new Date() },
      },
    }),
  ]);

  const summarize = (
    rows: Array<{
      paymentMethod: string;
      amountPaise: number;
      refundedAmountPaise: number;
      status: string;
    }>,
  ) => {
    let upiGrossPaise = 0;
    let cashGrossPaise = 0;
    let refundedPaise = 0;
    let successCount = 0;

    for (const row of rows) {
      if (row.paymentMethod === 'UPI') {
        upiGrossPaise += row.amountPaise;
      } else if (row.paymentMethod === 'CASH') {
        cashGrossPaise += row.amountPaise;
      }
      refundedPaise += row.refundedAmountPaise;
      if (row.status === 'SUCCESS') successCount += 1;
    }

    const netCollectedPaise = upiGrossPaise + cashGrossPaise - refundedPaise;
    return {
      upiGrossPaise,
      cashGrossPaise,
      refundedPaise,
      netCollectedPaise,
      successCount,
    };
  };

  return {
    today: summarize(todaySuccessAndRefunded),
    overall: summarize(allSuccessAndRefunded),
    activeOpenOrders: todayPendingOrders,
  };
}
