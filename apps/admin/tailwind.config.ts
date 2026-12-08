import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        payme: {
          primary: '#123C2E',
          secondary: '#1D5A43',
          accent: '#35B779',
          bg: '#F7F9F7',
          surface: '#FFFFFF',
          text: '#17231D',
          muted: '#77837B',
          error: '#DC4545',
          warning: '#E6A23C',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Roboto', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
