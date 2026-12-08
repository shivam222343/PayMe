export const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export type DateRangePreset = 'all' | 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export function getIstDayBoundsUtc(reference = new Date()): { startUtc: Date; endUtc: Date } {
  const istNow = new Date(reference.getTime() + IST_OFFSET_MS);
  const startIstAsUtc = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate());
  const startUtc = new Date(startIstAsUtc - IST_OFFSET_MS);
  const endUtc = new Date(startUtc.getTime() + 24 * 60 * 60 * 1000);
  return { startUtc, endUtc };
}

export function formatIstDateKey(utcDate: Date): string {
  const ist = new Date(utcDate.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIstMonthKey(utcDate: Date): string {
  const ist = new Date(utcDate.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function resolveDateRangeBounds(
  range: DateRangePreset,
  from?: string,
  to?: string,
): { gte?: Date; lt?: Date } | null {
  const { startUtc: todayStart, endUtc: todayEnd } = getIstDayBoundsUtc();

  if (range === 'all') return null;
  if (range === 'today') return { gte: todayStart, lt: todayEnd };
  if (range === 'yesterday') {
    return {
      gte: new Date(todayStart.getTime() - 24 * 60 * 60 * 1000),
      lt: todayStart,
    };
  }
  if (range === 'week') {
    return {
      gte: new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000),
      lt: todayEnd,
    };
  }
  if (range === 'month') {
    const istNow = new Date(Date.now() + IST_OFFSET_MS);
    const monthStartAsUtc = Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1);
    return {
      gte: new Date(monthStartAsUtc - IST_OFFSET_MS),
      lt: todayEnd,
    };
  }
  if (range === 'custom') {
    const bounds: { gte?: Date; lt?: Date } = {};
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) bounds.gte = d;
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) {
        // Include whole end day when YYYY-MM-DD is provided
        bounds.lt = /^\d{4}-\d{2}-\d{2}$/.test(to.trim())
          ? new Date(d.getTime() + 24 * 60 * 60 * 1000)
          : d;
      }
    }
    return Object.keys(bounds).length > 0 ? bounds : null;
  }

  return null;
}
