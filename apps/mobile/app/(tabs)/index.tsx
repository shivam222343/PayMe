import { Ionicons } from '@expo/vector-icons';
import {
  formatInrDisplay,
  inrStringToPaise,
  normalizeAmountToInr,
  parseVoiceAmount,
} from '@payme/shared';
import { SupportedLanguage } from '@payme/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PayMeLogo } from '../../components/PayMeLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { VoiceWaveform } from '../../components/VoiceWaveform';
import { UI_COPY } from '../../constants/i18n';
import { theme } from '../../constants/theme';
import { speechRecognitionService } from '../../features/voice/speechRecognitionService';
import { VoiceFlowState } from '../../features/voice/voicePaymentController';
import { ApiClientError, notificationsApi, paymentsApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

const VOICE_SAMPLES = ['80 rupees', '150 rupees', 'डेढ़ सौ रुपये', 'दीडशे रुपये'];

export default function HomeVoiceScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const merchant = useAuthStore((s) => s.merchant);
  const lang: SupportedLanguage = user?.preferredLanguage ?? 'EN';
  const copy = UI_COPY[lang];

  const [flowState, setFlowState] = useState<VoiceFlowState>('IDLE');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [manualPhrase, setManualPhrase] = useState('');
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);

  const [cashModalOpen, setCashModalOpen] = useState(false);
  const [cashAmount, setCashAmount] = useState('');
  const [cashNote, setCashNote] = useState('');
  const [cashError, setCashError] = useState<string | null>(null);
  const [savingCash, setSavingCash] = useState(false);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.list(),
    enabled: Boolean(merchant),
  });

  const summaryQuery = useQuery({
    queryKey: ['payment-summary'],
    queryFn: () => paymentsApi.getSummary(),
    enabled: Boolean(merchant),
  });

  const ordersQuery = useQuery({
    queryKey: ['recent-payment-orders'],
    queryFn: () => paymentsApi.listOrders(1, 5),
    enabled: Boolean(merchant),
  });

  useEffect(() => {
    return () => {
      speechRecognitionService.stopListening();
    };
  }, []);

  const unreadCount = (notificationsQuery.data ?? []).filter((n) => !n.isRead).length;
  const activeUpi = merchant?.activePaymentAccount?.upiId;
  const todaySummary = summaryQuery.data?.today;

  const navigateInstantToQr = (
    amountPaise: number,
    transcript: string,
    detectedLanguage: SupportedLanguage,
  ) => {
    speechRecognitionService.stopListening();
    setFlowState('IDLE');
    setInterimTranscript('');
    setSpeechNotice(null);
    setErrorMessage(null);

    const idempotencyKey = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    router.push({
      pathname: '/qr/[id]',
      params: {
        id: 'new',
        amountPaise: String(amountPaise),
        transcript,
        language: detectedLanguage,
        idempotencyKey,
      },
    });
  };

  const handleManualOrSamplePhrase = (phrase: string) => {
    const parsed = parseVoiceAmount(phrase, lang);
    if (!parsed.success || parsed.amountPaise === undefined) {
      setErrorMessage(parsed.errorMessage ?? 'Speak or enter a valid number amount.');
      return;
    }
    const normalized = normalizeAmountToInr(parsed.amountPaise);
    if (!normalized.valid || normalized.amountPaise === undefined) {
      setErrorMessage(normalized.errorMessage ?? 'Amount outside allowed UPI limits.');
      return;
    }
    navigateInstantToQr(normalized.amountPaise, phrase.trim(), parsed.language);
  };

  const handleTapMic = async () => {
    if (!activeUpi) {
      setErrorMessage('Please configure your Merchant UPI ID in Settings first.');
      setFlowState('ERROR');
      return;
    }

    if (flowState === 'LISTENING') {
      speechRecognitionService.stopListening();
      setFlowState('IDLE');
      setSpeechNotice(null);
      return;
    }

    setErrorMessage(null);
    setSpeechNotice(null);
    setInterimTranscript('');
    setManualPhrase('');
    setFlowState('LISTENING');

    const capability = speechRecognitionService.getCapability();
    if (capability === 'MANUAL_TRANSCRIPT_FALLBACK') {
      const granted = await speechRecognitionService.requestMicrophonePermission();
      if (!granted) {
        setFlowState('ERROR');
        setErrorMessage('Microphone permission denied. Please enable microphone access.');
        return;
      }
      setShowManualFallback(true);
      setSpeechNotice(
        'Native speech-to-text requires a custom dev build; speak a number on Chrome/Edge Web or test a phrase below.',
      );
      return;
    }

    setShowManualFallback(false);
    await speechRecognitionService.startListening(lang, {
      onInterimResult: (text) => setInterimTranscript(text),
      onIgnoredNonNumber: (text) => {
        setSpeechNotice(`Ignored non-number speech (“${text}”). Speak an amount...`);
      },
      onNumberDetected: ({ transcript, parsed, amountPaise }) => {
        navigateInstantToQr(amountPaise, transcript, parsed.language);
      },
      onError: (code, msg) => {
        setFlowState('ERROR');
        setErrorMessage(msg);
        if (code === 'NOT_SUPPORTED') {
          setShowManualFallback(true);
        }
      },
      onEnd: () => {
        setFlowState((prev) => (prev === 'LISTENING' ? 'IDLE' : prev));
      },
    });
  };

  const handleSaveCash = async () => {
    setCashError(null);
    let amountPaise = 0;
    try {
      amountPaise = inrStringToPaise(cashAmount);
    } catch {
      setCashError('Enter a valid amount in INR (e.g. 150).');
      return;
    }

    const normalized = normalizeAmountToInr(amountPaise);
    if (!normalized.valid || normalized.amountPaise === undefined) {
      setCashError(normalized.errorMessage ?? 'Amount outside valid range.');
      return;
    }

    setSavingCash(true);
    try {
      await paymentsApi.recordCash({
        amountPaise: normalized.amountPaise,
        description: cashNote.trim() || undefined,
      });
      setCashModalOpen(false);
      setCashAmount('');
      setCashNote('');
      void queryClient.invalidateQueries({ queryKey: ['payment-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions-history'] });
    } catch (err) {
      setCashError(err instanceof ApiClientError ? err.message : 'Unable to record cash payment.');
    } finally {
      setSavingCash(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeTop} edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <PayMeLogo light compact />
        <Pressable
          onPress={() => router.push('/notifications/index')}
          style={styles.bellButton}
          accessibilityLabel="Notifications"
        >
          <Ionicons name="notifications-outline" size={22} color="#FFFFFF" />
          {unreadCount > 0 ? <View style={styles.unreadDot} /> : null}
        </Pressable>
      </View>

      <View style={styles.body}>
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <View style={styles.greetingBlock}>
          <Text style={styles.greetingText}>
            {copy.greeting}, {user?.name ?? 'Merchant'}
          </Text>
          <Text style={styles.shopMeta}>
            {merchant?.businessName ?? 'Shop Setup Pending'} ·{' '}
            {activeUpi ? `UPI: ${activeUpi}` : 'Configure UPI ID in Settings'}
          </Text>
        </View>

        <View style={styles.collectionCard}>
          <View style={styles.collectionTopRow}>
            <View>
              <Text style={styles.collectionLabel}>{copy.todayCollection}</Text>
              <Text style={styles.collectionAmount}>
                {formatInrDisplay(todaySummary?.netCollectedPaise ?? 0)}
              </Text>
            </View>
            <Pressable style={styles.cashPillBtn} onPress={() => setCashModalOpen(true)}>
              <Ionicons name="cash-outline" size={16} color={theme.colors.primary} />
              <Text style={styles.cashPillText}>+ Record Cash</Text>
            </Pressable>
          </View>
          <Text style={styles.collectionNote}>
            UPI {formatInrDisplay(todaySummary?.upiGrossPaise ?? 0)} · Cash{' '}
            {formatInrDisplay(todaySummary?.cashGrossPaise ?? 0)} ·{' '}
            {todaySummary?.successCount ?? 0} verified txns
          </Text>
        </View>

        <View style={styles.voicePanel}>
          <Pressable
            onPress={() => void handleTapMic()}
            style={({ pressed }) => [
              styles.micOuterRing,
              flowState === 'LISTENING' && styles.micOuterListening,
              pressed && styles.micPressed,
            ]}
            accessibilityLabel="Tap to speak payment amount"
          >
            <View
              style={[
                styles.micInnerCircle,
                flowState === 'LISTENING' && styles.micInnerListening,
              ]}
            >
              <Ionicons
                name={flowState === 'LISTENING' ? 'stop' : 'mic'}
                size={52}
                color="#FFFFFF"
              />
            </View>
          </Pressable>

          {flowState === 'LISTENING' ? (
            <View style={styles.listeningBox}>
              <VoiceWaveform active />
              <Text style={styles.micHeading}>Listening for number ({lang})...</Text>
              {interimTranscript ? (
                <Text style={styles.transcriptPreview}>“{interimTranscript}”</Text>
              ) : null}
              {speechNotice ? <Text style={styles.noticeText}>{speechNotice}</Text> : null}

              {showManualFallback ? (
                <>
                  <View style={styles.phraseRow}>
                    <TextInput
                      style={styles.phraseInput}
                      value={manualPhrase}
                      onChangeText={setManualPhrase}
                      placeholder='e.g. "150" or "दीडशे रुपये"'
                    />
                    <Pressable
                      style={styles.parseBtn}
                      onPress={() => handleManualOrSamplePhrase(manualPhrase)}
                    >
                      <Text style={styles.parseBtnText}>Go</Text>
                    </Pressable>
                  </View>

                  <View style={styles.samplesWrap}>
                    {VOICE_SAMPLES.map((sample) => (
                      <Pressable
                        key={sample}
                        style={styles.sampleChip}
                        onPress={() => handleManualOrSamplePhrase(sample)}
                      >
                        <Text style={styles.sampleText}>{sample}</Text>
                      </Pressable>
                    ))}
                  </View>
                </>
              ) : null}

              <Pressable onPress={() => void handleTapMic()}>
                <Text style={styles.cancelLink}>Stop Listening</Text>
              </Pressable>
            </View>
          ) : (
            <>
              <Text style={styles.micHeading}>{copy.tapToSpeak}</Text>
              <Text style={styles.micSubtext}>
                Numbers only · Instant QR on new screen ({lang})
              </Text>
            </>
          )}

          {errorMessage ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorText}>{errorMessage}</Text>
              {!activeUpi ? (
                <Pressable onPress={() => router.push('/(tabs)/settings')}>
                  <Text style={styles.inlineAction}>Open UPI Settings</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Recent Payment Requests</Text>
          {(ordersQuery.data ?? []).length === 0 ? (
            <Text style={styles.emptyText}>{copy.noTransactionsYet}</Text>
          ) : (
            (ordersQuery.data ?? []).map((order) => (
              <Pressable
                key={order.id}
                style={styles.orderRow}
                onPress={() =>
                  router.push({
                    pathname: '/qr/[id]',
                    params: { id: order.id },
                  })
                }
              >
                <View>
                  <Text style={styles.orderRowAmount}>{formatInrDisplay(order.amountPaise)}</Text>
                  <Text style={styles.orderRowMeta}>
                    {order.orderReference} · {order.source}
                  </Text>
                </View>
                <Text style={styles.orderStatusBadge}>{order.status}</Text>
              </Pressable>
            ))
          )}
        </View>
      </ScrollView>
      </View>

      {/* Record Cash Modal */}
      <Modal visible={cashModalOpen} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Record Cash Collection</Text>
              <Pressable onPress={() => setCashModalOpen(false)}>
                <Ionicons name="close" size={24} color={theme.colors.textPrimary} />
              </Pressable>
            </View>
            {cashError ? <Text style={styles.errorText}>{cashError}</Text> : null}
            <TextInput
              style={styles.modalInput}
              value={cashAmount}
              onChangeText={setCashAmount}
              placeholder="Amount in INR (e.g. 150)"
              keyboardType="decimal-pad"
            />
            <TextInput
              style={styles.modalInput}
              value={cashNote}
              onChangeText={setCashNote}
              placeholder="Optional note (e.g. Counter sale)"
            />
            <PrimaryButton
              title="Save Cash Collection"
              loading={savingCash}
              onPress={() => void handleSaveCash()}
            />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeTop: { flex: 1, backgroundColor: theme.colors.primary },
  body: { flex: 1, backgroundColor: theme.colors.background },
  topBar: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bellButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadDot: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.colors.accent,
  },
  scrollContent: { padding: theme.spacing.lg, gap: 16, paddingBottom: 36 },
  greetingBlock: { gap: 4 },
  greetingText: { fontSize: 22, fontWeight: '700', color: theme.colors.textPrimary },
  shopMeta: { fontSize: 13, color: theme.colors.textSecondary },
  collectionCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 6,
  },
  collectionTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  collectionLabel: { fontSize: 13, fontWeight: '600', color: theme.colors.textSecondary },
  collectionAmount: { fontSize: 32, fontWeight: '800', color: theme.colors.primary, marginTop: 2 },
  collectionNote: { fontSize: 12, color: theme.colors.textSecondary },
  cashPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: theme.radius.full,
  },
  cashPillText: { fontSize: 12, fontWeight: '700', color: theme.colors.primary },
  voicePanel: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  micOuterRing: {
    width: 152,
    height: 152,
    borderRadius: 76,
    backgroundColor: theme.colors.successSoft,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: theme.colors.accent,
  },
  micOuterListening: { borderColor: theme.colors.primary, backgroundColor: '#D6F2E4' },
  micPressed: { transform: [{ scale: 0.96 }] },
  micInnerCircle: {
    width: 118,
    height: 118,
    borderRadius: 59,
    backgroundColor: theme.colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micInnerListening: { backgroundColor: theme.colors.secondary },
  micHeading: { fontSize: 18, fontWeight: '700', color: theme.colors.textPrimary },
  micSubtext: { fontSize: 13, color: theme.colors.textSecondary, textAlign: 'center' },
  listeningBox: {
    width: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    gap: 10,
  },
  transcriptPreview: { fontSize: 16, fontWeight: '600', color: theme.colors.primary },
  noticeText: { fontSize: 12, color: theme.colors.textSecondary, textAlign: 'center' },
  phraseRow: { flexDirection: 'row', gap: 8, width: '100%' },
  phraseInput: {
    flex: 1,
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  parseBtn: {
    backgroundColor: theme.colors.primary,
    borderRadius: theme.radius.md,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  parseBtnText: { color: '#FFFFFF', fontWeight: '600', fontSize: 14 },
  samplesWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  sampleChip: {
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
  },
  sampleText: { fontSize: 12, fontWeight: '600', color: theme.colors.primary },
  cancelLink: { color: theme.colors.error, fontWeight: '600', fontSize: 13, paddingVertical: 4 },
  errorBanner: {
    width: '100%',
    backgroundColor: theme.colors.errorSoft,
    borderWidth: 1,
    borderColor: theme.colors.error,
    borderRadius: theme.radius.md,
    padding: 12,
    gap: 6,
  },
  errorText: { fontSize: 13, color: theme.colors.error },
  inlineAction: { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
  sectionCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 10,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary },
  emptyText: { fontSize: 13, color: theme.colors.textSecondary },
  orderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  orderRowAmount: { fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary },
  orderRowMeta: { fontSize: 12, color: theme.colors.textSecondary },
  orderStatusBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: theme.colors.secondary,
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: theme.radius.sm,
  },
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
  modalInput: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  notifItem: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: theme.colors.border },
  notifUnread: { backgroundColor: theme.colors.successSoft, paddingHorizontal: 8, borderRadius: 8 },
  notifTitle: { fontSize: 14, fontWeight: '700', color: theme.colors.textPrimary },
  notifMessage: { fontSize: 13, color: theme.colors.textSecondary, marginTop: 2 },
});
