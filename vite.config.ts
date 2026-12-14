import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { buildBootThemeColorMap } from './src/lib/themes';

export default defineConfig({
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
