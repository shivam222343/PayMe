import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const DEFAULT_QUICK_AMOUNTS = [10, 20, 30, 50, 100, 200, 500];

const STORAGE_PREFIX = 'payme_quick_amounts_';
const USAGE_PREFIX = 'payme_quick_amount_counts_';

function getStorageKey(merchantId?: string | null): string {
  return `${STORAGE_PREFIX}${merchantId || 'default'}`;
}

function getUsageKey(merchantId?: string | null): string {
  return `${USAGE_PREFIX}${merchantId || 'default'}`;
}

async function readStorageValue(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  }
  return SecureStore.getItemAsync(key);
}

async function writeStorageValue(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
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

export function sortQuickAmountsByUsage(
  amounts: number[],
  counts: Record<string, number>,
): number[] {
  return [...amounts].sort((a, b) => {
    const diff = (counts[String(b)] ?? 0) - (counts[String(a)] ?? 0);
    return diff;
  });
}

async function loadUsageCounts(merchantId?: string | null): Promise<Record<string, number>> {
  try {
    const raw = await readStorageValue(getUsageKey(merchantId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        clean[k] = v;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export async function loadMerchantQuickAmounts(merchantId?: string | null): Promise<number[]> {
  try {
    const [rawAmounts, counts] = await Promise.all([
      readStorageValue(getStorageKey(merchantId)),
      loadUsageCounts(merchantId),
    ]);
    const list = rawAmounts
      ? sanitizeQuickAmounts(JSON.parse(rawAmounts))
      : [...DEFAULT_QUICK_AMOUNTS];
    return sortQuickAmountsByUsage(list, counts);
  } catch {
    return [...DEFAULT_QUICK_AMOUNTS];
  }
}

export async function saveMerchantQuickAmounts(
  merchantId: string | null | undefined,
  amounts: number[],
): Promise<number[]> {
  const clean = sanitizeQuickAmounts(amounts);
  try {
    await writeStorageValue(getStorageKey(merchantId), JSON.stringify(clean));
    const counts = await loadUsageCounts(merchantId);
    return sortQuickAmountsByUsage(clean, counts);
  } catch {
    return clean;
  }
}

export async function recordQuickAmountUsage(
  merchantId: string | null | undefined,
  rupeeAmount: number,
  currentList: number[],
): Promise<number[]> {
  const clean = sanitizeQuickAmounts(currentList);
  try {
    const counts = await loadUsageCounts(merchantId);
    const key = String(rupeeAmount);
    counts[key] = (counts[key] ?? 0) + 1;
    await writeStorageValue(getUsageKey(merchantId), JSON.stringify(counts));
    return sortQuickAmountsByUsage(clean, counts);
  } catch {
    return clean;
  }
}
