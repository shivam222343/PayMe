import { SupportedLanguage } from '@payme/types';
import { upiIdSchema } from '@payme/validation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PrimaryButton } from '../../components/PrimaryButton';
import { LANGUAGE_LABELS } from '../../constants/i18n';
import { theme } from '../../constants/theme';
import { ApiClientError, authApi, merchantApi } from '../../services/api';
import {
  getPaymentListenerStatus,
  openAppPermissionsSettings,
  openNotificationAccessSettings,
  PaymentListenerStatus,
  requestAndroidSmsPermissions,
} from '../../services/paymentMessageListener';
import { useAuthStore } from '../../store/authStore';

const LANGUAGES: SupportedLanguage[] = ['EN', 'HI', 'MR'];

export default function SettingsTabScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const merchant = useAuthStore((s) => s.merchant);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  const setProfile = useAuthStore((s) => s.setProfile);
  const clearSession = useAuthStore((s) => s.clearSession);
  const queryClient = useQueryClient();

  const [upiInput, setUpiInput] = useState(merchant?.activePaymentAccount?.upiId ?? '');
  const [groqKeyInput, setGroqKeyInput] = useState('');
  const [savingGroq, setSavingGroq] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);
  const [listenerStatus, setListenerStatus] = useState<PaymentListenerStatus>({
    available: false,
    smsGranted: false,
    notificationEnabled: false,
  });

  useEffect(() => {
    const syncStatus = () => {
      void getPaymentListenerStatus().then(setListenerStatus);
    };
    syncStatus();
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') syncStatus();
    });
    return () => sub.remove();
  }, []);

  const voiceSettingsQuery = useQuery({
    queryKey: ['merchant-voice-settings'],
    queryFn: () => merchantApi.getVoiceSettings(),
    enabled: Boolean(merchant),
  });

  const handleSaveGroqKey = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const trimmed = groqKeyInput.trim();
    if (trimmed.length < 10) {
      setErrorMessage('Enter a valid Groq API key (e.g. gsk_...).');
      return;
    }

    setSavingGroq(true);
    try {
      const updated = await merchantApi.setVoiceSettings(trimmed);
      queryClient.setQueryData(['merchant-voice-settings'], updated);
      setGroqKeyInput('');
      setStatusMessage('Saved your account Groq API key for Android voice recognition.');
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to save Groq API key.');
    } finally {
      setSavingGroq(false);
    }
  };

  const handleClearGroqKey = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setSavingGroq(true);
    try {
      const updated = await merchantApi.clearVoiceSettings();
      queryClient.setQueryData(['merchant-voice-settings'], updated);
      setStatusMessage(
        updated.adminKeyConfigured
          ? 'Custom Groq key removed. Now using Admin default Groq API key on Android.'
          : 'Custom Groq key removed.',
      );
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to clear Groq API key.');
    } finally {
      setSavingGroq(false);
    }
  };

  const handleLanguageChange = async (lang: SupportedLanguage) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await merchantApi.updateProfile({ preferredLanguage: lang });
      const profile = await authApi.me();
      setProfile(profile.user, profile.merchant);
      setStatusMessage(`Language updated to ${LANGUAGE_LABELS[lang]}.`);
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Failed to update language.');
    }
  };

  const handleSaveUpi = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const parsed = upiIdSchema.safeParse(upiInput);
    if (!parsed.success) {
      setErrorMessage(parsed.error.errors[0]?.message ?? 'Enter a valid UPI ID.');
      return;
    }

    setSaving(true);
    try {
      await merchantApi.configurePaymentAccount({
        upiId: parsed.data,
        provider: 'direct_upi_dev',
      });
      const profile = await authApi.me();
      setProfile(profile.user, profile.merchant);
      setStatusMessage('Merchant UPI ID updated (dev QR configuration).');
    } catch (err) {
      setErrorMessage(err instanceof ApiClientError ? err.message : 'Unable to save UPI ID.');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    try {
      await authApi.logout(refreshToken);
    } catch {
      // Best-effort server revocation
    } finally {
      await clearSession();
      router.replace('/onboarding');
    }
  };

  return (
    <SafeAreaView style={styles.safeTop} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      <View style={styles.body}>
      <ScrollView contentContainerStyle={styles.content}>
        {statusMessage ? (
          <View style={styles.successBanner}>
            <Text style={styles.successText}>{statusMessage}</Text>
          </View>
        ) : null}
        {errorMessage ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Merchant Profile</Text>
          <Text style={styles.rowText}>Name: {user?.name ?? '—'}</Text>
          <Text style={styles.rowText}>Phone: {user?.phone ?? '—'}</Text>
          <Text style={styles.rowText}>Business: {merchant?.businessName ?? '—'}</Text>
          <Text style={styles.rowText}>Category: {merchant?.businessCategory ?? '—'}</Text>
          <Text style={styles.rowText}>Address: {merchant?.address ?? '—'}</Text>
          <Pressable
            onPress={() => router.push('/merchant-setup')}
            style={styles.inlineLink}
          >
            <Text style={styles.inlineLinkText}>Edit Business Details</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>UPI Configuration</Text>
          <Text style={styles.helperText}>
            Verification status:{' '}
            {merchant?.activePaymentAccount?.verificationStatus ?? 'NOT CONFIGURED'}
          </Text>
          <TextInput
            style={styles.input}
            value={upiInput}
            onChangeText={setUpiInput}
            placeholder="shopname@okicici"
            autoCapitalize="none"
          />
          <PrimaryButton title="Save UPI ID" loading={saving} onPress={() => void handleSaveUpi()} />
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Preferred Voice Language</Text>
          <View style={styles.langRow}>
            {LANGUAGES.map((lang) => {
              const selected = user?.preferredLanguage === lang;
              return (
                <Pressable
                  key={lang}
                  onPress={() => void handleLanguageChange(lang)}
                  style={[styles.langChip, selected && styles.langChipSelected]}
                >
                  <Text style={[styles.langText, selected && styles.langTextSelected]}>
                    {LANGUAGE_LABELS[lang]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Android Voice Speech (Groq API Key)</Text>
          <Text style={styles.helperText}>
            Optional for Android voice recognition. If not set, your account automatically uses the Admin-configured Groq key. Web browser speech stays unchanged.
          </Text>
          <Pressable
            onPress={() => void Linking.openURL('https://console.groq.com/keys')}
            style={styles.inlineLink}
          >
            <Text style={styles.inlineLinkText}>Get / Create Groq API Key →</Text>
          </Pressable>
          <View style={styles.groqStatusBadge}>
            <Text style={styles.groqStatusText}>
              {voiceSettingsQuery.isLoading
                ? 'Checking voice key status...'
                : voiceSettingsQuery.data?.effectiveSource === 'MERCHANT'
                  ? `Active: Custom account key (${voiceSettingsQuery.data.maskedCustomKey})`
                  : voiceSettingsQuery.data?.effectiveSource === 'ADMIN'
                    ? 'Active: Using Admin Groq API key'
                    : voiceSettingsQuery.data?.effectiveSource === 'ENV'
                      ? 'Active: Using backend fallback key'
                      : 'Not configured (ask Admin or set your Groq key below)'}
            </Text>
          </View>
          <TextInput
            style={styles.input}
            value={groqKeyInput}
            onChangeText={setGroqKeyInput}
            placeholder="gsk_... (optional custom Groq key)"
            autoCapitalize="none"
            secureTextEntry
          />
          <PrimaryButton
            title={voiceSettingsQuery.data?.hasCustomKey ? 'Update Account Groq Key' : 'Save Account Groq Key'}
            loading={savingGroq}
            onPress={() => void handleSaveGroqKey()}
          />
          {voiceSettingsQuery.data?.hasCustomKey ? (
            <PrimaryButton
              title="Use Admin Default (Clear)"
              variant="secondary"
              loading={savingGroq}
              onPress={() => void handleClearGroqKey()}
            />
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Auto Payment Verify (SMS &amp; UPI Apps)</Text>
          <Text style={styles.helperText}>
            Automatically reads incoming bank SMS and Paytm, PhonePe, Google Pay, BHIM, or banking app payment notifications to confirm QR orders without tapping Done.
          </Text>
          {listenerStatus.available ? (
            <>
              <View style={styles.groqStatusBadge}>
                <Text style={styles.groqStatusText}>
                  Bank SMS Reader: {listenerStatus.smsGranted ? 'Enabled' : 'Not granted'}
                  {'  •  '}
                  App Alerts (Paytm/PhonePe/GPay):{' '}
                  {listenerStatus.notificationEnabled ? 'Enabled' : 'Not enabled'}
                </Text>
              </View>
              <PrimaryButton
                title={
                  listenerStatus.smsGranted
                    ? 'Bank SMS Permission Granted'
                    : 'Grant Bank SMS Permission'
                }
                variant={listenerStatus.smsGranted ? 'secondary' : 'primary'}
                onPress={() => {
                  void requestAndroidSmsPermissions().then(async (granted) => {
                    const updated = await getPaymentListenerStatus();
                    setListenerStatus(updated);
                    if (granted) {
                      setStatusMessage('Bank SMS permission granted for automatic payment verification.');
                    } else {
                      setErrorMessage('SMS permission denied. You can allow it from App Settings.');
                    }
                  });
                }}
              />
              <PrimaryButton
                title={
                  listenerStatus.notificationEnabled
                    ? 'UPI Notification Access Enabled (Manage)'
                    : 'Enable Notification Access (Paytm/PhonePe/GPay)'
                }
                variant={listenerStatus.notificationEnabled ? 'secondary' : 'primary'}
                onPress={() => void openNotificationAccessSettings()}
              />
              <Pressable
                onPress={() => void openAppPermissionsSettings()}
                style={styles.inlineLink}
              >
                <Text style={styles.inlineLinkText}>Open Android App Permissions Settings →</Text>
              </Pressable>
            </>
          ) : (
            <View style={styles.groqStatusBadge}>
              <Text style={styles.groqStatusText}>
                {Platform.OS === 'android'
                  ? 'Running in Expo Go: native SMS & UPI notification listener is active only in the built PayMe Android APK.'
                  : 'Android-only feature: Bank SMS and UPI app notification reading runs on the PayMe Android APK.'}
              </Text>
            </View>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Security &amp; Legal</Text>
          <Pressable style={styles.menuRow} onPress={() => setLegalModal('privacy')}>
            <Text style={styles.menuText}>Privacy Policy</Text>
          </Pressable>
          <Pressable style={styles.menuRow} onPress={() => setLegalModal('terms')}>
            <Text style={styles.menuText}>Terms &amp; Conditions</Text>
          </Pressable>
        </View>

        <PrimaryButton title="Logout" variant="danger" onPress={() => void handleLogout()} />
      </ScrollView>

      <Modal visible={Boolean(legalModal)} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.cardTitle}>
              {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms & Conditions'}
            </Text>
            <Text style={styles.helperText}>
              {legalModal === 'privacy'
                ? 'PayMe stores merchant profile, expense, and transaction records strictly in encrypted PostgreSQL storage. PayMe never collects UPI PINs or banking passwords.'
                : 'Direct UPI QR initiation is not an authorized payment gateway. Authoritative settlement confirmation requires an authorized acquiring bank or licensed payment aggregator.'}
            </Text>
            <PrimaryButton title="Close" onPress={() => setLegalModal(null)} />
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
  content: { padding: theme.spacing.lg, gap: 14, paddingBottom: 40 },
  successBanner: {
    backgroundColor: theme.colors.successSoft,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  successText: { color: theme.colors.primary, fontSize: 13, fontWeight: '600' },
  errorBanner: {
    backgroundColor: theme.colors.errorSoft,
    borderWidth: 1,
    borderColor: theme.colors.error,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  errorText: { color: theme.colors.error, fontSize: 13 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 10,
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: theme.colors.textPrimary },
  rowText: { fontSize: 14, color: theme.colors.textSecondary },
  helperText: { fontSize: 13, color: theme.colors.textSecondary, lineHeight: 19 },
  inlineLink: { paddingTop: 4 },
  inlineLinkText: { fontSize: 14, fontWeight: '600', color: theme.colors.orangeDark },
  input: {
    backgroundColor: theme.colors.background,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: theme.colors.textPrimary,
  },
  langRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
  },
  langChipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  langText: { fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary },
  langTextSelected: { color: '#FFFFFF' },
  groqStatusBadge: {
    backgroundColor: theme.colors.orangeSoft,
    borderWidth: 1,
    borderColor: theme.colors.orangeBorder,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  groqStatusText: { fontSize: 12, fontWeight: '700', color: theme.colors.orangeDark },
  menuRow: {
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
  },
  menuText: { fontSize: 14, fontWeight: '500', color: theme.colors.textPrimary },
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
    gap: 14,
  },
});
