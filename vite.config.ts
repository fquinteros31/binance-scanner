import { historicalReportsPlugin } from './server/historicalApi';
import { privatePathsPlugin } from './server/privatePaths';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  // Las pruebas de interfaz usan una API de reportes simulada y nunca deben abrir el disco real.
  const uiTest = process.env.SCANNER_UI_TEST === '1';
  return {
    plugins: [react(), tailwindcss(), privatePathsPlugin(), ...(uiTest ? [] : [historicalReportsPlugin()])],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {ignored:['**/reportes_historicos/**','**/.review/**','**/test-results/**','**/playwright-report/**','**/.kilo/**']},
      fs: {
        deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/reportes_historicos/**', '**/.review/**', '**/test-results/**', '**/playwright-report/**', '**/.kilo/**'],
      },
    },
  };
});
