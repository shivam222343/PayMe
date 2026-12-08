import { Ionicons } from '@expo/vector-icons';
import { formatInrDisplay } from '@payme/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '../../components/PrimaryButton';
import { RevenueExpenseChart } from '../../components/RevenueExpenseChart';
import { theme } from '../../constants/theme';
import { analyticsApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

type FinanceRange = 'today' | 'week' | 'month' | 'all';

const RANGES: Array<{ key: FinanceRange; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'week', label: '7 Days' },
  { key: 'month', label: 'This Month' },
  { key: 'all', label: 'All Time' },
];

export default function FinanceTabScreen() {
  const router = useRouter();
  const merchant = useAuthStore((s) => s.merchant);
  const [range, setRange] = useState<FinanceRange>('month');
  const [chartMode, setChartMode] = useState<'daily' | 'monthly'>('daily');
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const pnlQuery = useQuery({
    queryKey: ['analytics-pnl', range],
    queryFn: () => analyticsApi.profitLoss(range),
    enabled: Boolean(merchant),
  });

  const dailyQuery = useQuery({
    queryKey: ['analytics-daily'],
    queryFn: () => analyticsApi.daily(7),
    enabled: Boolean(merchant) && chartMode === 'daily',
  });

  const monthlyQuery = useQuery({
    queryKey: ['analytics-monthly'],
    queryFn: () => analyticsApi.monthly(6),
    enabled: Boolean(merchant) && chartMode === 'monthly',
  });

  const chartPoints = useMemo(() => {
    if (chartMode === 'daily') {
      return (dailyQuery.data?.series ?? []).map((p) => ({
        label: p.date.slice(5),
        revenuePaise: p.netRevenuePaise,
        expensePaise: p.expensesPaise,
      }));
    }
    return (monthlyQuery.data?.series ?? []).map((p) => ({
      label: p.month.slice(2),
      revenuePaise: p.netRevenuePaise,
      expensePaise: p.expensesPaise,
    }));
  }, [chartMode, dailyQuery.data, monthlyQuery.data]);

  const handleExport = async (format: 'csv' | 'pdf') => {
    setExportStatus(null);
    try {
      const response = await analyticsApi.fetchExportBlob(format, range);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `payme-report-${range}.${format}`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.URL.revokeObjectURL(url);
        setExportStatus(`Downloaded payme-report-${range}.${format}`);
        return;
      }

      if (format === 'csv') {
        const csvText = await response.text();
        await Share.share({
          title: `PayMe Financial Report (${range})`,
          message: csvText,
        });
      } else {
        setExportStatus('PDF download is supported on web browser; use CSV Share on mobile Expo Go.');
      }
    } catch {
      setExportStatus('Unable to export report right now.');
    }
  };

  const pnl = pnlQuery.data;

  return (
    <SafeAreaView style={styles.safeTop} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Financial Management</Text>
        <Pressable style={styles.expenseBtn} onPress={() => router.push('/expenses')}>
          <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
          <Text style={styles.expenseBtnText}>Expenses</Text>
        </Pressable>
      </View>

      <View style={styles.body}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.rangeRow}>
          {RANGES.map((r) => {
            const active = range === r.key;
            return (
              <Pressable
                key={r.key}
                onPress={() => setRange(r.key)}
                style={[styles.rangeChip, active && styles.rangeChipActive]}
              >
                <Text style={[styles.rangeText, active && styles.rangeTextActive]}>{r.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {pnlQuery.isLoading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={theme.colors.primary} />
          </View>
        ) : pnl ? (
          <>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Net Collections</Text>
                <Text style={styles.kpiValue}>
                  {formatInrDisplay(pnl.revenue.netRevenuePaise)}
                </Text>
                <Text style={styles.kpiSub}>
                  UPI {formatInrDisplay(pnl.revenue.upiGrossPaise)} · Cash{' '}
                  {formatInrDisplay(pnl.revenue.cashGrossPaise)}
                </Text>
                {pnl.revenue.refundedPaise > 0 ? (
                  <Text style={styles.refundSub}>
                    Refunds: -{formatInrDisplay(pnl.revenue.refundedPaise)}
                  </Text>
                ) : null}
              </View>

              <View style={styles.kpiRowSplit}>
                <View style={[styles.kpiCard, styles.halfCard]}>
                  <Text style={styles.kpiLabel}>Expenses</Text>
                  <Text style={[styles.kpiValueSmall, { color: theme.colors.error }]}>
                    {formatInrDisplay(pnl.expenses.totalExpensesPaise)}
                  </Text>
                  <Text style={styles.kpiSub}>{pnl.expenses.expenseCount} entries</Text>
                </View>

                <View style={[styles.kpiCard, styles.halfCard]}>
                  <Text style={styles.kpiLabel}>Estimated Profit</Text>
                  <Text
                    style={[
                      styles.kpiValueSmall,
                      { color: pnl.isProfitable ? theme.colors.accent : theme.colors.error },
                    ]}
                  >
                    {formatInrDisplay(pnl.estimatedProfitPaise)}
                  </Text>
                  <Text style={styles.kpiSub}>Estimate only</Text>
                </View>
              </View>
            </View>

            <View style={styles.disclaimerBox}>
              <Text style={styles.disclaimerText}>{pnl.disclaimer}</Text>
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>Collections vs Expenses</Text>
                <View style={styles.chartToggle}>
                  <Pressable
                    onPress={() => setChartMode('daily')}
                    style={[styles.toggleBtn, chartMode === 'daily' && styles.toggleBtnActive]}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        chartMode === 'daily' && styles.toggleTextActive,
                      ]}
                    >
                      7D
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => setChartMode('monthly')}
                    style={[styles.toggleBtn, chartMode === 'monthly' && styles.toggleBtnActive]}
                  >
                    <Text
                      style={[
                        styles.toggleText,
                        chartMode === 'monthly' && styles.toggleTextActive,
                      ]}
                    >
                      6M
                    </Text>
                  </Pressable>
                </View>
              </View>
              <RevenueExpenseChart points={chartPoints} />
            </View>

            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardTitle}>Expense Breakdown</Text>
                <Pressable onPress={() => router.push('/expenses')}>
                  <Text style={styles.linkText}>Manage →</Text>
                </Pressable>
              </View>
              {pnl.expenses.categories.length === 0 ? (
                <Text style={styles.kpiSub}>No expenses recorded in this period.</Text>
              ) : (
                pnl.expenses.categories.map((cat) => (
                  <View key={cat.categoryId} style={styles.catRow}>
                    <View style={styles.catLabelRow}>
                      <Text style={styles.catName}>{cat.categoryName}</Text>
                      <Text style={styles.catAmt}>
                        {formatInrDisplay(cat.totalPaise)} ({cat.sharePercent}%)
                      </Text>
                    </View>
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${Math.min(100, Math.max(4, cat.sharePercent))}%` },
                        ]}
                      />
                    </View>
                  </View>
                ))
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Export Financial Reports</Text>
              {exportStatus ? <Text style={styles.exportStatus}>{exportStatus}</Text> : null}
              <View style={styles.kpiRowSplit}>
                <View style={styles.halfCard}>
                  <PrimaryButton
                    title="Export CSV"
                    variant="secondary"
                    onPress={() => void handleExport('csv')}
                  />
                </View>
                <View style={styles.halfCard}>
                  <PrimaryButton title="Export PDF" onPress={() => void handleExport('pdf')} />
                </View>
              </View>
            </View>
          </>
        ) : null}
      </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeTop: { flex: 1, backgroundColor: theme.colors.primary },
  body: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.orange,
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  expenseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.orange,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: theme.radius.full,
  },
  expenseBtnText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  content: { padding: theme.spacing.lg, gap: 14, paddingBottom: 36 },
  rangeRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  rangeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  rangeChipActive: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  rangeText: { fontSize: 12, fontWeight: '600', color: theme.colors.textPrimary },
  rangeTextActive: { color: '#FFFFFF' },
  loadingCard: { padding: 32, alignItems: 'center' },
  kpiGrid: { gap: 10 },
  kpiRowSplit: { flexDirection: 'row', gap: 10 },
  halfCard: { flex: 1 },
  kpiCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 4,
  },
  kpiLabel: { fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary },
  kpiValue: { fontSize: 30, fontWeight: '800', color: theme.colors.primary },
  kpiValueSmall: { fontSize: 22, fontWeight: '800' },
  kpiSub: { fontSize: 12, color: theme.colors.textSecondary },
  refundSub: { fontSize: 12, color: theme.colors.warning, fontWeight: '600' },
  disclaimerBox: {
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    padding: 10,
  },
  disclaimerText: { fontSize: 11, color: theme.colors.textPrimary, lineHeight: 16 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 12,
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 16, fontWeight: '700', color: theme.colors.textPrimary },
  chartToggle: {
    flexDirection: 'row',
    backgroundColor: theme.colors.background,
    borderRadius: theme.radius.sm,
    padding: 2,
  },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  toggleBtnActive: { backgroundColor: theme.colors.primary },
  toggleText: { fontSize: 12, fontWeight: '600', color: theme.colors.textSecondary },
  toggleTextActive: { color: '#FFFFFF' },
  linkText: { fontSize: 13, fontWeight: '700', color: theme.colors.secondary },
  catRow: { gap: 5 },
  catLabelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  catName: { fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary },
  catAmt: { fontSize: 12, color: theme.colors.textSecondary, fontWeight: '600' },
  barTrack: {
    height: 7,
    borderRadius: 4,
    backgroundColor: theme.colors.background,
    overflow: 'hidden',
  },
  barFill: { height: '100%', backgroundColor: theme.colors.secondary, borderRadius: 4 },
  exportStatus: { fontSize: 12, color: theme.colors.secondary, fontWeight: '600' },
});
