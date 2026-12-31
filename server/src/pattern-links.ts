import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { expand, patternsIn, type Block, type Content } from './email-content.ts';
import { render } from './email-render.ts';
import { ownLook } from './email-style.ts';
import { placesIn, type LinkPlace } from './link-places.ts';
import { withSources } from './old-fields.ts';
import { readContent } from './pattern-blocks.ts';
import { picturesOf } from './pictures.ts';
import type { Maker } from './plugin-blocks.ts';

/** Stands in for a pattern. Nothing goes there, and it never leaves this file. */
const marker = 'https://pattern.invalid/';

/**
 * The numbers of the links in finished HTML that came from a synced pattern. The HTML does not say it,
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
  if (!patterns.length) {
    return new Set<number>();
  }
  const mark = (id: string): Block[] => [
    { id: 'mark', type: 'button', text: [{ type: 'text', text: 'x' }], link: marker + id },
  ];
  const marked = {
    ...content,
    blocks: expand(content.blocks, new Map(patterns.map((id) => [id, mark(id)]))),
  };
  const pictures = await picturesOf(db, marked);
  const own = placesIn(await render(marked, ownLook, { ...maker, pictures }));
  return between(places.filter(isInHtml), own.filter(isInHtml));
}

const isInHtml = ({ kind }: LinkPlace) => kind !== 'plain';
const isSame = (one?: LinkPlace, other?: LinkPlace) =>
  one?.link === other?.link && one?.label === other?.label;

/** The numbers of the places that are where a mark is. */
function between(places: LinkPlace[], own: LinkPlace[]) {
  /** The links of the email itself: before the first mark, between two marks, and after the last. */
  const runs: LinkPlace[][] = [[]];
  for (const place of own) {
    if (place.link.startsWith(marker)) {
      runs.push([]);
    } else {
      runs.at(-1)?.push(place);
    }
  }
  const found = new Set<number>();
  let from = 0;
  for (const [index, run] of runs.entries()) {
    const last = places.length - run.length;
    let at = index === runs.length - 1 ? Math.max(from, last) : from;
    // The first one starts at the top, and the others after what is in the pattern.
    while (index > 0 && at < last && !run.every((one, nth) => isSame(one, places[at + nth]))) {
      at += 1;
    }
    places.slice(from, at).forEach(({ number }) => found.add(number));
    from = at + run.length;
  }
  return found;
}
