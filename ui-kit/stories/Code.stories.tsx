import { Code, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Something to copy exactly: a snippet for a website, a key or an address.
 *
 * - Say above it what to do with it.
 * - Never show a secret key again after the first time.
 */
const meta = preview.meta({
  title: 'Data/Code',
  component: Code,
});

export const Playground = meta.story({
  args: { children: 'docker compose up --detach' },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <Code label="Copy snippet">
        {'<script src="https://vocator.example.com/track.js" async></script>'}
      </Code>
      <Code>docker compose restart vocator</Code>
    </Stack>
  );
});
