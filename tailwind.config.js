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
        background: '#151419',
        canvas: '#151419',
        surface: '#242229',
        surfaceBorder: '#3d3845',
        edge: '#3d3845',
        card: '#29262f',
        cardHover: '#3d3845',
        well: '#1b191f',
        zinc: {
          100: '#f7f3f2', 200: '#e7dfea', 300: '#d5ccdc', 400: '#c1b9c9',
          500: '#aea4b7', 600: '#968ca2', 700: '#696070', 800: '#403949', 950: '#201728',
        },
        brand: {
          50: '#fcf7fe',
          100: '#f7edfb',
          200: '#f0def6',
          300: '#e9d2f1',
          400: '#e8cbf3',
          500: '#debee9',
          600: '#c29ad2',
          700: '#9677a7',
          800: '#695278',
          900: '#493854',
        },
        secondary: '#a6c9eb',
        accent: {
          green: '#22c55e',
          orange: '#ffcb9d',
          rose: '#ef4444',
        }
      }
    },
  },
  plugins: [],
}
