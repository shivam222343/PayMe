import { Ionicons } from '@expo/vector-icons';
import { formatInrDisplay } from '@payme/shared';
import { SupportedLanguage } from '@payme/types';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PaymentSuccessTick } from '../../components/PaymentSuccessTick';
import { PrimaryButton } from '../../components/PrimaryButton';
import { UpiQrCard } from '../../components/UpiQrCard';
import { theme } from '../../constants/theme';
import { ApiClientError, PaymentOrderDto, paymentsApi } from '../../services/api';
import { getMerchantSocket, SOCKET_EVENTS } from '../../services/socket';
import { announcePaymentSuccess } from '../../services/voiceFeedback';
import { useAuthStore } from '../../store/authStore';

const inFlightCreateOrders = new Map<string, Promise<PaymentOrderDto>>();

function formatCountdown(secondsLeft: number): string {
  const clamped = Math.max(0, secondsLeft);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export default function QrPaymentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const merchant = useAuthStore((s) => s.merchant);
  const params = useLocalSearchParams<{
    id: string;
    amountPaise?: string;
    transcript?: string;
    language?: SupportedLanguage;
    idempotencyKey?: string;
  }>();

  const orderId = typeof params.id === 'string' ? params.id : '';
  const initialAmountPaise = params.amountPaise ? Number.parseInt(params.amountPaise, 10) : 0;

  const [order, setOrder] = useState<PaymentOrderDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [largeQr, setLargeQr] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(300);
  const [cancelling, setCancelling] = useState(false);
  const [verifiedTxnRef, setVerifiedTxnRef] = useState<string | null>(null);
  const announcedOrderIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadOrCreate = async () => {
      setError(null);
      try {
        if (orderId === 'new') {
          if (!Number.isInteger(initialAmountPaise) || initialAmountPaise <= 0) {
            setError('Invalid payment amount.');
            setLoading(false);
            return;
          }

          const idempKey =
            typeof params.idempotencyKey === 'string' && params.idempotencyKey
              ? params.idempotencyKey
              : `voice_${Date.now()}`;

          setLoading(true);
          let pendingPromise = inFlightCreateOrders.get(idempKey);
          if (!pendingPromise) {
            pendingPromise = paymentsApi.createOrder({
              amountPaise: initialAmountPaise,
              source: 'VOICE',
              spokenTranscript: typeof params.transcript === 'string' ? params.transcript : undefined,
              spokenLanguage: params.language,
              idempotencyKey: idempKey,
            });
            inFlightCreateOrders.set(idempKey, pendingPromise);
          }

          const created = await pendingPromise;
          inFlightCreateOrders.delete(idempKey);
          if (cancelled) return;
          setOrder(created);
          void queryClient.invalidateQueries({ queryKey: ['recent-payment-orders'] });
        } else if (orderId) {
          setLoading(true);
          const fetched = await paymentsApi.getOrder(orderId);
          if (cancelled) return;
          setOrder(fetched);
        }
      } catch (err) {
        if (typeof params.idempotencyKey === 'string') {
          inFlightCreateOrders.delete(params.idempotencyKey);
        }
        if (!cancelled) {
          setError(
            err instanceof ApiClientError || err instanceof Error
              ? err.message
              : 'Unable to generate payment QR.',
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadOrCreate();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderId, params.idempotencyKey]);

  // Listen for authoritative Socket.IO payment updates + resilient status poll
  // Play success chime + announce amount in merchant's preferred language when verified
  useEffect(() => {
    if (!order || order.status !== 'SUCCESS') return;
    if (announcedOrderIdRef.current === order.id) return;
    announcedOrderIdRef.current = order.id;
    void announcePaymentSuccess(order.amountPaise, user?.preferredLanguage ?? 'EN');
  }, [order, user?.preferredLanguage]);

  useEffect(() => {
    if (!order) return;
    const isOpenOrder =
      order.status === 'PENDING' || order.status === 'CREATED' || order.status === 'PROCESSING';
    if (!isOpenOrder) return;

    const socket = getMerchantSocket();
    const onSuccess = (payload: { orderId?: string; providerTransactionReference?: string }) => {
      if (payload?.orderId === order.id) {
        setOrder((prev) => (prev ? { ...prev, status: 'SUCCESS' } : prev));
        if (payload.providerTransactionReference) {
          setVerifiedTxnRef(payload.providerTransactionReference);
        }
      }
    };
    const onFailed = (payload: { orderId?: string }) => {
      if (payload?.orderId === order.id) {
        setOrder((prev) => (prev ? { ...prev, status: 'FAILED' } : prev));
      }
    };
    const onExpired = (payload: { orderId?: string }) => {
      if (payload?.orderId === order.id) {
        setOrder((prev) => (prev ? { ...prev, status: 'EXPIRED' } : prev));
      }
    };

    socket?.on(SOCKET_EVENTS.PAYMENT_SUCCESS, onSuccess);
    socket?.on(SOCKET_EVENTS.PAYMENT_FAILED, onFailed);
    socket?.on(SOCKET_EVENTS.PAYMENT_EXPIRED, onExpired);

    const poll = setInterval(() => {
      void paymentsApi
        .getOrder(order.id)
        .then((latest) => {
          setOrder((prev) => (prev && prev.status !== latest.status ? latest : prev));
        })
        .catch(() => undefined);
    }, 10000);

    return () => {
      socket?.off(SOCKET_EVENTS.PAYMENT_SUCCESS, onSuccess);
      socket?.off(SOCKET_EVENTS.PAYMENT_FAILED, onFailed);
      socket?.off(SOCKET_EVENTS.PAYMENT_EXPIRED, onExpired);
      clearInterval(poll);
    };
  }, [order]);

  // Play success chime + announce amount in merchant's preferred language when verified
  useEffect(() => {
    if (!order || order.status !== 'SUCCESS') return;
    if (announcedOrderIdRef.current === order.id) return;
    announcedOrderIdRef.current = order.id;
    void announcePaymentSuccess(order.amountPaise, user?.preferredLanguage ?? 'EN');
  }, [order, user?.preferredLanguage]);

  useEffect(() => {
    if (!order) return;

    const updateRemaining = () => {
      const diffSec = Math.floor((new Date(order.expiresAt).getTime() - Date.now()) / 1000);
      setSecondsLeft(Math.max(0, diffSec));
      if (diffSec <= 0 && (order.status === 'PENDING' || order.status === 'CREATED')) {
        setOrder((prev) => (prev ? { ...prev, status: 'EXPIRED' } : prev));
      }
    };

    updateRemaining();
    const interval = setInterval(updateRemaining, 1000);
    return () => clearInterval(interval);
  }, [order]);

  const handleCancel = async () => {
    if (!order) return;
    setCancelling(true);
    try {
      const updated = await paymentsApi.cancelOrder(order.id);
      setOrder((prev) => (prev ? { ...prev, status: updated.status } : updated));
      void queryClient.invalidateQueries({ queryKey: ['recent-payment-orders'] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to cancel payment request.');
    } finally {
      setCancelling(false);
    }
  };

  const handleRegenerate = () => {
    const amount = order?.amountPaise ?? initialAmountPaise;
    if (!amount) return;
    router.replace({
      pathname: '/qr/[id]',
      params: {
        id: 'new',
        amountPaise: String(amount),
        transcript: order?.spokenTranscript ?? params.transcript ?? '',
        language: (order?.spokenLanguage ?? params.language ?? 'EN') as SupportedLanguage,
        idempotencyKey: `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      },
    });
  };

  const displayPaise = order?.amountPaise ?? initialAmountPaise;
  const activeStatus = order?.status ?? 'CREATING';
  const isOpen = activeStatus === 'PENDING' || activeStatus === 'CREATED';

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 20) + 12 },
        ]}
      >
        <View style={styles.amountHeader}>
          <Text style={styles.merchantName}>{merchant?.businessName ?? 'PayMe Merchant'}</Text>
          <Text style={styles.amountText}>
            {displayPaise > 0 ? formatInrDisplay(displayPaise) : '—'}
          </Text>
          {order?.spokenTranscript || params.transcript ? (
            <Text style={styles.transcriptPill}>
              Recognized: “{order?.spokenTranscript ?? params.transcript}”
            </Text>
          ) : null}
        </View>

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={styles.loadingText}>Generating dynamic UPI QR...</Text>
          </View>
        ) : error ? (
          <View style={styles.errorCard}>
            <Ionicons name="alert-circle" size={36} color={theme.colors.error} />
            <Text style={styles.errorText}>{error}</Text>
            <PrimaryButton title="Back to Voice Screen" onPress={() => router.replace('/(tabs)')} />
          </View>
        ) : order && activeStatus === 'SUCCESS' ? (
          <View style={styles.successCard}>
            <PaymentSuccessTick size={108} />
            <Text style={styles.successTitle}>Payment Verified!</Text>
            <Text style={styles.successSub}>
              {formatInrDisplay(order.amountPaise)} received via {order.orderReference}
            </Text>
            {verifiedTxnRef ? (
              <Text style={styles.metaRow}>Provider Ref: {verifiedTxnRef}</Text>
            ) : null}
            <View style={styles.actions}>
              <PrimaryButton title="Accept Next Payment" onPress={() => router.replace('/(tabs)')} />
              <PrimaryButton
                title="View History"
                variant="secondary"
                onPress={() => router.replace('/(tabs)/history')}
              />
            </View>
          </View>
        ) : order ? (
          <View style={styles.qrSection}>
            <View style={styles.statusRow}>
              <View
                style={[
                  styles.statusBadge,
                  (activeStatus === 'EXPIRED' ||
                    activeStatus === 'CANCELLED' ||
                    activeStatus === 'FAILED') &&
                    styles.badgeMuted,
                ]}
              >
                <Text style={styles.statusBadgeText}>{activeStatus}</Text>
              </View>
              {isOpen ? (
                <Text style={styles.timerText}>Expires in {formatCountdown(secondsLeft)}</Text>
              ) : null}
            </View>

            <UpiQrCard value={order.upiUri} size={largeQr ? 300 : 220} />

            <Pressable style={styles.zoomBtn} onPress={() => setLargeQr((v) => !v)}>
              <Ionicons
                name={largeQr ? 'contract-outline' : 'expand-outline'}
                size={18}
                color={theme.colors.primary}
              />
              <Text style={styles.zoomText}>
                {largeQr ? 'Standard QR Size' : 'Increase QR Size'}
              </Text>
            </Pressable>

            <View style={styles.metaBox}>
              <Text style={styles.metaRow}>
                UPI ID: <Text style={styles.metaBold}>{merchant?.activePaymentAccount?.upiId ?? '—'}</Text>
              </Text>
              <Text style={styles.metaRow}>
                Reference: <Text style={styles.metaBold}>{order.orderReference}</Text>
              </Text>
            </View>

            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>
                {order.verificationMode === 'UNVERIFIED_DEV_QR'
                  ? 'Direct UPI QR mode: automatic payment verification requires an authorized payment provider integration.'
                  : 'Waiting for authoritative provider confirmation.'}
              </Text>
            </View>

            <View style={styles.actions}>
              {activeStatus === 'EXPIRED' ? (
                <PrimaryButton title="Regenerate QR" onPress={handleRegenerate} />
              ) : null}
              <PrimaryButton title="Speak New Amount" onPress={() => router.replace('/(tabs)')} />
              {isOpen ? (
                <PrimaryButton
                  title="Cancel Request"
                  variant="danger"
                  loading={cancelling}
                  onPress={() => void handleCancel()}
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  content: { padding: theme.spacing.lg, gap: 18, alignItems: 'center' },
  amountHeader: { alignItems: 'center', gap: 6, width: '100%' },
  merchantName: { fontSize: 15, fontWeight: '600', color: theme.colors.textSecondary },
  amountText: { fontSize: 44, fontWeight: '800', color: theme.colors.primary },
  transcriptPill: {
    fontSize: 13,
    color: theme.colors.secondary,
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: theme.radius.full,
  },
  loadingCard: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  loadingText: { fontSize: 15, fontWeight: '600', color: theme.colors.textSecondary },
  errorCard: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: theme.colors.error,
  },
  errorText: { fontSize: 14, color: theme.colors.error, textAlign: 'center' },
  successCard: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderColor: theme.colors.accent,
  },
  successTitle: { fontSize: 24, fontWeight: '800', color: theme.colors.primary },
  successSub: { fontSize: 15, color: theme.colors.textSecondary, textAlign: 'center' },
  qrSection: { width: '100%', alignItems: 'center', gap: 14 },
  statusRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusBadge: {
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
  },
  badgeMuted: { backgroundColor: theme.colors.errorSoft },
  statusBadgeText: { fontSize: 12, fontWeight: '700', color: theme.colors.primary },
  timerText: { fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary },
  zoomBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  zoomText: { fontSize: 13, fontWeight: '600', color: theme.colors.primary },
  metaBox: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: 14,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 4,
  },
  metaRow: { fontSize: 13, color: theme.colors.textSecondary },
  metaBold: { fontWeight: '700', color: theme.colors.textPrimary },
  noticeBox: {
    width: '100%',
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  noticeText: { fontSize: 12, color: theme.colors.textPrimary, textAlign: 'center', lineHeight: 17 },
  actions: { width: '100%', gap: 10 },
});
