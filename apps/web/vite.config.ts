import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// BASE_PATH is set by the deploy workflow to "/<repo>/" for GitHub Pages project sites.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: true,
    reportCompressedSize: true,
  },
  server: { port: 5173 },
  preview: { port: 4173 },
  plugins: [
    // Installable app that plays offline (ADR-0012). Updates wait for the player
    // to press Reload (src/pwa.ts), so a game is never interrupted.
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        id: './',
        name: 'Hasik: Sungka against a chess-style AI',
        short_name: 'Hasik',
        description:
          'Play Sungka, the Filipino shell game, against bots that search like a chess engine. Works offline.',
        lang: 'en',
        start_url: './#/play',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#1a110a',
        theme_color: '#1a110a',
        categories: ['games', 'education'],
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: 'icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          { name: 'Play', url: './#/play' },
          { name: 'Learn in five moves', short_name: 'Learn', url: './#/learn' },
          { name: 'Replay my last game', short_name: 'Replay', url: './#/replay' },
        ],
      },
      workbox: {
        // Everything the game needs, the bot worker and lazy pages included.
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest,woff2}'],
        globIgnores: ['data/**'],
        // The leaderboard data changes nightly: fresh when online, cached when not.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/data/'),
            handler: 'NetworkFirst',
            options: { cacheName: 'hasik-data', networkTimeoutSeconds: 4 },
          },
        ],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
