import { EnvelopeSimpleIcon, PlugsIcon, UsersIcon } from '@phosphor-icons/react';

import { Avatar, SideMenu } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * The list of screens inside one part of Vocator, such as Settings.
 *
 * - Use it from about four screens. For fewer, use `Tabs`.
 * - Group items under a short heading. Settings of a plugin go in their own group.
 */
const meta = preview.meta({
  title: 'Navigation/SideMenu',
  component: SideMenu,
});

export const Examples = meta.story(function Example() {
  return (
    <SideMenu
      label="Settings"
      groups={[
        {
          items: [
            { to: '/', title: 'Your account', before: <Avatar name="Noor Bakker" size={22} /> },
          ],
        },
        {
          title: 'Vocator',
          items: [
            { to: '/settings/users', title: 'Users', icon: UsersIcon },
            { to: '/settings/email', title: 'Sending email', icon: EnvelopeSimpleIcon },
            { to: '/settings/plugins', title: 'Plugins', icon: PlugsIcon },
          ],
        },
      ]}
    />
  );
});
