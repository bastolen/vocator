import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { crc32 } from 'node:zlib';

import sharp from 'sharp';
import { expect, test } from 'vitest';

import { ownLook, Theme } from './email-style.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { prepare, readTheme, ThemeError, type ThemeProblem } from './theme-file.ts';
import { readZip, writeZip } from './zip.ts';

const exampleDir = resolve(import.meta.dirname, '../../examples/theme');
const example = Object.fromEntries(
  readdirSync(exampleDir, { recursive: true, withFileTypes: true })
    .filter((file) => file.isFile())
    .map((file) => {
      const path = join(file.parentPath, file.name);
      return [path.slice(exampleDir.length + 1), readFileSync(path)];
    }),
);
const themeJson = JSON.stringify(ownLook);
const png = Buffer.from('89504e470d0a1a0a0000', 'hex');

/** What Vocator finds wrong with a zip. */
async function problemsOf(zip: Buffer): Promise<ThemeProblem[]> {
  const error = await readTheme(zip).then(
    () => undefined,
    (error) => error,
  );
  if (!error) {
    return [];
  }
  // Anything else would be an error 500 for the designer.
  expect(error).toBeInstanceOf(ThemeError);
  return error.issues;
}

/** A picture that is really one. */
const dot = () =>
  sharp({ create: { width: 2, height: 2, channels: 3, background: '#808080' } })
    .png()
    .toBuffer();
const packed = (files: Record<string, string | Uint8Array>) =>
  writeZip({ 'theme.json': themeJson, ...files });

/** Changes a theme and says what Vocator thinks of it. */
const withTheme = (change: (theme: Json) => void) => {
  const theme = structuredClone(ownLook);
  change(theme);
  return problemsOf(writeZip({ 'theme.json': JSON.stringify(theme) }));
};
const withTemplate = (template: unknown, files = {}) =>
  problemsOf(packed({ 'templates/a.json': JSON.stringify(template), ...files }));
const email = (...blocks: unknown[]) => ({ format: 3, subject: [], preview: [], blocks });

/** Where the list at the end of a zip begins, and the start of each line in it. */
function listOf(zip: Buffer) {
  const list = zip.readUInt32LE(zip.length - 6);
  const lines = [];
  for (let at = list; at < zip.length - 22; at += 46 + zip.readUInt16LE(at + 28)) {
    lines.push(at);
  }
  return { list, lines };
}

/** Changes the line of one file in the list, and the same in front of the file when it is there. */
function patch(
  zip: Buffer,
  change: (zip: Buffer, listed: number, local: number) => void,
  index = 0,
) {
  const copy = Buffer.from(zip);
  const at = sure(listOf(copy).lines[index]);
  change(copy, at, copy.readUInt32LE(at + 42));
  return copy;
}

test('the example and the theme of Vocator itself are right', async () => {
  expect(await problemsOf(writeZip(example))).toEqual([]);
  const { theme, css, templates } = await readTheme(writeZip(example));
  expect(theme.name).toBe('Meadow');
  expect(css).toContain('.note');
  expect(templates.map(({ name }) => name)).toEqual(['Newsletter', 'Thank you']);
  // The blocks got ids, also those in columns.
  const ids = sure(JSON.stringify(templates).match(/"id":"[^"]+"/g));
  expect(new Set(ids).size).toBe(12);
  expect(Theme.parse(ownLook)).toEqual(ownLook);
  expect(await problemsOf(writeZip({ 'theme.json': themeJson }))).toEqual([]);
});

test('a folder around the theme and the extra files of a computer are fine', async () => {
  const inFolder = Object.fromEntries(
    Object.entries(example).map(([path, bytes]) => [`Meadow/${path}`, bytes]),
  );
  const extras = {
    'Meadow/': '',
    '__MACOSX/Meadow/._theme.json': 'x',
    'Meadow/.DS_Store': 'x',
    'Meadow/pictures/Thumbs.db': 'x',
  };
  const { theme, templates } = await readTheme(writeZip({ ...inFolder, ...extras }));
  expect([theme.name, templates.length]).toEqual(['Meadow', 2]);
  // Not when something is next to that folder.
  expect(await problemsOf(writeZip({ ...inFolder, 'other/a.png': png }))).toContainEqual({
    problem: 'unknown-file',
    file: 'Meadow/theme.json',
  });
});

test('what is no zip, or a broken one, is refused', async () => {
  const good = writeZip(example);
  for (const bytes of [Buffer.alloc(0), Buffer.from('PK'), Buffer.from('no zip'), png]) {
    expect(await problemsOf(bytes)).toEqual([{ problem: 'not-zip' }]);
  }
  expect(await problemsOf(writeZip({}))).toEqual([{ problem: 'no-theme' }]);
  for (const cut of [good.subarray(1), Buffer.concat([Buffer.from('#!/bin/sh\n'), good])]) {
    expect(await problemsOf(cut)).toMatchObject([{ problem: 'damaged' }]);
  }
  // Something hidden after the end.
  expect(await problemsOf(Buffer.concat([good, png]))).toEqual([{ problem: 'not-zip' }]);
});

test('any changed or missing byte gives an answer, and never a crash', async () => {
  const good = writeZip({ 'theme.json': themeJson, 'pictures/a.png': png });
  for (let at = 0; at < good.length; at++) {
    const changed = Buffer.from(good);
    changed[at] = sure(changed[at]) ^ 0xff;
    await problemsOf(changed);
    if (at % 7 === 0) {
      expect(await problemsOf(good.subarray(0, at))).toHaveLength(1);
    }
  }
});

test.each([
  ['../theme.json'],
  ['pictures/../../a.png'],
  ['/etc/a.png'],
  ['C:/a.png'],
  ['pictures\\a.png'],
  ['pictures//a.png'],
  ['./a.png'],
  ['pictures/a\n.png'],
  ['pictures/a\0.png'],
  [`pictures/${'a'.repeat(200)}.png`],
])('the path %j is refused', async (path) => {
  expect(await problemsOf(packed({ [path]: png }))).toMatchObject([{ problem: 'bad-path' }]);
});

test('a name that is not UTF-8 is refused', async () => {
  const zip = patch(
    packed({ 'pictures/a.png': png }),
    (zip, listed, local) => {
      zip[listed + 46 + 9] = 0xff;
      zip[local + 30 + 9] = 0xff;
    },
    1,
  );
  expect(await problemsOf(zip)).toEqual([{ problem: 'bad-path', file: 'pictures/?.png' }]);
});

test('links, passwords and other ways of packing are refused', async () => {
  const zip = packed({ 'pictures/a.png': png });
  const file = 'pictures/a.png';
  const link = patch(zip, (zip, listed) => zip.writeUInt32LE(0o120777 * 0x10000, listed + 38), 1);
  expect(await problemsOf(link)).toEqual([{ problem: 'link', file }]);
  const device = patch(zip, (zip, listed) => zip.writeUInt32LE(0o020666 * 0x10000, listed + 38), 1);
  expect(await problemsOf(device)).toEqual([{ problem: 'link', file }]);
  for (const flag of [1, 0x40, 0x2000]) {
    const locked = patch(
      zip,
      (zip, listed, local) => {
        zip.writeUInt16LE(0x800 | flag, listed + 8);
        zip.writeUInt16LE(0x800 | flag, local + 6);
      },
      1,
    );
    expect(await problemsOf(locked)).toEqual([{ problem: 'locked', file }]);
  }
  // Only said in front of the file, and not in the list.
  const sly = patch(zip, (zip, _listed, local) => zip.writeUInt16LE(0x801, local + 6), 1);
  expect(await problemsOf(sly)).toEqual([{ problem: 'damaged', file }]);
  for (const method of [9, 12, 14, 93, 99]) {
    const other = patch(
      zip,
      (zip, listed, local) => {
        zip.writeUInt16LE(method, listed + 10);
        zip.writeUInt16LE(method, local + 8);
      },
      1,
    );
    expect(await problemsOf(other)).toEqual([{ problem: 'packed-otherwise', file }]);
  }
});

test('the list and the files have to say the same', async () => {
  const zip = packed({ 'pictures/a.png': png });
  const file = 'pictures/a.png';
  const otherName = patch(zip, (zip, _listed, local) => zip.write('b', local + 30 + 9), 1);
  expect(await problemsOf(otherName)).toEqual([{ problem: 'damaged', file }]);
  const otherSum = patch(zip, (zip, listed) => zip.writeUInt32LE(crc32('x'), listed + 16), 1);
  expect(await problemsOf(otherSum)).toEqual([{ problem: 'damaged', file }]);
  // Two files that share the same bytes, as in the smallest zip bombs.
  const shared = patch(zip, (zip, listed) => zip.writeUInt32LE(0, listed + 42), 1);
  expect(await problemsOf(shared)).toMatchObject([{ problem: 'damaged' }]);
  const twice = packed({ 'pictures/a.png': png, 'pictures/A.PNG': png });
  expect(await problemsOf(twice)).toEqual([{ problem: 'file-twice', file: 'pictures/A.PNG' }]);
});

test('what unpacks to too much is refused, also when the zip lies about it', async () => {
  const limits = { files: 3, each: 1000, together: 1500 };
  const read = (zip: Buffer) =>
    readZip(zip, limits).then(
      (files) => files.size,
      ({ mistake }) => mistake,
    );
  const bytes = (size: number) => Buffer.alloc(size);
  expect(await read(writeZip({ a: bytes(1000), b: bytes(500), c: '' }))).toBe(3);
  expect(await read(writeZip({ a: '', b: '', c: '', d: '' }))).toBe('too-many-files');
  expect(await read(writeZip({ a: bytes(1001) }))).toBe('file-too-large');
  expect(await read(writeZip({ a: bytes(800), b: bytes(701) }))).toBe('all-too-large');

  const lie = (zip: Buffer, index = 0) =>
    patch(zip, (zip, listed) => zip.writeUInt32LE(10, listed + 24), index);
  expect(await read(lie(writeZip({ a: bytes(5000) })))).toBe('file-too-large');
  expect(await read(lie(writeZip({ a: bytes(800), b: bytes(701) }), 1))).toBe('all-too-large');
  expect(await read(lie(writeZip({ a: bytes(900) })))).toBe('damaged');

  // 60 MB of zeros in a file of 60 kB.
  const bomb = lie(packed({ 'pictures/a.png': bytes(60 * 1024 * 1024) }), 1);
  expect(bomb.length).toBeLessThan(100_000);
  const before = process.memoryUsage().arrayBuffers;
  expect(await problemsOf(bomb)).toEqual([
    { problem: 'file-too-large', file: 'pictures/a.png', value: 10 },
  ]);
  expect(process.memoryUsage().arrayBuffers - before).toBeLessThan(30 * 1024 * 1024);
  const many = Object.fromEntries(
    Array.from({ length: 200 }, (_, n) => [`pictures/${n}.png`, png]),
  );
  expect(await problemsOf(packed(many))).toEqual([{ problem: 'too-many-files', value: 200 }]);
});

test('only files of a theme are in it', async () => {
  const strange = {
    'script.js': 'alert(1)',
    'more.zip': writeZip({ a: 'a' }),
    'pictures/a.svg': '<svg/>',
    'pictures/more/a.png': png,
    'templates/a.html': '<p>',
    'theme.css.exe': 'x',
  };
  expect(await problemsOf(packed(strange))).toEqual(
    Object.keys(strange).map((file) => ({ problem: 'unknown-file', file })),
  );
  expect(await problemsOf(writeZip({ 'pictures/a.png': png }))).toEqual([{ problem: 'no-theme' }]);
  // A zip, a script or a page that is only called a picture.
  for (const bytes of [writeZip({ a: 'a' }), Buffer.from('<script>'), Buffer.alloc(0)]) {
    expect(await problemsOf(packed({ 'pictures/a.png': bytes }))).toEqual([
      { problem: 'not-picture', file: 'pictures/a.png' },
    ]);
  }
});

test('a mistake in theme.json says which key it is', async () => {
  const file = 'theme.json';
  const json = (text: string | Uint8Array) => problemsOf(writeZip({ [file]: text }));
  expect(await json('{\n  "format": 1,\n  oops\n}')).toEqual([
    { problem: 'not-json', file, value: 3 },
  ]);
  expect(await json('"theme"')).toEqual([{ problem: 'not-json', file }]);
  expect(await json(Buffer.from([0xff, 0xfe, 0x7b]))).toEqual([{ problem: 'not-text', file }]);
  expect(await json(' '.repeat(1024 * 1024 + 1))).toEqual([
    { problem: 'text-too-large', file, value: 1 },
  ]);
  expect(await json(`${'['.repeat(300_000)}${']'.repeat(300_000)}`)).not.toEqual([]);

  const cases: [(theme: Json) => void, ThemeProblem][] = [
    [(theme) => delete theme.name, { problem: 'missing', at: ['name'] }],
    [(theme) => (theme.name = 5), { problem: 'type', at: ['name'], value: 'string' }],
    [(theme) => (theme.colours = []), { problem: 'unknown-key', at: ['colours'] }],
    [(theme) => (theme.format = 2), { problem: 'choice', at: ['format'], value: '1' }],
    [
      (theme) => (theme.colors[2].value = 'red'),
      { problem: 'not-color', at: ['colors', 2, 'value'] },
    ],
    [(theme) => theme.colors.shift(), { problem: 'needs-color', at: ['colors'], value: 'main' }],
    [
      (theme) => (theme.colors[1].key = 'main'),
      { problem: 'twice', at: ['colors', 1, 'key'], value: 'main' },
    ],
    [(theme) => (theme.colors[2].key = 'My Red'), { problem: 'not-key', at: ['colors', 2, 'key'] }],
    [(theme) => (theme.sizes.s = 2), { problem: 'too-small', at: ['sizes', 's'], value: 8 }],
    [
      (theme) => (theme.style.width = 2000),
      { problem: 'too-large', at: ['style', 'width'], value: 900 },
    ],
    [
      (theme) => (theme.style.headings[1].color = 'gold'),
      { problem: 'no-color', at: ['style', 'headings', '1', 'color'], value: 'gold' },
    ],
    [
      (theme) => (theme.style.buttons.font = 'lora'),
      { problem: 'no-font', at: ['style', 'buttons', 'font'], value: 'lora' },
    ],
    [
      (theme) => (theme.style.css = '@import "https://example.com"'),
      { problem: 'css', at: ['style', 'css'], value: expect.stringContaining('Line 1') as Json },
    ],
  ];
  for (const [change, problem] of cases) {
    expect(await withTheme(change)).toContainEqual({ ...problem, file });
  }

  const font = { key: 'arial', name: 'Arial', stack: 'Arial', fallback: 'arial' };
  expect(await withTheme((theme) => (theme.fonts = [font]))).toEqual([
    { problem: 'standard-font', file, at: ['fonts', 0, 'key'], value: 'arial' },
  ]);
  for (const stack of ['Arial;color:red', 'x}</style>', 'url(x)', '']) {
    expect(await withTheme((theme) => (theme.fonts = [{ ...font, key: 'x', stack }]))).toEqual([
      { problem: 'wrong', file, at: ['fonts', 0, 'stack'] },
    ]);
  }
  // All of them at once, so nobody has to try again for each.
  expect(
    await withTheme((theme) => Object.assign(theme, { name: 1, fonts: 1, extra: 1 })),
  ).toHaveLength(3);
});

test('theme.css is checked too', async () => {
  const css = (text: string) => problemsOf(packed({ 'theme.css': text }));
  expect(await css('.note { color: red }')).toEqual([]);
  for (const bad of ['a{background:url(//x)}', '</style><script>', 'a {', '\0']) {
    expect(await css(`.x {}\n${bad}`)).toMatchObject([{ problem: 'css', file: 'theme.css' }]);
  }
});

test('a mistake in a template says which key it is', async () => {
  const file = 'templates/a.json';
  const text = [{ type: 'text', text: 'Go' }];
  const button = { type: 'button', text, link: 'https://example.com' };
  expect(await withTemplate(email(button, { ...button, link: '' }))).toEqual([]);
  const cases: [unknown, ThemeProblem][] = [
    [email({ ...button, colour: 'x' }), { problem: 'unknown-key', at: ['blocks', 0, 'colour'] }],
    [
      { ...email(), title: 'x' },
      { problem: 'unknown-key', at: ['title'] },
    ],
    [
      { ...email(), theme: crypto.randomUUID() },
      { problem: 'unknown-key', at: ['theme'] },
    ],
    [
      { ...email(), mjml: '<mj-raw><script>' },
      { problem: 'code', at: ['mjml'] },
    ],
    [
      { format: 3, subject: [], preview: [] },
      { problem: 'missing', at: ['blocks'] },
    ],
    [
      email({ ...button, link: 'javascript:alert(1)' }),
      { problem: 'bad-link', at: ['blocks', 0, 'link'], value: 'javascript:alert(1)' },
    ],
    [
      email({ type: 'picture', picture: 'pictures/b.png', alt: '' }),
      { problem: 'no-picture', at: ['blocks', 0, 'picture'], value: 'pictures/b.png' },
    ],
  ];
  for (const [template, problem] of cases) {
    expect(await withTemplate(template)).toContainEqual({ ...problem, file });
  }

  const json = `{"format":2,"blocks":${'['.repeat(20_000)}${']'.repeat(20_000)}}`;
  expect(await problemsOf(packed({ [file]: json }))).toEqual([{ problem: 'too-deep', file }]);
});

test('a template can have every block with a picture', async () => {
  const picture = 'pictures/a.png';
  const blocks = [
    { type: 'image', picture, alt: '' },
    { type: 'gallery', perRow: 2, pictures: [{ picture, alt: 'A cup' }] },
    { type: 'cover', picture, blocks: [{ type: 'image', picture, alt: '' }] },
    // How it was before a cover had blocks.
    { type: 'cover', picture, level: 1, heading: [], text: [], button: [], link: '' },
    { type: 'video', picture, alt: 'Watch the video', link: '' },
  ];
  expect(await withTemplate(email(...blocks), { [picture]: await dot() })).toEqual([]);
  const bad = { type: 'gallery', perRow: 2, pictures: [{ picture, link: 'javascript:alert(1)' }] };
  expect(await withTemplate(email(bad), { [picture]: await dot() })).toMatchObject([
    { problem: 'bad-link', at: ['blocks', 0, 'pictures', 0, 'link'] },
  ]);
  const half = { type: 'cover', picture, blocks: [], heading: [] };
  expect(await withTemplate(email(half), { [picture]: await dot() })).toMatchObject([
    { problem: 'unknown-key', at: ['blocks', 0, 'heading'] },
  ]);
});

test('pictures in a template get their ids, wherever they are', () => {
  const picture = 'pictures/a.png';
  const ready = prepare({ blocks: [{ picture }], look: { picture } }, (path) => `id of ${path}`);
  expect(ready).toMatchObject({
    blocks: [{ picture: `id of ${picture}`, id: expect.any(String) }],
    look: { picture: `id of ${picture}` },
  });
});
