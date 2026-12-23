import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        // From the source, so the tests do not need a build first.
        resolve: { alias: { '@vocator/emails': `${import.meta.dirname}/emails/src/index.tsx` } },
        test: {
          name: 'server',
          include: ['{server,emails}/src/**/*.test.ts'],
          testTimeout: 60_000,
          // Removing a test database waits for the disk, which can be busy.
          hookTimeout: 60_000,
        },
      },
      'ui-kit/vitest.config.ts',
    ],
  },
})
