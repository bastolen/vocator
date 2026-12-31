import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

import { checkLinks } from './src/check-links.mjs';

export default defineConfig({
  site: 'https://vocator.app',
  // Compressing drops the space between a word and a link that starts the next line.
  compressHTML: false,
  build: { inlineStylesheets: 'never' },
  integrations: [sitemap(), checkLinks()],
});
