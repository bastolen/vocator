import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';

import { FindAnything, useLanguage, useWords, type FoundItem } from '@vocator/ui-kit';

import {
  byRank,
  findMarks,
  hasWords,
  isEnough,
  searchWords,
} from '../../../server/src/search-text.ts';
import type { FoundGroup } from '../../../server/src/search.ts';
import type { Plugin } from '../app.tsx';
import { isMac } from '../device.ts';
import { pluginIcons } from '../plugin-icons.ts';
import type { MenuCategory } from '../use-menu.ts';
import { usePhone } from '../use-phone.ts';
import { words } from '../words.ts';
import { fillIn } from './filled-in.ts';
import { useSettingScreens, type Screen } from './screens.ts';
import { findStarts, useStarts, type FoundStart } from './starts.ts';
import { useSearch } from './use-search.ts';
import { findWords } from './words.ts';

/** As many as the server gives of each group. */
const mostShown = 5;

const openFind = { find: true };

/**
 * Whether "Find anything" is open. On a phone that is a step in the history, so the back gesture closes
 * it. The words are never in there.
 */
export function useFind() {
  const phone = usePhone();
  const navigate = useNavigate();
  const { pathname, search, hash, state } = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const isStep = Boolean(state?.find);
  const open = isStep || isOpen;

  function show() {
    if (phone) {
      // It takes the place of the menu, so closing it goes back to the page.
      void navigate({ pathname, search, hash }, { state: openFind, replace: Boolean(state?.menu) });
    } else {
      setIsOpen(true);
    }
  }
  function close() {
    setIsOpen(false);
    if (isStep) {
      void navigate(-1);
    }
  }

  useEffect(() => {
    /** ⌘K, or Ctrl K where there is no ⌘, opens and closes it. */
    const pressed = (event: KeyboardEvent) => {
      const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
      const isKey =
        key.toLowerCase() === 'k' && (isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey);
      // An editor of texts already used it, to make a link.
      if (!isKey || altKey || shiftKey || event.defaultPrevented) {
        return;
      }
      // Something that is open asks for an answer first.
      if (!open && document.querySelector('dialog:modal')) {
        return;
      }
      event.preventDefault();
      if (open) {
        close();
      } else {
        show();
      }
    };
    addEventListener('keydown', pressed);
    return () => removeEventListener('keydown', pressed);
  });

  return { open, show, close, isStep };
}

/** The search for everything in Vocator. What is found has to be there for this person already. */
export function Find({
  find: { open, close, isStep },
  ...props
}: {
  find: ReturnType<typeof useFind>;
  menu: MenuCategory[];
  plugins: Plugin[];
}) {
  const [query, setQuery] = useState('');
  // It is empty each time it opens.
  if (!open && query) {
    setQuery('');
  }
  return (
    <FindAnything
      {...{ open, query, isStep }}
      {...useFound(query, props)}
      marks={(text) => (isEnough(query) ? findMarks(query, text) : [])}
      onQuery={setQuery}
      onClose={close}
    />
  );
}

/** Everything for the window: what the server found, and the screens and forms that are known here. */
function useFound(query: string, { menu, plugins }: { menu: MenuCategory[]; plugins: Plugin[] }) {
  const text = useWords(findWords);
  const own = useWords(words);
  const { language, locale } = useLanguage();
  const place = useLocation();
  const { groups, busy, failed } = useSearch(query);
  const pages: Screen[] = menu.flatMap(({ items }) =>
    items.map(({ to, title, icon }) => ({ to, title, icon })),
  );
  const settings = useSettingScreens();
  const starts = useStarts(plugins);

  /** A plugin can only have words in English. */
  const say = (text: string, texts?: Record<string, string>) => texts?.[language] ?? text;

  const fromServer = ({ id, icon, results, list, ...group }: FoundGroup) => ({
    ...{ id, rank: group.rank, title: say(group.title, group.titles), count: results.length },
    items: [
      ...results.map(({ title, titles, detail, details, to }): FoundItem => ({
        ...{ id: `${id} ${to}`, title: say(title, titles), to, icon: pluginIcons[icon] },
        detail: detail && say(detail, details),
        person: id === 'contacts' || id === 'users',
      })),
      ...(list
        ? [
            {
              ...{ id: `${id} all`, isMore: true },
              title: say(list.text, list.texts).replaceAll('{typed}', () => query.trim()),
              to: list.to.replaceAll('{typed}', () => encodeURIComponent(query.trim())),
            },
          ]
        : []),
    ],
  });

  const ofScreens = (id: string, title: string, screens: Screen[]) => {
    const wanted = searchWords(query);
    const best = byRank(
      query,
      screens.filter((screen) => hasWords(wanted, screen.title)),
    ).slice(0, mostShown);
    return {
      ...{ id, title, count: best.length, rank: best[0]?.rank ?? Number.MAX_SAFE_INTEGER },
      items: best.map(({ item }) => ({ ...item, id: `${id} ${item.to} ${item.title}` })),
    };
  };

  const start = ({ to, title, icon, isForm, name }: FoundStart): FoundItem => {
    const isEmail = to === '/contacts/new' && name?.includes('@');
    const isContact = to === '/contacts/new';
    return {
      ...{ id: `start ${to}`, to, icon, title: name ? text.named(title, name) : title },
      detail: name && (isEmail ? text.withEmail : isContact ? text.withName : text.startsEmpty),
      // The form then opens over this page, without the search in it.
      ...(isForm && place.pathname !== to && { state: { under: { ...place, state: null } } }),
      onSelect: name ? () => fillIn(to, name) : undefined,
    };
  };
  const startGroup = (found: FoundStart[]) => ({
    title: text.doSomething,
    items: found.map(start),
  });

  if (!isEnough(query)) {
    return { groups: [{ title: text.goTo, items: pages.map(asItem) }, startGroup(starts)] };
  }
  const found = [
    ...groups.map(fromServer),
    ofScreens('screens', text.goTo, pages),
    ofScreens('settings', own.settings, settings),
  ]
    .filter(({ count }) => count)
    .toSorted((one, other) => one.rank - other.rank);
  const inGroups = found.reduce((sum, group) => sum + group.count, 0);
  const isNothing = !busy && inGroups === 0;
  const wanted = findStarts(starts, query, { here: place.pathname, isNothing });
  const count = inGroups + wanted.filter(({ isResult }) => isResult).length;
  const missing = groups.flatMap(({ failed, title, titles }) => (failed ? say(title, titles) : []));
  return {
    ...{ busy, count },
    groups: [...found, startGroup(wanted)],
    problem: failed
      ? text.onlyScreens
      : missing.length > 0 && text.notSearched(new Intl.ListFormat(locale).format(missing)),
  };
}

const asItem = (screen: Screen): FoundItem => ({ ...screen, id: `page ${screen.to}` });
