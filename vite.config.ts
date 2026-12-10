import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Removes oversized onnxruntime-web WASM assets from dist/ because
 * @paddleocr/paddleocr-js is configured to load ORT WASM via CDN (wasmPaths),
 * keeping every Cloudflare Workers Static Assets file well under the 25 MiB limit.
 */
function excludeLargeOrtWasm(): Plugin {
  return {
    name: 'exclude-large-ort-wasm',
    generateBundle(_options, bundle) {
      for (const fileName of Object.keys(bundle)) {
        if (fileName.endsWith('.wasm') && fileName.includes('ort-wasm')) {
          delete bundle[fileName];
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), excludeLargeOrtWasm()],
  optimizeDeps: {
    exclude: ['@paddleocr/paddleocr-js', 'onnxruntime-web'],
  },
  build: {
    chunkSizeWarningLimit: 1200,
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      },
    },
  },
});
