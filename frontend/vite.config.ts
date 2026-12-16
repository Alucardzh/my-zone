import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    // Home 路由 chunk（three.js，懒加载、gzip 后 ~177KB）必然超过默认 500KB 提醒，
    // 抬到 800KB 让其他 chunk 超限时仍能报警——不要为消警告设成 Infinity
    chunkSizeWarningLimit: 800,
  },
})

