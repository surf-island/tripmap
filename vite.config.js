import { defineConfig } from 'vite';

// base: './' 讓網站可以放在 GitHub Pages 的子路徑（例如 https://帳號.github.io/tripmap/）
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 1500 }
});
