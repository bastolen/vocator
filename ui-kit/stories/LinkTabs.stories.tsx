import { expect } from 'storybook/test';

import { LinkTabs } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * The screens of one page, each with an address of its own, such as Users and Roles.
 *
 * - For parts of one screen, use `Tabs`. For many screens, use `SideMenu`.
 * - Put it right under the header of `Page`, and give that the chosen one as `part`.
 * - Leave it out when there is only one screen that someone may open.
 *
 * **With the keyboard and a screen reader**
 *
 * - These are links, so Tab goes to each of them and Enter opens one. The back button goes back.
 */
const meta = preview.meta({
  title: 'Navigation/LinkTabs',
  component: LinkTabs,
});

export const Examples = meta.story(function Example() {
  return (
    <LinkTabs
      label="Parts of Users and roles"
      tabs={[
        { to: '/', title: 'Users' },
        { to: '/roles', title: 'Roles', withBelow: true },
      ]}
    />
  );
});

export const Links = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('link', { name: 'Users' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(canvas.getByRole('link', { name: 'Roles' })).not.toHaveAttribute('aria-current');
  },
});
