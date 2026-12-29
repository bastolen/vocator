import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router';

import { Rules, type RuleGroup } from '../../server/src/rules.ts';
import { Covered } from './over.ts';
import { useNewest } from './use-newest.ts';

/** What is not in the address is as usual. `undefined` takes something out of it. */
export type Changes = Record<string, string | undefined>;

type Place = Pick<Location, 'search' | 'hash'>;

const longest = 200;

/** What someone searched for. */
export const readWords = (hash: string) =>
  (new URLSearchParams(hash.slice(1)).get('search') ?? '').slice(0, longest);

/** The rules that someone filters with. An address that is not right has none. */
export function readFilter(hash: string): RuleGroup | undefined {
  try {
    const text = new URLSearchParams(hash.slice(1)).get('filter');
    const { data } = Rules.safeParse(text && JSON.parse(text));
    return data?.rules.length ? data : undefined;
  } catch {
    return undefined;
  }
}

/** A list of short names, such as columns. It is empty when it is not in the address. */
export function readNames(values: URLSearchParams, name: string) {
  const names = values.get(name)?.split(',').filter(Boolean);
  return names && [...new Set(names)].filter((name) => name.length <= longest).slice(0, longest);
}

/** What goes in the address for a list of names. It is nothing for the usual ones, in any order. */
export const writeNames = (names: string[], usual: string[]) =>
  names.length === usual.length && names.every((name) => usual.includes(name))
    ? undefined
    : names.join();

export function readPage(values: URLSearchParams) {
  const page = Number(values.get('page') ?? 1);
  return Number.isInteger(page) && page >= 1 && page <= 1_000_000 ? page : 1;
}

/**
 * The address after a change. Commas and colons stay readable, because they are fine there. The
 * filter stays as it is, unless there is another one.
 */
export function writeAddress(
  { search, hash }: Place,
  changes: Changes,
  words: string,
  filter = readFilter(hash),
): Place {
  const values = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === undefined) {
      values.delete(name);
    } else {
      values.set(name, value);
    }
  }
  const after = new URLSearchParams({
    ...(words.trim() && { search: words.trim() }),
    ...(filter?.rules.length && { filter: JSON.stringify(filter) }),
  }).toString();
  const text = values.toString().replaceAll('%2C', ',').replaceAll('%3A', ':');
  return {
    search: text && `?${text}`,
    hash: after && `#${after}`,
  };
}

const last = new Map<string, string>();

/** The address of a list as someone last saw it, to go back to it. */
export const lastAddress = (path: string) => path + (last.get(path) ?? '');

/**
 * Keeps what someone sees in a list in the address, so they can share it and go back to it. The
 * order and the page are normal values, such as `?sort=name&page=2`.
 *
 * What someone searches for can be a name or an email address, and so can a value in a filter. They
 * go after a `#`, because a browser never sends that part to a server, so they are in no log and in
 * no `Referer`.
 */
export function useListAddress() {
  const place = useLocation();
  const navigate = useNavigate();
  const words = readWords(place.hash);
  const filter = useMemo(() => readFilter(place.hash), [place.hash]);
  const [typed, setTyped] = useState(words);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** The address that this made itself, so a letter that someone typed since then stays. */
  const made = useRef<string>(undefined);
  const now = useNewest({ place, typed, words, type });

  useEffect(() => {
    last.set(place.pathname, place.search + place.hash);
  }, [place]);
  // Someone went back or forward, or opened another link.
  useEffect(() => {
    const { place, typed, words } = now.current;
    const own = made.current === place.search + place.hash;
    made.current = undefined;
    if (own) {
      return;
    }
    clearTimeout(timer.current);
    if (words !== typed.trim()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The address changes outside React.
      setTyped(words);
    }
  }, [place.key, now]);
  useEffect(() => () => clearTimeout(timer.current), []);
  // A search that just started would close a dialog that has an address of its own. It waits.
  const covered = useContext(Covered);
  useEffect(() => {
    const { typed, words, type } = now.current;
    if (covered) {
      clearTimeout(timer.current);
    } else if (typed.trim() !== words) {
      type(typed);
    }
  }, [covered, now]);

  function go(changes: Changes, words: string, replace: boolean, filter?: RuleGroup) {
    clearTimeout(timer.current);
    const { pathname, search, hash } = now.current.place;
    const next = writeAddress(now.current.place, changes, words, filter);
    if (next.search === search && next.hash === hash) {
      return;
    }
    made.current = next.search + next.hash;
    void navigate({ pathname, ...next }, { replace });
  }

  function type(text: string) {
    setTyped(text);
    clearTimeout(timer.current);
    // No step back for every letter. Another search starts at the first page.
    timer.current = setTimeout(() => go({ page: undefined }, text, true), 200);
  }

  return {
    values: new URLSearchParams(place.search),
    words,
    filter,
    /** Another filter starts at the first page. One without rules takes it away. */
    changeFilter: (rules: RuleGroup) => go({ page: undefined }, now.current.typed, false, rules),
    /** What is in the search field, which is a moment ahead of the address. */
    typed,
    type,
    /** With `replace`, this is no step to go back to. */
    change: (changes: Changes, { replace = false } = {}) => go(changes, now.current.typed, replace),
  };
}
