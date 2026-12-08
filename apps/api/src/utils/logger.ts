import pino from 'pino';
import { env } from '../config/env';

export const logger = pino({
  level: env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers["x-webhook-signature"]',
      'req.body.password',
      'req.body.passwordHash',
      'req.body.refreshToken',
      'req.body.accessToken',
      'req.body.upiPin',
      'req.body.secret',
      '*.password',
      '*.passwordHash',
      '*.refreshToken',
      '*.secret',
    ],
    censor: '[REDACTED]',
  },
});
