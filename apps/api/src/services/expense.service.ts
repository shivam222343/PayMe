import { paiseToInrDecimalString } from '@payme/shared';
import { SOCKET_EVENTS } from '@payme/types';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { getSocketServer } from '../sockets';
import { AppError } from '../utils/AppError';
import { DateRangePreset, resolveDateRangeBounds } from '../utils/dateRange';

function parseExpenseDate(raw: string): Date {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    // Store midnight IST as UTC so date grouping matches merchant's local calendar day
    return new Date(`${trimmed}T00:00:00.000+05:30`);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'INVALID_DATE', 'Invalid expenseDate format');
  }
  return parsed;
}

export async function listExpenseCategories(merchantId: string) {
  return prisma.expenseCategory.findMany({
    where: {
      OR: [{ merchantId: null, categoryType: 'SYSTEM' }, { merchantId }],
    },
    orderBy: [{ categoryType: 'asc' }, { name: 'asc' }],
  });
}

export async function createCustomExpenseCategory(
  merchantId: string,
  userId: string,
  name: string,
) {
  const cleanName = name.trim();
  const duplicate = await prisma.expenseCategory.findFirst({
    where: {
      name: { equals: cleanName, mode: 'insensitive' },
      OR: [{ merchantId: null }, { merchantId }],
    },
  });

  if (duplicate) {
    throw new AppError(409, 'CATEGORY_EXISTS', `Category "${cleanName}" already exists`);
  }

  const category = await prisma.expenseCategory.create({
    data: {
      merchantId,
      name: cleanName,
      categoryType: 'CUSTOM',
    },
  });

  await prisma.auditLog.create({
    data: {
      userId,
      merchantId,
      action: 'EXPENSE_CATEGORY_CREATED',
      entityType: 'ExpenseCategory',
      entityId: category.id,
      metadata: { name: category.name },
    },
  });

  return category;
}

export async function createMerchantExpense(
  merchantId: string,
  userId: string,
  input: {
    categoryId: string;
    amountPaise: number;
    description?: string;
    expenseDate: string;
    receiptUrl?: string;
  },
) {
  const category = await prisma.expenseCategory.findFirst({
    where: {
      id: input.categoryId,
      OR: [{ merchantId: null, categoryType: 'SYSTEM' }, { merchantId }],
    },
  });

  if (!category) {
    throw new AppError(404, 'EXPENSE_CATEGORY_NOT_FOUND', 'Expense category not found');
  }

  const expenseDate = parseExpenseDate(input.expenseDate);

  const expense = await prisma.$transaction(async (tx) => {
    const created = await tx.expense.create({
      data: {
        merchantId,
        categoryId: category.id,
        amountPaise: input.amountPaise,
        description: input.description?.trim() || null,
        expenseDate,
        receiptUrl: input.receiptUrl?.trim() || null,
      },
      include: { category: true },
    });

    await tx.auditLog.create({
      data: {
        userId,
        merchantId,
        action: 'EXPENSE_CREATED',
        entityType: 'Expense',
        entityId: created.id,
        metadata: {
          amountPaise: created.amountPaise,
          categoryName: category.name,
          expenseDate: created.expenseDate.toISOString(),
        },
      },
    });

    return created;
  });

  const io = getSocketServer();
  io?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.EXPENSE_CREATED, {
    expenseId: expense.id,
    amountPaise: expense.amountPaise,
    categoryName: expense.category.name,
  });
  io?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, { merchantId });

  return {
    ...expense,
    amountInr: paiseToInrDecimalString(expense.amountPaise),
  };
}

export async function listMerchantExpenses(
  merchantId: string,
  filters: {
    page: number;
    limit: number;
    range: DateRangePreset;
    from?: string;
    to?: string;
    categoryId?: string;
    search?: string;
  },
) {
  const dateBounds = resolveDateRangeBounds(filters.range, filters.from, filters.to);
  const search = filters.search?.trim();

  const where: Prisma.ExpenseWhereInput = {
    merchantId,
    deletedAt: null,
    ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
    ...(dateBounds ? { expenseDate: dateBounds } : {}),
    ...(search
      ? {
          OR: [
            { description: { contains: search, mode: 'insensitive' } },
            { category: { name: { contains: search, mode: 'insensitive' } } },
          ],
        }
      : {}),
  };

  const skip = (filters.page - 1) * filters.limit;
  const [items, total] = await Promise.all([
    prisma.expense.findMany({
      where,
      include: { category: true },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      skip,
      take: filters.limit,
    }),
    prisma.expense.count({ where }),
  ]);

  return {
    items: items.map((e) => ({
      ...e,
      amountInr: paiseToInrDecimalString(e.amountPaise),
    })),
    meta: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / filters.limit)),
    },
  };
}

export async function getMerchantExpenseById(merchantId: string, expenseId: string) {
  const expense = await prisma.expense.findFirst({
    where: { id: expenseId, merchantId, deletedAt: null },
    include: { category: true },
  });

  if (!expense) {
    throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  }

  return {
    ...expense,
    amountInr: paiseToInrDecimalString(expense.amountPaise),
  };
}

export async function updateMerchantExpense(
  merchantId: string,
  userId: string,
  expenseId: string,
  input: {
    categoryId?: string;
    amountPaise?: number;
    description?: string;
    expenseDate?: string;
    receiptUrl?: string;
  },
) {
  const existing = await prisma.expense.findFirst({
    where: { id: expenseId, merchantId, deletedAt: null },
  });
  if (!existing) {
    throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  }

  if (input.categoryId) {
    const category = await prisma.expenseCategory.findFirst({
      where: {
        id: input.categoryId,
        OR: [{ merchantId: null, categoryType: 'SYSTEM' }, { merchantId }],
      },
    });
    if (!category) {
      throw new AppError(404, 'EXPENSE_CATEGORY_NOT_FOUND', 'Expense category not found');
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const expense = await tx.expense.update({
      where: { id: existing.id },
      data: {
        ...(input.categoryId ? { categoryId: input.categoryId } : {}),
        ...(input.amountPaise !== undefined ? { amountPaise: input.amountPaise } : {}),
        ...(input.description !== undefined
          ? { description: input.description.trim() || null }
          : {}),
        ...(input.expenseDate ? { expenseDate: parseExpenseDate(input.expenseDate) } : {}),
        ...(input.receiptUrl !== undefined
          ? { receiptUrl: input.receiptUrl.trim() || null }
          : {}),
      },
      include: { category: true },
    });

    await tx.auditLog.create({
      data: {
        userId,
        merchantId,
        action: 'EXPENSE_UPDATED',
        entityType: 'Expense',
        entityId: expense.id,
        metadata: { updatedFields: Object.keys(input), amountPaise: expense.amountPaise },
      },
    });

    return expense;
  });

  getSocketServer()?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, {
    merchantId,
  });

  return {
    ...updated,
    amountInr: paiseToInrDecimalString(updated.amountPaise),
  };
}

export async function softDeleteMerchantExpense(
  merchantId: string,
  userId: string,
  expenseId: string,
) {
  const existing = await prisma.expense.findFirst({
    where: { id: expenseId, merchantId, deletedAt: null },
    include: { category: true },
  });
  if (!existing) {
    throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');
  }

  await prisma.$transaction(async (tx) => {
    await tx.expense.update({
      where: { id: existing.id },
      data: { deletedAt: new Date() },
    });

    await tx.auditLog.create({
      data: {
        userId,
        merchantId,
        action: 'EXPENSE_DELETED',
        entityType: 'Expense',
        entityId: existing.id,
        metadata: {
          amountPaise: existing.amountPaise,
          categoryName: existing.category.name,
        },
      },
    });
  });

  getSocketServer()?.to(`merchant:${merchantId}`).emit(SOCKET_EVENTS.DASHBOARD_UPDATED, {
    merchantId,
  });

  return { deleted: true, id: existing.id };
}

export async function getMerchantExpenseSummary(
  merchantId: string,
  range: DateRangePreset = 'month',
  from?: string,
  to?: string,
) {
  const dateBounds = resolveDateRangeBounds(range, from, to);
  const rows = await prisma.expense.findMany({
    where: {
      merchantId,
      deletedAt: null,
      ...(dateBounds ? { expenseDate: dateBounds } : {}),
    },
    include: { category: true },
  });

  let totalExpensesPaise = 0;
  const byCategory = new Map<
    string,
    { categoryId: string; categoryName: string; totalPaise: number; count: number }
  >();

  for (const row of rows) {
    totalExpensesPaise += row.amountPaise;
    const prev = byCategory.get(row.categoryId);
    if (prev) {
      prev.totalPaise += row.amountPaise;
      prev.count += 1;
    } else {
      byCategory.set(row.categoryId, {
        categoryId: row.categoryId,
        categoryName: row.category.name,
        totalPaise: row.amountPaise,
        count: 1,
      });
    }
  }

  const categories = Array.from(byCategory.values())
    .sort((a, b) => b.totalPaise - a.totalPaise)
    .map((c) => ({
      ...c,
      totalInr: paiseToInrDecimalString(c.totalPaise),
      sharePercent:
        totalExpensesPaise > 0 ? Math.round((c.totalPaise * 1000) / totalExpensesPaise) / 10 : 0,
    }));

  return {
    range,
    totalExpensesPaise,
    totalExpensesInr: paiseToInrDecimalString(totalExpensesPaise),
    expenseCount: rows.length,
    highestCategory: categories[0] ?? null,
    categories,
  };
}
