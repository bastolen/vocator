import { Steps } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Shows where you are in a task of three to five steps, such as an import.
 *
 * - People can go back to a finished step without losing anything.
 * - For a task that fits on one screen, do not cut it in steps.
 */
const meta = preview.meta({
  title: 'Navigation/Steps',
  component: Steps,
});

export const Playground = meta.story({
  args: {
    label: 'Import contacts',
    steps: ['Choose a file', 'Match the columns', 'Check and add'],
    current: 1,
  },
});

export const Examples = meta.story(function Example() {
  return (
    <Steps
      label="Import contacts"
      steps={['Choose a file', 'Match the columns', 'Check and add']}
      current={1}
    />
  );
});
