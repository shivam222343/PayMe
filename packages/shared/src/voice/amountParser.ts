import { SupportedLanguage } from '@payme/types';
import { detectSpokenLanguage } from './languageDetectionService';

export interface ParsedAmountResult {
  success: boolean;
  amountPaise?: number;
  language: SupportedLanguage;
  normalizedTranscript: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  errorCode?:
    | 'EMPTY_TRANSCRIPT'
    | 'NEGATIVE_OR_ZERO_AMOUNT'
    | 'UNRECOGNIZED_AMOUNT'
    | 'AMBIGUOUS_AMOUNT';
  errorMessage?: string;
}

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const UNIT_WORDS: Record<string, number> = {
  // English 0-99
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,

  // Hindi & Marathi Devanagari (0-99)
  'शून्य': 0,
  'एक': 1,
  'दो': 2,
  'दोन': 2,
  'तीन': 3,
  'चार': 4,
  'पांच': 5,
  'पाँच': 5,
  'पाच': 5,
  'छह': 6,
  'छे': 6,
  'सहा': 6,
  'सात': 7,
  'आठ': 8,
  'नौ': 9,
  'नऊ': 9,
  'दस': 10,
  'दहा': 10,
  'ग्यारह': 11,
  'अकरा': 11,
  'बारह': 12,
  'बारा': 12,
  'तेरह': 13,
  'तेरा': 13,
  'चौदह': 14,
  'चौदा': 14,
  'पंद्रह': 15,
  'पंधरा': 15,
  'सोलह': 16,
  'सोळा': 16,
  'सत्रह': 17,
  'सतरा': 17,
  'अठारह': 18,
  'अठरा': 18,
  'उन्नीस': 19,
  'एकोणीस': 19,
  'बीस': 20,
  'वीस': 20,
  'इक्कीस': 21,
  'एकवीस': 21,
  'बाइस': 22,
  'बाईस': 22,
  'बावीस': 22,
  'तेईस': 23,
  'तेवीस': 23,
  'चौबीस': 24,
  'चोवीस': 24,
  'पच्चीस': 25,
  'पंचवीस': 25,
  'छब्बीस': 26,
  'सव्वीस': 26,
  'सत्ताईस': 27,
  'सत्तावीस': 27,
  'अट्ठाईस': 28,
  'अठ्ठावीस': 28,
  'उनतीस': 29,
  'एकोणतीस': 29,
  'तीस': 30,
  'इकतीस': 31,
  'एकतीस': 31,
  'बत्तीस': 32,
  'तैंतीस': 33,
  'तेहतीस': 33,
  'चौंतीस': 34,
  'चौतीस': 34,
  'पैंतीस': 35,
  'पस्तीस': 35,
  'छत्तीस': 36,
  'सैंतीस': 37,
  'सदतीस': 37,
  'अड़तीस': 38,
  'अडतीस': 38,
  'उनतालीस': 39,
  'एकोणचाळीस': 39,
  'चालीस': 40,
  'चाळीस': 40,
  'इकतालीस': 41,
  'एक्केचाळीस': 41,
  'बयालीस': 42,
  'बेचाळीस': 42,
  'तैंतालीस': 43,
  'त्रेचाळीस': 43,
  'चवालीस': 44,
  'चव्वेचाळीस': 44,
  'पैंतालीस': 45,
  'पंचेचाळीस': 45,
  'छियालीस': 46,
  'सेहेचाळीस': 46,
  'सैंतालीस': 47,
  'सत्तेचाळीस': 47,
  'अड़तालीस': 48,
  'अठ्ठेचाळीस': 48,
  'उनचास': 49,
  'एकोणपन्नास': 49,
  'पचास': 50,
  'पन्नास': 50,
  'इक्यावन': 51,
  'एकावन्न': 51,
  'बावन': 52,
  'बावन्न': 52,
  'तिरेपन': 53,
  'त्रेपन्न': 53,
  'चौवन': 54,
  'चोपन्न': 54,
  'पचपन': 55,
  'पंचावन्न': 55,
  'छप्पन': 56,
  'सत्तावन': 57,
  'अट्ठावन': 58,
  'अठ्ठावन्न': 58,
  'उनसठ': 59,
  'एकोणसाठ': 59,
  'साठ': 60,
  'इकसठ': 61,
  'एकसष्ठ': 61,
  'बासठ': 62,
  'बासष्ठ': 62,
  'तिरसठ': 63,
  'त्रेसष्ठ': 63,
  'चौंसठ': 64,
  'चौसष्ठ': 64,
  'पैंसठ': 65,
  'पासष्ठ': 65,
  'छियासठ': 66,
  'सहासष्ठ': 66,
  'सड़सठ': 67,
  'सदुसष्ठ': 67,
  'अड़सठ': 68,
  'अडुसष्ठ': 68,
  'उनहत्तर': 69,
  'एकोणसत्तर': 69,
  'सत्तर': 70,
  'इकहत्तर': 71,
  'एकाहत्तर': 71,
  'बहत्तर': 72,
  'तिहत्तर': 73,
  'त्र्याहत्तर': 73,
  'चौहत्तर': 74,
  'चौरहत्तर': 74,
  'पचहत्तर': 75,
  'पंच्याहत्तर': 75,
  'छिहत्तर': 76,
  'शहात्तर': 76,
  'सतहत्तर': 77,
  'सत्याहत्तर': 77,
  'अठहत्तर': 78,
  'अठ्ठ्याहत्तर': 78,
  'उनासी': 79,
  'एकोणऐंशी': 79,
  'अस्सी': 80,
  'ऐंशी': 80,
  'इक्यासी': 81,
  'एक्क्याऐंशी': 81,
  'बयासी': 82,
  'ब्याऐंशी': 82,
  'तिरासी': 83,
  'त्र्याऐंशी': 83,
  'चौरासी': 84,
  'चौऱ्याऐंशी': 84,
  'पचासी': 85,
  'पंच्याऐंशी': 85,
  'छियासी': 86,
  'शहाऐंशी': 86,
  'सतासी': 87,
  'सत्त्याऐंशी': 87,
  'अठासी': 88,
  'अठ्ठ्याऐंशी': 88,
  'नवासी': 89,
  'एकोणनव्वद': 89,
  'नब्बे': 90,
  'नव्वद': 90,
  'इक्यानवे': 91,
  'एक्क्याण्णव': 91,
  'बानवे': 92,
  'ब्याण्णव': 92,
  'तिरानवे': 93,
  'त्र्याण्णव': 93,
  'चौरानवे': 94,
  'चौऱ्याण्णव': 94,
  'पचानवे': 95,
  'पंच्याण्णव': 95,
  'छियानवे': 96,
  'शहाण्णव': 96,
  'सत्तानवे': 97,
  'सत्त्याण्णव': 97,
  'अट्ठानवे': 98,
  'अठ्ठ्याण्णव': 98,
  'निन्यानवे': 99,
  'नव्व्याण्णव': 99,

  // Compound Marathi/Hindi hundreds tokens
  'शंभर': 100,
  'दीडशे': 150,
  'अडीचशे': 250,
  'दोनशे': 200,
  'तीनशे': 300,
  'चारशे': 400,
  'पाचशे': 500,
  'सहाशे': 600,
  'सातशे': 700,
  'आठशे': 800,
  'नऊशे': 900,
  'सव्वाशे': 125,
  'पावणेदोनशे': 175,
  'साडेतीनशे': 350,

  // Romanized Hinglish / Marathi
  ek: 1,
  do: 2,
  don: 2,
  teen: 3,
  char: 4,
  paach: 5,
  panch: 5,
  chhe: 6,
  saha: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  daha: 10,
  pandra: 15,
  pandhra: 15,
  bees: 20,
  vees: 20,
  pachis: 25,
  panchvis: 25,
  tees: 30,
  chalis: 40,
  pachas: 50,
  pannas: 50,
  saath: 60,
  sattar: 70,
  assi: 80,
  ainshi: 80,
  nabbe: 90,
  navvad: 90,
  sau: 100,
  ekso: 100,
  eksau: 100,
  shambhar: 100,
  didshe: 150,
  adichshe: 250,
  donshe: 200,
  dosau: 200,
  teenshe: 300,
  teensau: 300,
  charshe: 400,
  charsau: 400,
  pachshe: 500,
  panchsau: 500,
  paanchsau: 500,
};

const SCALES: Record<string, number> = {
  hundred: 100,
  'सौ': 100,
  'सो': 100,
  'शे': 100,
  sau: 100,
  thousand: 1000,
  'हजार': 1000,
  'हज़ार': 1000,
  hajar: 1000,
  hazaar: 1000,
  lakh: 100000,
  lac: 100000,
  'लाख': 100000,
};

const FRACTION_QUARTER_PREFIXES: Record<string, number> = {
  'डेढ़': 6, // 1.5 * 4
  'दीड': 6,
  dedh: 6,
  'ढाई': 10, // 2.5 * 4
  'अडीच': 10,
  dhai: 10,
  adich: 10,
};

const RELATIVE_QUARTER_MODIFIERS: Record<string, number> = {
  'सवा': 1, // +0.25
  'सव्वा': 1,
  sava: 1,
  savva: 1,
  'साढ़े': 2, // +0.50
  'साडे': 2,
  sadhe: 2,
  sade: 2,
  'पौने': -1, // -0.25
  'पावणे': -1,
  paune: -1,
  pavne: -1,
};

const NOISE_WORDS = new Set([
  'rupee',
  'rupees',
  'rs',
  'inr',
  'only',
  'and',
  'please',
  'pay',
  'amount',
  'for',
  'ka',
  'ki',
  'ke',
  'cha',
  'chi',
  'che',
  'dya',
  'ghya',
  'bhaiya',
  'madam',
  'sir',
  'रुपये',
  'रुपए',
  'रुपया',
  'रूपये',
  'पैसे',
  'द्या',
  'घ्या',
  'लावा',
  'करो',
  'कीजिए',
  'का',
]);

function normalizeDevanagariDigits(input: string): string {
  return input.replace(/[०-९]/g, (ch) => DEVANAGARI_DIGITS[ch] ?? ch);
}

function parseSingleDecimalToPaise(rawDigits: string): number | null {
  const clean = rawDigits.replace(/,/g, '');
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) return null;
  const [rupeePart = '0', paisePart = ''] = clean.split('.');
  const rupees = Number.parseInt(rupeePart, 10);
  const paise = Number.parseInt(paisePart.padEnd(2, '0'), 10);
  return rupees * 100 + paise;
}

function parseWordAndMixedTokensToPaise(tokens: string[]): number | null {
  let totalRupees = 0;
  let current = 0;
  let matchedAny = false;
  let i = 0;

  while (i < tokens.length) {
    const token = tokens[i]!;

    if (NOISE_WORDS.has(token)) {
      i += 1;
      continue;
    }

    const fixedQuarter = FRACTION_QUARTER_PREFIXES[token];
    if (fixedQuarter !== undefined) {
      const nextToken = tokens[i + 1];
      const nextScale = nextToken ? SCALES[nextToken] : undefined;
      if (nextScale) {
        totalRupees += (fixedQuarter * nextScale) / 4;
        matchedAny = true;
        i += 2;
        continue;
      }
    }

    const relQuarter = RELATIVE_QUARTER_MODIFIERS[token];
    if (relQuarter !== undefined) {
      const baseWord = tokens[i + 1];
      const scaleWord = tokens[i + 2];
      const baseVal =
        baseWord !== undefined
          ? UNIT_WORDS[baseWord] ?? (/^\d+$/.test(baseWord) ? Number.parseInt(baseWord, 10) : undefined)
          : undefined;
      const scaleVal = scaleWord ? SCALES[scaleWord] : undefined;

      if (baseVal !== undefined && scaleVal !== undefined) {
        const quarters = baseVal * 4 + relQuarter;
        totalRupees += (quarters * scaleVal) / 4;
        matchedAny = true;
        i += 3;
        continue;
      }

      if (baseWord && SCALES[baseWord]) {
        const quarters = 4 + relQuarter;
        totalRupees += (quarters * SCALES[baseWord]!) / 4;
        matchedAny = true;
        i += 2;
        continue;
      }
    }

    // Handle mixed digit tokens produced by STT like "2 thousand" or "1 hundred 50"
    if (/^\d[\d,]*$/.test(token)) {
      const numVal = Number.parseInt(token.replace(/,/g, ''), 10);
      current += numVal;
      matchedAny = true;
      i += 1;
      continue;
    }

    const unitVal = UNIT_WORDS[token];
    if (unitVal !== undefined) {
      // Indian English pattern: "one fifty" -> 150, "two twenty" -> 220
      if (current >= 1 && current <= 9 && unitVal >= 10 && unitVal < 100) {
        current = current * 100 + unitVal;
      } else {
        current += unitVal;
      }
      matchedAny = true;
      i += 1;
      continue;
    }

    const scaleVal = SCALES[token];
    if (scaleVal !== undefined) {
      const factor = current === 0 ? 1 : current;
      if (scaleVal >= 1000) {
        totalRupees += factor * scaleVal;
        current = 0;
      } else {
        current = factor * scaleVal;
      }
      matchedAny = true;
      i += 1;
      continue;
    }

    // Ignore non-number chatter words
    i += 1;
  }

  const rupees = totalRupees + current;
  if (!matchedAny) return null;
  return Math.round(rupees * 100);
}

export function parseVoiceAmount(
  rawTranscript: string,
  fallbackLanguage: SupportedLanguage = 'EN',
): ParsedAmountResult {
  const trimmed = rawTranscript.trim();
  const detection = detectSpokenLanguage(trimmed, fallbackLanguage);

  if (!trimmed) {
    return {
      success: false,
      language: detection.language,
      normalizedTranscript: '',
      confidence: 'LOW',
      errorCode: 'EMPTY_TRANSCRIPT',
      errorMessage: 'No speech detected. Please tap the microphone and speak the amount.',
    };
  }

  const normalized = normalizeDevanagariDigits(trimmed)
    .toLowerCase()
    .replace(/\ba\.t\.?\b/g, 'eighty')
    .replace(/^(?:to|too)\b(?=\s*(?:rupees?|rs\.?)?$)/g, 'two')
    .replace(/^for\b(?=\s*(?:rupees?|rs\.?)?$)/g, 'four')
    .replace(/^then\b(?=\s*(?:rupees?|rs\.?)?$)/g, 'ten')
    .replace(/\bwon\b(?=\s*(?:rupees?|rs\.?|hundred|thousand)?$)/g, 'one')
    .replace(/\brupiye\b/g, 'rupees');

  // Reject explicit negative cues
  if (/(^|\s)(-\s*\d+|minus|negative|माइनस|उणे)(\s|$)/.test(normalized)) {
    return {
      success: false,
      language: detection.language,
      normalizedTranscript: normalized,
      confidence: 'HIGH',
      errorCode: 'NEGATIVE_OR_ZERO_AMOUNT',
      errorMessage: 'Payment amount must be greater than zero.',
    };
  }

  // Split explicit rupee + paise like "80 rupees 50 paise"
  const paisePhraseMatch = normalized.match(
    /(.+?)\s+(?:rupees?|rs\.?|रुपये|रुपए)\s+(\d{1,2})\s+(?:paise|paisa|पैसे)/,
  );
  if (paisePhraseMatch) {
    const rupeePart = parseVoiceAmount(paisePhraseMatch[1]!, detection.language);
    const paiseVal = Number.parseInt(paisePhraseMatch[2]!, 10);
    if (rupeePart.success && rupeePart.amountPaise !== undefined && paiseVal >= 0 && paiseVal < 100) {
      return {
        success: true,
        amountPaise: rupeePart.amountPaise + paiseVal,
        language: detection.language,
        normalizedTranscript: normalized,
        confidence: 'HIGH',
      };
    }
  }

  // Reject explicit ambiguous alternatives like "50 or 80" / "50 ya 80"
  if (/\d\s+(?:or|ya|या|किंवा)\s+\d/.test(normalized)) {
    return {
      success: false,
      language: detection.language,
      normalizedTranscript: normalized,
      confidence: 'LOW',
      errorCode: 'AMBIGUOUS_AMOUNT',
      errorMessage: 'Multiple numbers detected. Please speak a single payment amount clearly.',
    };
  }

  const hasScaleWord = Object.keys(SCALES).some((scale) =>
    new RegExp(`(?:^|\\s)${scale}(?:\\s|$)`).test(normalized.replace(/[₹.,!?/-]/g, ' ')),
  );

  // Pure digit extraction when no scale words ("hundred"/"thousand"/"सौ"/"हजार") are present
  const digitMatches = normalized.match(/\d[\d,]*(?:\.\d{1,2})?/g);
  if (digitMatches && !hasScaleWord) {
    const uniqueNormalized = Array.from(
      new Set(digitMatches.map((m) => m.replace(/,/g, ''))),
    );
    if (uniqueNormalized.length > 1) {
      return {
        success: false,
        language: detection.language,
        normalizedTranscript: normalized,
        confidence: 'LOW',
        errorCode: 'AMBIGUOUS_AMOUNT',
        errorMessage: 'Multiple numbers detected. Please speak a single payment amount clearly.',
      };
    }

    const numericPaise = parseSingleDecimalToPaise(uniqueNormalized[0]!);
    if (numericPaise !== null) {
      if (numericPaise <= 0) {
        return {
          success: false,
          language: detection.language,
          normalizedTranscript: normalized,
          confidence: 'HIGH',
          errorCode: 'NEGATIVE_OR_ZERO_AMOUNT',
          errorMessage: 'Payment amount must be at least ₹1.',
        };
      }

      return {
        success: true,
        amountPaise: numericPaise,
        language: detection.language,
        normalizedTranscript: normalized,
        confidence: 'HIGH',
      };
    }
  }

  // Word + mixed digit/scale parsing across English, Hindi, and Marathi
  const cleanTokens = normalized
    .replace(/[₹.,!?/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const wordPaise = parseWordAndMixedTokensToPaise(cleanTokens);
  if (wordPaise === null) {
    return {
      success: false,
      language: detection.language,
      normalizedTranscript: normalized,
      confidence: 'LOW',
      errorCode: 'UNRECOGNIZED_AMOUNT',
      errorMessage: 'Could not detect a number. Please speak an amount clearly.',
    };
  }

  if (wordPaise <= 0) {
    return {
      success: false,
      language: detection.language,
      normalizedTranscript: normalized,
      confidence: 'HIGH',
      errorCode: 'NEGATIVE_OR_ZERO_AMOUNT',
      errorMessage: 'Payment amount must be at least ₹1.',
    };
  }

  return {
    success: true,
    amountPaise: wordPaise,
    language: detection.language,
    normalizedTranscript: normalized,
    confidence: detection.confidence === 'LOW' ? 'MEDIUM' : detection.confidence,
  };
}
