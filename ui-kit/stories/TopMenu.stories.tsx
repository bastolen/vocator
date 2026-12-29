import {
  ChalkboardTeacherIcon,
  EnvelopeSimpleIcon,
  GearSixIcon,
  MagnifyingGlassIcon,
  SquaresFourIcon,
} from '@phosphor-icons/react';
import { expect, waitFor } from 'storybook/test';

import { Avatar, IconButton, TopMenu } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * The bar at the top of every screen.
 *
 * - Vocator shows it. A plugin adds its screens to a category, or has a category of its own. Its `package.json` says which.
 * - Screens that belong together are in one category. Keep names to one or two words, and a noun: "Courses".
 * - Search, settings and your account sit on the right.
 *
 * **With the keyboard and a screen reader**
 *
 * - Put a `SkipLink` before it. It is the first thing the Tab key reaches, and goes past the menu.
 * - A category is a button that says whether it is open. It opens when you point at it, reach it with the Tab key or tap it. Only one is open.
 * - Tab goes on into the list, and closes it at the end. The up and down arrows go through it too. Escape closes it and goes back to the button.
 */
const meta = preview.meta({
  title: 'Navigation/TopMenu',
  component: TopMenu,
  parameters: { wide: true },
});

const content = {
  title: 'Content',
  items: [
    { to: '/emails', title: 'Emails', icon: EnvelopeSimpleIcon, on: true },
    { to: '/patterns', title: 'Patterns', icon: SquaresFourIcon },
  ],
};
const learning = {
  title: 'Learning',
  items: [{ to: '/plugins/courses', title: 'Courses', icon: ChalkboardTeacherIcon }],
};

export const Examples = meta.story(function Example() {
  return (
    <div className="min-h-44">
      <TopMenu
        logo={<strong>Vocator</strong>}
        items={[{ to: '/', title: 'Today' }, content, learning]}
      >
        <IconButton icon={MagnifyingGlassIcon} label="Find anything" />
        <IconButton icon={GearSixIcon} label="Settings" />
        <Avatar name="Noor Visser" size={32} />
      </TopMenu>
    </div>
  );
});

export const WithTheKeyboard = meta.story({
  tags: ['!autodocs'],
  args: { logo: null, items: [content, learning] },
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Content' });
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.queryByRole('link', { name: 'Emails' })).toBeNull();

    await userEvent.tab();
    await expect(button).toHaveFocus();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    const emails = canvas.getByRole('link', { name: 'Emails' });
    await expect(emails).toHaveAttribute('aria-current', 'page');
    await userEvent.tab();
    await expect(emails).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('link', { name: 'Patterns' })).toHaveFocus();

    await userEvent.keyboard('{Escape}');
    await expect(button).toHaveFocus();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.keyboard('{Enter}');
    await expect(button).toHaveAttribute('aria-expanded', 'false');

    await userEvent.keyboard('{Enter}{ArrowUp}');
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Learning' })).toHaveFocus();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(canvas.getByRole('link', { name: 'Courses' })).toBeVisible();
  },
});

export const WithAMouse = meta.story({
  tags: ['!autodocs'],
  args: { logo: null, items: [content, learning], children: <p>Beside it</p> },
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Content' });
    const isOpen = (open: boolean) =>
      waitFor(() => expect(button).toHaveAttribute('aria-expanded', `${open}`));
    await userEvent.hover(button);
    await isOpen(true);
    await userEvent.hover(canvas.getByRole('link', { name: 'Patterns' }));
    await new Promise((done) => setTimeout(done, 350));
    await isOpen(true);
    await userEvent.hover(canvas.getByRole('button', { name: 'Learning' }));
    await isOpen(false);
    await waitFor(() => expect(canvas.getByRole('link', { name: 'Courses' })).toBeVisible());
    await userEvent.hover(canvas.getByText('Beside it'));
    await waitFor(() => expect(canvas.queryByRole('link', { name: 'Courses' })).toBeNull());
  },
});
