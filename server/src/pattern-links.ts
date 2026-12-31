import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { expand, patternsIn, type Block, type Content } from './email-content.ts';
import { render } from './email-render.ts';
import { ownLook } from './email-style.ts';
import { placesIn, type LinkPlace } from './link-places.ts';
import { picturesOf } from './media-files.ts';
import { withSources } from './old-fields.ts';
import { findBlocks, readContent } from './pattern-blocks.ts';
import type { Maker } from './plugin-blocks.ts';
import { sure } from './sure.ts';

/** Stands in for a pattern. Nothing goes there, and it never leaves this file. */
const marker = 'https://pattern.invalid/';

/** The synced pattern that a link came from. */
export interface InPattern {
  id: string;
  /** The key of the place inside the pattern, which is the same in every email with it. */
  key: string;
}

/**
 * The links in finished HTML that came from a synced pattern, by their number. The HTML does not say it,
 * and the pattern can be another one by now. So this makes the email again with a mark in the place of
 * each pattern. What is there between the links of the email itself is from the pattern.
 */
export async function linksInPatterns(
  db: Kysely<Database>,
  stored: Content,
  places: LinkPlace[],
  maker: Maker,
) {
  const content = await readContent(db, withSources(stored));
  const patterns = content.mjml === undefined ? patternsIn(content.blocks) : [];
  const found = new Map<number, InPattern>();
  if (!patterns.length) {
    return found;
  }
  const draw = async (blocks: Block[]) => {
    const drawn = { ...content, blocks };
    const pictures = await picturesOf(db, drawn);
    return placesIn(await render(drawn, ownLook, { ...maker, pictures })).filter(isInHtml);
  };
  const mark = (id: string): Block[] => [
    { id: 'mark', type: 'button', text: [{ type: 'text', text: 'x' }], link: marker + id },
  ];
  const own = await draw(
    expand(content.blocks, new Map(patterns.map((id) => [id, mark(id)] as const))),
  );
  for (const { ids, inside } of between(places.filter(isInHtml), own)) {
    const [only] = ids;
    if (only === undefined) {
      continue;
    }
    const parts =
      ids.length === 1
        ? [{ id: only, inside }]
        : split(
            inside,
            ids,
            await Promise.all(
              ids.map(async (id) => draw((await findBlocks(db, [toPattern(id)])).get(id) ?? [])),
            ),
          );
    for (const { id, inside } of parts) {
      keysInside(inside).forEach((key, number) => found.set(number, { id, key }));
    }
  }
  return found;
}

const toPattern = (pattern: string): Block => ({ id: 'mark', type: 'pattern', pattern });
const isInHtml = ({ kind }: LinkPlace) => kind !== 'plain';
const isSame = (one?: LinkPlace, other?: LinkPlace) =>
  one?.link === other?.link && one?.label === other?.label;

/** The places that are where marks are, with the pattern of each mark. */
function between(places: LinkPlace[], own: LinkPlace[]) {
  /** The links of the email itself: before the first mark, between marks, and after the last. */
  const runs: { ids: string[]; links: LinkPlace[] }[] = [{ ids: [], links: [] }];
  for (const place of own) {
    const last = sure(runs.at(-1));
    if (!place.link.startsWith(marker)) {
      last.links.push(place);
    } else if (last.ids.length && !last.links.length) {
      // Two patterns with nothing between them.
      last.ids.push(place.link.slice(marker.length));
    } else {
      runs.push({ ids: [place.link.slice(marker.length)], links: [] });
    }
  }
  let from = 0;
  return runs.map(({ ids, links }, index) => {
    const last = places.length - links.length;
    let at = index === runs.length - 1 ? Math.max(from, last) : from;
    // The first one starts at the top, and the others after what is in the pattern.
    while (index > 0 && at < last && !links.every((one, nth) => isSame(one, places[at + nth]))) {
      at += 1;
    }
    const inside = places.slice(from, at);
    from = at + links.length;
    return { ids, inside };
  });
}

/** Divides links over patterns that come right after each other, by what is in those patterns now. */
function split(inside: LinkPlace[], ids: string[], patterns: LinkPlace[][]) {
  const parts = ids.map((id) => ({ id, inside: [] as LinkPlace[] }));
  const isAsNow = patterns.flat().length === inside.length;
  let at = 0;
  for (const place of inside) {
    const has = (index: number) =>
      isAsNow
        ? sure(parts[index]).inside.length < sure(patterns[index]).length
        : sure(patterns[index]).some((one) => isSame(one, place));
    const next = ids.findIndex((_, index) => index >= at && has(index));
    at = next < 0 ? at : next;
    sure(parts[at]).inside.push(place);
  }
  return parts;
}

/** Counts the places with the same words from the start of the pattern, and not of the email. */
function keysInside(inside: LinkPlace[]) {
  const nthOf = ({ key }: LinkPlace) => Number.parseInt(key, 10);
  const first = new Map<string, number>();
  return new Map(
    inside.map((place) => {
      const before = first.get(place.label) ?? nthOf(place);
      first.set(place.label, before);
      return [place.number, `${nthOf(place) - before + 1} ${place.label}`];
    }),
  );
}
