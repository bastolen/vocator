import { expect, test } from 'vitest';

import type { Block, Content } from './email-content.ts';
import { linkName, piecesOf, render } from './email-render.ts';
import { matchPlaces, placesIn } from './link-places.ts';

const link = 'https://example.com/shop';
const words = (text: string, to?: string) => ({
  type: 'text' as const,
  text,
  ...(to && { link: to }),
});
const button = (id: string, text: string, to = link): Block => ({
  ...{ id, type: 'button', link: to },
  text: [words(text)],
});
const placesOf = async (blocks: Block[], more: Partial<Content> = {}) =>
  placesIn(await render({ format: 3, subject: [], preview: [], blocks, ...more }));

test('each place says what people click', async () => {
  const places = await placesOf([
    {
      ...{ id: 'a', type: 'button', link },
      text: [words('Hi '), { type: 'field', field: 'contact:first_name', fallback: 'you' }],
    },
    { id: 'b', type: 'text', lines: [{ text: [words('Go '), words('to & fro', link)] }] },
    // An icon with its name is one place, and one without a name too.
    { id: 'c', type: 'social', named: true, links: [{ network: 'x', link, name: 'Our X' }] },
    { id: 'd', type: 'social', links: [{ network: 'x', link, name: '' }] },
  ]);
  expect(places.map(({ number, kind, label, key }) => [number, kind, label, key])).toEqual([
    [1, 'button', 'Hi {{contact:first_name|you}}', '1 Hi {{contact:first_name|you}}'],
    [2, 'text', 'to & fro', '1 to & fro'],
    [3, 'picture', 'Our X', '1 Our X'],
    [4, 'text', 'Our X', '1 Our X'],
    [5, 'picture', '', '1 '],
  ]);
});

test('an area without an end does not take the next link along', async () => {
  const mjml = `<mjml><mj-body><mj-section><mj-column><mj-text>
    <map name="m"><area alt="Left" href="${link}"></map> <a href="${link}">Right</a>
    </mj-text></mj-column></mj-section></mj-body></mjml>`;
  const places = await placesOf([], { mjml });
  expect(places.map(({ label }) => label)).toContain('Right');
  expect(places).toHaveLength(2);
});

test('two buttons with the same words are two places', async () => {
  const places = await placesOf([button('a', 'Order'), button('b', 'Order')]);
  expect(places.map(({ key }) => key)).toEqual(['1 Order', '2 Order']);
});

test('a place is found again after other blocks come before it, or with other words', async () => {
  const old = await placesOf([button('a', 'Order'), button('b', 'Shop')]);
  const moved = await placesOf([button('n', 'New'), button('b', 'Shop'), button('a', 'Order')]);
  expect([...matchPlaces(old, moved)]).toEqual([
    [1, 3],
    [2, 2],
  ]);
  const renamed = await placesOf([button('a', 'Order now'), button('b', 'Shop')]);
  expect(new Map(matchPlaces(old, renamed))).toEqual(
    new Map([
      [1, 1],
      [2, 2],
    ]),
  );
  const right = await placesOf([button('a', 'Order', 'https://example.com/right')]);
  expect(matchPlaces(old, right).size).toBe(0);
});

test('an address with merge tags stays the same', () => {
  const address = 'https://example.com/{{contact:first_name|a b}}?x={{contact:email}}#end';
  const pieces = piecesOf(address);
  expect(pieces).toHaveLength(5);
  expect(linkName({ address: pieces })).toBe(address);
});
