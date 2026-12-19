export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: { extend: {
    colors: { eco: { DEFAULT: '#16A34A', dark: '#15803D', light: '#DCFCE7' }, navy: '#0F172A', accent: '#06B6D4' },
    fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    keyframes: { fadeIn: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } } },
    animation: { fadeIn: 'fadeIn .25s ease-out' },
  } },
};
