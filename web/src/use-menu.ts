import {
  BrowserIcon,
  CopyIcon,
  EnvelopeSimpleIcon,
  FlowArrowIcon,
  FolderSimpleIcon,
  FunnelSimpleIcon,
  ChartLineUpIcon,
  GaugeIcon,
  ImagesIcon,
  ListChecksIcon,
  PuzzlePieceIcon,
  SquaresFourIcon,
  UsersIcon,
} from '@phosphor-icons/react';
import { useLocation } from 'react-router';

import { useUser } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import type { Plugin } from './app.tsx';
import { duplicateWords } from './duplicates/words.ts';
import { maySeeLibrary } from './library/may.ts';
import { sure } from './sure.ts';
import { words } from './words.ts';

export interface MenuScreen {
  to: string;
  title: string;
  icon: Icon;
  /** Whether someone is there, or on a screen below it. */
  on: boolean;
}

export interface MenuCategory {
  title: string;
  items: MenuScreen[];
}

export const isOneScreen = ({ title, items }: MenuCategory) =>
  items.length === 1 && sure(items[0]).title === title;

/** The categories of the menu, with the screens that this person may open. */
export function useMenu(plugins: Plugin[]): MenuCategory[] {
  const text = useWords(words);
  const duplicates = useWords(duplicateWords);
  const { may } = useUser();
  const { language } = useLanguage();
  const { pathname } = useLocation();
  const inLanguage = ({ title, titles }: { title: string; titles: Record<string, string> }) =>
    titles[language] ?? title;

  const added = plugins.map(({ id, menu }) => ({
    category: menu.category,
    items: menu.items
      .filter(({ permission }) => !permission || may(permission))
      .map(({ path, ...item }) => ({
        to: `/plugins/${id}${path && `/${path}`}`,
        title: inLanguage(item),
        icon: PuzzlePieceIcon,
      })),
  }));
  const addedTo = (category: string) =>
    added.flatMap((plugin) => (plugin.category === category ? plugin.items : []));

  // Plugins that bring the same category share it.
  const own: { title: string; items: (typeof added)[number]['items'] }[] = [];
  for (const { category, items } of added) {
    if (typeof category === 'string') {
      continue;
    }
    const title = inLanguage(category);
    const same = own.find((other) => other.title === title);
    if (same) {
      same.items.push(...items);
    } else {
      own.push({ title, items: [...items] });
    }
  }

  const categories = [
    { title: text.dashboard, items: [{ to: '/', title: text.dashboard, icon: GaugeIcon }] },
    {
      title: text.contacts,
      items: [
        ...(may('contacts.view')
          ? [
              { to: '/contacts', title: text.contacts, icon: UsersIcon },
              { to: '/contacts/duplicates', title: duplicates.possible, icon: CopyIcon },
            ]
          : []),
        ...(may('scores.view')
          ? [{ to: '/contacts/scores', title: text.scores, icon: ChartLineUpIcon }]
          : []),
        ...addedTo('contacts'),
      ],
    },
    {
      title: text.segments,
      items: may('segments.view')
        ? [{ to: '/segments', title: text.segments, icon: FunnelSimpleIcon }]
        : [],
    },
    {
      title: text.campaigns,
      items: may('campaigns.view')
        ? [{ to: '/campaigns', title: text.campaigns, icon: FlowArrowIcon }]
        : [],
    },
    {
      title: text.content,
      items: [
        ...(may('emails.view')
          ? [{ to: '/emails', title: text.emails, icon: EnvelopeSimpleIcon }]
          : []),
        ...(may('pages.view') ? [{ to: '/pages', title: text.pages, icon: BrowserIcon }] : []),
        ...(may('patterns.view')
          ? [{ to: '/patterns', title: text.patterns, icon: SquaresFourIcon }]
          : []),
        ...(may('forms.view') ? [{ to: '/forms', title: text.forms, icon: ListChecksIcon }] : []),
        ...(maySeeLibrary({ may })
          ? [{ to: '/library', title: text.library, icon: ImagesIcon }]
          : []),
        ...(may('categories.view')
          ? [{ to: '/categories', title: text.categories, icon: FolderSimpleIcon }]
          : []),
        ...addedTo('content'),
      ],
    },
    ...own,
    { title: text.plugins, items: addedTo('plugins') },
  ].filter(({ items }) => items.length);

  // A plugin can have an item for its first screen and for one below that.
  const [here] = categories
    .flatMap(({ items }) => items.map(({ to }) => to))
    .filter((to) => pathname === to || pathname.startsWith(`${to}/`))
    .toSorted((one, other) => other.length - one.length);
  return categories.map(({ title, items }) => ({
    title,
    items: items.map((item) => ({ ...item, on: item.to === here })),
  }));
}
