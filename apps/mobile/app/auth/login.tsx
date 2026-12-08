import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PayMeLogo } from '../../components/PayMeLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { theme } from '../../constants/theme';
import { ApiClientError, authApi } from '../../services/api';
import { useAuthStore } from '../../store/authStore';

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<'phone' | 'email'>('phone');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const setSession = useAuthStore((s) => s.setSession);
  const setProfile = useAuthStore((s) => s.setProfile);

  const handleLogin = async () => {
    if (!identifier.trim() || !password) {
      setError('Enter your credentials and password.');
      return;
    }

    setError(null);
    setLoading(true);
    try {
      const payload =
        mode === 'phone'
          ? { phone: identifier.trim(), password }
          : { email: identifier.trim(), password };
      const result = await authApi.login(payload);
      await setSession(result.user, result.tokens.accessToken, result.tokens.refreshToken);
      const profile = await authApi.me();
      setProfile(profile.user, profile.merchant);

      if (!profile.merchant) {
        router.replace('/merchant-setup');
      } else {
        router.replace('/(tabs)');
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'VERIFICATION_REQUIRED') {
        const phone = typeof err.details?.phone === 'string' ? err.details.phone : identifier.trim();
        const devOtp =
          typeof err.details?.devOtpPreview === 'string' ? err.details.devOtpPreview : undefined;
        router.push({
          pathname: '/auth/verify-otp',
          params: { phone, ...(devOtp ? { devOtp } : {}) },
        });
        return;
      }
      setError(err instanceof ApiClientError ? err.message : 'Unable to login.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ marginBottom: 16 }}>
          <PayMeLogo compact />
        </View>
        <Text style={styles.heading}>Welcome back</Text>
        <Text style={styles.subheading}>Sign in to accept payments and manage your shop.</Text>

        <View style={styles.modeSwitch}>
          <Pressable
            onPress={() => {
              setMode('phone');
              setIdentifier('');
            }}
            style={[styles.modeBtn, mode === 'phone' && styles.modeBtnActive]}
          >
            <Text style={[styles.modeText, mode === 'phone' && styles.modeTextActive]}>
              Mobile Number
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setMode('email');
              setIdentifier('');
            }}
            style={[styles.modeBtn, mode === 'email' && styles.modeBtnActive]}
          >
            <Text style={[styles.modeText, mode === 'email' && styles.modeTextActive]}>Email</Text>
          </Pressable>
        </View>

        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>{mode === 'phone' ? 'Mobile Number' : 'Email Address'}</Text>
          <TextInput
            style={styles.input}
            placeholder={mode === 'phone' ? '9876543210' : 'shop@example.com'}
            value={identifier}
            onChangeText={setIdentifier}
            keyboardType={mode === 'phone' ? 'phone-pad' : 'email-address'}
            autoCapitalize="none"
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />
        </View>

        <PrimaryButton title="Sign In" loading={loading} onPress={() => void handleLogin()} />

        <Pressable onPress={() => router.replace('/auth/register')} style={styles.linkBtn}>
          <Text style={styles.linkText}>New to PayMe? Create Account</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: theme.colors.background },
  container: { padding: theme.spacing.lg, gap: 16 },
  heading: { fontSize: 24, fontWeight: '700', color: theme.colors.textPrimary },
  subheading: { fontSize: 14, color: theme.colors.textSecondary },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: 4,
  },
  modeBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: theme.radius.sm },
  modeBtnActive: { backgroundColor: theme.colors.primary },
  modeText: { fontSize: 14, fontWeight: '600', color: theme.colors.textSecondary },
  modeTextActive: { color: '#FFFFFF' },
  errorBanner: {
    backgroundColor: theme.colors.errorSoft,
    borderWidth: 1,
    borderColor: theme.colors.error,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  errorText: { fontSize: 13, color: theme.colors.error },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary },
  input: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 15,
    color: theme.colors.textPrimary,
  },
  linkBtn: { alignItems: 'center', paddingVertical: 10 },
  linkText: { color: theme.colors.secondary, fontWeight: '600', fontSize: 14 },
});
