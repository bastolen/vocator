import { defineConfig } from 'vite';

// Node.js cannot read JSX, so this makes one file of the emails, with React Email inside it.
export default defineConfig({
  build: { ssr: 'src/index.tsx', target: 'node26', emptyOutDir: false, assetsInlineLimit: 100_000 },
  ssr: { noExternal: true },
});
