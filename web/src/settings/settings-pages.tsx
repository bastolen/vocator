import {
  AddressBookIcon,
  ClockCounterClockwiseIcon,
  EnvelopeSimpleIcon,
  GlobeIcon,
  HardDrivesIcon,
  PaletteIcon,
  PuzzlePieceIcon,
  SlidersHorizontalIcon,
  TrashIcon,
  UserIcon,
  UsersIcon,
  WebhooksLogoIcon,
} from '@phosphor-icons/react';
import type { ComponentProps } from 'react';
import { matchPath, Navigate, useLocation, useParams } from 'react-router';

import { useUser } from '@vocator/plugin-kit/screen';
import { LinkTabs, Page, useWords, type Icon } from '@vocator/ui-kit';

import { appWords } from '../apps/words.ts';
import { useMaySeeBin } from '../bin/kinds.ts';
import { binWords } from '../bin/words.ts';
import { duplicateWords } from '../duplicates/words.ts';
import { usePluginSettings } from '../plugin-parts.tsx';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { words } from '../words.ts';

interface SettingsTab {
  to: string;
  title: string;
  /** Stays marked on the screens below this one. */
  withBelow?: boolean;
}

export interface SettingsPageInfo {
  id: string;
  /** Where the menu goes. When no tab has this address, it opens the first one. */
  to: string;
  title: string;
  icon: Icon;
  /** Only the ones that this person may open. */
  tabs: SettingsTab[];
  /** What is below its address belongs to other pages. */
  isAlone?: boolean;
}

const mayOpen = (...tabs: (SettingsTab | false)[]) => tabs.filter((tab) => tab !== false);

/** The page about yourself, which everyone has. */
export function useAccountPage(): SettingsPageInfo {
  const text = useWords(words);
  return {
    ...{ id: 'account', to: '/settings/account', title: text.yourAccount, icon: UserIcon },
    tabs: [
      { to: '/settings/account', title: text.profile },
      { to: '/settings/account/security', title: text.security },
    ],
  };
}

/** The pages of the settings that this person may open, in groups. */
export function useSettings() {
  const text = useWords(words);
  const duplicates = useWords(duplicateWords);
  const apps = useWords(appWords);
  const { admin, may } = useUser();
  const ofPlugins = usePluginSettings();
  const bin = useWords(binWords);
  const maySeeBin = useMaySeeBin();

  /** A page with one screen. */
  const page = (id: string, title: string, icon: Icon, allowed: boolean): SettingsPageInfo => {
    const to = `/settings/${id}`;
    return { id, to, title, icon, tabs: allowed ? [{ to, title, withBelow: true }] : [] };
  };

  const groups: { title: string; pages: SettingsPageInfo[] }[] = [
    {
      title: text.people,
      pages: [
        {
          ...{ id: 'users', to: '/settings/users', title: text.usersAndRoles, icon: UsersIcon },
          tabs: mayOpen(
            may('users.view') && { to: '/settings/users', title: text.users },
            admin && { to: '/settings/users/roles', title: text.roles, withBelow: true },
          ),
        },
      ],
    },
    {
      title: text.thisVocator,
      pages: [
        page('general', text.general, SlidersHorizontalIcon, may('general.view')),
        page('api', apps.title, WebhooksLogoIcon, may('apps.view')),
        { ...page('plugins', text.plugins, PuzzlePieceIcon, may('plugins.view')), isAlone: true },
        page('activity', text.activity, ClockCounterClockwiseIcon, may('activity.view')),
        {
          ...{ id: 'server', to: '/settings/server', title: text.serverPage, icon: HardDrivesIcon },
          tabs: mayOpen(
            admin && { to: '/settings/server', title: text.status },
            may('general.view') && { to: '/settings/server/commands', title: text.commands },
            (admin || may('general.view')) && {
              to: '/settings/server/network',
              title: text.network,
            },
          ),
        },
      ],
    },
    {
      title: text.contactsAndContent,
      pages: [
        {
          ...{ id: 'contacts', to: '/settings/contacts', title: text.contacts },
          icon: AddressBookIcon,
          tabs: mayOpen(
            may('fields.view') && { to: '/settings/contacts', title: text.fields },
            may('duplicates.view') && {
              to: '/settings/contacts/duplicate-rules',
              title: duplicates.title,
            },
          ),
        },
        page('themes', text.themes, PaletteIcon, may('themes.manage')),
        {
          ...{ id: 'email', to: '/settings/email', title: text.mail, icon: EnvelopeSimpleIcon },
          tabs: mayOpen(
            may('mail.view') && { to: '/settings/email', title: text.sending },
            (may('mail.view') || may('general.view')) && {
              to: '/settings/email/defaults',
              title: text.defaults,
            },
            admin && { to: '/settings/email/test-mode', title: text.testMode },
          ),
        },
        {
          ...{ id: 'websites', to: '/settings/websites', title: text.websites, icon: GlobeIcon },
          tabs: mayOpen(
            may('general.view') && { to: '/settings/websites', title: text.tracking },
            may('general.view') && { to: '/settings/websites/forms', title: text.forms },
          ),
        },
        page('bin', bin.title, TrashIcon, maySeeBin),
      ],
    },
    {
      title: text.fromPlugins,
      pages: ofPlugins.map(({ id, title, pages }) => {
        const to = `/settings/plugins/${id}`;
        const tabs = pages.map(({ key, title }, index) => ({
          ...{ to: index ? `${to}/${key}` : to, title },
        }));
        return { id: `plugins/${id}`, to, title, icon: PuzzlePieceIcon, tabs };
      }),
    },
  ];
  return groups
    .map(({ title, pages }) => ({ title, pages: pages.filter(({ tabs }) => tabs.length) }))
    .filter(({ pages }) => pages.length);
}

/** A screen of the settings, with the tabs of the page that it is on. */
export function SettingsPage({
  of,
  children,
  ...props
}: Omit<ComponentProps<typeof Page>, 'title' | 'part' | 'back'> & {
  /** The id of the page. */
  of: string;
}) {
  const text = useWords(words);
  const phone = usePhone();
  const { pathname } = useLocation();
  const account = useAccountPage();
  const pages = useSettings().flatMap((group) => group.pages);
  const { title, tabs } = sure([account, ...pages].find(({ id }) => id === of));
  const tab = tabs.find(({ to, withBelow }) => matchPath({ path: to, end: !withBelow }, pathname));
  return (
    <Page
      {...props}
      title={title}
      part={tabs.length > 1 ? tab?.title : undefined}
      // Elsewhere, the menu with the settings is next to it.
      back={phone && of !== account.id ? '/settings' : undefined}
    >
      {tabs.length > 1 && <LinkTabs label={text.partsOf(title)} tabs={tabs} />}
      {children}
    </Page>
  );
}

/** Where the screens were before. People have these addresses in bookmarks and in emails. */
export const movedSettings = {
  security: 'account/security',
  roles: 'users/roles',
  'contact-fields': 'contacts',
  'duplicate-rules': 'contacts/duplicate-rules',
  tracking: 'websites',
  'ip-addresses': 'server/network',
  commands: 'server/commands',
};

/** Goes to the new address, with everything behind it. */
export function Moved({ to }: { to: string }) {
  const { '*': below } = useParams();
  const { search, hash } = useLocation();
  const pathname = `/settings/${to}${below ? `/${below}` : ''}`;
  return <Navigate to={{ pathname, search, hash }} replace />;
}
