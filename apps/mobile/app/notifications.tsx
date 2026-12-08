import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../constants/theme';
import { notificationsApi, NotificationItem } from '../services/api';
import { getMerchantSocket, SOCKET_EVENTS } from '../services/socket';
import { useAuthStore } from '../store/authStore';

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const merchant = useAuthStore((s) => s.merchant);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const notificationsQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () => notificationsApi.list(),
    enabled: Boolean(merchant),
  });

  useEffect(() => {
    const socket = getMerchantSocket();
    const onNewNotification = () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };
    socket?.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNewNotification);
    return () => {
      socket?.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNewNotification);
    };
  }, [queryClient]);

  const handleMarkRead = async (item: NotificationItem) => {
    if (item.isRead) return;
    await notificationsApi.markRead(item.id);
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleMarkAllRead = async () => {
    await notificationsApi.markAllRead();
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const handleCheckDailySummary = async () => {
    setStatusBanner(null);
    const res = await notificationsApi.generateDailySummary();
    if (res.created) {
      setStatusBanner("Today's collection & comparison summary generated.");
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } else {
      setStatusBanner("Today's daily comparison notification was already delivered.");
    }
  };

  const items = notificationsQuery.data ?? [];
  const unreadCount = items.filter((n) => !n.isRead).length;

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.toolbar}>
        <Text style={styles.unreadCountText}>
          {unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        </Text>
        <View style={styles.toolbarActions}>
          <Pressable style={styles.actionPill} onPress={() => void handleCheckDailySummary()}>
            <Ionicons name="stats-chart-outline" size={14} color={theme.colors.primary} />
            <Text style={styles.actionPillText}>Daily Summary</Text>
          </Pressable>
          {unreadCount > 0 ? (
            <Pressable style={styles.actionPill} onPress={() => void handleMarkAllRead()}>
              <Ionicons name="checkmark-done-outline" size={14} color={theme.colors.primary} />
              <Text style={styles.actionPillText}>Mark all read</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {statusBanner ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>{statusBanner}</Text>
        </View>
      ) : null}

      {notificationsQuery.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={[styles.list, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}
          onRefresh={() => void notificationsQuery.refetch()}
          refreshing={notificationsQuery.isRefetching}
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Ionicons name="notifications-off-outline" size={32} color={theme.colors.textSecondary} />
              <Text style={styles.emptyTitle}>No notifications yet</Text>
              <Text style={styles.emptyBody}>
                Real-time payment alerts and evening daily collection comparisons appear here automatically.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isPayment = item.notificationType === 'PAYMENT_SUCCESS';
            const isError = item.notificationType === 'PAYMENT_FAILED';
            return (
              <Pressable
                onPress={() => void handleMarkRead(item)}
                style={[styles.card, !item.isRead && styles.cardUnread]}
              >
                <View style={styles.cardHeader}>
                  <View style={styles.iconTitleRow}>
                    <Ionicons
                      name={
                        isPayment
                          ? 'checkmark-circle'
                          : isError
                            ? 'alert-circle'
                            : 'analytics-outline'
                      }
                      size={20}
                      color={
                        isPayment
                          ? theme.colors.accent
                          : isError
                            ? theme.colors.error
                            : theme.colors.primary
                      }
                    />
                    <Text style={styles.cardTitle}>{item.title}</Text>
                  </View>
                  {!item.isRead ? <View style={styles.unreadDot} /> : null}
                </View>
                <Text style={styles.cardBody}>{item.message}</Text>
                <Text style={styles.cardTime}>
                  {new Date(item.createdAt).toLocaleString('en-IN')}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.colors.background },
  toolbar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    backgroundColor: theme.colors.surface,
  },
  unreadCountText: { fontSize: 13, fontWeight: '700', color: theme.colors.textSecondary },
  toolbarActions: { flexDirection: 'row', gap: 8 },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.colors.successSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: theme.radius.full,
  },
  actionPillText: { fontSize: 12, fontWeight: '700', color: theme.colors.primary },
  banner: {
    margin: theme.spacing.md,
    marginBottom: 0,
    backgroundColor: theme.colors.successSoft,
    borderRadius: theme.radius.md,
    padding: 10,
  },
  bannerText: { fontSize: 12, fontWeight: '600', color: theme.colors.primary },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: theme.spacing.md, gap: 10 },
  emptyCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: theme.colors.textPrimary },
  emptyBody: { fontSize: 13, color: theme.colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: 6,
  },
  cardUnread: {
    borderColor: theme.colors.orangeBorder,
    backgroundColor: theme.colors.orangeSoft,
  },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  iconTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: theme.colors.textPrimary, flex: 1 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: theme.colors.orange },
  cardBody: { fontSize: 13, color: theme.colors.textSecondary, lineHeight: 19 },
  cardTime: { fontSize: 11, color: theme.colors.textSecondary },
});
