import { SignOutIcon, UserIcon } from '@phosphor-icons/react';
import { expect, screen, waitFor } from 'storybook/test';

import { Menu, ModeButton, ModeChoice, IconButton, useModeRow } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Lets someone choose between light, dark and what their device does.
 *
 * - `ModeChoice` belongs in Settings, under Your account.
 * - `useModeRow` gives the same choice for a `Menu`, as in the one of the account.
 * - `ModeButton` is for screens without that menu, such as the login. It floats in the corner. On a phone it stays where you put it, such as next to the logo.
 * - Vocator follows the device until someone chooses. A cookie remembers the choice, and Vocator also saves it in the account.
 * - A plugin does not need to do anything for dark mode, as long as it uses the components and values from this guide.
 */
const meta = preview.meta({
  title: 'Navigation/ModeChoice',
  component: ModeChoice,
});

export const Examples = meta.story(function Example() {
  return <ModeChoice />;
});

export const RemembersTheChoice = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText('Dark'));
    await expect(document.documentElement.dataset.mode).toBe('dark');
    await expect(document.cookie).toContain('vocator-mode=dark');
    await userEvent.click(canvas.getByText('Like my device'));
    await expect(document.documentElement.dataset.mode).toBeUndefined();
  },
});

export const InAMenu = meta.story(function Example() {
  const theme = useModeRow();
  return (
    <Menu
      trigger={(open) => <IconButton {...open} icon={UserIcon} label="Account" outlined />}
      items={[
        { label: 'Your account', icon: UserIcon, onSelect() {} },
        'divider',
        theme,
        'divider',
        { label: 'Sign out', icon: SignOutIcon, onSelect() {} },
      ]}
    />
  );
});

export const InAMenuWithTheKeyboard = InAMenu.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Account' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    const action = (name: string) => screen.getByRole('menuitem', { name });
    const option = (name: string) => screen.getByRole('menuitemradio', { name });
    await waitFor(() => expect(action('Your account')).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}');
    await expect(option('Like my device')).toHaveFocus();
    const rightToLeft = getComputedStyle(button).direction === 'rtl';
    const [next, back] = rightToLeft
      ? ['{ArrowLeft}', '{ArrowRight}']
      : ['{ArrowRight}', '{ArrowLeft}'];
    await userEvent.keyboard(back);
    await expect(option('Dark')).toHaveFocus();
    // The menu stays open, so the result is visible right away.
    await userEvent.keyboard('{Enter}');
    await expect(document.cookie).toContain('vocator-mode=dark');
    await expect(option('Dark')).toBeChecked();
    await userEvent.keyboard(`${next}{Enter}`);
    await expect(option('Like my device')).toBeChecked();
    await userEvent.keyboard('{ArrowDown}');
    await expect(action('Sign out')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button).toHaveFocus());
  },
});

export const Floating = meta.story(function Example() {
  return <ModeButton />;
});
