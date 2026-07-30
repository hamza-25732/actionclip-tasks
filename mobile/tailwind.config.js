/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Semantic tokens only — components must not reach for raw hex.
        canvas: '#0B0F14',
        surface: '#141A22',
        'surface-raised': '#1D2732',
        line: '#243040',
        ink: '#E8EDF3',
        muted: '#8A98A8',
        accent: '#4ADE80',
        'accent-ink': '#062A14',
        danger: '#F87171',
        warn: '#FBBF24',
        info: '#60A5FA',
      },
      fontFamily: {
        mono: ['monospace'],
      },
    },
  },
  plugins: [],
};
