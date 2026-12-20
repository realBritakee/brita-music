import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

// Vite's fast-refresh needs inline scripts, so the strict rules go only into the built app.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: brita-media:",
  "media-src brita-media:",
].join('; ')

function strictContentPolicy(): Plugin {
  return {
    name: 'brita-content-policy',
    apply: 'build',
    transformIndexHtml() {
      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy },
          injectTo: 'head-prepend',
        },
      ]
    },
  }
}

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    plugins: [react(), strictContentPolicy()],
    // Three pages: the player, the mini player and the download menu (the last two never load the music code).
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          mini: resolve(__dirname, 'src/renderer/mini.html'),
          media: resolve(__dirname, 'src/renderer/media.html'),
          update: resolve(__dirname, 'src/renderer/update.html'),
        },
      },
    },
  },
})
