/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: '#0a0a0b',
        canvas: '#0a0a0b',
        surface: '#131316',
        surfaceBorder: '#232329',
        edge: '#232329',
        card: '#1a1a1f',
        cardHover: '#232329',
        well: '#0d0d10',
        brand: {
          50: '#fffbeb',
          100: '#fef3c7',
          200: '#fde68a',
          300: '#fcd34d',
          400: '#fbbf24',
          500: '#f59e0b',
          600: '#d97706',
          700: '#b45309',
          800: '#92400e',
          900: '#78350f',
        },
        accent: {
          green: '#22c55e',
          orange: '#f59e0b',
          rose: '#ef4444',
        }
      }
    },
  },
  plugins: [],
}
