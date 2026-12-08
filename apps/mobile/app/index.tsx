import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Animated, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { theme } from '../constants/theme';
import { authApi } from '../services/api';
import { useAuthStore } from '../store/authStore';

const SPLASH_LOGO = require('../assets/SplashLogo.png');

export default function SplashScreen() {
  const router = useRouter();
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const accessToken = useAuthStore((s) => s.accessToken);
  const setProfile = useAuthStore((s) => s.setProfile);
  const clearSession = useAuthStore((s) => s.clearSession);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.92)).current;

  useEffect(() => {
    const useNative = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 500,
        useNativeDriver: useNative,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 7,
        useNativeDriver: useNative,
      }),
    ]).start();
  }, [fadeAnim, scaleAnim]);

  useEffect(() => {
    if (!isHydrated) return;

    let cancelled = false;
    const bootstrap = async () => {
      await new Promise((r) => setTimeout(r, 700));
      if (cancelled) return;

      if (!accessToken) {
        router.replace('/onboarding');
        return;
      }

      try {
        const profile = await authApi.me();
        if (cancelled) return;
        setProfile(profile.user, profile.merchant);
        if (!profile.merchant) {
          router.replace('/merchant-setup');
        } else {
          router.replace('/(tabs)');
        }
      } catch {
        await clearSession();
        if (!cancelled) {
          router.replace('/onboarding');
        }
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [isHydrated, accessToken, router, setProfile, clearSession]);

  return (
    <SafeAreaView style={styles.container}>
      <Animated.View
        style={[
          styles.centerBox,
          { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
        ]}
      >
        <View style={styles.logoCard}>
          <Image source={SPLASH_LOGO} style={styles.splashLogo} resizeMode="contain" />
        </View>
      </Animated.View>
      <Text style={styles.footer}>Built for Indian Merchants · EN · हिं · मर</Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.primary,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: theme.spacing.xl,
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoCard: {
    width: 240,
    height: 240,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
    padding: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogo: {
    width: '100%',
    height: '100%',
  },
  footer: {
    fontSize: 12,
    color: 'rgba(255,255,255,0.6)',
  },
});
