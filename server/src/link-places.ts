import { asTag, decode, escape, fill, linkName, linksIn, type Pieces } from './email-render.ts';
import { sure } from './sure.ts';

/** One place in an email with a link to a website. */
export interface LinkPlace {
  number: number;
  /** The address as it is in the email, with its merge tags. */
  link: string;
  /** `plain` is only in the version of the email without HTML. */
  kind: 'button' | 'picture' | 'text' | 'plain';
  /** What people click: the words, or the alt text of a picture. */
  label: string;
  /** The same in other HTML of the email. An icon with its name next to it is one place. */
  key: string;
}

/** Finds every link in finished HTML, with what someone needs to recognise it. */
export function placesIn({ html, plain }: { html: Pieces; plain: Pieces }): LinkPlace[] {
  // Nobody can write this in an email, because it is different every time.
  const mark = crypto.randomUUID();
  const [, ...cut] = fill(html, asTag, escape, ({ number }) => `${mark}/${number}/`).split(
    new RegExp(`${mark}/(\\d+)/`),
  );
  const words = new Map<number, Pick<LinkPlace, 'kind' | 'label'>>();
  for (let index = 0; index < cut.length; index += 2) {
    words.set(Number(cut[index]), readWords(sure(cut[index + 1])));
  }
  const places: LinkPlace[] = [];
  const counts = new Map<string, number>();
  const seen = new Set<number>();
  for (const found of linksIn({ html, plain })) {
    const { number } = found;
    if (seen.has(number)) {
      continue;
    }
    seen.add(number);
    const link = linkName(found);
    const { kind, label } = words.get(number) ?? { kind: 'plain', label: '' };
    const before = places.at(-1);
    const isName =
      before?.kind === 'picture' &&
      kind === 'text' &&
      before.link === link &&
      before.label === label;
    const same = JSON.stringify([link, label]);
    const nth = (counts.get(same) ?? 0) + (isName ? 0 : 1);
    counts.set(same, nth);
    places.push({ number, link, kind, label, key: `${nth} ${label}` });
  }
  return places;
}

/** Reads what is in a link, from the end of its address. */
function readWords(html: string): Pick<LinkPlace, 'kind' | 'label'> {
  const [attributes = ''] = html.match(/^"(?:"[^"]*"|'[^']*'|[^<>"'])*>/) ?? [];
  // Without an end, it is a part of a picture in code that someone wrote.
  const [inside = '', end] = html.slice(attributes.length).split(/<\/a\b/i, 2);
  if (end === undefined) {
    return { kind: 'picture', label: '' };
  }
  const text = clean(inside.replace(/<!--[^]*?-->|<[^>]*>/g, ' '));
  const alt = inside.match(/<img\b[^>]*?\salt="([^"]*)"/i)?.[1];
  if (!text && /<img\b/i.test(inside)) {
    return { kind: 'picture', label: clean(alt ?? '') };
  }
  return { kind: attributes.includes('mso-padding-alt') ? 'button' : 'text', label: text };
}

const clean = (html: string) => decode(html).replace(/\s+/g, ' ').trim().slice(0, 200);

/**
 * Which of these places are the same as some of the old ones: with the same address and words. When
 * only the words changed, the order says it.
 */
export function matchPlaces(old: LinkPlace[], places: LinkPlace[]) {
  const pairs = new Map<number, number>();
  for (const [link, before] of Map.groupBy(old, ({ link }) => link)) {
    const now = places.filter((place) => place.link === link);
    const left = before.filter((place) => {
      const same = now.findIndex(({ key }) => key === place.key);
      if (same < 0) {
        return true;
      }
      pairs.set(place.number, sure(now.splice(same, 1)[0]).number);
      return false;
    });
    if (left.length === now.length) {
      left.forEach(({ number }, index) => pairs.set(number, sure(now[index]).number));
    }
  }
  return pairs;
}
