import crypto from 'node:crypto';
import { formatInrDisplay } from '@payme/shared';
import { SOCKET_EVENTS } from '@payme/types';
import { prisma } from '../config/prisma';
import { getPaymentProvider } from '../integrations/payment';
import { getSocketServer } from '../sockets';
import { AppError } from '../utils/AppError';
import { deleteEphemeralValue } from '../utils/cache';

export async function processPaymentWebhook(input: {
  providerParam: string;
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer;
}) {
  const provider = getPaymentProvider(input.providerParam);
  const verification = provider.verifyWebhook(input.headers, input.rawBody);
  const payloadHash = crypto.createHash('sha256').update(input.rawBody).digest('hex');

  if (!verification.verified) {
    // Attempt best-effort audit record if JSON parses safely
    let eventId = `rejected_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    let eventType = 'unknown';
    try {
      const parsed = JSON.parse(input.rawBody.toString('utf8')) as {
        eventId?: string;
        eventType?: string;
      };
      if (parsed.eventId) eventId = `${parsed.eventId}_rejected_${Date.now()}`;
      if (parsed.eventType) eventType = parsed.eventType;
    } catch {
      // Ignore parse error on malformed payload
    }

    await prisma.paymentWebhook
      .create({
        data: {
          provider: input.providerParam,
          eventReference: eventId,
          eventType,
          signatureVerified: false,
          processingStatus: 'REJECTED_SIGNATURE',
          payloadHash,
          errorMessage: verification.reason ?? 'Signature verification failed',
        },
      })
      .catch(() => undefined);

    throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', verification.reason ?? 'Invalid signature');
  }

  const eventReference = verification.eventReference!;
  const orderReference = verification.orderReference!;
  const eventType = verification.eventType ?? 'payment.update';
  const amountPaise = verification.amountPaise!;
  const targetStatus = verification.status ?? 'PENDING';

  // Idempotency check on (provider, eventReference)
  const existingWebhook = await prisma.paymentWebhook.findUnique({
    where: {
      provider_eventReference: {
        provider: input.providerParam,
        eventReference,
      },
    },
  });

  if (existingWebhook && existingWebhook.processingStatus === 'PROCESSED') {
    return {
      status: 'IGNORED_DUPLICATE' as const,
      eventReference,
      orderReference,
    };
  }

  const webhookRow =
    existingWebhook ??
    (await prisma.paymentWebhook.create({
      data: {
        provider: input.providerParam,
        eventReference,
        eventType,
        signatureVerified: true,
        processingStatus: 'RECEIVED',
        payloadHash,
      },
    }));

  const order = await prisma.paymentOrder.findUnique({
    where: { orderReference },
  });

  if (!order) {
    await prisma.paymentWebhook.update({
      where: { id: webhookRow.id },
      data: {
        processingStatus: 'FAILED',
        errorMessage: `Order ${orderReference} not found`,
        processedAt: new Date(),
      },
    });
    throw new AppError(404, 'PAYMENT_ORDER_NOT_FOUND', 'Payment order not found');
  }

  if (order.amountPaise !== amountPaise) {
    await prisma.paymentWebhook.update({
      where: { id: webhookRow.id },
      data: {
        processingStatus: 'FAILED',
        errorMessage: `Amount mismatch: expected ${order.amountPaise}, received ${amountPaise}`,
        processedAt: new Date(),
      },
    });
    throw new AppError(422, 'AMOUNT_MISMATCH', 'Webhook amount does not match payment order amount');
  }

  if (targetStatus !== 'SUCCESS' && targetStatus !== 'FAILED') {
    await prisma.paymentWebhook.update({
      where: { id: webhookRow.id },
      data: {
        processingStatus: 'PROCESSED',
        processedAt: new Date(),
      },
    });
    return {
      status: 'PROCESSED_NOOP' as const,
      eventReference,
      orderReference,
    };
  }

  const providerTxnRef =
    verification.providerTransactionReference ?? `${input.providerParam}:${eventReference}`;

  const result = await prisma.$transaction(async (tx) => {
    // Enforce strict state transition: only open orders can move to SUCCESS / FAILED
    if (
      order.status === 'SUCCESS' ||
      order.status === 'REFUNDED' ||
      order.status === 'CANCELLED'
    ) {
      await tx.paymentWebhook.update({
        where: { id: webhookRow.id },
        data: {
          processingStatus: 'IGNORED_DUPLICATE',
          errorMessage: `Order already in terminal state ${order.status}`,
          processedAt: new Date(),
        },
      });
      return {
        alreadyTerminal: true,
        orderStatus: order.status,
        transactionId: null as string | null,
      };
    }

    const updatedOrder = await tx.paymentOrder.update({
      where: { id: order.id },
      data: { status: targetStatus },
    });

    const paidAt = targetStatus === 'SUCCESS' ? new Date() : null;

    const existingTxn = await tx.transaction.findUnique({
      where: { providerTransactionReference: providerTxnRef },
    });

    const transaction =
      existingTxn ??
      (await tx.transaction.create({
        data: {
          paymentOrderId: order.id,
          merchantId: order.merchantId,
          provider: input.providerParam,
          providerTransactionReference: providerTxnRef,
          amountPaise: order.amountPaise,
          paymentMethod: 'UPI',
          status: targetStatus,
          paidAt,
        },
      }));

    const notification = await tx.merchantNotification.create({
      data: {
        merchantId: order.merchantId,
        title:
          targetStatus === 'SUCCESS'
            ? `Payment Received: ${formatInrDisplay(order.amountPaise)}`
            : `Payment Failed: ${formatInrDisplay(order.amountPaise)}`,
        message:
          targetStatus === 'SUCCESS'
            ? `Verified UPI payment for ${order.orderReference} (Ref: ${providerTxnRef}).`
            : `Payment attempt failed for ${order.orderReference}.`,
        notificationType: targetStatus === 'SUCCESS' ? 'PAYMENT_SUCCESS' : 'PAYMENT_FAILED',
      },
    });

    await tx.auditLog.create({
      data: {
        merchantId: order.merchantId,
        action: targetStatus === 'SUCCESS' ? 'PAYMENT_VERIFIED_SUCCESS' : 'PAYMENT_VERIFIED_FAILED',
        entityType: 'Transaction',
        entityId: transaction.id,
        metadata: {
          orderId: order.id,
          orderReference: order.orderReference,
          provider: input.providerParam,
          providerTransactionReference: providerTxnRef,
          amountPaise: order.amountPaise,
        },
      },
    });

    await tx.paymentWebhook.update({
      where: { id: webhookRow.id },
      data: {
        processingStatus: 'PROCESSED',
        processedAt: new Date(),
      },
    });

    return {
      alreadyTerminal: false,
      orderStatus: updatedOrder.status,
      transactionId: transaction.id,
      notification,
    };
  });

  if (result.alreadyTerminal) {
    return {
      status: 'IGNORED_DUPLICATE' as const,
      eventReference,
      orderReference,
    };
  }

  await deleteEphemeralValue(`payment:session:${order.id}`);

  const io = getSocketServer();
  const room = `merchant:${order.merchantId}`;
  if (targetStatus === 'SUCCESS') {
    io?.to(room).emit(SOCKET_EVENTS.PAYMENT_SUCCESS, {
      orderId: order.id,
      orderReference: order.orderReference,
      transactionId: result.transactionId,
      amountPaise: order.amountPaise,
      providerTransactionReference: providerTxnRef,
    });
  } else {
    io?.to(room).emit(SOCKET_EVENTS.PAYMENT_FAILED, {
      orderId: order.id,
      orderReference: order.orderReference,
      transactionId: result.transactionId,
      amountPaise: order.amountPaise,
    });
  }
  io?.to(room).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, {
    merchantId: order.merchantId,
  });
  if (result.notification) {
    io?.to(room).emit(SOCKET_EVENTS.NOTIFICATION_NEW, result.notification);
  }

  return {
    status: 'PROCESSED' as const,
    eventReference,
    orderReference,
    orderStatus: result.orderStatus,
    transactionId: result.transactionId,
  };
}
