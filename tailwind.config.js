/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: {
          bg: 'var(--paper-bg)',
          surface: 'var(--paper-surface)',
          sidebar: 'var(--paper-sidebar)',
          sub: 'var(--paper-sub)',
          border: 'var(--paper-border)',
          borderStrong: 'var(--paper-border-strong)',
          ink: 'var(--paper-ink)',
          muted: 'var(--paper-muted)',
          btnInk: 'var(--paper-btn-ink)',
          accent: 'var(--paper-accent)',
          accentBright: 'var(--paper-accent-bright)',
          accentSoft: 'var(--paper-accent-soft)',
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"PingFang SC"',
          '"Hiragino Sans GB"',
          '"Microsoft YaHei"',
          '"Noto Sans SC"',
          'sans-serif',
        ],
        serif: [
          '"Songti SC"',
          '"Noto Serif SC"',
          '"STSong"',
          'Georgia',
          'serif',
        ],
        mono: [
          '"JetBrains Mono"',
          '"SF Mono"',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
    },
  },
  plugins: [],
};
