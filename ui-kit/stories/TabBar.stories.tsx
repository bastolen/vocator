import {
  EnvelopeSimpleIcon,
  GearSixIcon,
  PathIcon,
  SunIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { expect, fn } from 'storybook/test';

import { Dialog, SideMenu, TabBar } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * The menu at the bottom of a phone, instead of the `TopMenu`. It only shows on a small screen.
 *
 * - Vocator shows it itself. All screens are in the menu that the last button opens, under the same categories as in the `TopMenu`.
 * - Four screens at most next to that button, of one word each.
 * - The menu is a `Dialog`, which comes up from the bottom on a phone. Escape and a tap next to it close it, and the focus goes back to the button.
 */
const meta = preview.meta({
  title: 'Navigation/TabBar',
  component: TabBar,
  globals: { viewport: { value: 'mobile1' } },
});

export const Examples = meta.story(function Example() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <TabBar
        items={[
          { to: '/', title: 'Today', icon: SunIcon, on: true },
          { to: '/contacts', title: 'Contacts', icon: UsersIcon },
          { to: '/campaigns', title: 'Campaigns', icon: PathIcon },
          { to: '/emails', title: 'Emails', icon: EnvelopeSimpleIcon },
        ]}
        menu={{ open, onOpen: () => setOpen(true) }}
      />
      <Dialog open={open} onClose={() => setOpen(false)} title="Menu">
        <SideMenu
          label="Menu"
          groups={[{ items: [{ to: '/settings', title: 'Settings', icon: GearSixIcon }] }]}
        />
      </Dialog>
    </>
  );
});

const opened = fn();

export const SaysWhetherItIsOpen = meta.story({
  tags: ['!autodocs'],
  render: () => <TabBar menu={{ open: false, onOpen: opened }} />,
  play: async ({ canvas, userEvent }) => {
    opened.mockClear();
    // Only visible on a phone, and the tests also run on a wide screen.
    const button = canvas.getByRole('button', { name: 'Menu', hidden: true });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    if (!button.checkVisibility()) {
      return;
    }
    await userEvent.click(button);
    await expect(opened).toHaveBeenCalledOnce();
  },
});
