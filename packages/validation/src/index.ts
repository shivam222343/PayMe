import { z } from 'zod';

export const MAX_TRANSACTION_PAISE = 10_000_000; // ₹1,00,000
export const MIN_TRANSACTION_PAISE = 100; // ₹1

export const indianPhoneSchema = z
  .string()
  .trim()
  .regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number');

export const upiIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{2,256}@[a-z]{2,64}$/, 'Enter a valid UPI ID (e.g. shopname@okicici)');

export const supportedLanguageSchema = z.enum(['EN', 'HI', 'MR']);

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  phone: indianPhoneSchema,
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128),
  preferredLanguage: supportedLanguageSchema.default('EN'),
});

export const loginSchema = z
  .object({
    phone: indianPhoneSchema.optional(),
    email: z.string().trim().email().optional(),
    password: z.string().min(1, 'Password is required'),
  })
  .refine((data) => Boolean(data.phone || data.email), {
    message: 'Either phone or email is required',
  });

export const verifyOtpSchema = z.object({
  phone: indianPhoneSchema,
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token is required'),
});

export const createMerchantSchema = z.object({
  businessName: z.string().trim().min(2).max(120),
  businessCategory: z.string().trim().min(2).max(80),
  address: z.string().trim().min(5).max(300),
  preferredLanguage: supportedLanguageSchema.optional(),
});

export const updateMerchantSchema = createMerchantSchema.partial();

export const configurePaymentAccountSchema = z.object({
  upiId: upiIdSchema,
  provider: z.string().trim().min(2).max(50).default('direct_upi_dev'),
  providerMerchantReference: z.string().trim().max(120).optional(),
});

export const createPaymentOrderSchema = z.object({
  amountPaise: z
    .number()
    .int('Amount must be an integer in paise')
    .min(MIN_TRANSACTION_PAISE, 'Minimum amount is ₹1')
    .max(MAX_TRANSACTION_PAISE, 'Amount exceeds maximum limit of ₹1,00,000'),
  description: z.string().trim().max(140).optional(),
  source: z.enum(['VOICE', 'MANUAL']).default('VOICE'),
  spokenTranscript: z.string().trim().max(300).optional(),
  spokenLanguage: supportedLanguageSchema.optional(),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});

export const createExpenseSchema = z.object({
  categoryId: z.string().uuid('Invalid category ID'),
  amountPaise: z
    .number()
    .int('Expense amount must be an integer in paise')
    .min(100, 'Minimum expense amount is ₹1')
    .max(100_000_000, 'Expense amount exceeds allowed range'),
  description: z.string().trim().max(250).optional(),
  expenseDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)),
  receiptUrl: z.string().url().optional().or(z.literal('')),
});

export const updateExpenseSchema = createExpenseSchema.partial();

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const cashPaymentSchema = z.object({
  amountPaise: z
    .number()
    .int('Amount must be an integer in paise')
    .min(MIN_TRANSACTION_PAISE, 'Minimum amount is ₹1')
    .max(MAX_TRANSACTION_PAISE, 'Amount exceeds maximum limit of ₹1,00,000'),
  description: z.string().trim().max(140).optional(),
});

export const refundTransactionSchema = z.object({
  amountPaise: z
    .number()
    .int('Refund amount must be an integer in paise')
    .min(100, 'Minimum refund amount is ₹1')
    .optional(),
  reason: z.string().trim().min(3, 'Provide a refund reason').max(200),
});

export const transactionFilterQuerySchema = paginationQuerySchema.extend({
  range: z.enum(['all', 'today', 'yesterday', 'week', 'month', 'custom']).default('all'),
  from: z.string().optional(),
  to: z.string().optional(),
  search: z.string().trim().max(120).optional(),
  method: z.enum(['UPI', 'CASH']).optional(),
  status: z
    .enum(['CREATED', 'PENDING', 'PROCESSING', 'SUCCESS', 'FAILED', 'EXPIRED', 'CANCELLED', 'REFUNDED'])
    .optional(),
});

export const createExpenseCategorySchema = z.object({
  name: z.string().trim().min(2, 'Category name must be at least 2 characters').max(60),
});

export const expenseFilterQuerySchema = paginationQuerySchema.extend({
  range: z.enum(['all', 'today', 'yesterday', 'week', 'month', 'custom']).default('all'),
  from: z.string().optional(),
  to: z.string().optional(),
  categoryId: z.string().uuid().optional(),
  search: z.string().trim().max(120).optional(),
});

export const analyticsQuerySchema = z.object({
  range: z.enum(['today', 'yesterday', 'week', 'month', 'custom', 'all']).default('month'),
  from: z.string().optional(),
  to: z.string().optional(),
  days: z.coerce.number().int().min(1).max(90).default(7),
  months: z.coerce.number().int().min(1).max(24).default(6),
});

export const verifyIncomingPaymentMessageSchema = z.object({
  rawMessage: z.string().trim().min(6).max(1200),
  sender: z.string().trim().max(120).optional(),
  packageName: z.string().trim().max(160).optional(),
  channel: z.enum(['SMS', 'NOTIFICATION', 'WEBHOOK_FORWARDER']).default('SMS'),
  orderId: z.string().uuid().optional(),
  receivedAt: z.string().optional(),
  deviceMessageId: z.string().trim().max(120).optional(),
});
