import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig({
  // Watch mode runs every test again when any package.json changes, also one of another checkout.
  server: {
    watch: {
      ignored: ['.local', '.claude/worktrees', 'docker'].map((folder) => `${root}/${folder}/**`),
    },
  },
  test: {
    projects: [
      {
        // From the source, so a test sees a change right away. `admin:create` runs apart from the
        // tests and needs the build, which `pnpm test` makes first.
        resolve: { alias: { '@vocator/emails': `${root}/emails/src/index.tsx` } },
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
