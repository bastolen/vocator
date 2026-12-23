import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { sharedModules } from './shared-modules.ts'

export default defineConfig({
  plugins: [react(), tailwindcss(), sharedModules()],
  // Fonts stay files, so a page can refuse everything that does not come from Vocator itself.
  build: { assetsInlineLimit: 0 },
  server: { proxy: { '/api': 'http://127.0.0.1:4000', '/plugin-files': 'http://127.0.0.1:4000' } },
})
