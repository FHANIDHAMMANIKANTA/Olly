/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'rgb(var(--olly-brand-50) / <alpha-value>)',
          100: 'rgb(var(--olly-brand-100) / <alpha-value>)',
          200: 'rgb(var(--olly-brand-200) / <alpha-value>)',
          300: 'rgb(var(--olly-brand-300) / <alpha-value>)',
          400: 'rgb(var(--olly-brand-400) / <alpha-value>)',
          500: 'rgb(var(--olly-brand-500) / <alpha-value>)',
          600: 'rgb(var(--olly-brand-600) / <alpha-value>)',
          700: 'rgb(var(--olly-brand-700) / <alpha-value>)',
          800: 'rgb(var(--olly-brand-800) / <alpha-value>)',
          900: 'rgb(var(--olly-brand-900) / <alpha-value>)',
        },
      },
    },
  },
  plugins: [],
};
