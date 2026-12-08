import { zodResolver } from '@hookform/resolvers/zod';
import { SupportedLanguage } from '@payme/types';
import { registerSchema } from '@payme/validation';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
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
import { z } from 'zod';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PayMeLogo } from '../../components/PayMeLogo';
import { PrimaryButton } from '../../components/PrimaryButton';
import { LANGUAGE_LABELS } from '../../constants/i18n';
import { theme } from '../../constants/theme';
import { ApiClientError, authApi } from '../../services/api';

type RegisterFormValues = z.infer<typeof registerSchema>;

const LANGUAGES: SupportedLanguage[] = ['EN', 'HI', 'MR'];

export default function RegisterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      phone: '',
      email: '',
      password: '',
      preferredLanguage: 'EN',
    },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      const result = await authApi.register(values);
      router.push({
        pathname: '/auth/verify-otp',
        params: {
          phone: result.user.phone,
          ...(result.devOtpPreview ? { devOtp: result.devOtpPreview } : {}),
        },
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setServerError(err.message);
      } else {
        setServerError('Unable to reach server. Please check your connection.');
      }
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
        <Text style={styles.heading}>Register your shop account</Text>
        <Text style={styles.subheading}>
          Verify your mobile number via OTP to start accepting voice UPI payments.
        </Text>

        {serverError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorBannerText}>{serverError}</Text>
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>Merchant Full Name</Text>
          <Controller
            control={control}
            name="name"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={styles.input}
                placeholder="e.g. Rajesh Sharma"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="words"
              />
            )}
          />
          {errors.name ? <Text style={styles.fieldError}>{errors.name.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Mobile Number (India)</Text>
          <Controller
            control={control}
            name="phone"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={styles.input}
                placeholder="10-digit mobile number (e.g. 9876543210)"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                keyboardType="phone-pad"
                maxLength={13}
              />
            )}
          />
          {errors.phone ? <Text style={styles.fieldError}>{errors.phone.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Email (Optional)</Text>
          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={styles.input}
                placeholder="shop@example.com"
                value={value ?? ''}
                onChangeText={onChange}
                onBlur={onBlur}
                keyboardType="email-address"
                autoCapitalize="none"
              />
            )}
          />
          {errors.email ? <Text style={styles.fieldError}>{errors.email.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Password</Text>
          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={styles.input}
                placeholder="Minimum 8 characters"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                secureTextEntry
              />
            )}
          />
          {errors.password ? <Text style={styles.fieldError}>{errors.password.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Preferred Voice Language</Text>
          <Controller
            control={control}
            name="preferredLanguage"
            render={({ field: { onChange, value } }) => (
              <View style={styles.langRow}>
                {LANGUAGES.map((lang) => {
                  const selected = value === lang;
                  return (
                    <Pressable
                      key={lang}
                      onPress={() => onChange(lang)}
                      style={[styles.langChip, selected && styles.langChipSelected]}
                    >
                      <Text style={[styles.langText, selected && styles.langTextSelected]}>
                        {LANGUAGE_LABELS[lang]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          />
        </View>

        <View style={styles.submitBox}>
          <PrimaryButton
            title="Send Verification OTP"
            loading={isSubmitting}
            onPress={() => void handleSubmit(onSubmit)()}
          />
          <Pressable onPress={() => router.replace('/auth/login')} style={styles.linkButton}>
            <Text style={styles.linkText}>Already have an account? Login</Text>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: theme.colors.background },
  container: { padding: theme.spacing.lg, gap: 14 },
  heading: { fontSize: 24, fontWeight: '700', color: theme.colors.textPrimary },
  subheading: { fontSize: 14, color: theme.colors.textSecondary, lineHeight: 20 },
  errorBanner: {
    backgroundColor: theme.colors.errorSoft,
    borderWidth: 1,
    borderColor: theme.colors.error,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  errorBannerText: { color: theme.colors.error, fontSize: 13, fontWeight: '500' },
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
  fieldError: { fontSize: 12, color: theme.colors.error },
  langRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  langChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  langChipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  langText: { fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary },
  langTextSelected: { color: '#FFFFFF' },
  submitBox: { marginTop: 8, gap: 12 },
  linkButton: { alignItems: 'center', paddingVertical: 10 },
  linkText: { color: theme.colors.secondary, fontWeight: '600', fontSize: 14 },
});
