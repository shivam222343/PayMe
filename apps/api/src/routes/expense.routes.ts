import { Router } from 'express';
import {
  createExpenseCategorySchema,
  createExpenseSchema,
  expenseFilterQuerySchema,
  updateExpenseSchema,
} from '@payme/validation';
import {
  createExpenseCategoryController,
  createExpenseController,
  deleteExpenseController,
  expenseSummaryController,
  getExpenseByIdController,
  listExpenseCategoriesController,
  listExpensesController,
  updateExpenseController,
} from '../controllers/expense.controller';
import { authenticate, requireMerchant } from '../middleware/auth';
import { validateBody, validateQuery } from '../middleware/validate';

export const expenseRouter = Router();

expenseRouter.use(authenticate, requireMerchant);

expenseRouter.get('/categories', listExpenseCategoriesController);
expenseRouter.post(
  '/categories',
  validateBody(createExpenseCategorySchema),
  createExpenseCategoryController,
);
expenseRouter.get('/summary', expenseSummaryController);
expenseRouter.post('/', validateBody(createExpenseSchema), createExpenseController);
expenseRouter.get('/', validateQuery(expenseFilterQuerySchema), listExpensesController);
expenseRouter.get('/:id', getExpenseByIdController);
expenseRouter.patch('/:id', validateBody(updateExpenseSchema), updateExpenseController);
expenseRouter.delete('/:id', deleteExpenseController);
