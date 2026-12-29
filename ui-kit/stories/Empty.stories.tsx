import { PlusIcon, UsersThreeIcon } from '@phosphor-icons/react';

import { Button, Empty } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * What a list shows when there is nothing in it yet.
 *
 * - Say what will be here and how it gets there. Do not say "No data".
 * - Give one button that makes the first one.
 * - After a search without results, say what was searched and offer to clear it.
 */
const meta = preview.meta({
  title: 'Feedback/Empty',
  component: Empty,
});

export const Playground = meta.story({
  args: { title: 'No campaigns yet', children: 'Your first one appears here.' },
});

export const Examples = meta.story(function Example() {
  return (
    <Empty
      icon={UsersThreeIcon}
      title="No segments yet"
      action={<Button icon={PlusIcon}>New segment</Button>}
    >
      A segment is a group of people that fills itself, such as everyone from Utrecht.
    </Empty>
  );
});
