import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  esbuild: {
    drop: ['console', 'debugger']
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content.js'),
      name: 'RechargeSubsBulkExporterContent',
      formats: ['iife'],
      fileName: () => 'content.js'
    }
  }
});
