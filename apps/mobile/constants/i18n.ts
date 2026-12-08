import { SupportedLanguage } from '@payme/types';

export const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  EN: 'English',
  HI: 'हिन्दी (Hindi)',
  MR: 'मराठी (Marathi)',
};

export const UI_COPY: Record<
  SupportedLanguage,
  {
    greeting: string;
    todayCollection: string;
    tapToSpeak: string;
    voiceExample: string;
    recentTransactions: string;
    noTransactionsYet: string;
    quickActions: string;
    configureUpi: string;
    settings: string;
  }
> = {
  EN: {
    greeting: 'Namaste',
    todayCollection: "Today's Collection",
    tapToSpeak: 'Tap to Speak Amount',
    voiceExample: 'Try saying "80 rupees" or "150 rupees"',
    recentTransactions: 'Recent Transactions',
    noTransactionsYet: 'No verified transactions yet today.',
    quickActions: 'Quick Actions',
    configureUpi: 'UPI Settings',
    settings: 'Account & Language',
  },
  HI: {
    greeting: 'नमस्ते',
    todayCollection: 'आज की कुल कमाई',
    tapToSpeak: 'राशि बोलने के लिए टैप करें',
    voiceExample: 'बोलें "अस्सी रुपये" या "डेढ़ सौ रुपये"',
    recentTransactions: 'हाल के लेन-देन',
    noTransactionsYet: 'आज अभी तक कोई सत्यापित लेन-देन नहीं।',
    quickActions: 'त्वरित कार्य',
    configureUpi: 'UPI सेटिंग्स',
    settings: 'खाता और भाषा',
  },
  MR: {
    greeting: 'नमस्कार',
    todayCollection: 'आजचे एकूण संकलन',
    tapToSpeak: 'रक्कम बोलण्यासाठी टॅप करा',
    voiceExample: '"ऐंशी रुपये" किंवा "दीडशे रुपये" असे म्हणा',
    recentTransactions: 'अलीकडील व्यवहार',
    noTransactionsYet: 'आज अद्याप कोणताही प्रमाणित व्यवहार नाही.',
    quickActions: 'त्वरित कृती',
    configureUpi: 'UPI सेटिंग्ज',
    settings: 'खाते आणि भाषा',
  },
};
