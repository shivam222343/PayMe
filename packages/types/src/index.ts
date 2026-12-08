export const PAYME_COLORS = {
  primary: '#123C2E',
  secondary: '#1B5E3C',
  accent: '#1E9E49',
  orange: '#F97316',
  orangeDark: '#EA580C',
  orangeSoft: '#FFF3E8',
  orangeBorder: '#FDBA74',
  background: '#F6FBF7',
  surface: '#FFFFFF',
  textPrimary: '#17231D',
  textSecondary: '#64746B',
  border: '#DCECE2',
  error: '#DC4545',
  warning: '#F59E0B',
  successSoft: '#E6F7ED',
  errorSoft: '#FDECEC',
  warningSoft: '#FEF3C7',
} as const;

export type SupportedLanguage = 'EN' | 'HI' | 'MR';

export type UserRole = 'MERCHANT' | 'ADMIN' | 'SUPER_ADMIN';

export type MerchantStatus = 'PENDING_SETUP' | 'ACTIVE' | 'SUSPENDED';

export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';

export type PaymentOrderStatus =
  | 'CREATED'
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REFUNDED';

export type PaymentMethod = 'UPI' | 'CASH';

export type VerificationMode = 'UNVERIFIED_DEV_QR' | 'AUTHORIZED_PROVIDER';

export type ExpenseCategoryType = 'SYSTEM' | 'CUSTOM';

export type NotificationType =
  | 'PAYMENT_SUCCESS'
  | 'PAYMENT_FAILED'
  | 'PAYMENT_EXPIRED'
  | 'ACCOUNT_STATUS'
  | 'SYSTEM';

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Inventory and stock',
  'Rent',
  'Electricity',
  'Transportation',
  'Employee salaries',
  'Maintenance',
  'Food',
  'Marketing',
  'Miscellaneous',
] as const;

export const SOCKET_EVENTS = {
  PAYMENT_CREATED: 'payment:created',
  PAYMENT_PENDING: 'payment:pending',
  PAYMENT_SUCCESS: 'payment:success',
  PAYMENT_FAILED: 'payment:failed',
  PAYMENT_EXPIRED: 'payment:expired',
  EXPENSE_CREATED: 'expense:created',
  DASHBOARD_UPDATED: 'dashboard:updated',
  NOTIFICATION_NEW: 'notification:new',
} as const;

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
  };
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  role: UserRole;
  preferredLanguage: SupportedLanguage;
  isVerified: boolean;
  merchantId: string | null;
}
