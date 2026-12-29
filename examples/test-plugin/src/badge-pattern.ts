import type { EmailPattern } from '@vocator/plugin-kit/server';

export const badgePattern: EmailPattern = {
  format: 3,
  name: 'Test pattern',
  names: { nl: 'Testpatroon' },
  category: 'Test plugin',
  categories: { nl: 'Testplugin' },
  blocks: [
    { type: 'heading', level: 2, text: [{ type: 'text', text: 'A test pattern' }] },
    {
      ...{ type: 'plugin', block: 'badge' },
      settings: { text: [{ type: 'text', text: 'A test badge' }], link: 'https://example.com' },
    },
  ],
};
