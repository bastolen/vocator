import { defineMain } from '@storybook/react-vite/node';
import tailwindcss from '@tailwindcss/vite';
import remarkGfm from 'remark-gfm';

export default defineMain({
  framework: '@storybook/react-vite',
  stories: ['../docs/*.mdx', '../stories/*.stories.tsx'],
  addons: [
    {
      name: '@storybook/addon-docs',
      options: {
        mdxPluginOptions: { mdxCompileOptions: { remarkPlugins: [remarkGfm] } },
      },
    },
    '@storybook/addon-a11y',
    '@storybook/addon-vitest',
  ],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  storySorts: [
    {
      method: 'alphabetical',
      order: [
        'Guide',
        [
          'Introduction',
          'Logo',
          'Colour',
          'Type',
          'Space and shape',
          'Behaviour',
          'Accessibility',
          'Languages',
          'Voice',
        ],
        'In use',
        'Actions',
        'Labels',
        'People',
        'Fields',
        'Forms',
        'Layout',
        'Overlays',
        'Feedback',
        'Data',
        'Charts',
        'Navigation',
        'Campaigns',
      ],
    },
  ],
  viteFinal: (config) => ({
    ...config,
    plugins: [...(config.plugins ?? []), tailwindcss()],
    // For older browsers, `light-dark()` would be rewritten in a way that breaks the colours on wine.
    build: { ...config.build, cssTarget: ['chrome123', 'firefox120', 'safari17.5'] },
  }),
});
