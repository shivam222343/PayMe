import { parseIncomingPaymentMessage } from '@payme/shared';
import { type EventSubscription, NativeModule, requireOptionalNativeModule } from 'expo-modules-core';
import { PermissionsAndroid, Platform } from 'react-native';
import { paymentsApi, VerifyIncomingMessageResult } from './api';

export interface IncomingDevicePaymentMessage {
  channel: 'SMS' | 'NOTIFICATION';
  sender: string;
  packageName: string;
  text: string;
  receivedAt: number;
  messageId: string;
}

export interface PaymentListenerStatus {
  available: boolean;
  smsGranted: boolean;
  notificationEnabled: boolean;
}

type PayMeMessageListenerEvents = {
  onPaymentMessage: (event: IncomingDevicePaymentMessage) => void;
};

declare class PayMeMessageListenerNativeModule extends NativeModule<PayMeMessageListenerEvents> {
  hasSmsPermissions(): Promise<boolean>;
  isNotificationAccessEnabled(): Promise<boolean>;
  openNotificationAccessSettings(): Promise<boolean>;
  openAppPermissionsSettings(): Promise<boolean>;
  drainPendingEvents(): Promise<IncomingDevicePaymentMessage[]>;
  getRecentInboxSms(sinceTimestampMs: number, limit: number): Promise<IncomingDevicePaymentMessage[]>;
}

const nativeListenerModule =
  Platform.OS === 'android'
    ? requireOptionalNativeModule<PayMeMessageListenerNativeModule>('PayMeMessageListener')
    : null;

const processedKeys = new Set<string>();
const verifiedSubscribers = new Set<(result: VerifyIncomingMessageResult) => void>();
let activeOrderId: string | null = null;

function markMessageKey(msg: IncomingDevicePaymentMessage): boolean {
  const bucket = Math.floor((msg.receivedAt || Date.now()) / 5000);
  const contentKey = `${msg.channel}|${msg.packageName}|${msg.text.trim()}|${bucket}`;
  if (processedKeys.has(msg.messageId) || processedKeys.has(contentKey)) {
    return false;
  }

  processedKeys.add(msg.messageId);
  processedKeys.add(contentKey);
  if (processedKeys.size > 300) {
    const oldest = processedKeys.values().next().value;
    if (oldest) processedKeys.delete(oldest);
  }
  return true;
}

export function isNativeMessageListenerAvailable(): boolean {
  return Platform.OS === 'android' && Boolean(nativeListenerModule);
}

export function setActivePaymentOrderId(orderId: string | null): void {
  activeOrderId = orderId;
}

export function subscribeToVerifiedPayments(
  listener: (result: VerifyIncomingMessageResult) => void,
): () => void {
  verifiedSubscribers.add(listener);
  return () => {
    verifiedSubscribers.delete(listener);
  };
}

export async function getPaymentListenerStatus(): Promise<PaymentListenerStatus> {
  if (!isNativeMessageListenerAvailable() || !nativeListenerModule) {
    return {
      available: false,
      smsGranted: false,
      notificationEnabled: false,
    };
  }

  try {
    const [smsGranted, notificationEnabled] = await Promise.all([
      nativeListenerModule.hasSmsPermissions(),
      nativeListenerModule.isNotificationAccessEnabled(),
    ]);
    return {
      available: true,
      smsGranted: Boolean(smsGranted),
      notificationEnabled: Boolean(notificationEnabled),
    };
  } catch {
    return {
      available: true,
      smsGranted: false,
      notificationEnabled: false,
    };
  }
}

export async function requestAndroidSmsPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;

  try {
    const results = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
      PermissionsAndroid.PERMISSIONS.READ_SMS,
    ]);
    return (
      results[PermissionsAndroid.PERMISSIONS.RECEIVE_SMS] === PermissionsAndroid.RESULTS.GRANTED &&
      results[PermissionsAndroid.PERMISSIONS.READ_SMS] === PermissionsAndroid.RESULTS.GRANTED
    );
  } catch {
    return false;
  }
}

export async function openNotificationAccessSettings(): Promise<boolean> {
  if (!nativeListenerModule) return false;
  try {
    return await nativeListenerModule.openNotificationAccessSettings();
  } catch {
    return false;
  }
}

export async function openAppPermissionsSettings(): Promise<boolean> {
  if (!nativeListenerModule) return false;
  try {
    return await nativeListenerModule.openAppPermissionsSettings();
  } catch {
    return false;
  }
}

export async function processIncomingDeviceMessage(
  msg: IncomingDevicePaymentMessage,
  explicitOrderId?: string,
): Promise<VerifyIncomingMessageResult | null> {
  if (!msg?.text || !markMessageKey(msg)) {
    return null;
  }

  // Filter non-credit messages (chats, OTPs, promos, debits) on-device before calling the API
  const localParsed = parseIncomingPaymentMessage({
    rawMessage: msg.text,
    sender: msg.sender,
    packageName: msg.packageName,
  });

  if (!localParsed.isCredit || !localParsed.amountPaise) {
    return null;
  }

  try {
    const result = await paymentsApi.verifyIncomingMessage({
      rawMessage: msg.text,
      sender: msg.sender,
      packageName: msg.packageName,
      channel: msg.channel,
      orderId: explicitOrderId ?? activeOrderId ?? undefined,
      receivedAt: new Date(msg.receivedAt || Date.now()).toISOString(),
      deviceMessageId: msg.messageId,
    });

    if (result.matched && result.order) {
      for (const subscriber of verifiedSubscribers) {
        try {
          subscriber(result);
        } catch {
          // Ignore subscriber errors
        }
      }
    }

    return result;
  } catch {
    return null;
  }
}

export function startGlobalIncomingPaymentListener(): () => void {
  if (!nativeListenerModule) {
    return () => undefined;
  }

  let subscription: EventSubscription | null = null;
  try {
    subscription = nativeListenerModule.addListener('onPaymentMessage', (event) => {
      void processIncomingDeviceMessage(event);
    });

    void nativeListenerModule
      .drainPendingEvents()
      .then((pending) => {
        for (const item of pending) {
          void processIncomingDeviceMessage(item);
        }
      })
      .catch(() => undefined);
  } catch {
    // Module unavailable in non-native host (e.g. Expo Go)
  }

  return () => {
    try {
      subscription?.remove();
    } catch {
      // Ignore cleanup errors
    }
  };
}

export async function scanRecentInboxForOrder(
  orderId: string,
  orderCreatedAtIso: string,
): Promise<VerifyIncomingMessageResult | null> {
  if (!nativeListenerModule) return null;

  try {
    const hasSms = await nativeListenerModule.hasSmsPermissions();
    if (!hasSms) return null;

    const createdMs = Date.parse(orderCreatedAtIso);
    const sinceMs = Number.isFinite(createdMs) ? createdMs - 30_000 : Date.now() - 120_000;
    const recentSms = await nativeListenerModule.getRecentInboxSms(sinceMs, 10);

    for (const sms of recentSms) {
      const result = await processIncomingDeviceMessage(sms, orderId);
      if (result?.matched && result.order?.status === 'SUCCESS') {
        return result;
      }
    }
  } catch {
    // Ignore transient SMS inbox read errors
  }

  return null;
}
