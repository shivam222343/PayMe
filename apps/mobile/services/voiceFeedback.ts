import { createAudioPlayer } from 'expo-audio';
import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import { SupportedLanguage } from '@payme/types';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const SUCCESS_CHIME_ASSET = require('../assets/success-chime.wav');

const SPEECH_LOCALE: Record<SupportedLanguage, string> = {
  EN: 'en-IN',
  HI: 'hi-IN',
  MR: 'mr-IN',
};

export function buildPaymentAnnouncementText(
  amountPaise: number,
  language: SupportedLanguage,
): string {
  const rupees = Math.floor(amountPaise / 100);
  const paise = amountPaise % 100;

  if (language === 'HI') {
    return paise > 0
      ? `${rupees} रुपये ${paise} पैसे प्राप्त हुए`
      : `${rupees} रुपये प्राप्त हुए`;
  }

  if (language === 'MR') {
    return paise > 0
      ? `${rupees} रुपये ${paise} पैसे प्राप्त झाले`
      : `${rupees} रुपये प्राप्त झाले`;
  }

  return paise > 0
    ? `Received ${rupees} rupees and ${paise} paise`
    : `Received ${rupees} rupees`;
}

async function playWebChime(): Promise<void> {
  if (typeof window === 'undefined') return;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + startOffset);
      osc.stop(ctx.currentTime + startOffset + duration);
    };

    playTone(1046.5, 0, 0.18);
    playTone(1318.51, 0.13, 0.28);
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 600);
  } catch {
    // Ignore audio context autoplay blocks
  }
}

async function playNativeChime(): Promise<void> {
  try {
    const player = createAudioPlayer(SUCCESS_CHIME_ASSET);
    player.play();
    setTimeout(() => {
      try {
        player.remove();
      } catch {
        // Ignore cleanup errors
      }
    }, 1500);
  } catch {
    // Fallback cleanly to speech if audio player cannot initialize
  }
}

export async function announcePaymentSuccess(
  amountPaise: number,
  language: SupportedLanguage,
): Promise<void> {
  if (Platform.OS === 'web') {
    await playWebChime();
  } else {
    await playNativeChime();
  }

  const phrase = buildPaymentAnnouncementText(amountPaise, language);

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    // Safety fallback in case TTS callbacks never fire on muted/unsupported devices
    const safetyTimer = setTimeout(finish, 4500);

    setTimeout(() => {
      try {
        Speech.stop();
        Speech.speak(phrase, {
          language: SPEECH_LOCALE[language],
          rate: 0.95,
          pitch: 1.0,
          onDone: () => {
            clearTimeout(safetyTimer);
            finish();
          },
          onStopped: () => {
            clearTimeout(safetyTimer);
            finish();
          },
          onError: () => {
            clearTimeout(safetyTimer);
            finish();
          },
        });
      } catch {
        clearTimeout(safetyTimer);
        finish();
      }
    }, 420);
  });
}
