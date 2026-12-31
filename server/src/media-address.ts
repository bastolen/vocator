import { slugOf } from './slug.ts';

/**
 * The addresses of files, such as `summer-sale.jpg`, which come after `/media/`. The browser uses the
 * same functions.
 */

export type MediaType = 'jpg' | 'png' | 'gif' | 'pdf';

const uuid = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}';
const startsRandom = new RegExp(`^${uuid}`);
/** Vocator uses these itself. */
const reserved = ['trashed', 'icons'];

/** What a name becomes in an address, without its type. A name without any plain letter gets a usual one. */
export function addressName(name: string, type: MediaType) {
  const slug = slugOf(name);
  const usual = type === 'pdf' ? 'file' : 'picture';
  if (!slug) {
    return usual;
  }
  // Otherwise it would look like the address of a hidden file.
  return reserved.includes(slug) || startsRandom.test(slug) ? `${usual}-${slug}` : slug;
}

const playEnd = '.play.jpg';
const oldPlay = new RegExp(`^(${uuid})-play\\.jpg$`);
const plainAddress = /^[\da-z-]+\.(?:jpg|png|gif|pdf)$/;

/** The same picture with a play button in it, for a video. */
export const playPath = (path: string) => path + playEnd;

/** The path of the picture itself, also for one with a play button. */
export const withoutPlay = (path: string) =>
  path.endsWith(playEnd) ? path.slice(0, -playEnd.length) : path;

/**
 * Which files an address after `/media/` can be of, and whether it asks for the play button. An old
 * address with a play button does not say what type the picture itself has.
 */
export function readAddress(address: string) {
  const [, id] = address.match(oldPlay) ?? [];
  if (id) {
    return { addresses: ['jpg', 'png', 'gif'].map((type) => `${id}.${type}`), play: true };
  }
  const plain = withoutPlay(address);
  return { addresses: plainAddress.test(plain) ? [plain] : [], play: plain !== address };
}

const quote = (text: string) => text.replace(/[\\^$.|?*+()[\]{}/-]/g, '\\$&');

/**
 * Finds `/media/…` in any text, also in JSON. Only on these websites, or without a website in front of it,
 * because another website can have the same path.
 */
function written(sites: string[], address: string) {
  const hosts = [...new Set(sites.map((site) => quote(new URL(site).host)))].join('|');
  return new RegExp(
    `((?:https?:\\/\\/(?:${hosts})|(?<![\\w.:/%-]))\\/media\\/)(${address})(?![\\w-])`,
    'gi',
  );
}

/** Every address of a file in a text, as it is written there. */
export const addressesIn = (text: string, sites: string[]) => [
  ...new Set(
    [...text.matchAll(written(sites, '[\\da-z-]+\\.[a-z]+(?:\\.play\\.jpg)?'))].map(
      ([, , address = '']) => address.toLowerCase(),
    ),
  ),
];

/** Puts another address in the place of this one, everywhere in a value that can be JSON. */
export function replaceAddress<Value>(
  value: Value,
  { from, to }: { from: string; to: string },
  sites: string[],
): Value {
  const text = JSON.stringify(value);
  if (text === undefined || !text.includes('/media/')) {
    return value;
  }
  const [, id] = from.match(new RegExp(`^(${uuid})\\.(?:jpg|png|gif)$`)) ?? [];
  const plain = text.replace(written(sites, quote(from)), (_, start: string) => start + to);
  const next = id
    ? plain.replace(written(sites, `${id}-play\\.jpg`), (_, start: string) => start + playPath(to))
    : plain;
  return next === text ? value : JSON.parse(next);
}
