import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        payme: {
          primary: '#123C2E',
          secondary: '#1B5E3C',
          accent: '#1E9E49',
          orange: '#F97316',
          orangeDark: '#EA580C',
          orangeSoft: '#FFF3E8',
          bg: '#F6FBF7',
          surface: '#FFFFFF',
          text: '#17231D',
          muted: '#64746B',
          error: '#DC4545',
          warning: '#F59E0B',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Roboto', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
