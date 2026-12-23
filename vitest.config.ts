import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: { name: 'server', include: ['server/src/**/*.test.ts'], testTimeout: 60_000 },
      },
      'ui-kit/vitest.config.ts',
    ],
  },
})
