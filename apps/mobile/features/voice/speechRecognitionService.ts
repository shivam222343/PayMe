import { requireOptionalNativeModule } from 'expo';
import { AudioModule, RecordingPresets } from 'expo-audio';
import type { EventSubscription } from 'expo-modules-core';
import type { ExpoSpeechRecognitionModuleType } from 'expo-speech-recognition/build/ExpoSpeechRecognitionModule.types';
import { PermissionsAndroid, Platform } from 'react-native';
import { ParsedAmountResult, normalizeAmountToInr, parseVoiceAmount } from '@payme/shared';
import { SupportedLanguage } from '@payme/types';
import { ApiClientError, paymentsApi } from '../../services/api';

export type SpeechCapability =
  | 'WEB_SPEECH_ACTIVE'
  | 'NATIVE_SPEECH_ACTIVE'
  | 'NATIVE_AUDIO_STT_ACTIVE'
  | 'MANUAL_TRANSCRIPT_FALLBACK';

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

const CONTEXTUAL_NUMBER_HINTS = [
  '10',
  '20',
  '30',
  '50',
  '100',
  '150',
  '200',
  '500',
  'rupees',
  'रुपये',
  'सौ',
  'पचास',
  'दीडशे',
  'शंभर',
];

const INTERIM_SETTLE_MS = 160;
const MAX_LISTEN_MS = 12000;
const MAX_AUDIO_RECORD_MS = 4500;
const SILENCE_AFTER_SPEECH_MS = 700;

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

function getNativeSpeechModule(): ExpoSpeechRecognitionModuleType | null {
  if (Platform.OS === 'web') return null;
  try {
    const available = requireOptionalNativeModule<ExpoSpeechRecognitionModuleType>('ExpoSpeechRecognition');
    if (!available) return null;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require('expo-speech-recognition') as {
      ExpoSpeechRecognitionModule?: ExpoSpeechRecognitionModuleType;
    };
    return pkg.ExpoSpeechRecognitionModule ?? available;
  } catch {
    return null;
  }
}

function extractValidNumberFromAlternatives(
  candidates: string[],
  language: SupportedLanguage,
): NumberDetectedPayload | null {
  for (const raw of candidates) {
    const candidate = raw.trim();
    if (!candidate) continue;
    const parsed = parseVoiceAmount(candidate, language);
    if (parsed.success && parsed.amountPaise !== undefined) {
      const normalized = normalizeAmountToInr(parsed.amountPaise);
      if (normalized.valid && normalized.amountPaise !== undefined) {
        return {
          transcript: candidate,
          parsed,
          amountPaise: normalized.amountPaise,
        };
      }
    }
  }
  return null;
}

export class SpeechRecognitionService {
  private activeWebRecognition: BrowserSpeechRecognition | null = null;
  private nativeSubs: EventSubscription[] = [];
  private activeRecorder: InstanceType<typeof AudioModule.AudioRecorder> | null = null;
  private audioPollTimer: ReturnType<typeof setInterval> | null = null;
  private audioFinalizeTrigger: (() => Promise<void>) | null = null;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;
  private maxListenTimer: ReturnType<typeof setTimeout> | null = null;
  private stoppedManually = false;

  public getCapability(): SpeechCapability {
    if (Platform.OS === 'web') {
      return getWebSpeechConstructor() ? 'WEB_SPEECH_ACTIVE' : 'MANUAL_TRANSCRIPT_FALLBACK';
    }
    if (getNativeSpeechModule()) {
      return 'NATIVE_SPEECH_ACTIVE';
    }
    return 'NATIVE_AUDIO_STT_ACTIVE';
  }

  public getEngineHint(): string {
    const cap = this.getCapability();
    if (cap === 'NATIVE_SPEECH_ACTIVE') {
      const mod = getNativeSpeechModule();
      const onDevice = mod?.supportsOnDeviceRecognition?.() ?? false;
      return onDevice ? 'On-Device Android SpeechRecognizer' : 'Android SpeechRecognizer';
    }
    if (cap === 'WEB_SPEECH_ACTIVE') return 'Live Browser Speech';
    if (cap === 'NATIVE_AUDIO_STT_ACTIVE') {
      return 'Expo Go Audio (build APK/Dev Client for Android SpeechRecognizer)';
    }
    return 'Quick Tags & Manual Entry';
  }

  public async requestMicrophonePermission(): Promise<boolean> {
    if (Platform.OS === 'web') {
      return true;
    }

    const nativeSpeech = getNativeSpeechModule();
    if (nativeSpeech) {
      try {
        const perm = await nativeSpeech.requestPermissionsAsync();
        if (perm.granted) return true;
      } catch {
        // Fall through to PermissionsAndroid / AudioModule check
      }
    }

    try {
      const audioPerm = await AudioModule.requestRecordingPermissionsAsync();
      if (audioPerm.granted) return true;
    } catch {
      // Fall through to PermissionsAndroid on older devices
    }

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

    return false;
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
    if (this.audioPollTimer) {
      clearInterval(this.audioPollTimer);
      this.audioPollTimer = null;
    }
  }

  private clearNativeSubscriptions(): void {
    for (const sub of this.nativeSubs) {
      try {
        sub.remove();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.nativeSubs = [];
  }

  public async finishActiveCaptureIfAny(): Promise<boolean> {
    if (this.audioFinalizeTrigger) {
      await this.audioFinalizeTrigger();
      return true;
    }
    return false;
  }

  public async startListening(language: SupportedLanguage, callbacks: SpeechCallbacks): Promise<void> {
    this.stopListening();
    this.stoppedManually = false;

    const granted = await this.requestMicrophonePermission();
    if (!granted) {
      callbacks.onError(
        'PERMISSION_DENIED',
        'Microphone permission denied. Please enable microphone access in device settings.',
      );
      return;
    }

    if (Platform.OS === 'web') {
      this.startWebSpeech(language, callbacks);
      return;
    }

    const nativeSpeech = getNativeSpeechModule();
    if (nativeSpeech) {
      this.startNativeSpeech(nativeSpeech, language, callbacks);
      return;
    }

    await this.startExpoAudioTranscription(language, callbacks);
  }

  private startNativeSpeech(
    nativeSpeech: ExpoSpeechRecognitionModuleType,
    language: SupportedLanguage,
    callbacks: SpeechCallbacks,
  ): void {
    let emitted = false;
    let latestValid: NumberDetectedPayload | null = null;
    let activeAttempt = 0;
    let tryOnDevice = Boolean(nativeSpeech.supportsOnDeviceRecognition?.());

    const cleanup = () => {
      this.clearTimers();
      this.clearNativeSubscriptions();
      try {
        nativeSpeech.abort();
      } catch {
        // Ignore
      }
    };

    const finalizeWithNumber = (payload: NumberDetectedPayload) => {
      if (emitted) return;
      emitted = true;
      cleanup();
      callbacks.onNumberDetected(payload);
    };

    const beginAttempt = () => {
      if (emitted || this.stoppedManually) return;
      activeAttempt += 1;
      try {
        nativeSpeech.start({
          lang: LOCALE_MAP[language],
          interimResults: true,
          maxAlternatives: 5,
          continuous: false,
          addsPunctuation: false,
          requiresOnDeviceRecognition: tryOnDevice,
          androidAudioFocus: true,
          contextualStrings: CONTEXTUAL_NUMBER_HINTS,
          androidIntentOptions: {
            EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1500,
            EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 900,
          },
        });
      } catch (err) {
        if (tryOnDevice) {
          tryOnDevice = false;
          beginAttempt();
          return;
        }
        cleanup();
        callbacks.onError('UNKNOWN', (err as Error).message || 'Unable to start speech recognition.');
      }
    };

    this.maxListenTimer = setTimeout(() => {
      if (emitted) return;
      if (latestValid) {
        finalizeWithNumber(latestValid);
        return;
      }
      cleanup();
      callbacks.onError('NO_SPEECH', 'No payment number heard. Tap mic and speak an amount.');
    }, MAX_LISTEN_MS);

    this.nativeSubs.push(
      nativeSpeech.addListener('result', (event) => {
        if (emitted || this.stoppedManually) return;
        const transcripts = (event.results ?? []).map((r) => r.transcript).filter(Boolean);
        const primary = transcripts[0] ?? '';
        if (primary) {
          callbacks.onInterimResult?.(primary);
        }

        const matched = extractValidNumberFromAlternatives(transcripts, language);
        if (matched) {
          latestValid = matched;
          if (event.isFinal) {
            finalizeWithNumber(matched);
            return;
          }
          if (this.settleTimer) clearTimeout(this.settleTimer);
          this.settleTimer = setTimeout(() => {
            if (latestValid && !emitted) {
              finalizeWithNumber(latestValid);
            }
          }, INTERIM_SETTLE_MS);
        } else if (primary) {
          callbacks.onIgnoredNonNumber?.(primary);
        }
      }),
    );

    this.nativeSubs.push(
      nativeSpeech.addListener('error', (event) => {
        if (emitted || this.stoppedManually) return;
        if (event.error === 'aborted') return;

        // If strict on-device model is not downloaded for this locale, seamlessly fall back to Android SpeechRecognizer service
        if (
          tryOnDevice &&
          (event.error === 'language-not-supported' ||
            event.error === 'service-not-allowed' ||
            event.error === 'unknown' ||
            event.error === 'client')
        ) {
          tryOnDevice = false;
          beginAttempt();
          return;
        }

        if (event.error === 'no-speech' || event.error === 'speech-timeout') {
          if (latestValid) {
            finalizeWithNumber(latestValid);
            return;
          }
          if (activeAttempt < 2) {
            beginAttempt();
            return;
          }
          cleanup();
          callbacks.onError('NO_SPEECH', 'No number heard. Please speak the payment amount clearly.');
          return;
        }

        cleanup();
        if (event.error === 'not-allowed') {
          callbacks.onError('PERMISSION_DENIED', 'Microphone or speech recognition permission denied.');
          return;
        }
        // Fallback smoothly to backend Groq Whisper audio STT on Android devices without Google SpeechRecognizer
        if (!emitted && !this.stoppedManually) {
          void this.startExpoAudioTranscription(language, callbacks);
        }
      }),
    );

    this.nativeSubs.push(
      nativeSpeech.addListener('end', () => {
        if (emitted || this.stoppedManually) return;
        if (latestValid) {
          finalizeWithNumber(latestValid);
          return;
        }
        // User spoke chatter with no number: keep listening seamlessly inside maxListenTimer
        if (activeAttempt < 3) {
          beginAttempt();
          return;
        }
        cleanup();
        callbacks.onEnd?.();
      }),
    );

    beginAttempt();
  }

  private startWebSpeech(language: SupportedLanguage, callbacks: SpeechCallbacks): void {
    const WebSpeech = getWebSpeechConstructor();
    if (!WebSpeech) {
      callbacks.onError(
        'NOT_SUPPORTED',
        'Live browser speech recognition works in Chrome/Edge or Android browsers.',
      );
      return;
    }

    let emitted = false;
    let latestValid: NumberDetectedPayload | null = null;
    let attempts = 0;

    const finalizeWithNumber = (payload: NumberDetectedPayload) => {
      if (emitted) return;
      emitted = true;
      this.clearTimers();
      try {
        this.activeWebRecognition?.abort();
      } catch {
        // Ignore abort errors
      }
      this.activeWebRecognition = null;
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

    const launchSingleUtterance = () => {
      if (emitted || this.stoppedManually) return;
      attempts += 1;

      const recognition = new WebSpeech();
      recognition.lang = LOCALE_MAP[language];
      recognition.interimResults = true;
      recognition.maxAlternatives = 5;
      recognition.continuous = false;

      recognition.onresult = (event) => {
        if (emitted || this.stoppedManually) return;
        const startIndex = event.resultIndex ?? 0;
        let latestTranscript = '';
        let isFinal = false;

        for (let i = startIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          if (!res) continue;
          if (res.isFinal) isFinal = true;

          const candidates: string[] = [];
          for (let alt = 0; alt < res.length; alt += 1) {
            const c = res[alt]?.transcript?.trim();
            if (c) candidates.push(c);
          }
          if (!latestTranscript && candidates[0]) {
            latestTranscript = candidates[0];
          }

          const matched = extractValidNumberFromAlternatives(candidates, language);
          if (matched) {
            latestValid = matched;
            latestTranscript = matched.transcript;
            break;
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
          callbacks.onIgnoredNonNumber?.(latestTranscript);
        }
      };

      recognition.onerror = (event) => {
        if (emitted || this.stoppedManually) return;
        if (event.error === 'aborted') return;

        if (event.error === 'no-speech' && attempts < 2) {
          launchSingleUtterance();
          return;
        }

        this.clearTimers();
        this.activeWebRecognition = null;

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
        if (emitted || this.stoppedManually) return;
        if (latestValid) {
          finalizeWithNumber(latestValid);
          return;
        }
        // If only non-number noise occurred, restart quickly for numbers-only capture
        if (attempts < 3) {
          launchSingleUtterance();
          return;
        }
        this.clearTimers();
        this.activeWebRecognition = null;
        callbacks.onEnd?.();
      };

      this.activeWebRecognition = recognition;
      try {
        recognition.start();
      } catch (err) {
        this.clearTimers();
        this.activeWebRecognition = null;
        callbacks.onError('UNKNOWN', (err as Error).message || 'Unable to start microphone.');
      }
    };

    launchSingleUtterance();
  }

  private async startExpoAudioTranscription(
    language: SupportedLanguage,
    callbacks: SpeechCallbacks,
  ): Promise<void> {
    let submitted = false;

    try {
      await AudioModule.setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });

      const recorderOptions = {
        ...RecordingPresets.LOW_QUALITY,
        isMeteringEnabled: true,
      };
      const recorder = new AudioModule.AudioRecorder({
        extension: recorderOptions.extension,
        sampleRate: recorderOptions.sampleRate,
        numberOfChannels: recorderOptions.numberOfChannels,
        bitRate: recorderOptions.bitRate,
        isMeteringEnabled: true,
        ...(Platform.OS === 'android' ? recorderOptions.android : recorderOptions.ios),
      });
      await recorder.prepareToRecordAsync(recorderOptions);
      this.activeRecorder = recorder;
      recorder.record();

      let speechDetectedAt = 0;
      let lastLoudAt = 0;
      let baselineLevel = -60;
      let sampleCount = 0;
      const startedAt = Date.now();

      const submitAudio = async () => {
        if (submitted) return;
        submitted = true;
        this.audioFinalizeTrigger = null;
        this.clearTimers();

        let statusUrl: string | null = null;
        try {
          statusUrl = recorder.getStatus().url;
          await recorder.stop();
        } catch {
          // Ignore stop race
        }

        const uri = recorder.uri ?? statusUrl;
        this.activeRecorder = null;

        try {
          await AudioModule.setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
          });
        } catch {
          // Ignore audio mode reset errors
        }

        if (this.stoppedManually) {
          callbacks.onEnd?.();
          return;
        }

        if (!uri) {
          callbacks.onError('NO_SPEECH', 'No audio captured. Please try speaking again.');
          return;
        }

        callbacks.onInterimResult?.('Recognizing spoken amount...');
        try {
          const result = await paymentsApi.transcribeVoiceAudio(uri, language);
          const parsed: ParsedAmountResult = {
            success: true,
            amountPaise: result.amountPaise,
            language: result.detectedLanguage,
            normalizedTranscript: result.transcript,
            confidence: result.confidence,
          };
          callbacks.onNumberDetected({
            transcript: result.transcript,
            parsed,
            amountPaise: result.amountPaise,
          });
        } catch (err) {
          if (
            err instanceof ApiClientError &&
            (err.code === 'STT_PROVIDER_UNCONFIGURED' || err.status === 404)
          ) {
            callbacks.onError(
              'NOT_SUPPORTED',
              err.status === 404
                ? 'Voice transcription endpoint not yet deployed on Render backend. Push backend changes and set AI_PROVIDER_API_KEY, or tap quick amount tags / type amount.'
                : err.message,
            );
            return;
          }
          callbacks.onError(
            'NO_SPEECH',
            err instanceof Error
              ? err.message
              : 'Could not recognize payment amount from speech.',
          );
        }
      };

      this.audioFinalizeTrigger = submitAudio;

      this.audioPollTimer = setInterval(() => {
        if (submitted || this.stoppedManually) return;
        let state: ReturnType<typeof recorder.getStatus>;
        try {
          state = recorder.getStatus();
        } catch {
          return;
        }

        const elapsed = Date.now() - startedAt;
        const level = state.metering;
        if (typeof level === 'number') {
          sampleCount += 1;
          if (sampleCount <= 3) {
            baselineLevel = Math.min(-35, Math.max(baselineLevel, level));
          }
          const speechThreshold = Math.max(-36, baselineLevel + 10);
          if (level > speechThreshold) {
            if (!speechDetectedAt) {
              speechDetectedAt = Date.now();
              callbacks.onInterimResult?.('Listening...');
            }
            lastLoudAt = Date.now();
          }
        }

        if (speechDetectedAt && Date.now() - lastLoudAt >= SILENCE_AFTER_SPEECH_MS && elapsed >= 900) {
          void submitAudio();
          return;
        }

        if (elapsed >= MAX_AUDIO_RECORD_MS) {
          void submitAudio();
        }
      }, 100);
    } catch (err) {
      this.clearTimers();
      this.audioFinalizeTrigger = null;
      this.activeRecorder = null;
      callbacks.onError(
        'NOT_SUPPORTED',
        (err as Error).message || 'Audio recording unavailable on this device.',
      );
    }
  }

  public stopListening(): void {
    this.stoppedManually = true;
    this.audioFinalizeTrigger = null;
    this.clearTimers();
    this.clearNativeSubscriptions();

    if (this.activeWebRecognition) {
      try {
        this.activeWebRecognition.abort();
      } catch {
        // Ignore stop/abort errors
      }
      this.activeWebRecognition = null;
    }

    const nativeSpeech = getNativeSpeechModule();
    if (nativeSpeech) {
      try {
        nativeSpeech.abort();
      } catch {
        // Ignore abort errors
      }
    }

    if (this.activeRecorder) {
      const rec = this.activeRecorder;
      this.activeRecorder = null;
      void rec.stop().catch(() => undefined);
    }
  }
}

export const speechRecognitionService = new SpeechRecognitionService();
