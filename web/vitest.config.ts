import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// For what only a real browser knows, such as where something is on the screen.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Every package that a screen uses. Vite reloads the page for one that it finds later, and that can
  // stop a test that is just starting.
  optimizeDeps: {
    include: [
      ...['react-dom', 'react-dom/client', 'react-router', 'react-router/dom'],
      ...['@tiptap/core', '@tiptap/react', '@tiptap/starter-kit'],
      ...['@tiptap/pm/model', '@tiptap/pm/state', '@tiptap/pm/view'],
      ...['@phosphor-icons/react', '@simplewebauthn/browser'],
    ],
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
});
