import type { EmailPattern } from '@vocator/plugin-kit/server';

/** Blocks that people insert together, and then change as they like. */
export const welcomePattern: EmailPattern = {
  format: 3,
  name: 'Welcome',
  names: { nl: 'Welkom' },
  category: 'Headers',
  categories: { nl: 'Kopteksten' },
  blocks: [
    // A block of this plugin. The rest are blocks of Vocator.
    {
      type: 'plugin',
      block: 'greeting',
      settings: { text: [{ type: 'text', text: 'Welcome' }], emoji: true },
    },
    {
      type: 'text',
      lines: [{ text: [{ type: 'text', text: 'Good to have you here.' }] }],
    },
  ],
};
