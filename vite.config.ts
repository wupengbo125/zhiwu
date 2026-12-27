import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { buildBootThemeColorMap } from './src/lib/themes';

function resolveBuildVersion(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}.${get('month')}${get('day')}.${get('hour')}${get('minute')}`;
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(resolveBuildVersion()),
  },
  plugins: [
    react(),
    {
      name: 'zhiwu-inject-boot-skin-colors',
      transformIndexHtml(html) {
        return html.replace('__ZHIWU_SKIN_COLOR_MAP__', JSON.stringify(buildBootThemeColorMap()));
      },
    },
  ],
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
