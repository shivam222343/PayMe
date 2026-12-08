import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { theme } from '../../constants/theme';

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const bottomLift = Math.max(insets.bottom, 12);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.orange,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.orange,
          borderTopWidth: 2,
          height: 60 + bottomLift,
          paddingBottom: bottomLift,
          paddingTop: 8,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Accept Pay',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name="mic"
              size={size}
              color={focused ? theme.colors.orange : typeof color === 'string' ? color : theme.colors.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="history"
        options={{
          title: 'History',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name="receipt-outline"
              size={size}
              color={focused ? theme.colors.orange : typeof color === 'string' ? color : theme.colors.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="finance"
        options={{
          title: 'Finance',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name="bar-chart-outline"
              size={size}
              color={focused ? theme.colors.orange : typeof color === 'string' ? color : theme.colors.textSecondary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, focused, size }) => (
            <Ionicons
              name="settings-outline"
              size={size}
              color={focused ? theme.colors.orange : typeof color === 'string' ? color : theme.colors.textSecondary}
            />
          ),
        }}
      />
    </Tabs>
  );
}
