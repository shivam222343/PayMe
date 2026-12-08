import { Server as HttpServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { env } from '../config/env';
import { logger } from '../utils/logger';

let ioInstance: Server | null = null;

interface JwtSocketPayload {
  sub: string;
  merchantId?: string | null;
  role: string;
}

export function initSocketServer(httpServer: HttpServer): Server {
  const allowedOrigins = [env.CLIENT_URL, env.ADMIN_URL].filter(Boolean);

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const token =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : typeof socket.handshake.headers.authorization === 'string'
          ? socket.handshake.headers.authorization.replace(/^Bearer\s+/i, '')
          : null;

    if (!token) {
      next(new Error('Unauthorized socket connection'));
      return;
    }

    try {
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtSocketPayload;
      socket.data.user = payload;
      next();
    } catch {
      next(new Error('Invalid or expired socket token'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as JwtSocketPayload | undefined;
    if (user?.merchantId) {
      const room = `merchant:${user.merchantId}`;
      void socket.join(room);
      logger.debug({ socketId: socket.id, room }, 'Socket joined merchant room');
    }

    // Clients are never permitted to emit trusted payment-success events.
    socket.on('payment:success', () => {
      logger.warn({ socketId: socket.id, userId: user?.sub }, 'Blocked client attempt to emit payment:success');
    });
  });

  ioInstance = io;
  return io;
}

export function getSocketServer(): Server | null {
  return ioInstance;
}
