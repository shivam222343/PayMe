import { PermissionsAndroid, Platform } from 'react-native';
import { ParsedAmountResult, normalizeAmountToInr, parseVoiceAmount } from '@payme/shared';
import { SupportedLanguage } from '@payme/types';

export type SpeechCapability = 'WEB_SPEECH_ACTIVE' | 'MANUAL_TRANSCRIPT_FALLBACK';

export interface NumberDetectedPayload {
  transcript: string;
  parsed: ParsedAmountResult;
  amountPaise: number;
}

export interface SpeechCallbacks {
  onInterimResult?: (transcript: string) => void;
  onNumberDetected: (payload: NumberDetectedPayload) => void;
  onIgnoredNonNumber?: (transcript: string) => void;
  onError: (
    code: 'PERMISSION_DENIED' | 'NO_SPEECH' | 'NOT_SUPPORTED' | 'UNKNOWN',
    message: string,
  ) => void;
  onEnd?: () => void;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult:
    | ((event: {
        resultIndex?: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
      }) => void)
    | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const LOCALE_MAP: Record<SupportedLanguage, string> = {
  EN: 'en-IN',
  HI: 'hi-IN',
  MR: 'mr-IN',
};

const INTERIM_SETTLE_MS = 400;
const MAX_LISTEN_MS = 10000;

function getWebSpeechConstructor(): (new () => BrowserSpeechRecognition) | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export class SpeechRecognitionService {
  private activeRecognition: BrowserSpeechRecognition | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private maxListenTimer: ReturnType<typeof setTimeout> | null = null;

  public getCapability(): SpeechCapability {
    return getWebSpeechConstructor() ? 'WEB_SPEECH_ACTIVE' : 'MANUAL_TRANSCRIPT_FALLBACK';
  }

  public async requestMicrophonePermission(): Promise<boolean> {
    if (Platform.OS === 'android') {
      const result = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
        {
          title: 'PayMe Microphone Permission',
          message: 'PayMe needs microphone access so you can speak payment amounts hands-free.',
          buttonPositive: 'Allow',
          buttonNegative: 'Deny',
        },
      );
      return result === PermissionsAndroid.RESULTS.GRANTED;
    }

    // On Web, SpeechRecognition.start() prompts directly without double-acquiring the mic stream.
    return true;
  }

  private clearTimers(): void {
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
    if (this.maxListenTimer) {
      clearTimeout(this.maxListenTimer);
      this.maxListenTimer = null;
    }
  }

  public async startListening(language: SupportedLanguage, callbacks: SpeechCallbacks): Promise<void> {
    const granted = await this.requestMicrophonePermission();
    if (!granted) {
      callbacks.onError(
        'PERMISSION_DENIED',
        'Microphone permission denied. Please enable microphone access in device settings.',
      );
      return;
    }

    const WebSpeech = getWebSpeechConstructor();
    if (!WebSpeech) {
      callbacks.onError(
        'NOT_SUPPORTED',
        'Live device speech recognition requires a custom native build or Chrome/Edge web browser.',
      );
      return;
    }

    this.stopListening();

    const recognition = new WebSpeech();
    recognition.lang = LOCALE_MAP[language];
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.continuous = true;

    let emitted = false;
    let latestValid: NumberDetectedPayload | null = null;

    const finalizeWithNumber = (payload: NumberDetectedPayload) => {
      if (emitted) return;
      emitted = true;
      this.clearTimers();
      try {
        recognition.abort();
      } catch {
        // Ignore abort errors
      }
      this.activeRecognition = null;
      callbacks.onNumberDetected(payload);
    };

    this.maxListenTimer = setTimeout(() => {
      if (emitted) return;
      if (latestValid) {
        finalizeWithNumber(latestValid);
        return;
      }
      this.stopListening();
      callbacks.onError('NO_SPEECH', 'No payment number heard. Tap mic and speak an amount.');
    }, MAX_LISTEN_MS);

    recognition.onresult = (event) => {
      if (emitted) return;

      const startIndex = event.resultIndex ?? 0;
      let latestTranscript = '';
      let isFinal = false;

      for (let i = startIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (!res) continue;
        if (res.isFinal) isFinal = true;

        // Check alternatives so numeric transcription wins over homophones (e.g. "80" vs "eighty" / "A.T.")
        for (let alt = 0; alt < res.length; alt += 1) {
          const candidate = res[alt]?.transcript?.trim() ?? '';
          if (!candidate) continue;
          if (!latestTranscript) latestTranscript = candidate;

          const parsed = parseVoiceAmount(candidate, language);
          if (parsed.success && parsed.amountPaise !== undefined) {
            const normalized = normalizeAmountToInr(parsed.amountPaise);
            if (normalized.valid && normalized.amountPaise !== undefined) {
              latestValid = {
                transcript: candidate,
                parsed,
                amountPaise: normalized.amountPaise,
              };
              latestTranscript = candidate;
              break;
            }
          }
        }
      }

      if (!latestTranscript) return;
      callbacks.onInterimResult?.(latestTranscript);

      if (latestValid) {
        if (isFinal) {
          finalizeWithNumber(latestValid);
          return;
        }
        if (this.settleTimer) clearTimeout(this.settleTimer);
        this.settleTimer = setTimeout(() => {
          if (latestValid && !emitted) {
            finalizeWithNumber(latestValid);
          }
        }, INTERIM_SETTLE_MS);
      } else {
        // Non-number speech: ignore and keep listening for numbers only
        callbacks.onIgnoredNonNumber?.(latestTranscript);
      }
    };

    recognition.onerror = (event) => {
      if (emitted) return;
      if (event.error === 'aborted') return;

      this.clearTimers();
      this.activeRecognition = null;

      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        callbacks.onError('PERMISSION_DENIED', 'Microphone permission was denied.');
        return;
      }
      if (event.error === 'no-speech') {
        callbacks.onError('NO_SPEECH', 'No number heard. Please speak the payment amount clearly.');
        return;
      }
      callbacks.onError('UNKNOWN', `Speech recognition error: ${event.error}`);
    };

    recognition.onend = () => {
      if (emitted) return;
      if (latestValid) {
        finalizeWithNumber(latestValid);
        return;
      }
      this.clearTimers();
      this.activeRecognition = null;
      callbacks.onEnd?.();
    };

    this.activeRecognition = recognition;
    try {
      recognition.start();
    } catch (err) {
      this.clearTimers();
      this.activeRecognition = null;
      callbacks.onError('UNKNOWN', (err as Error).message || 'Unable to start microphone.');
    }
  }

  public stopListening(): void {
    this.clearTimers();
    if (this.activeRecognition) {
      try {
        this.activeRecognition.abort();
      } catch {
        // Ignore stop/abort errors
      }
      this.activeRecognition = null;
    }
  }
}

export const speechRecognitionService = new SpeechRecognitionService();
