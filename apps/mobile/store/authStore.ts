import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { AuthenticatedUser, VerificationStatus } from '@payme/types';

const ACCESS_TOKEN_KEY = 'payme_access_token';
const REFRESH_TOKEN_KEY = 'payme_refresh_token';

export interface MerchantProfileSummary {
  id: string;
  businessName: string;
  businessCategory: string;
  address: string;
  merchantStatus: 'PENDING_SETUP' | 'ACTIVE' | 'SUSPENDED';
  activePaymentAccount: {
    id: string;
    upiId: string;
    provider: string;
    verificationStatus: VerificationStatus;
    isActive: boolean;
  } | null;
}

async function saveSecureItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.setItem(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function getSecureItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function deleteSecureItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    localStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

interface AuthState {
  user: AuthenticatedUser | null;
  merchant: MerchantProfileSummary | null;
  accessToken: string | null;
  refreshToken: string | null;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  setTokens: (accessToken: string, refreshToken: string) => Promise<void>;
  setSession: (
    user: AuthenticatedUser,
    accessToken: string,
    refreshToken: string,
    merchant?: MerchantProfileSummary | null,
  ) => Promise<void>;
  setProfile: (user: AuthenticatedUser, merchant: MerchantProfileSummary | null) => void;
  clearSession: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  merchant: null,
  accessToken: null,
  refreshToken: null,
  isHydrated: false,

  hydrate: async () => {
    const [accessToken, refreshToken] = await Promise.all([
      getSecureItem(ACCESS_TOKEN_KEY),
      getSecureItem(REFRESH_TOKEN_KEY),
    ]);
    set({ accessToken, refreshToken, isHydrated: true });
  },

  setTokens: async (accessToken, refreshToken) => {
    await saveSecureItem(ACCESS_TOKEN_KEY, accessToken);
    await saveSecureItem(REFRESH_TOKEN_KEY, refreshToken);
    set({ accessToken, refreshToken });
  },

  setSession: async (user, accessToken, refreshToken, merchant = null) => {
    await saveSecureItem(ACCESS_TOKEN_KEY, accessToken);
    await saveSecureItem(REFRESH_TOKEN_KEY, refreshToken);
    set({ user, merchant, accessToken, refreshToken });
  },

  setProfile: (user, merchant) => {
    set({ user, merchant });
  },

  clearSession: async () => {
    await deleteSecureItem(ACCESS_TOKEN_KEY);
    await deleteSecureItem(REFRESH_TOKEN_KEY);
    set({ user: null, merchant: null, accessToken: null, refreshToken: null });
  },
}));
