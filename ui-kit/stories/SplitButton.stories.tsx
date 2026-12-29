import { FileCsvIcon, UserPlusIcon, UsersIcon } from '@phosphor-icons/react';
import { expect, screen } from 'storybook/test';

import { SplitButton } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * One action with a few variants behind an arrow.
 *
 * - The button does what most people want. The menu holds other ways to do the same thing.
 * - Put different actions in a `Menu` instead.
 *
 * **With the keyboard and a screen reader**
 *
 * - The arrow is a button of its own, called "More ways". It opens a `Menu`.
 */
const meta = preview.meta({
  title: 'Actions/SplitButton',
  component: SplitButton,
});

export const Examples = meta.story({
  render: function Example() {
    return (
      <SplitButton
        icon={UserPlusIcon}
        moreLabel="More ways to add contacts"
        items={[
          { label: 'Import a file', icon: FileCsvIcon, onSelect() {} },
          { label: 'Copy from a segment', icon: UsersIcon, onSelect() {} },
        ]}
      >
        Add contact
      </SplitButton>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'More ways to add contacts' }));
    await expect(await screen.findByText('Import a file')).toBeVisible();
  },
});
