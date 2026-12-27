import { readFileSync, copyFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages has no file for a client route, so the first direct visit 404s.
// Serving a copy of the app as 404.html lets React Router handle that URL.
function githubPagesFallback() {
  let outDir = ''
  return {
    name: 'github-pages-spa-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
    },
    closeBundle() {
      copyFileSync(resolve(outDir, 'index.html'), resolve(outDir, '404.html'))
    },
  }
}

const base = '/mlb/'

// Same-origin proxy so the browser can reach data-graph.mlb.com (no CORS).
const mlbDataGraphProxy = {
  '/mlb-data-graph': {
    target: 'https://data-graph.mlb.com',
    changeOrigin: true,
    secure: true,
    rewrite: () => '/graphql',
  },
  // Broadcast MP4s reject requests whose Referer is not MLB. The dev server
  // fetches them with an allowed Referer so the gameday player can stream them.
  '/mlb-fastball-clips': {
    target: 'https://fastball-clips.mlb.com',
    changeOrigin: true,
    secure: true,
    headers: { Referer: 'https://www.mlb.com/' },
    rewrite: (path) => path.replace(/^\/mlb-fastball-clips/, ''),
  },
  '/mlb-sporty-clips': {
    target: 'https://sporty-clips.mlb.com',
    changeOrigin: true,
    secure: true,
    headers: { Referer: 'https://baseballsavant.mlb.com/' },
    rewrite: (path) => path.replace(/^\/mlb-sporty-clips/, ''),
  },
}

export default defineConfig({
  base,
  plugins: [
    {
      name: 'pipeline-selections',
      apply: 'build',
      buildStart() {
        const { season, updatedAt, selections } = JSON.parse(readFileSync('public/data/pipeline-rankings.json', 'utf8'))
        for (const [slug, rows] of Object.entries(selections)) {
          this.emitFile({
            type: 'asset',
            fileName: 'data/pipeline/' + slug + '.json',
            source: JSON.stringify({ season, updatedAt, selections: { [slug]: rows } }),
          })
        }
      },
    },
    react(),
    {
      name: 'android-launch-icon',
      apply: 'build',
      async buildStart() {
        // Match Baseball Sim's 350/512 artwork ratio and the web splash color.
        const { default: sharp } = await import('sharp')
        const source = await sharp('public/icons/icon-512.png')
          .resize(350, 350)
          .extend({ top: 81, bottom: 81, left: 81, right: 81, background: '#0f172a' })
          .flatten({ background: '#0f172a' })
          .png()
          .toBuffer()
        this.emitFile({ type: 'asset', fileName: 'icons/launch-maskable.png', source })
      },
    },
    // GitHub Pages serves this file at the requested URL on a cold deep link.
    {
      name: 'pages-route-fallback',
      apply: 'build',
      async closeBundle() {
        const { copyFile } = await import('node:fs/promises')
        await copyFile('dist/index.html', 'dist/404.html')
      },
    },
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      includeAssets: ['favicon.ico', 'logo.png', 'icons/*.png'],
      manifest: {
        id: base,
        name: 'MLB Stat Underground',
        short_name: 'MLB Live',
        description: 'Live MLB scores, postseason brackets, stats, standings, and player data.',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'portrait',
        scope: base,
        start_url: base,
        icons: [
          {
            src: 'icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icons/launch-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globIgnores: ['pa/**'],
        globPatterns: ['**/*.{js,css,html,ico,png,jpg,svg,woff2,webmanifest,wasm,mp3,wav}'],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        // Never offline-cache the rankings proxy or snapshot — always network.
        runtimeCaching: [
          {
            urlPattern: /\/pa\/\d+\.mp3$/,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'park-pa', expiration: { maxEntries: 60 } },
          },
          {
            urlPattern: /\/mlb-data-graph(?:\?|$)/,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /\/data\/pipeline-rankings\.json$/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'pipeline-rankings',
              networkTimeoutSeconds: 8,
              expiration: { maxEntries: 2, maxAgeSeconds: 60 * 60 * 24 },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        navigateFallback: 'index.html',
      },
    }),
    githubPagesFallback(),
  ],
  server: {
    proxy: mlbDataGraphProxy,
  },
  preview: {
    proxy: mlbDataGraphProxy,
  },
})
