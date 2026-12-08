import { normalizeAmountToInr, parseVoiceAmount } from '@payme/shared';
import { SupportedLanguage } from '@payme/types';
import { env } from '../config/env';
import { AppError } from '../utils/AppError';
import { resolveEffectiveAndroidSttKey } from './voiceSettings.service';

interface SttProviderConfig {
  kind: 'gemini' | 'groq' | 'openai';
  apiKey: string;
}

function inferProviderFromKey(apiKey: string): SttProviderConfig['kind'] {
  if (apiKey.startsWith('AIza')) return 'gemini';
  if (apiKey.startsWith('gsk_')) return 'groq';
  if (apiKey.startsWith('sk-')) return 'openai';
  return 'groq';
}

function resolveEnvSttConfig(): SttProviderConfig | null {
  const apiKey = (
    env.AI_PROVIDER_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GROQ_API_KEY ||
    process.env.OPENAI_API_KEY ||
    ''
  ).trim();

  if (!apiKey) return null;

  const explicit = env.AI_PROVIDER.trim().toLowerCase();
  if (explicit === 'gemini') return { kind: 'gemini', apiKey };
  if (explicit === 'groq') return { kind: 'groq', apiKey };
  if (explicit === 'openai') return { kind: 'openai', apiKey };
  return { kind: inferProviderFromKey(apiKey), apiKey };
}

async function transcribeWithGemini(
  buffer: Buffer,
  mimeType: string,
  apiKey: string,
  language: SupportedLanguage,
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const prompt = [
    `Listen to this short Indian merchant voice recording (preferred language: ${language}, may be English, Hindi, or Marathi).`,
    'Extract ONLY the payment rupee amount spoken (as digits or words, e.g. "50", "150", "100 rupees").',
    'Ignore filler words. If no number is spoken clearly, reply with NONE.',
  ].join(' ');

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType: mimeType || 'audio/mp4',
                data: buffer.toString('base64'),
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 32,
      },
    }),
  });

  if (!response.ok) {
    throw new AppError(502, 'STT_UPSTREAM_ERROR', `Speech transcription failed (${response.status})`);
  }

  const json = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
  if (!text || text.toUpperCase() === 'NONE') return '';
  return text;
}

async function transcribeWithWhisperApi(
  kind: 'groq' | 'openai',
  buffer: Buffer,
  filename: string,
  mimeType: string,
  apiKey: string,
  language: SupportedLanguage,
): Promise<string> {
  const url =
    kind === 'groq'
      ? 'https://api.groq.com/openai/v1/audio/transcriptions'
      : 'https://api.openai.com/v1/audio/transcriptions';

  const form = new FormData();
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType || 'audio/m4a' });
  form.append('file', blob, filename || 'amount.m4a');
  form.append('model', kind === 'groq' ? 'whisper-large-v3-turbo' : 'whisper-1');
  form.append(
    'prompt',
    language === 'HI'
      ? '10, 20, 30, 50, 100, 150, 200, 500, रुपये, सौ, हजार'
      : language === 'MR'
        ? '10, 20, 30, 50, 100, 150, 200, 500, रुपये, दीडशे, शंभर'
        : '10, 20, 30, 50, 100, 150, 200, 500, rupees',
  );
  form.append('temperature', '0');

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: form,
  });

  if (!response.ok) {
    throw new AppError(502, 'STT_UPSTREAM_ERROR', `Speech transcription failed (${response.status})`);
  }

  const json = (await response.json()) as { text?: string };
  return (json.text ?? '').trim();
}

export async function transcribeAndParseVoiceAudio(params: {
  merchantId?: string;
  buffer: Buffer;
  filename: string;
  mimeType: string;
  preferredLanguage?: SupportedLanguage;
}) {
  const dbKey = await resolveEffectiveAndroidSttKey(params.merchantId);
  const config: SttProviderConfig | null = dbKey
    ? { kind: inferProviderFromKey(dbKey.apiKey), apiKey: dbKey.apiKey }
    : resolveEnvSttConfig();

  if (!config) {
    throw new AppError(
      503,
      'STT_PROVIDER_UNCONFIGURED',
      'No Groq API key configured for Android voice recognition. Set your own Groq key in Settings or ask Admin to configure one in the Admin Console.',
    );
  }

  const language = params.preferredLanguage ?? 'EN';
  const transcript =
    config.kind === 'gemini'
      ? await transcribeWithGemini(params.buffer, params.mimeType, config.apiKey, language)
      : await transcribeWithWhisperApi(
          config.kind,
          params.buffer,
          params.filename,
          params.mimeType,
          config.apiKey,
          language,
        );

  const parsed = parseVoiceAmount(transcript, language);
  if (!parsed.success || parsed.amountPaise === undefined) {
    throw new AppError(
      422,
      parsed.errorCode ?? 'UNRECOGNIZED_AMOUNT',
      parsed.errorMessage ?? 'No payment amount number heard. Please speak the amount clearly.',
      { transcript },
    );
  }

  const normalized = normalizeAmountToInr(parsed.amountPaise);
  if (!normalized.valid || normalized.amountPaise === undefined) {
    throw new AppError(
      422,
      normalized.errorCode ?? 'INVALID_AMOUNT',
      normalized.errorMessage ?? 'Amount outside valid UPI range.',
      { transcript },
    );
  }

  return {
    transcript,
    amountPaise: normalized.amountPaise,
    inrDecimalString: normalized.inrDecimalString,
    displayAmount: normalized.displayAmount,
    detectedLanguage: parsed.language,
    confidence: parsed.confidence,
  };
}
