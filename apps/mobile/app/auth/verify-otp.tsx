import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PrimaryButton } from '../../components/PrimaryButton';
import { theme } from '../../constants/theme';
import { ApiClientError, authApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

export default function VerifyOtpScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ phone?: string; devOtp?: string }>();
  const phone = typeof params.phone === 'string' ? params.phone : '';
  const [devOtpHint, setDevOtpHint] = useState<string | undefined>(
    typeof params.devOtp === 'string' ? params.devOtp : undefined,
  );
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(30);

  const setSession = useAuthStore((s) => s.setSession);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleVerify = async () => {
    if (!phone) {
      setError('Phone number missing. Please restart registration.');
      return;
    }
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Enter the 6-digit verification code.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const result = await authApi.verifyOtp(phone, otp.trim());
      await setSession(result.user, result.tokens.accessToken, result.tokens.refreshToken);
      const profile = await authApi.me();
      useAuthStore.getState().setProfile(profile.user, profile.merchant);

      if (!profile.merchant) {
        router.replace('/merchant-setup');
      } else {
        router.replace('/(tabs)');
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!phone || cooldown > 0) return;
    setError(null);
    try {
      const res = await authApi.resendOtp(phone);
      setDevOtpHint(res.devOtpPreview);
      setCooldown(30);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to resend OTP.');
    }
  };

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 24) }]}>
      <Text style={styles.heading}>Enter Verification Code</Text>
      <Text style={styles.subheading}>
        We sent a 6-digit OTP to <Text style={styles.bold}>{phone || 'your mobile number'}</Text>.
      </Text>

      {devOtpHint ? (
        <View style={styles.devBanner}>
          <Text style={styles.devBannerTitle}>Development OTP Preview</Text>
          <Text style={styles.devBannerText}>
            OTP provider is in dev_console mode. Code: <Text style={styles.bold}>{devOtpHint}</Text>
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <TextInput
        style={styles.otpInput}
        value={otp}
        onChangeText={setOtp}
        keyboardType="number-pad"
        maxLength={6}
        placeholder="6-digit OTP"
        textAlign="center"
      />

      <PrimaryButton title="Verify & Continue" loading={submitting} onPress={() => void handleVerify()} />

      <Pressable disabled={cooldown > 0} onPress={() => void handleResend()} style={styles.resendBtn}>
        <Text style={[styles.resendText, cooldown > 0 && styles.resendDisabled]}>
          {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend Verification Code'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: theme.spacing.lg, gap: 16, backgroundColor: theme.colors.background },
  heading: { fontSize: 24, fontWeight: '700', color: theme.colors.textPrimary },
  subheading: { fontSize: 14, color: theme.colors.textSecondary, lineHeight: 20 },
  bold: { fontWeight: '700', color: theme.colors.textPrimary },
  devBanner: {
    backgroundColor: theme.colors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.warning,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  devBannerTitle: { fontSize: 12, fontWeight: '700', color: theme.colors.textPrimary },
  devBannerText: { fontSize: 13, color: theme.colors.textPrimary, marginTop: 2 },
  errorBanner: {
    backgroundColor: theme.colors.errorSoft,
    borderWidth: 1,
    borderColor: theme.colors.error,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  errorText: { fontSize: 13, color: theme.colors.error },
  otpInput: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
    borderRadius: theme.radius.md,
    paddingVertical: 16,
    fontSize: 24,
    fontWeight: '700',
    letterSpacing: 8,
    color: theme.colors.textPrimary,
  },
  resendBtn: { alignItems: 'center', paddingVertical: 12 },
  resendText: { fontSize: 14, fontWeight: '600', color: theme.colors.secondary },
  resendDisabled: { color: theme.colors.textSecondary },
});
