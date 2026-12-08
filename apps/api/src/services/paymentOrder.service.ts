import { Prisma } from '@prisma/client';
import QRCode from 'qrcode';
import {
  formatInrDisplay,
  generateOrderReference,
  paiseToInrDecimalString,
  parseIncomingPaymentMessage,
} from '@payme/shared';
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

async function completeOrderWithMerchantVerification(params: {
  existing: NonNullable<Awaited<ReturnType<typeof prisma.paymentOrder.findFirst>>>;
  userId: string;
  provider: string;
  txnReference: string;
  notificationMessage: string;
  auditAction: string;
  auditMetadata: Prisma.InputJsonValue;
}) {
  const { existing, userId, provider, txnReference, notificationMessage, auditAction, auditMetadata } =
    params;

  const result = await prisma.$transaction(async (tx) => {
    const latestOrder = await tx.paymentOrder.findUnique({ where: { id: existing.id } });
    if (latestOrder?.status === 'SUCCESS') {
      return { updatedOrder: latestOrder, transaction: null, notification: null, alreadyConfirmed: true };
    }

    const updatedOrder = await tx.paymentOrder.update({
      where: { id: existing.id },
      data: { status: 'SUCCESS' },
    });

    const existingTxn = await tx.transaction.findUnique({
      where: { providerTransactionReference: txnReference },
    });

    const transaction =
      existingTxn ??
      (await tx.transaction.create({
        data: {
          paymentOrderId: existing.id,
          merchantId: existing.merchantId,
          provider,
          providerTransactionReference: txnReference,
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
        message: notificationMessage,
        notificationType: 'PAYMENT_SUCCESS',
      },
    });

    await tx.auditLog.create({
      data: {
        userId,
        merchantId: existing.merchantId,
        action: auditAction,
        entityType: 'Transaction',
        entityId: transaction.id,
        metadata: auditMetadata,
      },
    });

    return { updatedOrder, transaction, notification, alreadyConfirmed: false };
  });

  if (result.alreadyConfirmed || !result.transaction || !result.notification) {
    return {
      order: await formatOrderResponse(result.updatedOrder),
      alreadyConfirmed: true,
      transactionId: null as string | null,
    };
  }

  await deleteEphemeralValue(`payment:session:${existing.id}`);

  const io = getSocketServer();
  const room = `merchant:${existing.merchantId}`;
  io?.to(room).emit(SOCKET_EVENTS.PAYMENT_SUCCESS, {
    orderId: existing.id,
    orderReference: existing.orderReference,
    transactionId: result.transaction.id,
    amountPaise: existing.amountPaise,
    providerTransactionReference: txnReference,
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

  return completeOrderWithMerchantVerification({
    existing,
    userId,
    provider: 'merchant_manual_confirmed',
    txnReference: manualTxnRef,
    notificationMessage: `Confirmed by merchant after viewing customer payment for ${existing.orderReference}.`,
    auditAction: 'PAYMENT_MANUALLY_CONFIRMED',
    auditMetadata: {
      orderId: existing.id,
      orderReference: existing.orderReference,
      provider: 'merchant_manual_confirmed',
      providerTransactionReference: manualTxnRef,
      amountPaise: existing.amountPaise,
    },
  });
}

export async function verifyIncomingPaymentMessage(
  merchantId: string,
  userId: string,
  input: {
    rawMessage: string;
    sender?: string;
    packageName?: string;
    channel: 'SMS' | 'NOTIFICATION' | 'WEBHOOK_FORWARDER';
    orderId?: string;
    receivedAt?: string;
    deviceMessageId?: string;
  },
) {
  const parsed = parseIncomingPaymentMessage({
    rawMessage: input.rawMessage,
    sender: input.sender,
    packageName: input.packageName,
  });

  if (!parsed.isCredit || !parsed.amountPaise) {
    return {
      matched: false,
      alreadyVerified: false,
      reason: parsed.rejectionReason ?? 'NOT_A_CREDIT_PAYMENT',
      parsed,
      order: null,
      transactionId: null as string | null,
    };
  }

  const utrTxnRef = parsed.utrReference ? `UTR_${parsed.utrReference}` : null;
  if (utrTxnRef) {
    const existingUtrTxn = await prisma.transaction.findUnique({
      where: { providerTransactionReference: utrTxnRef },
    });
    if (existingUtrTxn) {
      if (input.orderId && existingUtrTxn.paymentOrderId === input.orderId && existingUtrTxn.merchantId === merchantId) {
        const alreadyOrder = await prisma.paymentOrder.findUnique({ where: { id: input.orderId } });
        return {
          matched: true,
          alreadyVerified: true,
          reason: 'UTR_ALREADY_PROCESSED',
          parsed,
          order: alreadyOrder ? await formatOrderResponse(alreadyOrder) : null,
          transactionId: existingUtrTxn.id,
        };
      }
      return {
        matched: false,
        alreadyVerified: false,
        reason: 'UTR_ALREADY_USED',
        parsed,
        order: null,
        transactionId: null as string | null,
      };
    }
  }

  const parsedReceivedMs = input.receivedAt ? Date.parse(input.receivedAt) : Date.now();
  const receivedMs = Number.isFinite(parsedReceivedMs) ? parsedReceivedMs : Date.now();

  let candidate = input.orderId
    ? await prisma.paymentOrder.findFirst({
        where: { id: input.orderId, merchantId },
      })
    : await prisma.paymentOrder.findFirst({
        where: {
          merchantId,
          amountPaise: parsed.amountPaise,
          status: { in: ['CREATED', 'PENDING'] },
          expiresAt: { gt: new Date(Date.now() - 120_000) },
        },
        orderBy: { createdAt: 'desc' },
      });

  if (!candidate) {
    return {
      matched: false,
      alreadyVerified: false,
      reason: 'NO_MATCHING_OPEN_ORDER',
      parsed,
      order: null,
      transactionId: null as string | null,
    };
  }

  if (candidate.status === 'SUCCESS') {
    return {
      matched: true,
      alreadyVerified: true,
      reason: 'ORDER_ALREADY_PAID',
      parsed,
      order: await formatOrderResponse(candidate),
      transactionId: null as string | null,
    };
  }

  const isRecentlyExpired =
    candidate.status === 'EXPIRED' &&
    Date.now() - candidate.expiresAt.getTime() <= 120_000;

  if (
    candidate.status !== 'CREATED' &&
    candidate.status !== 'PENDING' &&
    !isRecentlyExpired
  ) {
    return {
      matched: false,
      alreadyVerified: false,
      reason: `ORDER_IN_${candidate.status}_STATE`,
      parsed,
      order: null,
      transactionId: null as string | null,
    };
  }

  if (candidate.amountPaise !== parsed.amountPaise) {
    return {
      matched: false,
      alreadyVerified: false,
      reason: 'AMOUNT_MISMATCH',
      parsed,
      order: null,
      transactionId: null as string | null,
    };
  }

  // Prevent old inbox SMS / historical alerts from confirming newly created QR orders
  if (receivedMs < candidate.createdAt.getTime() - 30_000) {
    return {
      matched: false,
      alreadyVerified: false,
      reason: 'MESSAGE_OLDER_THAN_ORDER',
      parsed,
      order: null,
      transactionId: null as string | null,
    };
  }

  const provider =
    input.channel === 'SMS'
      ? 'android_sms_listener'
      : input.channel === 'NOTIFICATION'
        ? 'android_notification_listener'
        : 'webhook_forwarder';
  const txnReference = utrTxnRef ?? `AUTO_${candidate.orderReference}`;
  const utrSuffix = parsed.utrReference ? ` (Ref: ${parsed.utrReference})` : '';

  const completion = await completeOrderWithMerchantVerification({
    existing: candidate,
    userId,
    provider,
    txnReference,
    notificationMessage: `Auto-verified via ${parsed.sourceApp} ${input.channel.toLowerCase()}${utrSuffix} for ${candidate.orderReference}.`,
    auditAction: 'PAYMENT_AUTO_VERIFIED_FROM_MESSAGE',
    auditMetadata: {
      orderId: candidate.id,
      orderReference: candidate.orderReference,
      provider,
      providerTransactionReference: txnReference,
      sourceApp: parsed.sourceApp,
      channel: input.channel,
      sender: input.sender ?? null,
      utrReference: parsed.utrReference,
      payerVpa: parsed.payerVpa,
      deviceMessageId: input.deviceMessageId ?? null,
      amountPaise: candidate.amountPaise,
    },
  });

  return {
    matched: true,
    alreadyVerified: completion.alreadyConfirmed,
    reason: 'VERIFIED',
    parsed,
    order: completion.order,
    transactionId: completion.transactionId,
  };
}
