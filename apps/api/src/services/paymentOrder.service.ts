import { Prisma } from '@prisma/client';
import QRCode from 'qrcode';
import { generateOrderReference, formatInrDisplay, paiseToInrDecimalString } from '@payme/shared';
import { SOCKET_EVENTS, SupportedLanguage } from '@payme/types';
import { prisma } from '../config/prisma';
import { getPaymentProvider } from '../integrations/payment';
import { getSocketServer } from '../sockets';
import { AppError } from '../utils/AppError';
import { recordAuditLog } from '../utils/audit';
import { deleteEphemeralValue, setEphemeralValue } from '../utils/cache';

const ORDER_TTL_SECONDS = 300; // 5 minutes

export interface CreatePaymentOrderInput {
  amountPaise: number;
  description?: string;
  source: 'VOICE' | 'MANUAL';
  spokenTranscript?: string;
  spokenLanguage?: SupportedLanguage;
  idempotencyKey?: string;
}

async function formatOrderResponse(order: {
  id: string;
  merchantId: string;
  orderReference: string;
  amountPaise: number;
  currency: string;
  description: string | null;
  upiUri: string;
  verificationMode: string;
  source: string;
  spokenTranscript: string | null;
  spokenLanguage: string | null;
  status: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}) {
  const qrDataUrl = await QRCode.toDataURL(order.upiUri, {
    width: 320,
    margin: 2,
    color: {
      dark: '#123C2E',
      light: '#FFFFFF',
    },
  });

  return {
    ...order,
    amountInr: paiseToInrDecimalString(order.amountPaise),
    qrDataUrl,
  };
}

export async function createMerchantPaymentOrder(
  merchantId: string,
  userId: string,
  input: CreatePaymentOrderInput,
) {
  if (input.idempotencyKey) {
    const existing = await prisma.paymentOrder.findUnique({
      where: {
        merchantId_idempotencyKey: {
          merchantId,
          idempotencyKey: input.idempotencyKey,
        },
      },
    });

    if (existing) {
      return {
        order: await formatOrderResponse(existing),
        idempotentReplay: true,
      };
    }
  }

  const merchant = await prisma.merchant.findUnique({
    where: { id: merchantId },
    include: {
      paymentAccounts: {
        where: { isActive: true },
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
  });

  if (!merchant) {
    throw new AppError(404, 'MERCHANT_NOT_FOUND', 'Merchant profile not found');
  }

  const activeAccount = merchant.paymentAccounts[0];
  if (!activeAccount) {
    throw new AppError(
      400,
      'PAYMENT_ACCOUNT_REQUIRED',
      'Configure your Merchant UPI ID in Settings before creating payment orders.',
    );
  }

  const orderReference = generateOrderReference('PAYME');
  const provider = getPaymentProvider();
  const providerResult = await provider.createPaymentOrder({
    orderReference,
    merchantId,
    merchantName: merchant.businessName,
    upiId: activeAccount.upiId,
    amountPaise: input.amountPaise,
    description: input.description,
  });

  const expiresAt = new Date(Date.now() + ORDER_TTL_SECONDS * 1000);

  let created;
  try {
    created = await prisma.paymentOrder.create({
      data: {
        merchantId,
        orderReference,
        amountPaise: input.amountPaise,
        currency: 'INR',
        description: input.description?.trim() || null,
        upiUri: providerResult.upiUri,
        verificationMode: providerResult.verificationMode,
        source: input.source,
        spokenTranscript: input.spokenTranscript?.trim() || null,
        spokenLanguage: input.spokenLanguage ?? null,
        idempotencyKey: input.idempotencyKey ?? null,
        status: providerResult.status,
        expiresAt,
      },
    });
  } catch (err) {
    if (
      input.idempotencyKey &&
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === 'P2002'
    ) {
      const concurrentExisting = await prisma.paymentOrder.findUnique({
        where: {
          merchantId_idempotencyKey: {
            merchantId,
            idempotencyKey: input.idempotencyKey,
          },
        },
      });
      if (concurrentExisting) {
        return {
          order: await formatOrderResponse(concurrentExisting),
          idempotentReplay: true,
        };
      }
    }
    throw err;
  }

  await setEphemeralValue(
    `payment:session:${created.id}`,
    JSON.stringify({
      orderId: created.id,
      merchantId,
      orderReference: created.orderReference,
      amountPaise: created.amountPaise,
      status: created.status,
    }),
    ORDER_TTL_SECONDS,
  );

  await recordAuditLog({
    userId,
    merchantId,
    action: 'PAYMENT_ORDER_CREATED',
    entityType: 'PaymentOrder',
    entityId: created.id,
    metadata: {
      orderReference: created.orderReference,
      amountPaise: created.amountPaise,
      source: created.source,
      verificationMode: created.verificationMode,
    },
  });

  const formatted = await formatOrderResponse(created);

  const io = getSocketServer();
  io?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.PAYMENT_CREATED, {
    orderId: formatted.id,
    orderReference: formatted.orderReference,
    amountPaise: formatted.amountPaise,
    status: formatted.status,
  });

  return {
    order: formatted,
    idempotentReplay: false,
  };
}

export async function getMerchantPaymentOrderById(merchantId: string, orderId: string) {
  let order = await prisma.paymentOrder.findFirst({
    where: { id: orderId, merchantId },
  });

  if (!order) {
    throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', 'Payment order not found');
  }

  if (
    (order.status === 'CREATED' || order.status === 'PENDING') &&
    order.expiresAt <= new Date()
  ) {
    order = await prisma.paymentOrder.update({
      where: { id: order.id },
      data: { status: 'EXPIRED' },
    });
    await deleteEphemeralValue(`payment:session:${order.id}`);

    getSocketServer()
      ?.to(`merchant:${merchantId}`)
      .emit(SOCKET_EVENTS.PAYMENT_EXPIRED, {
        orderId: order.id,
        orderReference: order.orderReference,
      });
  }

  return formatOrderResponse(order);
}

export async function listMerchantPaymentOrders(
  merchantId: string,
  options: { page: number; limit: number },
) {
  // Expire any stale open orders for this merchant before listing
  await prisma.paymentOrder.updateMany({
    where: {
      merchantId,
      status: { in: ['CREATED', 'PENDING'] },
      expiresAt: { lte: new Date() },
    },
    data: { status: 'EXPIRED' },
  });

  const skip = (options.page - 1) * options.limit;
  const [items, total] = await Promise.all([
    prisma.paymentOrder.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
      skip,
      take: options.limit,
    }),
    prisma.paymentOrder.count({ where: { merchantId } }),
  ]);

  return {
    items: items.map((o) => ({
      ...o,
      amountInr: paiseToInrDecimalString(o.amountPaise),
    })),
    meta: {
      page: options.page,
      limit: options.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / options.limit)),
    },
  };
}

export async function cancelMerchantPaymentOrder(
  merchantId: string,
  userId: string,
  orderId: string,
) {
  const existing = await prisma.paymentOrder.findFirst({
    where: { id: orderId, merchantId },
  });

  if (!existing) {
    throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', 'Payment order not found');
  }

  if (existing.status !== 'CREATED' && existing.status !== 'PENDING') {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot cancel order in ${existing.status} state`,
    );
  }

  const cancelled = await prisma.paymentOrder.update({
    where: { id: existing.id },
    data: { status: 'CANCELLED' },
  });

  await deleteEphemeralValue(`payment:session:${cancelled.id}`);

  await recordAuditLog({
    userId,
    merchantId,
    action: 'PAYMENT_ORDER_CANCELLED',
    entityType: 'PaymentOrder',
    entityId: cancelled.id,
  });

  return cancelled;
}

export async function confirmManualMerchantPaymentOrder(
  merchantId: string,
  userId: string,
  orderId: string,
) {
  const existing = await prisma.paymentOrder.findFirst({
    where: { id: orderId, merchantId },
  });

  if (!existing) {
    throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', 'Payment order not found');
  }

  if (existing.status === 'SUCCESS') {
    return {
      order: await formatOrderResponse(existing),
      alreadyConfirmed: true,
      transactionId: null as string | null,
    };
  }

  if (
    existing.status === 'CANCELLED' ||
    existing.status === 'FAILED' ||
    existing.status === 'REFUNDED'
  ) {
    throw new AppError(
      409,
      'INVALID_STATE_TRANSITION',
      `Cannot confirm order in ${existing.status} state`,
    );
  }

  const manualTxnRef = `MANUAL_${existing.orderReference}`;

  const result = await prisma.$transaction(async (tx) => {
    const updatedOrder = await tx.paymentOrder.update({
      where: { id: existing.id },
      data: { status: 'SUCCESS' },
    });

    const existingTxn = await tx.transaction.findUnique({
      where: { providerTransactionReference: manualTxnRef },
    });

    const transaction =
      existingTxn ??
      (await tx.transaction.create({
        data: {
          paymentOrderId: existing.id,
          merchantId: existing.merchantId,
          provider: 'merchant_manual_confirmed',
          providerTransactionReference: manualTxnRef,
          amountPaise: existing.amountPaise,
          paymentMethod: 'UPI',
          status: 'SUCCESS',
          paidAt: new Date(),
        },
      }));

    const notification = await tx.merchantNotification.create({
      data: {
        merchantId: existing.merchantId,
        title: `Payment Received: ${formatInrDisplay(existing.amountPaise)}`,
        message: `Confirmed by merchant after viewing customer payment for ${existing.orderReference}.`,
        notificationType: 'PAYMENT_SUCCESS',
      },
    });

    await tx.auditLog.create({
      data: {
        userId,
        merchantId: existing.merchantId,
        action: 'PAYMENT_MANUALLY_CONFIRMED',
        entityType: 'Transaction',
        entityId: transaction.id,
        metadata: {
          orderId: existing.id,
          orderReference: existing.orderReference,
          provider: 'merchant_manual_confirmed',
          providerTransactionReference: manualTxnRef,
          amountPaise: existing.amountPaise,
        },
      },
    });

    return { updatedOrder, transaction, notification };
  });

  await deleteEphemeralValue(`payment:session:${existing.id}`);

  const io = getSocketServer();
  const room = `merchant:${existing.merchantId}`;
  io?.to(room).emit(SOCKET_EVENTS.PAYMENT_SUCCESS, {
    orderId: existing.id,
    orderReference: existing.orderReference,
    transactionId: result.transaction.id,
    amountPaise: existing.amountPaise,
    providerTransactionReference: manualTxnRef,
  });
  io?.to(room).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, {
    merchantId: existing.merchantId,
  });
  io?.to(room).emit(SOCKET_EVENTS.NOTIFICATION_NEW, result.notification);

  return {
    order: await formatOrderResponse(result.updatedOrder),
    alreadyConfirmed: false,
    transactionId: result.transaction.id,
  };
}
