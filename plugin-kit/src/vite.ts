import { existsSync } from 'node:fs';

import { defineConfig, esmExternalRequirePlugin } from 'vite';

import { sharedModules } from './shared.ts';

/**
 * Builds a plugin: `src/server.ts` becomes `dist/server.js` and `src/screen.tsx` becomes
 * `dist/screen/index.js`. With a `src/page.ts`, for blocks on landing pages, there is also a
 * `dist/page/index.js`. It shares nothing with the screens of Vocator. Packages used by the server
 * part go in `dependencies`, because they are installed along with the plugin. Everything else goes
 * in `devDependencies`.
 */
export default defineConfig({
  builder: {},
  oxc: { jsx: { development: false } },
  environments: {
    client: {
      build: {
        outDir: 'dist/screen',
        cssCodeSplit: false,
        rolldownOptions: {
          input: 'src/screen.tsx',
          preserveEntrySignatures: 'strict',
          output: {
            entryFileNames: 'index.js',
            chunkFileNames: '[name]-[hash].js',
            assetFileNames: '[name][extname]',
          },
          plugins: [esmExternalRequirePlugin({ external: sharedModules })],
        },
      },
    },
    ...(existsSync('src/page.ts') && {
      page: {
        consumer: 'client' as const,
        build: {
          outDir: 'dist/page',
          rolldownOptions: {
            input: 'src/page.ts',
            output: { entryFileNames: 'index.js', chunkFileNames: '[name]-[hash].js' },
          },
        },
      },
    }),
    ssr: {
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        rolldownOptions: { input: 'src/server.ts', output: { entryFileNames: 'server.js' } },
      },
    },
  },
});
