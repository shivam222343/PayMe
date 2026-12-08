import { SupportedLanguage } from '@payme/types';

export interface LanguageDetectionResult {
  language: SupportedLanguage;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  script: 'DEVANAGARI' | 'LATIN' | 'MIXED';
}

const MARATHI_EXCLUSIVE = new Set([
  'ऐंशी',
  'दीडशे',
  'दीड',
  'अडीचशे',
  'अडीच',
  'शंभर',
  'दोनशे',
  'तीनशे',
  'चारशे',
  'पाचशे',
  'सहाशे',
  'सातशे',
  'आठशे',
  'नऊशे',
  'सव्वा',
  'सव्वाशे',
  'साडे',
  'पावणे',
  'दोन',
  'पाच',
  'सहा',
  'नऊ',
  'दहा',
  'सतरा',
  'अठरा',
  'द्या',
  'घ्या',
  'करून',
  'didshe',
  'ainshi',
  'adichshe',
  'shambhar',
  'donshe',
  'pachshe',
  'don',
]);

const HINDI_EXCLUSIVE = new Set([
  'डेढ़',
  'अस्सी',
  'सौ',
  'हज़ार',
  'दो',
  'पाँच',
  'साढ़े',
  'पौने',
  'ढाई',
  'सवा',
  'रुपए',
  'भैया',
  'दीजिए',
  'करो',
  'dedh',
  'dhai',
  'assi',
  'sau',
  'hazaar',
  'pachas',
  'bees',
]);

function containsDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function containsLatin(text: string): boolean {
  return /[a-zA-Z]/.test(text);
}

export function detectSpokenLanguage(
  transcript: string,
  fallbackLanguage: SupportedLanguage = 'EN',
): LanguageDetectionResult {
  const normalized = transcript.trim().toLowerCase();
  const hasDev = containsDevanagari(normalized);
  const hasLat = containsLatin(normalized);
  const script: LanguageDetectionResult['script'] =
    hasDev && hasLat ? 'MIXED' : hasDev ? 'DEVANAGARI' : 'LATIN';

  const tokens = normalized
    .replace(/[₹.,!?/-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  let mrScore = 0;
  let hiScore = 0;

  for (const token of tokens) {
    if (MARATHI_EXCLUSIVE.has(token)) mrScore += 3;
    if (HINDI_EXCLUSIVE.has(token)) hiScore += 3;
  }

  if (mrScore > hiScore && mrScore > 0) {
    return { language: 'MR', confidence: 'HIGH', script };
  }

  if (hiScore > mrScore && hiScore > 0) {
    return { language: 'HI', confidence: 'HIGH', script };
  }

  if (hasDev) {
    return {
      language: fallbackLanguage === 'MR' ? 'MR' : 'HI',
      confidence: 'MEDIUM',
      script,
    };
  }

  if (hasLat) {
    return { language: 'EN', confidence: 'HIGH', script };
  }

  return { language: fallbackLanguage, confidence: 'LOW', script };
}
