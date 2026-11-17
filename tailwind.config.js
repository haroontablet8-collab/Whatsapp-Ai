/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './*.html',
    './js/**/*.js'
  ],
  theme: {
    extend: {
      colors: {
        primary: {
          DEFAULT: '#0A2F25',
          dark: '#061E17',
          light: '#134E3F',
        },
        accent: {
          DEFAULT: '#E07A5F',
          crimson: '#C5221F',
          dark: '#C86248',
          light: '#F49782',
        },
        secondary: {
          DEFAULT: '#D8E2DC',
          dark: '#B8C9C0',
          light: '#EEF3F0',
        },
        background: '#FDFBF7',
      },
      fontFamily: {
        sans: ['DM Sans', 'sans-serif'],
        serif: ['Playfair Display', 'serif'],
      }
    }
  },
  plugins: [],
}
