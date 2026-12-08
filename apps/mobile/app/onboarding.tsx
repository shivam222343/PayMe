import { useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { PayMeLogo } from '../components/PayMeLogo';
import { PrimaryButton } from '../components/PrimaryButton';
import { theme } from '../constants/theme';

const STEPS = [
  {
    step: '1',
    title: 'Speak the amount',
    description:
      'Tap the microphone and say "80 rupees", "अस्सी रुपये", or "ऐंशी रुपये" — no typing needed.',
  },
  {
    step: '2',
    title: 'Generate payment QR',
    description:
      'Confirm the recognized amount and PayMe instantly creates an exact-amount UPI QR code.',
  },
  {
    step: '3',
    title: 'Accept UPI payments',
    description:
      'Customers scan with any UPI app and PayMe tracks every order and daily collection clearly.',
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView style={styles.safeTop} edges={['top', 'left', 'right']}>
      <View style={styles.topHeader}>
        <PayMeLogo light />
      </View>
      <View style={styles.body}>
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 8 },
          ]}
        >
          <View style={styles.hero}>
            <Text style={styles.headline}>Voice-first payments for busy shopkeepers.</Text>
            <Text style={styles.subheadline}>
              Built for Indian retail counters. Supports English, Hindi, and Marathi.
            </Text>
          </View>

        <View style={styles.stepsList}>
          {STEPS.map((item) => (
            <View key={item.step} style={styles.stepCard}>
              <View style={styles.stepCircle}>
                <Text style={styles.stepNumber}>{item.step}</Text>
              </View>
              <View style={styles.stepBody}>
                <Text style={styles.stepTitle}>{item.title}</Text>
                <Text style={styles.stepDesc}>{item.description}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.actions}>
          <PrimaryButton
            title="Create Merchant Account"
            onPress={() => router.push('/auth/register')}
          />
          <PrimaryButton
            title="Login to Existing Account"
            variant="secondary"
            onPress={() => router.push('/auth/login')}
          />
        </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeTop: {
    flex: 1,
    backgroundColor: theme.colors.primary,
  },
  topHeader: {
    backgroundColor: theme.colors.primary,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.orange,
  },
  body: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    padding: theme.spacing.lg,
    justifyContent: 'space-between',
    gap: theme.spacing.lg,
  },
  hero: {
    marginTop: theme.spacing.md,
    gap: 12,
  },
  headline: {
    fontSize: 28,
    fontWeight: '800',
    color: theme.colors.textPrimary,
    lineHeight: 34,
    marginTop: 8,
  },
  subheadline: {
    fontSize: 15,
    color: theme.colors.textSecondary,
    lineHeight: 22,
  },
  stepsList: {
    gap: 12,
  },
  stepCard: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 14,
    alignItems: 'flex-start',
  },
  stepCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.orangeSoft,
    borderWidth: 1,
    borderColor: theme.colors.orangeBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.orangeDark,
  },
  stepBody: {
    flex: 1,
  },
  stepTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.textPrimary,
  },
  stepDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.textSecondary,
    marginTop: 4,
  },
  actions: {
    gap: 12,
    paddingBottom: theme.spacing.md,
  },
});
