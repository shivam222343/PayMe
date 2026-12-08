import { AuthenticatedUser, AuthTokens, SupportedLanguage } from '@payme/types';
import { File } from 'expo-file-system';
import { MerchantProfileSummary, useAuthStore } from '../store/authStore';

const API_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://payme-gd0r.onrender.com/api/v1'
).replace(/\/+$/, '');

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
    Object.setPrototypeOf(this, ApiClientError.prototype);
  }
}

async function refreshSession(): Promise<string | null> {
  const { refreshToken, setTokens, clearSession } = useAuthStore.getState();
  if (!refreshToken) return null;

  try {
    const response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    const json = await response.json();
    if (!response.ok || !json?.success) {
      await clearSession();
      return null;
    }
    const tokens = json.data.tokens as AuthTokens;
    await setTokens(tokens.accessToken, tokens.refreshToken);
    return tokens.accessToken;
  } catch {
    return null;
  }
}

async function request<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
  retried = false,
): Promise<T> {
  const { auth = false, headers, ...rest } = options;
  const { accessToken } = useAuthStore.getState();

  const isFormData = typeof FormData !== 'undefined' && rest.body instanceof FormData;
  const mergedHeaders: Record<string, string> = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(headers as Record<string, string> | undefined),
  };

  if (auth && accessToken) {
    mergedHeaders.Authorization = `Bearer ${accessToken}`;
  }

  const response = await fetch(`${API_URL}${path}`, {
    ...rest,
    headers: mergedHeaders,
  });

  if (response.status === 401 && auth && !retried) {
    const nextToken = await refreshSession();
    if (nextToken) {
      return request<T>(path, options, true);
    }
  }

  const rawText = await response.text();
  let payload: {
    success?: boolean;
    data?: T;
    error?: { code?: string; message?: string; details?: Record<string, unknown> };
  } | null = null;
  try {
    payload = rawText ? JSON.parse(rawText) : null;
  } catch {
    throw new ApiClientError(
      response.status,
      'INVALID_RESPONSE',
      `Unexpected server response (HTTP ${response.status}). Make sure PayMe API is updated and running.`,
    );
  }

  if (!response.ok || !payload?.success) {
    throw new ApiClientError(
      response.status,
      payload?.error?.code ?? 'REQUEST_FAILED',
      payload?.error?.message ?? `Request failed (HTTP ${response.status})`,
      payload?.error?.details,
    );
  }

  return payload.data as T;
}

export const authApi = {
  register(input: {
    name: string;
    phone: string;
    email?: string;
    password: string;
    preferredLanguage: SupportedLanguage;
  }) {
    return request<{
      user: AuthenticatedUser;
      requiresOtpVerification: boolean;
      otpProvider: string;
      devOtpPreview?: string;
    }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  resendOtp(phone: string) {
    return request<{ sent: boolean; otpProvider: string; devOtpPreview?: string }>(
      '/auth/resend-otp',
      {
        method: 'POST',
        body: JSON.stringify({ phone }),
      },
    );
  },

  verifyOtp(phone: string, otp: string) {
    return request<{ user: AuthenticatedUser; tokens: AuthTokens }>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ phone, otp }),
    });
  },

  login(input: { phone?: string; email?: string; password: string }) {
    return request<{ user: AuthenticatedUser; tokens: AuthTokens }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  logout(refreshToken?: string | null) {
    return request<{ loggedOut: boolean }>('/auth/logout', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(refreshToken ? { refreshToken } : {}),
    });
  },

  me() {
    return request<{ user: AuthenticatedUser; merchant: MerchantProfileSummary | null }>(
      '/auth/me',
      { auth: true },
    );
  },
};

export const merchantApi = {
  createProfile(input: {
    businessName: string;
    businessCategory: string;
    address: string;
    preferredLanguage?: SupportedLanguage;
  }) {
    return request<MerchantProfileSummary>('/merchants', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  updateProfile(input: {
    businessName?: string;
    businessCategory?: string;
    address?: string;
    preferredLanguage?: SupportedLanguage;
  }) {
    return request<MerchantProfileSummary>('/merchants/profile', {
      method: 'PATCH',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  configurePaymentAccount(input: { upiId: string; provider?: string }) {
    return request<{
      id: string;
      upiId: string;
      provider: string;
      verificationStatus: string;
      isActive: boolean;
    }>('/merchants/payment-account', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  getVoiceSettings() {
    return request<MerchantVoiceSettingsDto>('/merchants/voice-settings', { auth: true });
  },

  setVoiceSettings(apiKey: string) {
    return request<MerchantVoiceSettingsDto>('/merchants/voice-settings', {
      method: 'PUT',
      auth: true,
      body: JSON.stringify({ apiKey }),
    });
  },

  clearVoiceSettings() {
    return request<MerchantVoiceSettingsDto>('/merchants/voice-settings', {
      method: 'DELETE',
      auth: true,
    });
  },
};

export interface MerchantVoiceSettingsDto {
  hasCustomKey: boolean;
  maskedCustomKey: string | null;
  adminKeyConfigured: boolean;
  envFallbackConfigured: boolean;
  effectiveSource: 'MERCHANT' | 'ADMIN' | 'ENV' | 'NONE';
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  notificationType: string;
  isRead: boolean;
  createdAt: string;
}

export const notificationsApi = {
  list() {
    return request<NotificationItem[]>('/notifications', { auth: true });
  },
  markRead(id: string) {
    return request<NotificationItem>(`/notifications/${id}/read`, {
      method: 'PATCH',
      auth: true,
    });
  },
  markAllRead() {
    return request<{ updatedCount: number }>('/notifications/read-all', {
      method: 'PATCH',
      auth: true,
    });
  },
  generateDailySummary() {
    return request<{ created: boolean; reason?: string; notification?: NotificationItem }>(
      '/notifications/daily-summary',
      { method: 'POST', auth: true },
    );
  },
};

export interface PaymentOrderDto {
  id: string;
  merchantId: string;
  orderReference: string;
  amountPaise: number;
  amountInr: string;
  currency: string;
  description: string | null;
  upiUri: string;
  qrDataUrl?: string;
  verificationMode: 'UNVERIFIED_DEV_QR' | 'AUTHORIZED_PROVIDER';
  source: 'VOICE' | 'MANUAL';
  spokenTranscript: string | null;
  spokenLanguage: SupportedLanguage | null;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface VerifyIncomingMessageResult {
  matched: boolean;
  alreadyVerified: boolean;
  reason: string;
  parsed: {
    isCredit: boolean;
    amountPaise: number | null;
    utrReference: string | null;
    payerVpa: string | null;
    sourceApp: string;
    confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  };
  order: PaymentOrderDto | null;
  transactionId: string | null;
}

export const paymentsApi = {
  createOrder(input: {
    amountPaise: number;
    description?: string;
    source: 'VOICE' | 'MANUAL';
    spokenTranscript?: string;
    spokenLanguage?: SupportedLanguage;
    idempotencyKey?: string;
  }) {
    return request<PaymentOrderDto>('/payments/orders', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  async transcribeVoiceAudio(audioUri: string, preferredLanguage: SupportedLanguage) {
    const audioFile = new File(audioUri);
    const audioBase64 = await audioFile.base64();
    if (!audioBase64) {
      throw new ApiClientError(
        400,
        'AUDIO_REQUIRED',
        'Recorded audio clip was empty. Please speak closer to the microphone.',
      );
    }

    return request<{
      transcript: string;
      amountPaise: number;
      inrDecimalString: string;
      displayAmount: string;
      detectedLanguage: SupportedLanguage;
      confidence: 'HIGH' | 'MEDIUM' | 'LOW';
    }>('/payments/voice/transcribe', {
      method: 'POST',
      auth: true,
      body: JSON.stringify({
        audioBase64,
        mimeType: 'audio/mp4',
        preferredLanguage,
      }),
    });
  },

  listOrders(page = 1, limit = 10) {
    return request<PaymentOrderDto[]>(`/payments/orders?page=${page}&limit=${limit}`, {
      auth: true,
    });
  },

  getOrder(id: string) {
    return request<PaymentOrderDto>(`/payments/orders/${id}`, { auth: true });
  },

  cancelOrder(id: string) {
    return request<PaymentOrderDto>(`/payments/${id}/cancel`, {
      method: 'POST',
      auth: true,
    });
  },

  confirmManualOrder(id: string) {
    return request<PaymentOrderDto>(`/payments/${id}/confirm-manual`, {
      method: 'POST',
      auth: true,
    });
  },

  verifyIncomingMessage(input: {
    rawMessage: string;
    sender?: string;
    packageName?: string;
    channel: 'SMS' | 'NOTIFICATION' | 'WEBHOOK_FORWARDER';
    orderId?: string;
    receivedAt?: string;
    deviceMessageId?: string;
  }) {
    return request<VerifyIncomingMessageResult>('/payments/verify-incoming-message', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  getSummary() {
    return request<PaymentSummaryDto>('/payments/summary', { auth: true });
  },

  listTransactions(params?: {
    range?: 'all' | 'today' | 'yesterday' | 'week' | 'month';
    search?: string;
    method?: 'UPI' | 'CASH';
    page?: number;
    limit?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.search) qs.set('search', params.search);
    if (params?.method) qs.set('method', params.method);
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    return request<TransactionDto[]>(`/payments/transactions?${qs.toString()}`, { auth: true });
  },

  recordCash(input: { amountPaise: number; description?: string }) {
    return request<TransactionDto>('/payments/cash', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  refundTransaction(id: string, input: { reason: string; amountPaise?: number }) {
    return request<TransactionDto>(`/payments/${id}/refund`, {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },
};

export interface TransactionDto {
  id: string;
  paymentOrderId: string | null;
  merchantId: string;
  provider: string | null;
  providerTransactionReference: string | null;
  amountPaise: number;
  amountInr: string;
  paymentMethod: 'UPI' | 'CASH';
  status: string;
  paidAt: string | null;
  refundedAmountPaise: number;
  refundedAmountInr: string;
  refundReference: string | null;
  createdAt: string;
  paymentOrder?: {
    id: string;
    orderReference: string;
    description: string | null;
    spokenTranscript: string | null;
    source: string;
  } | null;
}

export interface PaymentSummaryBucket {
  upiGrossPaise: number;
  cashGrossPaise: number;
  refundedPaise: number;
  netCollectedPaise: number;
  successCount: number;
}

export interface PaymentSummaryDto {
  today: PaymentSummaryBucket;
  overall: PaymentSummaryBucket;
  activeOpenOrders: number;
}

export interface ExpenseCategoryDto {
  id: string;
  merchantId: string | null;
  name: string;
  categoryType: 'SYSTEM' | 'CUSTOM';
}

export interface ExpenseDto {
  id: string;
  merchantId: string;
  categoryId: string;
  amountPaise: number;
  amountInr: string;
  description: string | null;
  expenseDate: string;
  receiptUrl: string | null;
  category: ExpenseCategoryDto;
}

export interface ExpenseCategoryBreakdownDto {
  categoryId: string;
  categoryName: string;
  totalPaise: number;
  totalInr: string;
  count: number;
  sharePercent: number;
}

export interface ProfitLossReportDto {
  range: string;
  revenue: {
    upiGrossPaise: number;
    cashGrossPaise: number;
    grossRevenuePaise: number;
    refundedPaise: number;
    netRevenuePaise: number;
    upiCount: number;
    cashCount: number;
    successCount: number;
    totalCount: number;
    averageTransactionPaise: number;
  };
  expenses: {
    totalExpensesPaise: number;
    totalExpensesInr: string;
    expenseCount: number;
    highestCategory: ExpenseCategoryBreakdownDto | null;
    categories: ExpenseCategoryBreakdownDto[];
  };
  estimatedProfitPaise: number;
  estimatedProfitInr: string;
  isProfitable: boolean;
  disclaimer: string;
}

export interface DailySeriesPoint {
  date: string;
  netRevenuePaise: number;
  expensesPaise: number;
  estimatedProfitPaise: number;
}

export interface MonthlySeriesPoint {
  month: string;
  netRevenuePaise: number;
  expensesPaise: number;
  estimatedProfitPaise: number;
}

export const expensesApi = {
  categories() {
    return request<ExpenseCategoryDto[]>('/expenses/categories', { auth: true });
  },

  createCategory(name: string) {
    return request<ExpenseCategoryDto>('/expenses/categories', {
      method: 'POST',
      auth: true,
      body: JSON.stringify({ name }),
    });
  },

  list(params?: { range?: string; categoryId?: string; search?: string; limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.range) qs.set('range', params.range);
    if (params?.categoryId) qs.set('categoryId', params.categoryId);
    if (params?.search) qs.set('search', params.search);
    if (params?.limit) qs.set('limit', String(params.limit));
    return request<ExpenseDto[]>(`/expenses?${qs.toString()}`, { auth: true });
  },

  create(input: {
    categoryId: string;
    amountPaise: number;
    description?: string;
    expenseDate: string;
    receiptUrl?: string;
  }) {
    return request<ExpenseDto>('/expenses', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  update(
    id: string,
    input: {
      categoryId?: string;
      amountPaise?: number;
      description?: string;
      expenseDate?: string;
      receiptUrl?: string;
    },
  ) {
    return request<ExpenseDto>(`/expenses/${id}`, {
      method: 'PATCH',
      auth: true,
      body: JSON.stringify(input),
    });
  },

  remove(id: string) {
    return request<{ deleted: boolean; id: string }>(`/expenses/${id}`, {
      method: 'DELETE',
      auth: true,
    });
  },
};

export const analyticsApi = {
  profitLoss(range: 'today' | 'week' | 'month' | 'all' = 'month') {
    return request<ProfitLossReportDto>(`/analytics/profit-loss?range=${range}`, { auth: true });
  },

  daily(days = 7) {
    return request<{ days: number; series: DailySeriesPoint[]; disclaimer: string }>(
      `/analytics/daily?days=${days}`,
      { auth: true },
    );
  },

  monthly(months = 6) {
    return request<{ months: number; series: MonthlySeriesPoint[]; disclaimer: string }>(
      `/analytics/monthly?months=${months}`,
      { auth: true },
    );
  },

  async fetchExportBlob(format: 'csv' | 'pdf', range: 'today' | 'week' | 'month' | 'all') {
    const { accessToken } = useAuthStore.getState();
    const response = await fetch(`${API_URL}/analytics/export?format=${format}&range=${range}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
    if (!response.ok) {
      throw new Error('Unable to export financial report');
    }
    return response;
  },
};
