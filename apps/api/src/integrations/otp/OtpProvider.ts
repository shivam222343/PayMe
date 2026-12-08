import { env } from '../../config/env';
import { AppError } from '../../utils/AppError';
import { logger } from '../../utils/logger';

export interface OtpDispatchResult {
  delivered: boolean;
  provider: string;
  devOnlyPreview?: string;
}

export interface OtpProvider {
  readonly name: string;
  readonly isConfigured: boolean;
  sendOtp(phone: string, otp: string): Promise<OtpDispatchResult>;
}

/**
 * Development-only OTP provider.
 * Refuses to simulate OTP delivery in production mode.
 */
export class DevConsoleOtpProvider implements OtpProvider {
  public readonly name = 'dev_console';
  public readonly isConfigured = false;

  public async sendOtp(phone: string, otp: string): Promise<OtpDispatchResult> {
    if (env.NODE_ENV === 'production') {
      throw new AppError(
        503,
        'OTP_PROVIDER_UNCONFIGURED',
        'An authorized OTP provider must be configured in production mode.',
      );
    }

    logger.info({ phone, otpPreview: otp }, '[DEV ONLY] OTP generated for verification');
    return {
      delivered: true,
      provider: this.name,
      devOnlyPreview: otp,
    };
  }
}

export function getOtpProvider(): OtpProvider {
  if (env.OTP_PROVIDER === 'dev_console' || !env.OTP_PROVIDER_API_KEY) {
    return new DevConsoleOtpProvider();
  }

  throw new AppError(
    503,
    'OTP_PROVIDER_UNIMPLEMENTED',
    `Configured OTP provider "${env.OTP_PROVIDER}" adapter is not yet integrated.`,
  );
}
