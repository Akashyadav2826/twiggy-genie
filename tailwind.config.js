/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#0a1120',
          900: '#0f172a',
          800: '#1e293b',
          700: '#334155',
        },
        spice: {
          50: '#fff7ed',
          100: '#ffedd5',
          500: '#f97316',
          600: '#ea580c',
          700: '#c2410c',
        },
        shield: {
          pass: '#0f766e',
          passBg: '#f0fdfa',
          warn: '#b45309',
          warnBg: '#fffbeb',
          fail: '#b91c1c',
          failBg: '#fef2f2',
          info: '#1d4ed8',
          infoBg: '#eff6ff',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04), 0 6px 18px rgba(15, 23, 42, 0.05)',
        cardHover: '0 4px 12px rgba(15, 23, 42, 0.07), 0 14px 30px rgba(15, 23, 42, 0.09)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
};
