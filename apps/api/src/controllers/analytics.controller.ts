import { NextFunction, Request, Response } from 'express';
import {
  exportMerchantFinancialReport,
  getDailyAnalytics,
  getMonthlyAnalytics,
  getProfitLossReport,
  getRevenueAnalytics,
} from '../services/analytics.service';
import { getMerchantExpenseSummary } from '../services/expense.service';
import { DateRangePreset } from '../utils/dateRange';

export async function dailyAnalyticsController(req: Request, res: Response, next: NextFunction) {
  try {
    const days = Number(req.query.days ?? 7);
    const data = await getDailyAnalytics(req.auth!.merchantId!, days);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function monthlyAnalyticsController(req: Request, res: Response, next: NextFunction) {
  try {
    const months = Number(req.query.months ?? 6);
    const data = await getMonthlyAnalytics(req.auth!.merchantId!, months);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function revenueAnalyticsController(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.query as unknown as {
      range?: DateRangePreset;
      from?: string;
      to?: string;
    };
    const data = await getRevenueAnalytics(
      req.auth!.merchantId!,
      q.range ?? 'month',
      q.from,
      q.to,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function expenseAnalyticsController(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.query as unknown as {
      range?: DateRangePreset;
      from?: string;
      to?: string;
    };
    const data = await getMerchantExpenseSummary(
      req.auth!.merchantId!,
      q.range ?? 'month',
      q.from,
      q.to,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function profitLossController(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.query as unknown as {
      range?: DateRangePreset;
      from?: string;
      to?: string;
    };
    const data = await getProfitLossReport(
      req.auth!.merchantId!,
      q.range ?? 'month',
      q.from,
      q.to,
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function exportReportController(req: Request, res: Response, next: NextFunction) {
  try {
    const format = req.query.format === 'pdf' ? 'pdf' : 'csv';
    const range = (req.query.range as DateRangePreset | undefined) ?? 'month';
    const from = typeof req.query.from === 'string' ? req.query.from : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;

    const exported = await exportMerchantFinancialReport(
      req.auth!.merchantId!,
      format,
      range,
      from,
      to,
    );

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.buffer);
  } catch (err) {
    next(err);
  }
}
