import { PlusIcon, UsersThreeIcon } from '@phosphor-icons/react';

import { Button, DotContext, Empty } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * What a list shows when there is nothing in it yet.
 *
 * - Say what will be here and how it gets there. Do not say "No data".
 * - Give one button that makes the first one.
 * - Add `dot` to show Dot in the place of the icon in a list where nothing was made yet, and `dot="look"`
 *   for something that is deleted. Give an icon too, because people can turn Dot off. Leave Dot out after
 *   a search, and in tabs, dialogs and side panels.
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

/** Vocator itself says with `DotContext` whether Dot is on. A plugin does not need it. */
export const WithDot = meta.story(function Example() {
  return (
    <DotContext value>
      <div className="flex flex-col gap-6">
        <Empty
          dot
          icon={UsersThreeIcon}
          title="No segments yet"
          action={<Button icon={PlusIcon}>New segment</Button>}
        >
          A segment is a group of people that fills itself, such as everyone from Utrecht.
        </Empty>
        <Empty
          dot="look"
          icon={UsersThreeIcon}
          title="This segment is not here"
          action={<Button>To the segments</Button>}
        >
          Someone deleted it, or the address is not right.
        </Empty>
      </div>
    </DotContext>
  );
});
