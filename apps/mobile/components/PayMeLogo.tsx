import { Image, StyleSheet, Text, View } from 'react-native';
import { theme } from '../constants/theme';

const SPLASH_LOGO = require('../assets/SplashLogo.png');

export function PayMeLogo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={[styles.badge, compact && styles.badgeCompact]}>
        <Image source={SPLASH_LOGO} style={styles.logoImage} resizeMode="contain" />
      </View>
      <View>
        <Text style={[styles.title, compact && styles.titleCompact, light && styles.titleLight]}>
          PayMe
        </Text>
        {!compact ? (
          <Text style={[styles.tagline, light && styles.taglineLight]}>Speak. Generate. Get Paid.</Text>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  badge: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    padding: 3,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCompact: {
    width: 40,
    height: 40,
    borderRadius: 10,
    padding: 2,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.primary,
    letterSpacing: -0.4,
  },
  titleCompact: {
    fontSize: 20,
  },
  titleLight: {
    color: '#FFFFFF',
  },
  tagline: {
    fontSize: 12,
    color: theme.colors.textSecondary,
    marginTop: 1,
  },
  taglineLight: {
    color: 'rgba(255,255,255,0.8)',
  },
});
