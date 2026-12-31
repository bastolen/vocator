import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { Content } from './email-content.ts';
import { decode, escape, linkName, piecesOf } from './email-render.ts';
import { finish } from './finished-html.ts';
import { placesIn, type LinkPlace } from './link-places.ts';
import type { Maker } from './plugin-blocks.ts';
import type { UsedTheme } from './themes.ts';

/** Stands in for an address that can change. Nothing goes there, and it never leaves this file. */
const marker = 'https://link.invalid/';

const nameOf = (address: string) => linkName({ address: piecesOf(address) });

/** Goes over every text that is an address, and over the ones in code. */
function mapAddresses<T>(value: T, change: (address: string) => string): T;
function mapAddresses(value: unknown, change: (address: string) => string): unknown {
  if (typeof value === 'string') {
    const inCode = /(\shref\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi;
    return /\shref\s*=/i.test(value)
      ? value.replace(inCode, (all, start: string, one?: string, other?: string) => {
          const address = decode(one ?? other ?? '');
          const now = change(address);
          return now === address ? all : `${start}"${escape(now).replaceAll('&#38;', '&amp;')}"`;
        })
      : change(value);
  }
  if (Array.isArray(value)) {
    return value.map((one) => mapAddresses(one, change));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, mapAddresses(one, change)]),
    );
  }
  return value;
}

/** Gives links in the content of an email another address. `find` chooses from the places in it. */
export async function changeLinks(
  db: Kysely<Database>,
  content: Content,
  {
    find,
    address,
    theme,
    maker,
  }: {
    find: (places: LinkPlace[]) => Set<number>;
    address: string;
    theme: UsedTheme;
    maker: Maker;
  },
) {
  const before = await finish(db, content, theme, maker);
  const places = placesIn(before);
  const chosen = find(places);
  const nothing = { content, made: before, changed: new Set<number>() };
  if (!chosen.size) {
    return nothing;
  }
  const names = new Set(places.filter(({ number }) => chosen.has(number)).map(({ link }) => link));
  // The content does not say which place in the email an address becomes. So this makes the email once
  // more, with another address for each one, and looks where they are.
  let count = 0;
  const marked = mapAddresses(content, (one) =>
    names.has(nameOf(one)) ? `${marker}${count++}` : one,
  );
  const found = placesIn(await finish(db, marked, theme, maker));
  if (found.length !== places.length) {
    return nothing;
  }
  const spots = Map.groupBy(
    found.filter(({ link }) => link.startsWith(marker)),
    ({ link }) => Number(link.slice(marker.length)),
  );
  // An address that is also in a place that has to stay as it is, cannot change.
  const right = new Map(
    [...spots].filter(([, all]) => all.every(({ number }) => chosen.has(number))),
  );
  if (!right.size) {
    return nothing;
  }
  let at = 0;
  const next = mapAddresses(content, (one) =>
    names.has(nameOf(one)) && right.has(at++) ? address : one,
  );
  return {
    content: next,
    made: await finish(db, next, theme, maker),
    changed: new Set([...right.values()].flatMap((all) => all.map(({ number }) => number))),
  };
}
