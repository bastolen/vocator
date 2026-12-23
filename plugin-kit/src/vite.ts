import { defineConfig, esmExternalRequirePlugin } from 'vite'
import { sharedModules } from './shared.ts'

/**
 * Builds a plugin: `src/server.ts` becomes `dist/server.js` and `src/screen.tsx` becomes
 * `dist/screen/index.js`. Packages used by the server part go in `dependencies`, because
 * they are installed along with the plugin. Everything else goes in `devDependencies`.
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
    ssr: {
      build: {
        outDir: 'dist',
        emptyOutDir: false,
        rolldownOptions: { input: 'src/server.ts', output: { entryFileNames: 'server.js' } },
      },
    },
  },
})
