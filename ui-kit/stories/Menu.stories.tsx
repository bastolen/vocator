import { CopyIcon, DotsThreeIcon, PencilSimpleIcon, TrashIcon } from '@phosphor-icons/react';
import { expect, screen, waitFor } from 'storybook/test';

import { Button, IconButton, Menu } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * A list of actions behind a button.
 *
 * - Use the same verbs as elsewhere: "Rename", "Copy", "Delete".
 * - Put deleting last, after a `'divider'`, with `danger`.
 * - With one or two actions, show them as buttons.
 * - `header` says whose menu it is. `checked` marks one out of a few, but a `QuickChoice` does that for you.
 * - Put many items that belong together behind one, with `items`. They take the place of the others.
 * - Spread `open` on the button, so the browser knows what it opens.
 *
 * **With the keyboard and a screen reader**
 *
 * - Enter or Space opens it on the first action. The arrow keys, Home and End move through it.
 * - The right arrow key opens a part, and the left one goes back. From right to left, they are the other way around.
 * - Escape closes it and goes back to the button. Tab closes it and goes on.
 */
const meta = preview.meta({
  title: 'Overlays/Menu',
  component: Menu,
});

export const Examples = meta.story({
  render: function Example() {
    return (
      <Menu
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label="More" outlined />}
        items={[
          { label: 'Rename', icon: PencilSimpleIcon, onSelect() {} },
          { label: 'Make a copy', icon: CopyIcon, onSelect() {} },
          'divider',
          { label: 'Delete segment', icon: TrashIcon, danger: true, onSelect() {} },
        ]}
      />
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'More' }));
    await expect(await screen.findByText('Rename')).toBeVisible();
  },
});

export const WithTheKeyboard = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'More' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(screen.getByRole('menuitem', { name: 'Rename' })).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    await expect(screen.getByRole('menuitem', { name: 'Make a copy' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button).toHaveFocus());
  },
});

export const WithParts = meta.story({
  render: function Example() {
    return (
      <Menu
        trigger={(open) => <Button {...open}>Add a field</Button>}
        items={[
          {
            label: 'Answers of a form',
            items: [
              {
                label: 'Brochure',
                items: [
                  { label: 'Which course?', onSelect() {} },
                  { label: 'How many people?', onSelect() {} },
                ],
              },
              { label: 'Open day', items: [{ label: 'Which day?', onSelect() {} }] },
            ],
          },
          'divider',
          { label: 'First name', onSelect() {} },
        ]}
      />
    );
  },
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Add a field' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    const item = (name: string) => screen.getByRole('menuitem', { name });
    await waitFor(() => expect(item('Answers of a form')).toHaveFocus());
    const isRtl = getComputedStyle(button).direction === 'rtl';
    const [into, back] = isRtl ? ['{ArrowLeft}', '{ArrowRight}'] : ['{ArrowRight}', '{ArrowLeft}'];
    await userEvent.keyboard(sure(into));
    await expect(item('Brochure')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(item('Which day?')).toHaveFocus();
    await userEvent.keyboard(sure(back));
    await expect(item('Open day')).toHaveFocus();
    await userEvent.click(item('Back from Answers of a form'));
    await expect(item('Answers of a form')).toHaveFocus();
  },
});
