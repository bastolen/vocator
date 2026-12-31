import { expect, test } from 'vitest';

import { Content, findProblems, type Block, type Part } from '../email-content.ts';
import { fill, fillHtml, render, toMjml, type Media } from '../email-render.ts';
import { ownLook } from '../email-style.ts';
import { sure } from '../sure.ts';

const text = (text: string): Part => ({ type: 'text', text });
const firstName: Part = { type: 'field', field: 'contact:first_name', fallback: 'you' };
const email = (...blocks: unknown[]) =>
  Content.parse({ format: 3, subject: [text('Clay')], preview: [], blocks });
const accepts = (block: object) =>
  Content.safeParse({ format: 3, subject: [], preview: [], blocks: [block] }).success;

const [wide, small, gone] = [
  '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a01',
  '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a02',
  '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a03',
];
const publicUrl = 'https://mail.example.com';
const media: Media = {
  publicUrl,
  pictures: new Map([
    [wide, { path: `/media/${wide}.jpg`, width: 1800, height: 900 }],
    [small, { path: `/media/${small}.png`, width: 120, height: 60 }],
  ]),
};
const link = 'https://example.com/clay?a=1&b=2';

async function draw(content: Content, look = ownLook) {
  const { html, plain } = await render(content, look, media);
  return { html: fillHtml(html, {}), plain: fill(plain, {}) };
}
const imagesOf = (html: string) => html.match(/<img\b[^>]*>/g) ?? [];
const sizeOf = (img: string) => [
  Number(img.match(/ width="(\d+)"/)?.[1]),
  Number(img.match(/ height="(\d+)"/)?.[1]),
];

const image = { id: 'i', type: 'image', picture: wide, alt: 'A wheel' };
const gallery = {
  ...{ id: 'g', type: 'gallery', perRow: 3 },
  pictures: [
    { picture: wide, alt: 'A wheel', link },
    { picture: small, alt: '' },
    { picture: wide, alt: 'A kiln' },
    { picture: small, alt: 'A cup' },
  ],
};
const cover = {
  ...{ id: 'c', type: 'cover', picture: wide },
  blocks: [
    { id: 'h', type: 'heading', level: 2, text: [text('Clay for '), firstName] },
    { id: 't', type: 'text', lines: [{ text: [text('Every\nTuesday')] }] },
    { id: 'b', type: 'button', text: [text('Join')], link },
  ],
};
const columns = (...lists: unknown[][]) => ({
  ...{ id: 'r', type: 'columns' },
  columns: lists.map((blocks) => ({ width: 1, blocks })),
});
const video = { id: 'v', type: 'video', picture: wide, alt: 'Watch the video: Clay', link };

test('the blocks refuse what does not fit', () => {
  for (const block of [image, gallery, cover, video]) {
    expect(accepts(block), block.type).toBe(true);
  }
  for (const block of [
    { id: 'i', type: 'image' },
    { ...gallery, pictures: [] },
    { ...cover, picture: undefined },
    { ...cover, blocks: [columns([image], [cover.blocks[0]])] },
    columns([cover], []),
    { ...video, picture: undefined },
  ]) {
    expect(accepts(block)).toBe(true);
  }
  for (const block of [
    { ...image, picture: `https://example.com/a.jpg` },
    { ...image, picture: `${wide}.jpg` },
    { ...image, alt: 'x'.repeat(501) },
    { ...image, link: 'x'.repeat(2001) },
    { ...gallery, perRow: 5 },
    { ...gallery, pictures: [{ alt: 'No picture' }] },
    { ...gallery, pictures: Array(51).fill({ picture: wide }) },
    { ...cover, overlay: 101 },
    { ...cover, overlay: -1 },
    { ...cover, overlay: 1.5 },
    { ...cover, blocks: undefined },
    { ...cover, blocks: [cover] },
    { ...cover, blocks: [columns([cover], [])] },
    { ...cover, blocks: [{ id: 's', type: 'section', blocks: [] }] },
    { ...cover, blocks: [{ id: 'p', type: 'pattern', pattern: wide }] },
    { ...video, link: undefined },
  ]) {
    expect(accepts(block), JSON.stringify(block).slice(0, 200)).toBe(false);
  }
  const [block] = email({ ...image, picture: wide.toUpperCase() }).blocks;
  expect(block).toMatchObject({ picture: wide });
});

test('an image has its size, its alt text and its link', async () => {
  const { html, plain } = await draw(email({ ...image, link }));
  const [img] = imagesOf(html);
  expect(img).toContain(`src="${publicUrl}/media/${wide}.jpg"`);
  expect(img).toContain('alt="A wheel"');
  // 600 pixels without the space at the sides, and half as high as in the table.
  expect(sizeOf(sure(img))).toEqual([550, 275]);
  // On a phone the picture gets smaller, so its height is not fixed.
  expect(img).toContain('height:auto');
  expect(html).toMatch(/<a\s+href="https:\/\/example\.com\/clay\?a=1&#38;b=2"[^>]*>\s*<img/);
  expect(plain).toBe(`A wheel: ${link}`);
});

test('an image is never wider than itself, unless someone wants that', async () => {
  const size = async (style?: object, picture = small) =>
    sizeOf(sure(imagesOf((await draw(email({ ...image, picture, style }))).html)[0]));
  expect(await size()).toEqual([120, 60]);
  expect(await size({ width: 'full' })).toEqual([550, 275]);
  expect(await size({ width: 60 })).toEqual([60, 30]);
  expect(await size({ width: 900 }, wide)).toEqual([550, 275]);
});

test('align and corners are in the email, and left becomes right in Arabic', async () => {
  const page = async (words: string, align?: string) => {
    const heading = { id: 't', type: 'heading', text: [text(words)] };
    const content = email(heading, { ...image, align, style: { borderRadius: 12 } });
    return (await draw({ ...content, subject: [] })).html;
  };
  const sideOf = (html: string) =>
    [...html.slice(0, html.indexOf('<img')).matchAll(/<td[^>]* align="(\w+)"/g)].at(-1)?.[1];
  expect(sideOf(await page('Clay'))).toBe('center');
  expect(sideOf(await page('Clay', 'start'))).toBe('left');
  expect(sideOf(await page('مرحبا', 'start'))).toBe('right');
  expect(await page('Clay')).toMatch(/<img[^>]*border-radius:12px/);
});

test.each([undefined, ''])('without an alt text it is empty: %j', async (alt) => {
  const pictures = [{ picture: wide, alt }];
  const { html } = await draw(email({ ...gallery, pictures }, { ...video, alt }));
  expect(imagesOf(html)).toHaveLength(2);
  for (const img of imagesOf(html)) {
    expect(img).toContain('alt=""');
  }
});

test('an image without an alt text has nothing in the plain text', async () => {
  const { html, plain } = await draw(email({ ...image, alt: undefined }));
  expect(imagesOf(html)[0]).toContain('alt=""');
  expect(plain).toBe('');
});

test('what someone writes about a picture stays text', async () => {
  const alt = '"><script>alert(1)</script> {{contact:first_name}}';
  const bad = 'javascript:alert(1)';
  const { html } = await draw(
    email(
      { ...image, alt, link: bad },
      { ...gallery, pictures: [{ picture: wide, alt, link: bad }] },
      { ...cover, blocks: [{ id: 'b', type: 'button', text: [text(alt)], link: bad }] },
      { ...video, alt, link: bad },
    ),
  );
  expect(html).not.toContain('<script');
  expect(html).not.toContain('javascript:');
  expect(html).not.toContain('href');
  expect(html).toContain('&#60;script&#62;');
});

test('a gallery is a table with as many pictures next to each other', async () => {
  const { html, plain } = await draw(email(gallery));
  const images = imagesOf(html);
  expect(images.map(sizeOf)).toEqual([
    [176, 88],
    [176, 88],
    [176, 88],
    [176, 88],
  ]);
  const table = sure(html.match(/<table[^>]*table-layout:fixed[^]*?<\/table>/))[0];
  const rows = table.split('<tr>').slice(1);
  expect(rows.map((row) => row.match(/<img/g)?.length)).toEqual([3, 1]);
  // Also the empty places have a cell, so the last picture does not get wider.
  expect(rows.map((row) => row.match(/<td valign/g)?.length)).toEqual([3, 3]);
  expect(table).toContain('role="presentation"');
  expect(html.match(/<a /g)?.length).toBe(1);
  expect(plain).toBe(`A wheel: ${link}\nA kiln\nA cup`);
  expect((await draw(email({ ...gallery, perRow: 4 }))).html).toContain('width="130"');
});

test('pictures in columns know how much room they have', async () => {
  const columns = {
    ...{ id: 'r', type: 'columns' },
    columns: [
      { width: 1, blocks: [{ ...gallery, perRow: 2 }] },
      { width: 3, blocks: [image, { ...cover, id: 'c2' }] },
    ],
  };
  const { html } = await draw(email(columns));
  // A quarter of 600 is 150. Without the space at the sides that is 100, for two and what is between.
  expect(imagesOf(html).map(sizeOf)).toEqual([...Array(4).fill([45, 23]), [400, 200]]);
  expect(html).toContain('background-image:url(');
});

test('a cover has a colour for where its picture does not show', async () => {
  const { html, plain } = await draw(email({ ...cover, style: { background: '#4a0d2b' } }));
  expect(html).toContain('bgcolor="#4a0d2b"');
  expect(html).toContain(`background-image:url(${publicUrl}/media/${wide}.jpg)`);
  expect(html).toContain('background-color:rgba(74,13,43,0.6)');
  expect(html).toMatch(/color:#ffffff[^>]*>\s*<h2[^>]*>Clay for you<\/h2>/);
  expect(html).toContain('Every<br>Tuesday');
  // The button has the colours the other way around.
  expect(html).toMatch(/bgcolor="#ffffff"[^>]*>\s*<a[^>]*;color:#4a0d2b[^>]*>\s*Join\s*<\/a>/);
  expect(plain).toBe(`Clay for you\n\nEvery\nTuesday\n\nJoin: ${link}`);
  const clear = await draw(email({ ...cover, overlay: 0 }));
  expect(clear.html).toContain('rgba(31,31,31,0)');
  // Without a picture, the colour is enough.
  const plainCover = await draw(email({ ...cover, picture: gone }));
  expect(plainCover.html).not.toContain('background-image');
  expect(plainCover.html).toContain('bgcolor="#1f1f1f"');
});

test('what is in a cover knows how much room it has', async () => {
  const inside = columns([image], [image]);
  const style = {
    padding: { start: 40, end: 40 },
    border: { width: 5, style: 'solid', color: 'main' },
  };
  const { html } = await draw(email({ ...cover, style, blocks: [image, inside] }));
  // From 600 go the space and the border at both sides, and then the space of the picture.
  expect(imagesOf(html).map(sizeOf)).toEqual([
    [460, 230],
    [205, 103],
    [205, 103],
  ]);
  // In Outlook every column has a cell of its own.
  expect(html).toMatch(/<td[^>]*width:255px/);
});

test('a cover can be without a heading, and without anything', async () => {
  const { plain } = await draw(email({ ...cover, blocks: [cover.blocks[1]] }));
  expect(plain).toBe('Every\nTuesday');
  const { html } = await draw(email({ ...cover, blocks: [] }));
  expect(html).toContain('background-image:url(');
});

test('a cover keeps its own colours in a column with others', async () => {
  const red = { color: '#ff0000' };
  const row = {
    ...{ id: 'r', type: 'columns', style: red },
    columns: [
      { width: 1, style: red, blocks: [cover] },
      { width: 1, blocks: [] },
    ],
  };
  expect((await draw(email(row))).html).not.toContain('#ff0000');
});

test('a video is a picture with a play button that opens it', async () => {
  const { html, plain } = await draw(email(video));
  expect(imagesOf(html)[0]).toContain(`src="${publicUrl}/media/${wide}.jpg.play.jpg"`);
  expect(sizeOf(sure(imagesOf(html)[0]))).toEqual([550, 275]);
  expect(html).toMatch(/<a\s+href="https:\/\/example\.com\/clay[^>]*>\s*<img/);
  expect(plain).toBe(`Watch the video: Clay: ${link}`);
  // Nothing is loaded from the website of the video.
  expect(html.match(/(?:src="|url\()https?:\/\/[^/"]+/g)).toEqual([`src="${publicUrl}`]);
});

test('every link of these blocks gets the UTM tags', async () => {
  const content = { ...email({ ...image, link }, gallery, cover, video), utm: { source: 'clay' } };
  const { html, plain } = await draw(content);
  const links = [...html.matchAll(/href="([^"]*)"/g)].map(([, link]) => link);
  expect(links).toHaveLength(4);
  expect(links.every((link) => sure(link).endsWith('&#38;utm_source=clay'))).toBe(true);
  expect(plain.match(/utm_source=clay/g)).toHaveLength(4);
});

test('a link has the same place in the HTML and in the plain text', async () => {
  const other = `${link}&c=3`;
  const blocks = [
    { ...image, link },
    gallery,
    { ...cover, blocks: [{ ...cover.blocks[2], link: other }] },
    video,
  ];
  const { html, plain } = await render(email(...blocks), ownLook, media);
  const placesOf = (pieces: typeof html) =>
    pieces.flatMap((piece) =>
      typeof piece === 'object' && 'address' in piece ? [[piece.number, ...piece.address]] : [],
    );
  expect(placesOf(html)).toEqual([
    [1, link],
    [2, link],
    [3, other],
    [4, link],
  ]);
  expect(placesOf(plain)).toEqual(placesOf(html));
});

test('a picture that is gone or not chosen is left out of a draft', async () => {
  const { html } = await draw(
    email(
      { ...image, picture: gone },
      { id: 'j', type: 'image' },
      { ...video, picture: undefined },
      { ...gallery, pictures: [{ picture: gone }, { picture: small }] },
      { id: 'h', type: 'gallery', perRow: 2, pictures: [] },
    ),
  );
  expect(imagesOf(html)).toHaveLength(1);
});

test('the code of these blocks gives the same pictures', async () => {
  const content = email({ ...image, link }, gallery, cover, video);
  const mjml = await toMjml(content, ownLook, media);
  const code = await draw({ ...content, mjml });
  const sources = (html: string) => html.match(/(src="|url\()[^")]*/g);
  expect(sources(code.html)).toEqual(sources((await draw(content)).html));
});

test('what is missing in these blocks', () => {
  const problems = (block: object) =>
    findProblems(email(block)).map(({ at, ...rest }) => [at, rest]);
  const silent = { ...gallery, pictures: [{ picture: wide }, { picture: wide, link }] };
  const without = [image, { ...image, link }, video].map((block) => ({ ...block, alt: undefined }));
  for (const block of [image, gallery, cover, video, { ...image, link }, silent, ...without]) {
    expect(problems(block), JSON.stringify(block)).toEqual([]);
  }
  expect(problems({ id: 'i', type: 'image' })).toEqual([['i', { problem: 'picture' }]]);
  expect(problems({ ...gallery, pictures: [] })).toEqual([['g', { problem: 'picture' }]]);
  expect(problems({ ...image, link: 'example' })).toEqual([['i-link', { problem: 'link' }]]);
  expect(
    problems({
      ...gallery,
      pictures: [
        { picture: wide, alt: 'A' },
        { picture: wide, link: 'x' },
      ],
    }),
  ).toEqual([['g-link', { problem: 'link', place: 2 }]]);
  expect(problems({ ...cover, blocks: [] })).toEqual([['c', { problem: 'empty' }]]);
  expect(problems({ ...cover, picture: undefined })).toEqual([['c', { problem: 'picture' }]]);
  const [heading, , button] = cover.blocks;
  expect(problems({ ...cover, blocks: [{ ...button, link: '' }] })).toEqual([
    ['b-link', { problem: 'link' }],
  ]);
  const row = columns([], [{ ...heading, text: [] }]);
  expect(problems({ ...cover, blocks: [row] })).toEqual([['h', { problem: 'empty' }]]);
  expect(problems({ ...video, link: '' })).toEqual([['v-link', { problem: 'link' }]]);
  expect(problems({ ...video, picture: undefined })).toEqual([['v', { problem: 'picture' }]]);
});

test('a merge tag in a cover is filled in for each person', async () => {
  const { html, plain } = await render(email(cover), ownLook, media);
  expect(fillHtml(html, { 'contact:first_name': '<Ada>' })).toContain(
    'Clay for &#60;Ada&#62;</h2>',
  );
  expect(fill(plain, { 'contact:first_name': 'Ada' })).toContain('Clay for Ada');
});

test('CSS of a block still works with a background picture', async () => {
  const style = { css: 'h2{letter-spacing:2px}' };
  const { html } = await draw(email({ ...cover, style } as Block));
  expect(html).toMatch(/letter-spacing: ?2px/);
  expect(html).toContain(`background-image:url(${publicUrl}/media/${wide}.jpg)`);
});

test('a border stays inside the width of an image', async () => {
  const image = { id: 'i', type: 'image' as const, picture: wide, alt: 'A', style: { width: 200 } };
  const border = { width: 4, style: 'solid' as const, color: 'main' };
  const plain = await draw(email(image));
  const framed = await draw(email({ ...image, style: { ...image.style, border } }));
  expect(plain.html).not.toContain('box-sizing:border-box;');
  expect(framed.html).toMatch(/<img[^>]*style="box-sizing:border-box;[^"]*border:4px solid/);
});
