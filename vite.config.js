import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  root: './',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@myriaddreamin')) {
            return 'vendor-typst';
          }
          if (id.includes('mermaid')) {
            return 'vendor-mermaid';
          }
          if (id.includes('katex') || id.includes('prismjs') || id.includes('marked')) {
            return 'vendor-renderers';
          }
        }
      }
    }
  },
  optimizeDeps: {
    include: ['@myriaddreamin/typst.ts', '@myriaddreamin/typst-ts-web-compiler', '@myriaddreamin/typst-ts-renderer']
  },
  server: {
    host: true,
    port: 3000
  }
});
