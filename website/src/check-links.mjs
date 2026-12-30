import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = resolve(import.meta.dirname, '../../docs/src/content/docs');

/** Whether the documentation has a page at this address, such as `/install/quick-start/`. */
function isDocsPage(path) {
  const page = path.replace(/^\/|\/$/g, '');
  return ['.md', '.mdx', '/index.md', '/index.mdx'].some((end) =>
    existsSync(resolve(docs, `${page || '.'}${end}`)),
  );
}

/** The links and pictures of a page that lead nowhere. */
function brokenLinks(html, folder) {
  const links = [...html.matchAll(/\s(?:href|src|srcset)="([^"]+)"/g)].map(([, link]) => link);
  return links.filter((link) => {
    if (link.startsWith('#')) {
      return !html.includes(`id="${link.slice(1)}"`);
    }
    const { origin, pathname } = new URL(link, 'https://vocator.app');
    if (origin === 'https://docs.vocator.app') {
      return !isDocsPage(pathname);
    }
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    return origin === 'https://vocator.app' && !existsSync(resolve(folder, `.${file}`));
  });
}

/** Stops the build on a link to a file, a heading or a page of the documentation that is not there. */
export function checkLinks() {
  return {
    name: 'check-links',
    hooks: {
      'astro:build:done': async ({ dir }) => {
        const folder = fileURLToPath(dir);
        const pages = (await readdir(folder)).filter((file) => file.endsWith('.html'));
        const broken = await Promise.all(
          pages.map(async (page) =>
            brokenLinks(await readFile(resolve(folder, page), 'utf8'), folder).map(
              (link) => `${link} in ${page}`,
            ),
          ),
        );
        if (broken.flat().length > 0) {
          throw new Error(`These links lead nowhere:\n${broken.flat().join('\n')}`);
        }
      },
    },
  };
}
