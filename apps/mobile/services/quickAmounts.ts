import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const DEFAULT_QUICK_AMOUNTS = [10, 20, 30, 50, 100, 200, 500];

const STORAGE_PREFIX = 'payme_quick_amounts_';

function getStorageKey(merchantId?: string | null): string {
  return `${STORAGE_PREFIX}${merchantId || 'default'}`;
}

export function sanitizeQuickAmounts(list: unknown): number[] {
  if (!Array.isArray(list)) return [...DEFAULT_QUICK_AMOUNTS];
  const unique = new Set<number>();
  for (const item of list) {
    const val = typeof item === 'number' ? item : Number(item);
    if (Number.isInteger(val) && val >= 1 && val <= 100000) {
      unique.add(val);
    }
  }
  return unique.size > 0 ? Array.from(unique) : [...DEFAULT_QUICK_AMOUNTS];
}

export async function loadMerchantQuickAmounts(merchantId?: string | null): Promise<number[]> {
  const key = getStorageKey(merchantId);
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } else {
      raw = await SecureStore.getItemAsync(key);
    }
    if (!raw) return [...DEFAULT_QUICK_AMOUNTS];
    return sanitizeQuickAmounts(JSON.parse(raw));
  } catch {
    return [...DEFAULT_QUICK_AMOUNTS];
  }
}

export async function saveMerchantQuickAmounts(
  merchantId: string | null | undefined,
  amounts: number[],
): Promise<number[]> {
  const clean = sanitizeQuickAmounts(amounts);
  const key = getStorageKey(merchantId);
  const serialized = JSON.stringify(clean);
  try {
    if (Platform.OS === 'web') {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, serialized);
      }
    } else {
      await SecureStore.setItemAsync(key, serialized);
    }
  } catch {
    // Non-fatal storage error
  }
  return clean;
}
