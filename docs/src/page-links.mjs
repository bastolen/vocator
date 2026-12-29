import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defineMdastPlugin } from 'satteri';

const pages = resolve(import.meta.dirname, 'content/docs');

/**
 * Pages link to each other as files, such as `../use/roles.md#reach`, so the links also work on
 * GitHub. This turns them into addresses of the site, such as `/use/roles/#reach`.
 */
export const pageLinks = defineMdastPlugin({
  name: 'page-links',
  link(node, context) {
    const [, file, hash = ''] = node.url.match(/^([^:#]+\.mdx?)(#.*)?$/) ?? [];
    if (!file) {
      return;
    }
    const page = relative(pages, fileURLToPath(new URL(file, context.fileURL)));
    if (page.startsWith('..')) {
      throw new Error(`${node.url} in ${context.fileURL} is not a page.`);
    }
    const path = page.replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '');
    context.setProperty(node, 'url', `/${path ? `${path}/` : ''}${hash}`);
  },
});
