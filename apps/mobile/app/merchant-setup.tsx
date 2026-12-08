import { zodResolver } from '@hookform/resolvers/zod';
import { SupportedLanguage } from '@payme/types';
import { createMerchantSchema, upiIdSchema } from '@payme/validation';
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
import { PrimaryButton } from '../components/PrimaryButton';
import { LANGUAGE_LABELS } from '../constants/i18n';
import { theme } from '../constants/theme';
import { ApiClientError, authApi, merchantApi } from '../services/api';
import { useAuthStore } from '../store/authStore';

const merchantSetupSchema = createMerchantSchema.extend({
  upiId: upiIdSchema,
});

type MerchantSetupForm = z.infer<typeof merchantSetupSchema>;

const BUSINESS_CATEGORIES = [
  'Kirana / Grocery',
  'Restaurant / Cafe',
  'Pharmacy / Medical',
  'Electronics',
  'Clothing & Apparel',
  'Services & Repair',
  'Other Retail',
];

const LANGUAGES: SupportedLanguage[] = ['EN', 'HI', 'MR'];

export default function MerchantSetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuthStore((s) => s.user);
  const existingMerchant = useAuthStore((s) => s.merchant);
  const setProfile = useAuthStore((s) => s.setProfile);

  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<MerchantSetupForm>({
    resolver: zodResolver(merchantSetupSchema),
    defaultValues: {
      businessName: existingMerchant?.businessName ?? '',
      businessCategory: existingMerchant?.businessCategory ?? BUSINESS_CATEGORIES[0],
      address: existingMerchant?.address ?? '',
      preferredLanguage: user?.preferredLanguage ?? 'EN',
      upiId: existingMerchant?.activePaymentAccount?.upiId ?? '',
    },
  });

  const onSubmit = async (values: MerchantSetupForm) => {
    setServerError(null);
    try {
      if (!existingMerchant) {
        await merchantApi.createProfile({
          businessName: values.businessName,
          businessCategory: values.businessCategory,
          address: values.address,
          preferredLanguage: values.preferredLanguage,
        });
      } else {
        await merchantApi.updateProfile({
          businessName: values.businessName,
          businessCategory: values.businessCategory,
          address: values.address,
          preferredLanguage: values.preferredLanguage,
        });
      }

      await merchantApi.configurePaymentAccount({
        upiId: values.upiId,
        provider: 'direct_upi_dev',
      });

      const refreshed = await authApi.me();
      setProfile(refreshed.user, refreshed.merchant);
      router.replace('/(tabs)');
    } catch (err) {
      setServerError(err instanceof ApiClientError ? err.message : 'Unable to save business setup.');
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
          { paddingBottom: Math.max(insets.bottom, 24) + 16 },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.heading}>Set up your business</Text>
        <Text style={styles.subheading}>
          Your shop name and UPI ID appear on customer payment QR codes.
        </Text>

        <View style={styles.securityNotice}>
          <Text style={styles.securityTitle}>Security &amp; Compliance Notice</Text>
          <Text style={styles.securityBody}>
            PayMe never asks for your UPI PIN or bank login password. Entering your UPI ID configures QR generation only and does not claim bank account verification.
          </Text>
        </View>

        {serverError ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{serverError}</Text>
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>Business / Shop Name</Text>
          <Controller
            control={control}
            name="businessName"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={styles.input}
                placeholder="e.g. Sharma Kirana Stores"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
              />
            )}
          />
          {errors.businessName ? <Text style={styles.fieldError}>{errors.businessName.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Business Category</Text>
          <Controller
            control={control}
            name="businessCategory"
            render={({ field: { onChange, value } }) => (
              <View style={styles.chipsWrap}>
                {BUSINESS_CATEGORIES.map((cat) => {
                  const selected = value === cat;
                  return (
                    <Pressable
                      key={cat}
                      onPress={() => onChange(cat)}
                      style={[styles.chip, selected && styles.chipSelected]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{cat}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Shop Address</Text>
          <Controller
            control={control}
            name="address"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={[styles.input, styles.multiline]}
                placeholder="Shop number, street, city"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                multiline
                numberOfLines={2}
              />
            )}
          />
          {errors.address ? <Text style={styles.fieldError}>{errors.address.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Merchant UPI ID</Text>
          <Controller
            control={control}
            name="upiId"
            render={({ field: { onChange, onBlur, value } }) => (
              <TextInput
                style={styles.input}
                placeholder="e.g. sharmakirana@okicici"
                value={value}
                onChangeText={onChange}
                onBlur={onBlur}
                autoCapitalize="none"
              />
            )}
          />
          {errors.upiId ? <Text style={styles.fieldError}>{errors.upiId.message}</Text> : null}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Preferred Language</Text>
          <Controller
            control={control}
            name="preferredLanguage"
            render={({ field: { onChange, value } }) => (
              <View style={styles.chipsWrap}>
                {LANGUAGES.map((lang) => {
                  const selected = value === lang;
                  return (
                    <Pressable
                      key={lang}
                      onPress={() => onChange(lang)}
                      style={[styles.chip, selected && styles.chipSelected]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {LANGUAGE_LABELS[lang]}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          />
        </View>

        <PrimaryButton
          title="Save & Open Dashboard"
          loading={isSubmitting}
          onPress={() => void handleSubmit(onSubmit)()}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: theme.colors.background },
  container: { padding: theme.spacing.lg, gap: 14, paddingBottom: 40 },
  heading: { fontSize: 24, fontWeight: '700', color: theme.colors.textPrimary },
  subheading: { fontSize: 14, color: theme.colors.textSecondary },
  securityNotice: {
    backgroundColor: theme.colors.successSoft,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    borderRadius: theme.radius.md,
    padding: 12,
  },
  securityTitle: { fontSize: 13, fontWeight: '700', color: theme.colors.primary },
  securityBody: { fontSize: 12, color: theme.colors.textPrimary, marginTop: 4, lineHeight: 18 },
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
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  fieldError: { fontSize: 12, color: theme.colors.error },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  chipSelected: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: theme.colors.textPrimary },
  chipTextSelected: { color: '#FFFFFF' },
});
