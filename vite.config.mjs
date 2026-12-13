import {defineConfig} from 'vite';
export default defineConfig({
  base: './',
  esbuild: {jsx:'automatic'},
  server: {proxy: {'/api':'http://127.0.0.1:4173','/business':'http://127.0.0.1:4173'}},
  build: {
    outDir: '.ui-build',
    assetsInlineLimit: 1000000,
    rollupOptions: {output: {entryFileNames:'quick.js',assetFileNames:'[name][extname]',inlineDynamicImports:true}},
    cssCodeSplit: false
  }
});
