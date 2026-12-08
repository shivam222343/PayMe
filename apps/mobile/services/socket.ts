import { io, Socket } from 'socket.io-client';
import { SOCKET_EVENTS } from '@payme/types';

const SOCKET_URL = (
  process.env.EXPO_PUBLIC_SOCKET_URL || 'https://payme-gd0r.onrender.com'
).replace(/\/+$/, '');

let socketInstance: Socket | null = null;

export function connectMerchantSocket(token: string): Socket {
  if (socketInstance) {
    socketInstance.auth = { token };
    if (!socketInstance.connected) {
      socketInstance.connect();
    }
    return socketInstance;
  }

  socketInstance = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionDelay: 2000,
  });

  return socketInstance;
}

export function disconnectMerchantSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}

export function getMerchantSocket(): Socket | null {
  return socketInstance;
}

export { SOCKET_EVENTS };
