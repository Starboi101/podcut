import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// BASE_PATH is set by the GitHub Pages workflow (e.g. "/podcut/").
const base = process.env.BASE_PATH ?? '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // registered in main.tsx so a new version reloads the page
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Audilio',
        short_name: 'Audilio',
        description: 'A private place for episodes in progress: ideas, rough cuts and notes.',
        theme_color: '#FAFAF8',
        background_color: '#FAFAF8',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        scope: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // The export encoders are big and only needed when exporting: fetch them
        // then, and keep them for next time, instead of on every install.
        globIgnores: ['**/mediabunny-*.js', '**/src-*.js'],
        runtimeCaching: [{ urlPattern: /\/assets\/(mediabunny-|src-).*\.js$/, handler: 'CacheFirst', options: { cacheName: 'encoders', expiration: { maxEntries: 8 } } }],
        clientsClaim: true,
        skipWaiting: true,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
