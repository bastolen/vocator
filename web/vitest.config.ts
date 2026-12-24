import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { playwright } from '@vitest/browser-playwright'
import { defineConfig } from 'vitest/config'

// For what only a real browser knows, such as where something is on the screen.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Found too late by itself, which makes the first run fail.
  optimizeDeps: {
    include: ['react-dom/client', '@tiptap/react', '@tiptap/starter-kit', '@phosphor-icons/react'],
  },
  test: {
    name: 'web',
    include: ['src/**/*.browser.test.tsx'],
    browser: {
      enabled: true,
      headless: true,
      // Otherwise a test that fails leaves pictures between the files of the project.
      screenshotFailures: false,
      provider: playwright(),
      instances: [{ browser: 'chromium' }],
    },
  },
})
