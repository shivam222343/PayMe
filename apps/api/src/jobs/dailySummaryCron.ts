import crypto from 'node:crypto';
import { formatInrDisplay } from '@payme/shared';
import { SOCKET_EVENTS } from '@payme/types';
import { prisma } from '../config/prisma';
import { getSocketServer } from '../sockets';
import { formatIstDateKey, getIstDayBoundsUtc, IST_OFFSET_MS } from '../utils/dateRange';
import { logger } from '../utils/logger';

function summarizeBucket(
  rows: Array<{ paymentMethod: string; amountPaise: number; refundedAmountPaise: number }>,
) {
  let upiPaise = 0;
  let cashPaise = 0;
  let refundedPaise = 0;
  for (const r of rows) {
    if (r.paymentMethod === 'UPI') upiPaise += r.amountPaise;
    else if (r.paymentMethod === 'CASH') cashPaise += r.amountPaise;
    refundedPaise += r.refundedAmountPaise;
  }
  return {
    upiPaise,
    cashPaise,
    refundedPaise,
    netPaise: upiPaise + cashPaise - refundedPaise,
    count: rows.length,
  };
}

export async function generateDailyComparisonNotificationForMerchant(
  merchantId: string,
  referenceDate = new Date(),
) {
  const { startUtc: todayStart, endUtc: todayEnd } = getIstDayBoundsUtc(referenceDate);
  const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
  const dateKey = formatIstDateKey(referenceDate);
  const dedupeKey = `${merchantId}:${dateKey}`;

  const alreadySent = await prisma.auditLog.findFirst({
    where: {
      merchantId,
      action: 'DAILY_SUMMARY_NOTIFICATION_SENT',
      entityId: dedupeKey,
    },
  });

  if (alreadySent) {
    return { created: false, reason: 'ALREADY_SENT_TODAY' as const };
  }

  const [todayTxns, yesterdayTxns] = await Promise.all([
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
        createdAt: { gte: todayStart, lt: todayEnd },
      },
      select: { paymentMethod: true, amountPaise: true, refundedAmountPaise: true },
    }),
    prisma.transaction.findMany({
      where: {
        merchantId,
        status: { in: ['SUCCESS', 'REFUNDED'] },
        createdAt: { gte: yesterdayStart, lt: todayStart },
      },
      select: { paymentMethod: true, amountPaise: true, refundedAmountPaise: true },
    }),
  ]);

  const today = summarizeBucket(todayTxns);
  const yesterday = summarizeBucket(yesterdayTxns);
  const diffPaise = today.netPaise - yesterday.netPaise;

  let comparisonText = `Same as yesterday (${formatInrDisplay(yesterday.netPaise)}).`;
  if (diffPaise > 0) {
    const pct =
      yesterday.netPaise > 0
        ? ` (+${Math.round((diffPaise * 1000) / yesterday.netPaise) / 10}%)`
        : '';
    comparisonText = `Up ${formatInrDisplay(diffPaise)}${pct} vs yesterday (${formatInrDisplay(yesterday.netPaise)}).`;
  } else if (diffPaise < 0) {
    const absDiff = Math.abs(diffPaise);
    const pct =
      yesterday.netPaise > 0
        ? ` (-${Math.round((absDiff * 1000) / yesterday.netPaise) / 10}%)`
        : '';
    comparisonText = `Down ${formatInrDisplay(absDiff)}${pct} vs yesterday (${formatInrDisplay(yesterday.netPaise)}).`;
  }

  const title = `Daily Summary (${dateKey}): ${formatInrDisplay(today.netPaise)}`;
  const message = `Today: ${formatInrDisplay(today.netPaise)} (UPI ${formatInrDisplay(today.upiPaise)}, Cash ${formatInrDisplay(today.cashPaise)}) across ${today.count} verified txns. ${comparisonText}`;

  const notification = await prisma.$transaction(async (tx) => {
    const createdNotif = await tx.merchantNotification.create({
      data: {
        merchantId,
        title,
        message,
        notificationType: 'SYSTEM',
      },
    });

    await tx.auditLog.create({
      data: {
        merchantId,
        action: 'DAILY_SUMMARY_NOTIFICATION_SENT',
        entityType: 'MerchantNotification',
        entityId: dedupeKey,
        metadata: {
          notificationId: createdNotif.id,
          todayNetPaise: today.netPaise,
          yesterdayNetPaise: yesterday.netPaise,
        },
      },
    });

    return createdNotif;
  });

  getSocketServer()
    ?.to(`merchant:${merchantId}`)
    .emit(SOCKET_EVENTS.NOTIFICATION_NEW, notification);

  return { created: true, notification };
}

export async function runDailyComparisonBatch(referenceDate = new Date()): Promise<number> {
  const activeMerchants = await prisma.merchant.findMany({
    where: { merchantStatus: 'ACTIVE' },
    select: { id: true },
  });

  let sentCount = 0;
  for (const m of activeMerchants) {
    const res = await generateDailyComparisonNotificationForMerchant(m.id, referenceDate);
    if (res.created) sentCount += 1;
  }
  return sentCount;
}

/**
 * Schedules daily summary & past-day comparison notifications at a randomized evening
 * IST time window (between 20:00 and 21:30 IST) each day.
 */
export function startDailySummaryCron(): () => void {
  let scheduledDateKey = '';
  let scheduledTriggerUtcMs = 0;

  const computeRandomTriggerForIstDate = (now: Date) => {
    const dateKey = formatIstDateKey(now);
    if (scheduledDateKey === dateKey) return;

    scheduledDateKey = dateKey;
    const istNow = new Date(now.getTime() + IST_OFFSET_MS);
    const startOfIstDayUtc =
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()) -
      IST_OFFSET_MS;
    // Random minute between 20:00 and 21:30 IST (inclusive)
    const randomOffsetMinutes = 20 * 60 + crypto.randomInt(0, 91);
    scheduledTriggerUtcMs = startOfIstDayUtc + randomOffsetMinutes * 60 * 1000;
    logger.info(
      { dateKey, scheduledAtUtc: new Date(scheduledTriggerUtcMs).toISOString() },
      'Scheduled daily merchant summary & comparison cron slot',
    );
  };

  computeRandomTriggerForIstDate(new Date());

  const timer = setInterval(() => {
    const now = new Date();
    computeRandomTriggerForIstDate(now);
    if (now.getTime() >= scheduledTriggerUtcMs) {
      void runDailyComparisonBatch(now).catch((err) => {
        logger.error({ err: (err as Error).message }, 'Daily summary cron execution failed');
      });
    }
  }, 5 * 60 * 1000);

  return () => clearInterval(timer);
}
