/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import path from 'node:path'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/*.png'],
      manifest: {
        name: 'Curlhard',
        short_name: 'Curlhard',
        description: 'Workout-Tracker',
        lang: 'de',
        start_url: '/',
        display: 'standalone',
        background_color: '#0D0C0B',
        theme_color: '#0D0C0B',
        icons: [
          { src: 'icons/curlhard-icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/curlhard-icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/curlhard-icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2,json}'],
      },
    }),
  ],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: {
    target: ['es2020', 'safari15'],
    cssTarget: ['safari15'],
  },
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:8000' },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    css: false,
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
