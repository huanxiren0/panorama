/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './hooks/**/*.{ts,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        bg: '#f8f7f4',
        surface: '#ffffff',
        'surface-alt': '#f1f0ec',
        fg: '#1a1a1a',
        muted: '#6b6b6b',
        border: '#d4d2cd',
        accent: '#2563eb',
        'accent-light': '#dbeafe',
        'accent-dark': '#1d4ed8',
        success: '#16a34a',
        'success-light': '#dcfce7',
        warn: '#d97706',
        'warn-light': '#fef3c7',
        running: '#7c3aed',
        'running-light': '#ede9fe',
      },
      fontFamily: {
        body: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['IBM Plex Mono', 'Menlo', 'Consolas', 'monospace'],
      },
      borderRadius: {
        '2xl': '12px',
      },
      maxWidth: {
        app: '960px',
      },
    },
  },
  plugins: [],
};