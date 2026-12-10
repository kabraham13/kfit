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
        background: '#141815',
        canvas: '#141815',
        surface: '#1e241f',
        surfaceBorder: '#394139',
        edge: '#394139',
        card: '#293029',
        cardHover: '#394139',
        well: '#181d19',
        zinc: {
          100: '#f4f5ec', 200: '#dfe3d7', 300: '#c5cdc0', 400: '#abb6a8',
          500: '#9aa698', 600: '#829080', 700: '#556253', 800: '#394339', 950: '#182019',
        },
        brand: {
          50: '#f8fbea',
          100: '#eff8ce',
          200: '#e8f6b5',
          300: '#e1f4a1',
          400: '#e4f79f',
          500: '#d5ee82',
          600: '#a9c45f',
          700: '#788e41',
          800: '#505f2c',
          900: '#394321',
        },
        accent: {
          green: '#22c55e',
          orange: '#d5ee82',
          rose: '#ef4444',
        }
      }
    },
  },
  plugins: [],
}
