import { join } from 'node:path';

import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

import type { Look } from './.storybook/preview.tsx';

const looks: Record<string, Partial<Look>> = {
  light: { mode: 'light' },
  dark: { mode: 'dark' },
  wine: { mode: 'light', surface: 'wine' },
  'right to left': { mode: 'light', direction: 'rtl' },
};

// Every story is a test in each of these looks: it has to show without errors and pass the
// accessibility checks.
export default defineConfig({
  plugins: [
    storybookTest({
      configDir: join(import.meta.dirname, '.storybook'),
      storybookScript: 'pnpm storybook',
    }),
  ],
  // Found too late by itself, which makes the first run fail.
  optimizeDeps: { include: ['storybook/internal/core-events'] },
  test: {
    name: 'ui-kit',
    setupFiles: ['./.storybook/test-look.ts'],
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: Object.entries(looks).map(([name, look]) => ({
        browser: 'chromium',
        name,
        provide: { look },
      })),
    },
  },
});
