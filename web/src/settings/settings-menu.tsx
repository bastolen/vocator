import {
  ChartBarIcon,
  ClockCounterClockwiseIcon,
  CopyIcon,
  EnvelopeSimpleIcon,
  GlobeIcon,
  KeyIcon,
  NetworkIcon,
  PaletteIcon,
  WebhooksLogoIcon,
  PuzzlePieceIcon,
  ShieldCheckIcon,
  TerminalWindowIcon,
  TextboxIcon,
  UsersIcon,
} from '@phosphor-icons/react';

import { useUser } from '@vocator/plugin-kit/screen';
import { Avatar, SideMenu, useWords } from '@vocator/ui-kit';

import { appWords } from '../apps/words.ts';
import { duplicateWords } from '../duplicates/words.ts';
import { fieldWords } from '../fields/words.ts';
import { words } from '../words.ts';
import { trackingWords } from './tracking-words.ts';

/** For everyone, next to their account. */
export function useSecurityItem() {
  const text = useWords(words);
  return { to: '/settings/security', title: text.security, icon: ShieldCheckIcon };
}

/** The screens of the settings that this person may open. */
export function useSettings() {
  const text = useWords(words);
  const fields = useWords(fieldWords);
  const duplicates = useWords(duplicateWords);
  const apps = useWords(appWords);
  const tracking = useWords(trackingWords);
  const { admin, may } = useUser();
  return [
    {
      title: text.people,
      items: [
        may('users.view') && { to: '/settings/users', title: text.users, icon: UsersIcon },
        admin && { to: '/settings/roles', title: text.roles, icon: KeyIcon, withBelow: true },
      ].filter((item) => item !== false),
    },
    {
      title: text.thisVocator,
      items: [
        may('general.view') && { to: '/settings/general', title: text.general, icon: GlobeIcon },
        may('fields.view') && {
          to: '/settings/contact-fields',
          title: fields.title,
          icon: TextboxIcon,
        },
        may('duplicates.view') && {
          to: '/settings/duplicate-rules',
          title: duplicates.title,
          icon: CopyIcon,
        },
        may('themes.manage') && { to: '/settings/themes', title: text.themes, icon: PaletteIcon },
        may('mail.view') && {
          to: '/settings/email',
          title: text.mail,
          icon: EnvelopeSimpleIcon,
          withBelow: true,
        },
        may('general.view') && {
          to: '/settings/tracking',
          title: tracking.title,
          icon: ChartBarIcon,
        },
        may('plugins.view') && {
          to: '/settings/plugins',
          title: text.plugins,
          icon: PuzzlePieceIcon,
        },
        may('apps.view') && {
          to: '/settings/api',
          title: apps.title,
          icon: WebhooksLogoIcon,
          withBelow: true,
        },
        admin && { to: '/settings/ip-addresses', title: text.addresses, icon: NetworkIcon },
        may('general.view') && {
          to: '/settings/commands',
          title: text.commands,
          icon: TerminalWindowIcon,
        },
        may('activity.view') && {
          to: '/settings/activity',
          title: text.activity,
          icon: ClockCounterClockwiseIcon,
        },
      ].filter((item) => item !== false),
    },
  ].filter(({ items }) => items.length);
}

export function SettingsMenu() {
  const text = useWords(words);
  const user = useUser();
  const account = {
    to: '/settings/account',
    title: text.yourAccount,
    before: <Avatar name={user.name} size={22} />,
  };
  return (
    <SideMenu
      label={text.settings}
      groups={[{ items: [account, useSecurityItem()] }, ...useSettings()]}
    />
  );
}
