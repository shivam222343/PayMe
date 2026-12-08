import { Ionicons } from '@expo/vector-icons';
import { formatInrDisplay } from '@payme/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '../../components/PrimaryButton';
import { theme } from '../../constants/theme';
import { ApiClientError, paymentsApi, TransactionDto } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

type DateRangeFilter = 'all' | 'today' | 'yesterday' | 'week' | 'month';

const DATE_RANGES: Array<{ key: DateRangeFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'week', label: 'This Week' },
  { key: 'month', label: 'This Month' },
];

export default function HistoryTabScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const merchant = useAuthStore((s) => s.merchant);

  const [viewMode, setViewMode] = useState<'transactions' | 'orders'>('transactions');
  const [range, setRange] = useState<DateRangeFilter>('all');
  const [search, setSearch] = useState('');
  const [refundTarget, setRefundTarget] = useState<TransactionDto | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundError, setRefundError] = useState<string | null>(null);
  const [refunding, setRefunding] = useState(false);

  const txnsQuery = useQuery({
    queryKey: ['transactions-history', range, search],
    queryFn: () =>
      paymentsApi.listTransactions({
        range,
        search: search.trim() || undefined,
        page: 1,
        limit: 50,
      }),
    enabled: Boolean(merchant) && viewMode === 'transactions',
  });

  const ordersQuery = useQuery({
    queryKey: ['payment-orders-history'],
    queryFn: () => paymentsApi.listOrders(1, 50),
    enabled: Boolean(merchant) && viewMode === 'orders',
  });

  const filteredOrders = useMemo(() => {
    const items = ordersQuery.data ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.orderReference.toLowerCase().includes(q) ||
        (item.spokenTranscript ?? '').toLowerCase().includes(q),
    );
  }, [ordersQuery.data, search]);

  const handleConfirmRefund = async () => {
    if (!refundTarget) return;
    if (refundReason.trim().length < 3) {
      setRefundError('Enter a refund reason (minimum 3 characters).');
      return;
    }

    setRefundError(null);
    setRefunding(true);
    try {
      await paymentsApi.refundTransaction(refundTarget.id, {
        reason: refundReason.trim(),
      });
      setRefundTarget(null);
      setRefundReason('');
      void queryClient.invalidateQueries({ queryKey: ['transactions-history'] });
      void queryClient.invalidateQueries({ queryKey: ['payment-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['payment-orders-history'] });
    } catch (err) {
      setRefundError(err instanceof ApiClientError ? err.message : 'Unable to process refund.');
    } finally {
      setRefunding(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeTop} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Transactions &amp; History</Text>
      </View>
      <View style={styles.body}>

      <View style={styles.modeSwitchRow}>
        <Pressable
          onPress={() => setViewMode('transactions')}
          style={[styles.modeBtn, viewMode === 'transactions' && styles.modeBtnActive]}
        >
          <Text style={[styles.modeText, viewMode === 'transactions' && styles.modeTextActive]}>
            Verified &amp; Cash
          </Text>
        </Pressable>
        <Pressable
          onPress={() => setViewMode('orders')}
          style={[styles.modeBtn, viewMode === 'orders' && styles.modeBtnActive]}
        >
          <Text style={[styles.modeText, viewMode === 'orders' && styles.modeTextActive]}>
            QR Requests
          </Text>
        </Pressable>
      </View>

      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          placeholder="Search transaction ID, reference, or transcript"
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
        />
      </View>

      {viewMode === 'transactions' ? (
        <View style={styles.chipsRow}>
          {DATE_RANGES.map((item) => {
            const active = range === item.key;
            return (
              <Pressable
                key={item.key}
                onPress={() => setRange(item.key)}
                style={[styles.chip, active && styles.chipActive]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {viewMode === 'transactions' ? (
        txnsQuery.isLoading ? (
          <View style={styles.center}>
            <ActivityIndicator color={theme.colors.primary} />
          </View>
        ) : (
          <FlatList
            data={txnsQuery.data ?? []}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            onRefresh={() => void txnsQuery.refetch()}
            refreshing={txnsQuery.isRefetching}
            ListEmptyComponent={
              <View style={styles.emptyCard}>
                <Text style={styles.title}>No verified transactions found</Text>
                <Text style={styles.subtitle}>
                  Verified UPI payments and recorded counter cash transactions appear here.
                </Text>
              </View>
            }
            renderItem={({ item }) => (
              <View style={styles.itemCard}>
                <View style={styles.itemLeft}>
                  <Text style={styles.amount}>{formatInrDisplay(item.amountPaise)}</Text>
                  <Text style={styles.ref}>
                    {item.paymentMethod} ·{' '}
                    {item.paymentOrder?.orderReference ?? item.providerTransactionReference ?? item.id}
                  </Text>
                  <Text style={styles.date}>
                    {new Date(item.paidAt ?? item.createdAt).toLocaleString('en-IN')}
                  </Text>
                  {item.status === 'SUCCESS' ? (
                    <Pressable
                      onPress={() => {
                        setRefundTarget(item);
                        setRefundReason('');
                        setRefundError(null);
                      }}
                      style={styles.refundLink}
                    >
                      <Text style={styles.refundLinkText}>Issue Refund</Text>
                    </Pressable>
                  ) : null}
                </View>
                <View
                  style={[
                    styles.statusPill,
                    item.status === 'REFUNDED' && styles.statusRefunded,
                  ]}
                >
                  <Text style={styles.statusText}>{item.status}</Text>
                </View>
              </View>
            )}
          />
        )
      ) : ordersQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredOrders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          onRefresh={() => void ordersQuery.refetch()}
          refreshing={ordersQuery.isRefetching}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Text style={styles.title}>No payment requests yet</Text>
              <Text style={styles.subtitle}>
                Speak an amount on Accept Pay to generate a dynamic UPI QR request.
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              style={styles.itemCard}
              onPress={() => router.push({ pathname: '/qr/[id]', params: { id: item.id } })}
            >
              <View style={styles.itemLeft}>
                <Text style={styles.amount}>{formatInrDisplay(item.amountPaise)}</Text>
                <Text style={styles.ref}>{item.orderReference}</Text>
                <Text style={styles.date}>
                  {new Date(item.createdAt).toLocaleString('en-IN')} · {item.source}
                </Text>
              </View>
              <View style={styles.statusPill}>
                <Text style={styles.statusText}>{item.status}</Text>
              </View>
            </Pressable>
          )}
        />
      )}

      <Modal visible={Boolean(refundTarget)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Refund Transaction</Text>
              <Pressable onPress={() => setRefundTarget(null)}>
                <Ionicons name="close" size={24} color={theme.colors.textPrimary} />
              </Pressable>
            </View>
            {refundTarget ? (
              <Text style={styles.subtitle}>
                Amount: {formatInrDisplay(refundTarget.amountPaise)} ({refundTarget.paymentMethod})
              </Text>
            ) : null}
            {refundError ? <Text style={styles.errorText}>{refundError}</Text> : null}
            <TextInput
              style={styles.searchInput}
              value={refundReason}
              onChangeText={setRefundReason}
              placeholder="Reason for refund (required)"
            />
            <PrimaryButton
              title="Confirm Refund"
              variant="danger"
              loading={refunding}
              onPress={() => void handleConfirmRefund()}
            />
          </View>
        </View>
      </Modal>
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
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.orange,
  },
  headerTitle: { fontSize: 20, fontWeight: '700', color: '#FFFFFF' },
  modeSwitchRow: {
    flexDirection: 'row',
    margin: theme.spacing.md,
    marginBottom: 8,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 4,
  },
  modeBtn: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: theme.radius.sm },
  modeBtnActive: { backgroundColor: theme.colors.primary },
  modeText: { fontSize: 13, fontWeight: '600', color: theme.colors.textSecondary },
  modeTextActive: { color: '#FFFFFF' },
  searchWrap: { paddingHorizontal: theme.spacing.md, paddingBottom: 8 },
  searchInput: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: theme.spacing.md,
    paddingBottom: 6,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  chipActive: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: theme.colors.textPrimary },
  chipTextActive: { color: '#FFFFFF' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: theme.spacing.md, gap: 10 },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 8,
  },
  title: { fontSize: 17, fontWeight: '700', color: theme.colors.textPrimary },
  subtitle: { fontSize: 14, lineHeight: 20, color: theme.colors.textSecondary },
  itemCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemLeft: { gap: 3, flex: 1 },
  amount: { fontSize: 18, fontWeight: '800', color: theme.colors.primary },
  ref: { fontSize: 12, fontWeight: '600', color: theme.colors.textPrimary },
  date: { fontSize: 11, color: theme.colors.textSecondary },
  refundLink: { marginTop: 4 },
  refundLinkText: { fontSize: 12, fontWeight: '700', color: theme.colors.error },
  statusPill: {
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.full,
  },
  statusRefunded: { backgroundColor: theme.colors.warningSoft },
  statusText: { fontSize: 11, fontWeight: '700', color: theme.colors.primary },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(18, 60, 46, 0.45)',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  modalCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    gap: 12,
  },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: theme.colors.textPrimary },
  errorText: { fontSize: 13, color: theme.colors.error },
});
