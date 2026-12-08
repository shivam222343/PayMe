import { NextFunction, Request, Response } from 'express';
import {
  createCustomExpenseCategory,
  createMerchantExpense,
  getMerchantExpenseById,
  getMerchantExpenseSummary,
  listExpenseCategories,
  listMerchantExpenses,
  softDeleteMerchantExpense,
  updateMerchantExpense,
} from '../services/expense.service';
import { DateRangePreset } from '../utils/dateRange';

export async function listExpenseCategoriesController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const categories = await listExpenseCategories(req.auth!.merchantId!);
    res.json({ success: true, data: categories });
  } catch (err) {
    next(err);
  }
}

export async function createExpenseCategoryController(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const category = await createCustomExpenseCategory(
      req.auth!.merchantId!,
      req.auth!.userId,
      req.body.name,
    );
    res.status(201).json({ success: true, data: category });
  } catch (err) {
    next(err);
  }
}

export async function createExpenseController(req: Request, res: Response, next: NextFunction) {
  try {
    const expense = await createMerchantExpense(req.auth!.merchantId!, req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: expense });
  } catch (err) {
    next(err);
  }
}

export async function listExpensesController(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.query as unknown as {
      page: number;
      limit: number;
      range: DateRangePreset;
      from?: string;
      to?: string;
      categoryId?: string;
      search?: string;
    };
    const result = await listMerchantExpenses(req.auth!.merchantId!, q);
    res.json({ success: true, data: result.items, meta: result.meta });
  } catch (err) {
    next(err);
  }
}

export async function getExpenseByIdController(req: Request, res: Response, next: NextFunction) {
  try {
    const expense = await getMerchantExpenseById(req.auth!.merchantId!, String(req.params.id));
    res.json({ success: true, data: expense });
  } catch (err) {
    next(err);
  }
}

export async function updateExpenseController(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await updateMerchantExpense(
      req.auth!.merchantId!,
      req.auth!.userId,
      String(req.params.id),
      req.body,
    );
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function deleteExpenseController(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await softDeleteMerchantExpense(
      req.auth!.merchantId!,
      req.auth!.userId,
      String(req.params.id),
    );
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function expenseSummaryController(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.query as unknown as {
      range?: DateRangePreset;
      from?: string;
      to?: string;
    };
    const summary = await getMerchantExpenseSummary(
      req.auth!.merchantId!,
      q.range ?? 'month',
      q.from,
      q.to,
    );
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}
