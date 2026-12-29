import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        // From the source, so a test sees a change right away. `admin:create` runs apart from the
        // tests and needs the build, which `pnpm test` makes first.
        resolve: { alias: { '@vocator/emails': `${import.meta.dirname}/emails/src/index.tsx` } },
        test: {
          name: 'server',
          include: ['{server,emails,web}/src/**/*.test.ts'],
          testTimeout: 60_000,
          // Removing a test database waits for the disk, which can be busy.
          hookTimeout: 60_000,
        },
      },
      'ui-kit/vitest.config.ts',
      'web/vitest.config.ts',
    ],
  },
});
