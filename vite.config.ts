import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon-192.jpg', 'icon-512.jpg', 'cnw-logo.jpg', 'notification-icon.png', 'notification-badge.png', 'push-sw.js'],
      manifest: {
        name: 'CNW Workforce Management',
        short_name: 'CNW Workforce',
        description: 'Attendance & Workforce Management System for CNW Engineering (Pvt) Ltd',
        theme_color: '#02353C',
        background_color: '#02353C',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          {
            src: '/icon-192.jpg',
            sizes: '192x192',
            type: 'image/jpeg',
            purpose: 'any'
          },
          {
            src: '/icon-512.jpg',
            sizes: '512x512',
            type: 'image/jpeg',
            purpose: 'any maskable'
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,woff2}'],
        importScripts: ['/push-sw.js']
      }
    })
  ],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: true,
      }
    }
  }
});
