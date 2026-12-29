import type { Plugin } from 'vite';

import { sharedModules as names } from '@vocator/plugin-kit/shared';

const prefix = 'virtual:shared/';

/**
 * Lets plugin screens use the React that Vocator itself runs on.
 *
 * Each shared module gets its own file, and an import map in index.html tells the browser
 * which file belongs to which name. So when a plugin says `import { useState } from 'react'`,
 * the browser finds Vocator's copy, without any build step on the customer's server.
 */
export function sharedModules(): Plugin {
  let building = false;
  return {
    name: 'vocator-shared-modules',
    configResolved(config) {
      building = config.command === 'build';
    },
    buildStart() {
      if (!building) {
        return;
      }
      for (const name of names) {
        this.emitFile({ type: 'chunk', id: prefix + name, preserveSignature: 'strict' });
      }
    },
    resolveId(id) {
      if (id.startsWith(prefix)) {
        return `\0${id}`;
      }
    },
    async load(id) {
      if (!id.startsWith(`\0${prefix}`)) {
        return;
      }
      const name = id.slice(prefix.length + 1);
      if (name.startsWith('@vocator/')) {
        return `export * from '${name}'`;
      }
      // React is not written as a standard module, so its exports are listed by hand.
      const exports = Object.keys(await import(name)).filter(
        (key) => /^\w+$/.test(key) && key !== 'default',
      );
      return `import module from '${name}'\nexport default module\nexport const { ${exports} } = module`;
    },
    transformIndexHtml: {
      order: 'post',
      handler(_html, { bundle }) {
        const chunks = Object.values(bundle ?? {}).filter((file) => file.type === 'chunk');
        const imports = names.map((name) => {
          const chunk = chunks.find((chunk) => chunk.facadeModuleId === `\0${prefix}${name}`);
          return [name, chunk ? `/${chunk.fileName}` : `/@id/${prefix}${name}`];
        });
        return [
          {
            tag: 'script',
            attrs: { type: 'importmap' },
            children: JSON.stringify({ imports: Object.fromEntries(imports) }),
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  };
}
