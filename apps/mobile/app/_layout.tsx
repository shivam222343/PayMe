import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { theme } from '../constants/theme';
import {
  startGlobalIncomingPaymentListener,
  subscribeToVerifiedPayments,
} from '../services/paymentMessageListener';
import {
  connectMerchantSocket,
  disconnectMerchantSocket,
  SOCKET_EVENTS,
} from '../services/socket';
import { useAuthStore } from '../store/authStore';

const queryClient = new QueryClient();

export default function RootLayout() {
  const hydrate = useAuthStore((s) => s.hydrate);
  const accessToken = useAuthStore((s) => s.accessToken);
  const merchantId = useAuthStore((s) => s.merchant?.id);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!accessToken || !merchantId) {
      disconnectMerchantSocket();
      return;
    }

    const socket = connectMerchantSocket(accessToken);
    const refreshQueries = () => {
      void queryClient.invalidateQueries({ queryKey: ['payment-summary'] });
      void queryClient.invalidateQueries({ queryKey: ['recent-payment-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['payment-orders-history'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions-history'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics-pnl'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics-daily'] });
      void queryClient.invalidateQueries({ queryKey: ['analytics-monthly'] });
      void queryClient.invalidateQueries({ queryKey: ['expenses-list'] });
    };

    const onNotification = () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    };

    socket.on(SOCKET_EVENTS.PAYMENT_CREATED, refreshQueries);
    socket.on(SOCKET_EVENTS.PAYMENT_SUCCESS, refreshQueries);
    socket.on(SOCKET_EVENTS.PAYMENT_FAILED, refreshQueries);
    socket.on(SOCKET_EVENTS.PAYMENT_EXPIRED, refreshQueries);
    socket.on(SOCKET_EVENTS.EXPENSE_CREATED, refreshQueries);
    socket.on(SOCKET_EVENTS.DASHBOARD_UPDATED, refreshQueries);
    socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNotification);

    const stopMessageListener = startGlobalIncomingPaymentListener();
    const unsubscribeVerified = subscribeToVerifiedPayments(() => {
      refreshQueries();
    });

    return () => {
      stopMessageListener();
      unsubscribeVerified();
      socket.off(SOCKET_EVENTS.PAYMENT_CREATED, refreshQueries);
      socket.off(SOCKET_EVENTS.PAYMENT_SUCCESS, refreshQueries);
      socket.off(SOCKET_EVENTS.PAYMENT_FAILED, refreshQueries);
      socket.off(SOCKET_EVENTS.PAYMENT_EXPIRED, refreshQueries);
      socket.off(SOCKET_EVENTS.EXPENSE_CREATED, refreshQueries);
      socket.off(SOCKET_EVENTS.DASHBOARD_UPDATED, refreshQueries);
      socket.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNotification);
    };
  }, [accessToken, merchantId]);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: theme.colors.primary },
            headerTintColor: '#FFFFFF',
            headerTitleStyle: { fontWeight: '600' },
            contentStyle: { backgroundColor: theme.colors.background },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
          <Stack.Screen name="auth/login" options={{ title: 'Merchant Login' }} />
          <Stack.Screen name="auth/register" options={{ title: 'Create Account' }} />
          <Stack.Screen name="auth/verify-otp" options={{ title: 'Verify Mobile Number' }} />
          <Stack.Screen name="merchant-setup" options={{ title: 'Business & UPI Setup' }} />
          <Stack.Screen name="qr/[id]" options={{ title: 'Payment QR' }} />
          <Stack.Screen name="expenses" options={{ title: 'Expense Management' }} />
          <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        </Stack>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
