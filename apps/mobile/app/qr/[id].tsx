import { Ionicons } from '@expo/vector-icons';
import { formatInrDisplay } from '@payme/shared';
import { SupportedLanguage } from '@payme/types';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PaymentSuccessTick } from '../../components/PaymentSuccessTick';
import { PrimaryButton } from '../../components/PrimaryButton';
import { UpiQrCard, UpiQrCardHandle } from '../../components/UpiQrCard';
import { theme } from '../../constants/theme';
import { ApiClientError, PaymentOrderDto, paymentsApi } from '../../services/api';
import {
  shareOnWhatsApp,
  shareQrMessageOnly,
  shareQrWithImageAndExpiry,
} from '../../services/qrShare';
import {
  getPaymentListenerStatus,
  openNotificationAccessSettings,
  PaymentListenerStatus,
  requestAndroidSmsPermissions,
  scanRecentInboxForOrder,
  setActivePaymentOrderId,
  subscribeToVerifiedPayments,
} from '../../services/paymentMessageListener';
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
  const [confirmingManual, setConfirmingManual] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [verifiedTxnRef, setVerifiedTxnRef] = useState<string | null>(null);
  const [shouldAutoRedirectHome, setShouldAutoRedirectHome] = useState(false);
  const [listenerStatus, setListenerStatus] = useState<PaymentListenerStatus>({
    available: false,
    smsGranted: false,
    notificationEnabled: false,
  });
  const announcedOrderIdRef = useRef<string | null>(null);
  const qrCardRef = useRef<UpiQrCardHandle>(null);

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
  useEffect(() => {
    if (!order) return;
    const isOpenOrder =
      order.status === 'PENDING' || order.status === 'CREATED' || order.status === 'PROCESSING';
    if (!isOpenOrder) return;

    const socket = getMerchantSocket();
    const onSuccess = (payload: { orderId?: string; providerTransactionReference?: string }) => {
      if (payload?.orderId === order.id) {
        setOrder((prev) => (prev ? { ...prev, status: 'SUCCESS' } : prev));
        setShouldAutoRedirectHome(true);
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
          setOrder((prev) => {
            if (prev && prev.status !== latest.status) {
              if (latest.status === 'SUCCESS') {
                setShouldAutoRedirectHome(true);
              }
              return latest;
            }
            return prev;
          });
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

  // Listen to native Android SMS + UPI app notifications while open
  useEffect(() => {
    const refreshStatus = () => {
      void getPaymentListenerStatus().then(setListenerStatus);
    };
    refreshStatus();

    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refreshStatus();
      }
    });

    return () => {
      appStateSub.remove();
    };
  }, []);

  useEffect(() => {
    if (!order) return;
    const isOrderOpen =
      order.status === 'PENDING' || order.status === 'CREATED' || order.status === 'PROCESSING';
    if (!isOrderOpen) {
      setActivePaymentOrderId(null);
      return;
    }

    setActivePaymentOrderId(order.id);

    const handleVerified = (result: {
      order: PaymentOrderDto | null;
      parsed: { utrReference: string | null; sourceApp: string };
    }) => {
      if (!result.order || result.order.id !== order.id) return;
      setShouldAutoRedirectHome(true);
      setOrder(result.order);
      if (result.parsed.utrReference) {
        setVerifiedTxnRef(`UTR_${result.parsed.utrReference}`);
      } else {
        setVerifiedTxnRef(`${result.parsed.sourceApp}_${order.orderReference}`);
      }
      void queryClient.invalidateQueries({ queryKey: ['recent-payment-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['payment-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions-history'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    const unsubscribe = subscribeToVerifiedPayments(handleVerified);

    // Poll recent SMS inbox every 2.5s while open in case OEM throttles SMS broadcast delivery
    void scanRecentInboxForOrder(order.id, order.createdAt);
    const inboxPoll = setInterval(() => {
      void scanRecentInboxForOrder(order.id, order.createdAt);
    }, 2500);

    return () => {
      setActivePaymentOrderId(null);
      unsubscribe();
      clearInterval(inboxPoll);
    };
  }, [order?.id, order?.status, order?.createdAt, queryClient]);

  // Play success chime + announce amount, then redirect to Home once tick & speech finish
  useEffect(() => {
    if (!order || order.status !== 'SUCCESS') return;
    if (announcedOrderIdRef.current === order.id) return;
    announcedOrderIdRef.current = order.id;

    let cancelled = false;
    const minTickDurationMs = 1200;

    const runSuccessFeedbackAndRedirect = async () => {
      await Promise.all([
        announcePaymentSuccess(order.amountPaise, user?.preferredLanguage ?? 'EN'),
        new Promise<void>((resolve) => setTimeout(resolve, minTickDurationMs)),
      ]);

      if (cancelled || !shouldAutoRedirectHome) return;

      await new Promise<void>((resolve) => setTimeout(resolve, 250));
      if (!cancelled) {
        router.replace('/(tabs)');
      }
    };

    void runSuccessFeedbackAndRedirect();

    return () => {
      cancelled = true;
    };
  }, [order?.id, order?.status, order?.amountPaise, shouldAutoRedirectHome, user?.preferredLanguage, router]);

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

  const handleManualConfirmDone = async () => {
    if (!order) return;
    setConfirmingManual(true);
    try {
      const updated = await paymentsApi.confirmManualOrder(order.id);
      setShouldAutoRedirectHome(true);
      setOrder((prev) => (prev ? { ...prev, status: updated.status } : updated));
      setVerifiedTxnRef(`MANUAL_${order.orderReference}`);
      void queryClient.invalidateQueries({ queryKey: ['recent-payment-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['payment-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions-history'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to confirm payment.');
    } finally {
      setConfirmingManual(false);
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

  const buildSharePayload = () => {
    if (!order) return null;
    return {
      businessName: merchant?.businessName ?? 'PayMe Merchant',
      amountFormatted: formatInrDisplay(order.amountPaise),
      upiId: merchant?.activePaymentAccount?.upiId ?? null,
      orderReference: order.orderReference,
      expiresAt: order.expiresAt,
      secondsLeft,
      upiUri: order.upiUri,
    };
  };

  const handleShareQr = async () => {
    const payload = buildSharePayload();
    if (!payload) return;
    setSharing(true);
    setShareNotice(null);
    try {
      const notice = await shareQrWithImageAndExpiry(
        payload,
        () => qrCardRef.current?.toPngBase64() ?? Promise.resolve(null),
      );
      setShareNotice(notice);
    } catch (err) {
      setShareNotice(err instanceof Error ? err.message : 'Unable to share QR code.');
    } finally {
      setSharing(false);
    }
  };

  const handleShareMessage = async () => {
    const payload = buildSharePayload();
    if (!payload) return;
    setSharing(true);
    setShareNotice(null);
    try {
      const notice = await shareQrMessageOnly(payload);
      setShareNotice(notice);
    } catch (err) {
      setShareNotice(err instanceof Error ? err.message : 'Unable to share payment message.');
    } finally {
      setSharing(false);
    }
  };

  const handleShareWhatsApp = async () => {
    const payload = buildSharePayload();
    if (!payload) return;
    setSharing(true);
    setShareNotice(null);
    try {
      await shareOnWhatsApp(payload);
    } catch (err) {
      setShareNotice(err instanceof Error ? err.message : 'Unable to open WhatsApp.');
    } finally {
      setSharing(false);
    }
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
            {shouldAutoRedirectHome ? (
              <Text style={styles.redirectHint}>Returning to Home...</Text>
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

            <UpiQrCard ref={qrCardRef} value={order.upiUri} size={largeQr ? 300 : 220} />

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

            {isOpen && secondsLeft > 0 ? (
              <>
                <View style={styles.shareRow}>
                  <Pressable
                    style={[styles.shareBtn, styles.shareBtnPrimary, sharing && styles.shareBtnDisabled]}
                    disabled={sharing}
                    onPress={() => void handleShareQr()}
                  >
                    <Ionicons name="share-social-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.shareBtnPrimaryText}>Share QR</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.shareBtn, styles.shareBtnWhatsApp, sharing && styles.shareBtnDisabled]}
                    disabled={sharing}
                    onPress={() => void handleShareWhatsApp()}
                  >
                    <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                    <Text style={styles.shareBtnPrimaryText}>WhatsApp</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.shareBtn, styles.shareBtnSecondary, sharing && styles.shareBtnDisabled]}
                    disabled={sharing}
                    onPress={() => void handleShareMessage()}
                  >
                    <Ionicons name="chatbubble-ellipses-outline" size={16} color="#FFFFFF" />
                    <Text style={styles.shareBtnPrimaryText}>Message</Text>
                  </Pressable>
                </View>
                {shareNotice ? <Text style={styles.shareNotice}>{shareNotice}</Text> : null}
              </>
            ) : null}

            <View style={styles.metaBox}>
              <Text style={styles.metaRow}>
                UPI ID: <Text style={styles.metaBold}>{merchant?.activePaymentAccount?.upiId ?? '—'}</Text>
              </Text>
              <Text style={styles.metaRow}>
                Reference: <Text style={styles.metaBold}>{order.orderReference}</Text>
              </Text>
            </View>

            <View style={styles.noticeBox}>
              {listenerStatus.available ? (
                <View style={styles.listenerStatusWrap}>
                  <Text style={styles.listenerStatusTitle}>
                    {listenerStatus.smsGranted && listenerStatus.notificationEnabled
                      ? 'Auto-Verifying: Listening to Bank SMS & UPI App Alerts'
                      : 'Auto-Verify Setup (Reads Bank SMS & Paytm/PhonePe/GPay Alerts)'}
                  </Text>
                  <View style={styles.listenerChipsRow}>
                    <Pressable
                      style={[
                        styles.listenerChip,
                        listenerStatus.smsGranted && styles.listenerChipActive,
                      ]}
                      onPress={() => {
                        void requestAndroidSmsPermissions().then(() =>
                          getPaymentListenerStatus().then(setListenerStatus),
                        );
                      }}
                    >
                      <Ionicons
                        name={listenerStatus.smsGranted ? 'checkmark-circle' : 'mail-unread-outline'}
                        size={14}
                        color={listenerStatus.smsGranted ? '#15803D' : '#9A3412'}
                      />
                      <Text
                        style={[
                          styles.listenerChipText,
                          listenerStatus.smsGranted && styles.listenerChipTextActive,
                        ]}
                      >
                        {listenerStatus.smsGranted ? 'Bank SMS On' : 'Enable SMS'}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={[
                        styles.listenerChip,
                        listenerStatus.notificationEnabled && styles.listenerChipActive,
                      ]}
                      onPress={() => {
                        if (!listenerStatus.notificationEnabled) {
                          void openNotificationAccessSettings();
                        }
                      }}
                    >
                      <Ionicons
                        name={
                          listenerStatus.notificationEnabled
                            ? 'checkmark-circle'
                            : 'notifications-outline'
                        }
                        size={14}
                        color={listenerStatus.notificationEnabled ? '#15803D' : '#9A3412'}
                      />
                      <Text
                        style={[
                          styles.listenerChipText,
                          listenerStatus.notificationEnabled && styles.listenerChipTextActive,
                        ]}
                      >
                        {listenerStatus.notificationEnabled ? 'App Alerts On' : 'Enable App Alerts'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Text style={styles.noticeText}>
                  {Platform.OS === 'android'
                    ? 'Live SMS & UPI notification auto-verify requires the PayMe Android APK build. You can still tap Done below after seeing customer confirmation.'
                    : 'Waiting for payment confirmation. Use Done below after viewing customer payment if no gateway webhook is configured.'}
                </Text>
              )}
            </View>

            <View style={styles.actions}>
              {isOpen || activeStatus === 'EXPIRED' ? (
                <Pressable
                  style={({ pressed }) => [
                    styles.doneBtn,
                    confirmingManual && styles.shareBtnDisabled,
                    pressed && styles.doneBtnPressed,
                  ]}
                  disabled={confirmingManual || cancelling}
                  onPress={() => void handleManualConfirmDone()}
                >
                  {confirmingManual ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle-outline" size={20} color="#FFFFFF" />
                      <Text style={styles.doneBtnText}>Done — Payment Received</Text>
                    </>
                  )}
                </Pressable>
              ) : null}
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
  redirectHint: { fontSize: 13, fontWeight: '700', color: theme.colors.accent },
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
  shareRow: {
    width: '100%',
    flexDirection: 'row',
    gap: 8,
  },
  shareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: theme.radius.md,
  },
  shareBtnPrimary: {
    backgroundColor: '#F97316',
  },
  shareBtnWhatsApp: {
    backgroundColor: '#1E9E49',
  },
  shareBtnSecondary: {
    backgroundColor: '#123C2E',
  },
  shareBtnDisabled: {
    opacity: 0.6,
  },
  shareBtnPrimaryText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  shareNotice: {
    fontSize: 11,
    fontWeight: '600',
    color: theme.colors.secondary,
    textAlign: 'center',
  },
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
  listenerStatusWrap: { gap: 8, alignItems: 'center' },
  listenerStatusTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.primary,
    textAlign: 'center',
  },
  listenerChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  listenerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: theme.colors.orange,
  },
  listenerChipActive: {
    backgroundColor: '#DCFCE7',
    borderColor: '#16A34A',
  },
  listenerChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9A3412',
  },
  listenerChipTextActive: {
    color: '#15803D',
  },
  actions: { width: '100%', gap: 10 },
  doneBtn: {
    minHeight: 54,
    borderRadius: theme.radius.md,
    backgroundColor: '#1E9E49',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: theme.spacing.lg,
  },
  doneBtnPressed: {
    opacity: 0.88,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
