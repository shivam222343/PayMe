import { Router } from 'express';
import { prisma } from '../config/prisma';
import { generateDailyComparisonNotificationForMerchant } from '../jobs/dailySummaryCron';
import { authenticate, requireMerchant } from '../middleware/auth';
import { AppError } from '../utils/AppError';

export const notificationRouter = Router();

notificationRouter.use(authenticate, requireMerchant);

notificationRouter.get('/', async (req, res, next) => {
  try {
    const merchantId = req.auth!.merchantId!;
    const notifications = await prisma.merchantNotification.findMany({
      where: { merchantId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ success: true, data: notifications });
  } catch (err) {
    next(err);
  }
});

notificationRouter.patch('/read-all', async (req, res, next) => {
  try {
    const merchantId = req.auth!.merchantId!;
    const result = await prisma.merchantNotification.updateMany({
      where: { merchantId, isRead: false },
      data: { isRead: true },
    });
    res.json({ success: true, data: { updatedCount: result.count } });
  } catch (err) {
    next(err);
  }
});

notificationRouter.patch('/:id/read', async (req, res, next) => {
  try {
    const merchantId = req.auth!.merchantId!;
    const notificationId = String(req.params.id);
    const existing = await prisma.merchantNotification.findFirst({
      where: { id: notificationId, merchantId },
    });

    if (!existing) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }

    const updated = await prisma.merchantNotification.update({
      where: { id: notificationId },
      data: { isRead: true },
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

notificationRouter.post('/daily-summary', async (req, res, next) => {
  try {
    const merchantId = req.auth!.merchantId!;
    const result = await generateDailyComparisonNotificationForMerchant(merchantId);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});
