import { StyleSheet, Text, View } from 'react-native';
import { theme } from '../constants/theme';

export function PayMeLogo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <View style={styles.row}>
      <View style={[styles.badge, compact && styles.badgeCompact]}>
        <Text style={[styles.badgeText, compact && styles.badgeTextCompact]}>₹</Text>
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
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCompact: {
    width: 38,
    height: 38,
    borderRadius: 10,
  },
  badgeText: {
    fontSize: 24,
    fontWeight: '800',
    color: theme.colors.primary,
  },
  badgeTextCompact: {
    fontSize: 19,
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
