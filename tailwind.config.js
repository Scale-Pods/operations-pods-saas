import colors from 'tailwindcss/colors';

// Each themed color reads a CSS variable and falls back to the stock Tailwind value,
// so only screens that set the variables (the CRR app, see index.css) are re-colored.
const rgb = (hex) => hex.match(/[0-9a-f]{2}/gi).map((h) => parseInt(h, 16)).join(' ');
const themed = (name) =>
  Object.fromEntries(
    Object.entries(colors[name]).map(([shade, hex]) => [shade, `rgb(var(--c-${name}-${shade}, ${rgb(hex)}) / <alpha-value>)`])
  );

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
        white: 'rgb(var(--c-white, 255 255 255) / <alpha-value>)',
        black: 'rgb(var(--c-black, 0 0 0) / <alpha-value>)',
        slate: themed('slate'),
        cyan: themed('cyan'),
        emerald: themed('emerald'),
        amber: themed('amber'),
        rose: themed('rose'),
        purple: themed('purple'),
        glass: {
          surface: 'rgba(255, 255, 255, 0.08)',
          'surface-hover': 'rgba(255, 255, 255, 0.14)',
          card: 'rgba(255, 255, 255, 0.05)',
          border: 'rgba(255, 255, 255, 0.15)',
          'border-highlight': 'rgba(255, 255, 255, 0.3)',
          subtle: 'rgba(255, 255, 255, 0.03)',
        },
        accent: {
          cyan: '#00f2fe',
          blue: '#4facfe',
          purple: '#9d4edd',
          pink: '#f72585',
          emerald: '#10b981',
          amber: '#f59e0b',
        }
      },
      backgroundImage: {
        'liquid-mesh': 'none',
        'glass-gradient': 'none',
        'glass-glow': 'none',
        'button-liquid': 'linear-gradient(180deg, #4f46e5 0%, #4338ca 100%)',
      },
      boxShadow: {
        'glass': '0 1px 3px 0 rgba(0, 0, 0, 0.35), 0 1px 2px -1px rgba(0, 0, 0, 0.25)',
        'glass-lg': '0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 4px 10px -2px rgba(0, 0, 0, 0.3)',
        'glass-glow': '0 1px 3px 0 rgba(79, 70, 229, 0.35)',
        'glass-inset': 'inset 0 1px 0 0 rgba(255, 255, 255, 0.06)',
      },
      backdropBlur: {
        'xs': '0px',
        'glass': '0px',
        'glass-heavy': '4px',
      },
      animation: {
        'liquid-blob': 'liquidBlob 18s ease-in-out infinite alternate',
        'pulse-glow': 'pulseGlow 4s ease-in-out infinite',
        'float': 'float 6s ease-in-out infinite',
      },
      keyframes: {
        liquidBlob: {
          '0%': { transform: 'translate(0px, 0px) scale(1) rotate(0deg)' },
          '33%': { transform: 'translate(30px, -40px) scale(1.1) rotate(60deg)' },
          '66%': { transform: 'translate(-25px, 25px) scale(0.95) rotate(120deg)' },
          '100%': { transform: 'translate(0px, 0px) scale(1) rotate(180deg)' },
        },
        pulseGlow: {
          '0%, 100%': { opacity: '0.4' },
          '50%': { opacity: '0.8' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-6px)' },
        }
      }
    },
  },
  plugins: [],
}
