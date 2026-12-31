import { crc32, deflateSync } from 'node:zlib';

import { sql } from 'kysely';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import { networks, type Content } from './email-content.ts';
import { pictureLimits } from './picture-limits.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const path = '/auth/api/pictures';
const rights = { 'emails.view': 'all', 'emails.edit': 'all', 'emails.delete': 'all' } as const;

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

interface Picture {
  id: string;
  name: string;
  alt: string;
  type: string;
  width: number;
  height: number;
  size: number;
  path: string;
}

const file = (body: Uint8Array, name = 'Clay.jpg') => ({
  method: 'POST',
  body: body as BodyInit,
  headers: { 'Content-Type': 'image/jpeg', 'Picture-Name': encodeURIComponent(name) },
});
const remove = { method: 'DELETE' };
const put = (json: unknown) => ({ method: 'PUT', json });

async function upload(body: Uint8Array, name?: string): Promise<Picture> {
  const response = await send(path, file(body, name));
  expect(response.status).toBe(201);
  return response.json();
}

async function expectRefused(answer: Promise<Response>, status: number, code: string) {
  const response = await answer;
  expect([response.status, (await response.json()).code]).toEqual([status, code]);
}

const load = async (address: string) => {
  const response = await fetch(vocator.publicUrl + address);
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer());
};

const blank = (width = 60, height = 40, background = '#4a0d2b', channels: 3 | 4 = 3) =>
  sharp({ create: { width, height, channels, background } });

const animation = async (format: 'gif' | 'webp') => {
  const frames = await Promise.all(
    ['red', 'lime', 'blue'].map((colour) => blank(40, 20, colour).png().toBuffer()),
  );
  const joined = sharp(frames, { join: { animated: true } });
  const options = { delay: [100, 200, 300], loop: 2 };
  return (format === 'gif' ? joined.gif(options) : joined.webp(options)).toBuffer();
};

/** A PNG of only zeros, which is very small for how many pixels it has. */
function bomb(width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  // One bit for each pixel.
  header[8] = 1;
  const pixels = deflateSync(Buffer.alloc((Math.ceil(width / 8) + 1) * height));
  const start = Buffer.from('\x89PNG\r\n\x1a\n', 'latin1');
  return Buffer.concat([
    start,
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

test('every route needs its permission', async () => {
  const picture = await blank().png().toBuffer();
  const { id } = await upload(picture);
  const routes: [string, string, Parameters<Send>[1]?][] = [
    ['emails.view', path],
    ['emails.view', `${path}/${id}`],
    ['emails.view', `${path}/${id}/uses`],
    ['emails.edit', path, file(picture)],
    ['emails.edit', `${path}/${id}`, put({ name: 'X', alt: '' })],
    ['emails.delete', `${path}/${id}`, remove],
  ];
  for (const permission of [undefined, 'emails.view', 'emails.edit', 'emails.delete']) {
    const someone = await vocator.logInWithRole({
      'users.view': 'all',
      ...(permission && { [permission]: 'all' }),
    });
    for (const [needed, address, init] of routes) {
      if (needed !== permission) {
        await expectRefused(someone(address, init), 403, 'not-allowed');
      } else if (needed === 'emails.view') {
        expect((await someone(address, init)).status).toBe(200);
      }
    }
  }
  for (const [, address, init] of routes) {
    expect((await vocator.browser()(address, init)).status).toBe(401);
  }
  expect((await (await send(path)).json()).total).toBe(1);
  expect((await (await send(`${path}/${id}`)).json()).name).toBe('Clay');
});

test('upload, change and delete, with entries in the activity log', async () => {
  await db.deleteFrom('activity').execute();
  const picture = await upload(await blank().jpeg().toBuffer(), 'Écran d’été.JPEG');
  expect(picture).toMatchObject({
    name: 'Écran d’été',
    alt: '',
    type: 'jpg',
    width: 60,
    height: 40,
  });
  expect(picture.path).toBe(`/media/${picture.id}.jpg`);
  expect(picture).not.toHaveProperty('data');

  const change = put({ name: ' Studio ', alt: 'A wheel' });
  expect((await send(`${path}/${picture.id}`, change)).status).toBe(200);
  // The same again is not a change.
  expect((await send(`${path}/${picture.id}`, change)).status).toBe(200);
  expect(await (await send(`${path}/${picture.id}`)).json()).toMatchObject({
    ...{ name: 'Studio', alt: 'A wheel', path: picture.path },
  });
  await expectRefused(
    send(`${path}/${picture.id}`, put({ name: ' ', alt: '' })),
    400,
    'check-input',
  );
  expect((await send(`${path}/${picture.id}`, remove)).status).toBe(200);
  expect((await send(`${path}/${picture.id}`, remove)).status).toBe(200);
  await expectRefused(send(`${path}/${picture.id}`), 404, 'no-picture');
  await expectRefused(send(`${path}/${picture.id}`, change), 404, 'no-picture');
  expect((await fetch(vocator.publicUrl + picture.path)).status).toBe(404);

  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'userName', 'subjectName', 'details'])
    .orderBy('at')
    .orderBy('id')
    .execute();
  expect(entries.map((entry) => Object.values(entry))).toEqual([
    ['picture.added', 'Someone', 'Écran d’été', {}],
    [
      ...['picture.changed', 'Someone', 'Studio'],
      { name: ['Écran d’été', 'Studio'], alt: ['', 'A wheel'] },
    ],
    ['picture.deleted', 'Someone', 'Studio', {}],
  ]);
});

test('a name can be anything, and a strange one does not stop the upload', async () => {
  const picture = await blank().png().toBuffer();
  const names = ['a/b\0c.png', '.png', '%', 'x'.repeat(300), ''];
  const saved = [];
  for (const name of names) {
    saved.push((await upload(picture, name)).name);
  }
  expect(saved).toEqual(['a/bc', '.png', '%', 'x'.repeat(200), 'Picture']);
  const wrong = { ...file(picture), headers: { 'Content-Type': 'x/y', 'Picture-Name': '%zz' } };
  expect((await (await send(path, wrong)).json()).name).toBe('Picture');
});

test('the list has the newest first, in pages, and finds a name', async () => {
  await db.deleteFrom('pictures').execute();
  const data = await blank().png().toBuffer();
  const made = { type: 'png', width: 60, height: 40, size: data.length } as const;
  for (let index = 1; index <= 25; index++) {
    await db
      .insertInto('pictures')
      .values({ ...made, name: index === 3 ? '100%_Clay' : `Photo ${index}`, createdBy: null })
      .execute();
  }
  const list = async (query = '') => (await send(`${path}${query}`)).json();
  const names = ({ pictures }: { pictures: Picture[] }) => pictures.map(({ name }) => name);
  const first = await list();
  expect(first.total).toBe(25);
  expect(names(first)).toEqual(Array.from({ length: 20 }, (_, index) => `Photo ${25 - index}`));
  expect(names(await list('?page=2'))).toEqual([
    'Photo 5',
    'Photo 4',
    '100%_Clay',
    'Photo 2',
    'Photo 1',
  ]);
  expect(names(await list('?page=3'))).toEqual([]);
  expect(names(await list('?search=clay'))).toEqual(['100%_Clay']);
  // These mean something to PostgreSQL.
  expect(names(await list('?search=%25_'))).toEqual(['100%_Clay']);
  expect((await list('?search=%25%25')).total).toBe(0);
  await expectRefused(send(`${path}?page=0`), 400, 'check-input');
});

test('only what is really a picture gets in, whatever its name is', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script/></svg>';
  const tiff = await blank().tiff().toBuffer();
  const avif = await blank().avif().toBuffer();
  const wrong = [Buffer.from(svg), Buffer.from('<html>'), Buffer.from('%PDF-1.7'), tiff, avif];
  for (const body of [...wrong, Buffer.alloc(0), Buffer.from([0xff, 0xd8])]) {
    await expectRefused(send(path, file(body, 'photo.jpg')), 400, 'no-picture-file');
  }
  await expectRefused(send(path, { json: { a: 1 } }), 400, 'no-picture-file');
  // The start of a picture with something else behind it.
  for (const start of ['\xff\xd8\xff', '\x89PNG\r\n\x1a\n', 'GIF89a', 'RIFF\0\0\0\0WEBP']) {
    const body = Buffer.concat([Buffer.from(start, 'latin1'), Buffer.from(svg.repeat(9))]);
    await expectRefused(send(path, file(body)), 400, 'broken-picture');
  }
  // What it is counts, and not what it is called.
  const png = await upload(await blank().png().toBuffer(), 'really-a-png.jpg');
  expect(png).toMatchObject({ name: 'really-a-png', type: 'png' });
});

test('a file that was cut off is refused', async () => {
  const noise = { type: 'gaussian', mean: 128, sigma: 40 } as const;
  const photo = () => sharp({ create: { width: 300, height: 200, channels: 3, noise } } as never);
  const files = [
    await photo().jpeg().toBuffer(),
    await photo().png().toBuffer(),
    await photo().webp().toBuffer(),
    await photo().gif().toBuffer(),
    await animation('gif'),
    await animation('webp'),
  ];
  for (const whole of files) {
    expect((await send(path, file(whole))).status).toBe(201);
    for (const part of [0.99, 0.6, 0.1]) {
      const cut = whole.subarray(0, Math.floor(whole.length * part));
      await expectRefused(send(path, file(cut)), 400, 'broken-picture');
    }
  }
});

test('a small file with very many pixels is refused before it is decoded', async () => {
  const small = bomb(30_000, 30_000);
  expect(small.length).toBeLessThan(200_000);
  const before = process.memoryUsage().rss;
  const start = performance.now();
  for (let round = 0; round < 5; round++) {
    await expectRefused(send(path, file(small)), 400, 'too-many-pixels');
  }
  expect(performance.now() - start).toBeLessThan(2000);
  expect(process.memoryUsage().rss - before).toBeLessThan(100_000_000);
  // Just inside the limit it works.
  expect(await upload(bomb(10_000, 5000))).toMatchObject({ width: 1800, height: 900 });
  await expectRefused(send(path, file(bomb(10_000, 5001))), 400, 'too-many-pixels');

  // Every frame counts, so an animation cannot get around it.
  const frame = async (background: string) => blank(4200, 4200, background).png().toBuffer();
  const three = [await frame('red'), await frame('lime'), await frame('blue')];
  const gif = await sharp(three, { join: { animated: true }, limitInputPixels: false })
    .gif()
    .toBuffer();
  expect(gif.length).toBeLessThan(1_000_000);
  await expectRefused(send(path, file(gif)), 400, 'too-many-pixels');
  const dot = Buffer.from('2c00000000010001000002024401003b', 'hex').subarray(0, -1);
  const head = Buffer.from('GIF89a\x01\0\x01\0\x80\0\0\0\0\0\xff\xff\xff', 'latin1');
  const frames = (count: number) =>
    Buffer.concat([head, ...Array<Buffer>(count).fill(dot), Buffer.from(';')]);
  await expectRefused(send(path, file(frames(200_000))), 400, 'too-many-pixels');
});

test('a file over the limit is refused, also when it does not say how large it is', async () => {
  const large = Buffer.alloc(pictureLimits.bytes + 1);
  (await blank().jpeg().toBuffer()).copy(large);
  await expectRefused(send(path, file(large)), 413, 'picture-too-large');
  const body = new Blob([large]).stream();
  const unknown = { ...file(large), body, duplex: 'half' } as RequestInit;
  await expectRefused(send(path, unknown), 413, 'picture-too-large');
  // Exactly the limit is fine. What comes behind the picture does not count for it.
  expect((await send(path, file(large.subarray(0, -1)))).status).toBe(201);
});

test('where a photo was taken is gone, and it is the right way up', async () => {
  const secret = 'Damrak 1';
  const photo = await blank(60, 40)
    .withExif({
      IFD0: { Copyright: secret, Make: secret },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '52/1 22/1 30/1', GPSLongitudeRef: 'E' },
    })
    .withXmp(`<x:xmpmeta xmlns:x="adobe:ns:meta/"><a>${secret}</a></x:xmpmeta>`)
    .withIccProfile('p3')
    .jpeg()
    .toBuffer();
  const turned = await sharp(photo).keepMetadata().withMetadata({ orientation: 6 }).toBuffer();
  const before = await sharp(turned).metadata();
  expect(before).toMatchObject({ orientation: 6, width: 60, height: 40 });
  // The mark of a list with a place in it.
  const place = [Buffer.from([0x25, 0x88]), Buffer.from([0x88, 0x25])];
  expect(place.some((mark) => sure(before.exif).includes(mark))).toBe(true);
  expect(turned.includes(secret)).toBe(true);

  // Something hidden behind the picture goes too.
  const uploaded = await upload(Buffer.concat([turned, Buffer.from(secret)]));
  expect(uploaded).toMatchObject({ width: 40, height: 60 });
  const after = await load(uploaded.path);
  const { exif, xmp, icc, iptc, orientation, width, height } = await sharp(after).metadata();
  expect({ exif, xmp, icc, iptc, orientation }).toEqual({});
  expect([width, height]).toEqual([40, 60]);
  expect(after.includes(secret)).toBe(false);
  expect(after.includes('Exif')).toBe(false);

  const png = await blank()
    .withExif({ IFD0: { Copyright: secret } })
    .png()
    .toBuffer();
  expect(png.includes(secret)).toBe(true);
  expect((await load((await upload(png)).path)).includes(secret)).toBe(false);
});

test('a wide picture gets smaller, a small one stays, and WebP becomes something else', async () => {
  const wide = await upload(await blank(3600, 1000).jpeg().toBuffer());
  expect(wide).toMatchObject({ type: 'jpg', width: 1800, height: 500 });
  const loaded = await load(wide.path);
  expect(loaded.length).toBe(wide.size);
  expect(await sharp(loaded).metadata()).toMatchObject({ format: 'jpeg', width: 1800 });
  expect(await upload(await blank(1800, 9).png().toBuffer())).toMatchObject({ width: 1800 });

  expect(await upload(await blank().webp().toBuffer())).toMatchObject({ type: 'jpg', width: 60 });
  const clear = await upload(await blank(60, 40, '#0000', 4).webp().toBuffer());
  expect(clear.type).toBe('png');
  expect((await sharp(await load(clear.path)).stats()).isOpaque).toBe(false);
});

test('an animation keeps moving, also one that was WebP', async () => {
  for (const format of ['gif', 'webp'] as const) {
    const moving = await upload(await animation(format));
    expect(moving).toMatchObject({ type: 'gif', width: 40, height: 20 });
    const after = await sharp(await load(moving.path), { animated: true }).metadata();
    expect(after).toMatchObject({ pages: 3, delay: [100, 200, 300], loop: 2 });
  }
});

test('everyone can load a picture, with fixed headers and without cookies', async () => {
  const picture = await upload(await blank().png().toBuffer());
  const response = await fetch(vocator.publicUrl + picture.path);
  expect(response.status).toBe(200);
  expect(Object.fromEntries(response.headers)).toMatchObject({
    'content-type': 'image/png',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; frame-ancestors 'none'; sandbox",
    'cache-control': 'public, max-age=31536000, immutable',
    'cross-origin-resource-policy': 'cross-origin',
  });
  expect((await send(picture.path)).headers.getSetCookie()).toEqual([]);
  // Without the second one, fetch asks for a new copy.
  const again = {
    headers: { 'If-None-Match': sure(response.headers.get('etag')), 'Cache-Control': 'max-age=0' },
  };
  expect((await fetch(vocator.publicUrl + picture.path, again)).status).toBe(304);
  const head = await fetch(vocator.publicUrl + picture.path, { method: 'HEAD' });
  expect([head.status, head.headers.get('content-length')]).toEqual([200, `${picture.size}`]);
});

test('a wrong address says the same as a picture that does not exist', async () => {
  const { id } = await upload(await blank().png().toBuffer());
  const ask = async (address: string, init?: RequestInit) => {
    const response = await fetch(vocator.publicUrl + address, init);
    const headers = Object.fromEntries(response.headers);
    delete headers.date;
    return { status: response.status, headers, body: await response.text() };
  };
  const missing = await ask(`/media/${crypto.randomUUID()}.png`);
  expect(missing).toMatchObject({ status: 404, headers: { 'cache-control': 'no-store' } });
  const page = { headers: { Accept: 'text/html' } };
  for (const [address, init] of [
    ['/media'],
    ['/media/'],
    ['/media/', page],
    [`/media/${id}`],
    [`/media/${id}.jpg`],
    [`/media/${id}.PNG`],
    [`/media/${id.toUpperCase()}.png`],
    [`/media/${id}.png/x`],
    ['/media/1.png'],
    ['/media/%27.png'],
    ['/media/..%2f..%2fpackage.json'],
    [`/media/${id}.png`, { method: 'POST' }],
    [`/media/${id}.png`, { method: 'DELETE' }],
    [`/media/${crypto.randomUUID()}.png`, page],
  ] as [string, RequestInit?][]) {
    expect(await ask(address, init), address).toEqual(missing);
  }
});

test('pictures load from an address that is not on the IP list', async () => {
  const picture = await upload(await blank().png().toBuffer());
  const settings = () => db.updateTable('settings').where('name', '=', 'addresses');
  const { value } = await db
    .selectFrom('settings')
    .select('value')
    .where('name', '=', 'addresses')
    .executeTakeFirstOrThrow();
  const allowed = [{ address: '192.0.2.1', name: '' }];
  await settings()
    .set({ value: { ...value, on: true, allowed } })
    .execute();
  try {
    // Vocator remembers the list for two seconds.
    await vi.waitFor(async () => expect((await send(path)).status).toBe(403), 10_000);
    await expectRefused(send(path), 403, 'address-refused');
    expect((await send(picture.path)).status).toBe(200);
    expect((await fetch(vocator.publicUrl + picture.path)).status).toBe(200);
  } finally {
    await settings().set({ value }).execute();
    await vi.waitFor(async () => expect((await send(path)).status).toBe(200), 10_000);
  }
});

/** An email whose code has these pictures. */
const content = (...pictures: string[]): Content => ({
  format: 3,
  subject: [{ type: 'text', text: 'Clay' }],
  preview: [],
  blocks: [],
  mjml: `<mjml><mj-body><mj-section><mj-column>${pictures
    .map((address) => `<mj-image src="${address}" alt="" />`)
    .join('')}</mj-column></mj-section></mj-body></mjml>`,
});

async function email(name: string, draft: Content) {
  const { id } = await (await send('/auth/api/emails', { json: { name } })).json();
  return { id, revision: await save(id, name, draft) };
}

async function save(id: string, name: string, draft: Content) {
  const { revision } = await (await send(`/auth/api/emails/${id}`)).json();
  const to = crypto.randomUUID().replaceAll('-', '');
  const json = { name, content: draft, from: [revision], to };
  expect((await send(`/auth/api/emails/${id}`, put(json))).status).toBe(200);
  return to;
}

const publish = (id: string, revision: string) =>
  send(`/auth/api/emails/${id}/publish`, { json: { revision } });

test('a picture in a published version stays, and one in a draft can go', async () => {
  const data = await blank().png().toBuffer();
  const [kept, drafted] = [await upload(data), await upload(data)];
  const elsewhere = `https://example.com/media/${crypto.randomUUID()}.png`;
  const { id, revision } = await email('Spring', content(kept.path, kept.path, elsewhere));
  const uses = async (picture: Picture) => (await send(`${path}/${picture.id}/uses`)).json();
  expect(await uses(kept)).toEqual({
    ...{ versions: [], templates: [], patterns: [], forms: [], pages: [] },
    drafts: [{ id, name: 'Spring' }],
  });
  expect((await publish(id, revision)).status).toBe(201);

  await publish(id, await save(id, 'Spring', content(kept.path, drafted.path, '/x')));
  await save(id, 'Spring', content(drafted.path));
  await email('Summer', content(drafted.path));
  expect(await uses(kept)).toEqual({
    versions: [{ id, name: 'Spring', numbers: [1, 2], inBin: false }],
    ...{ drafts: [], templates: [], patterns: [], forms: [], pages: [] },
  });
  await expectRefused(send(`${path}/${kept.id}`, remove), 409, 'picture-in-version');
  expect((await fetch(vocator.publicUrl + kept.path)).status).toBe(200);
  await expect(sql`delete from pictures where id = ${kept.id}`.execute(db)).rejects.toThrow();

  const other = await upload(data);
  const summer = await email('Autumn', content(other.path));
  expect((await send(`${path}/${other.id}`, remove)).status).toBe(200);
  // Code can have an address of any website, so Vocator does not judge that.
  expect((await publish(summer.id, summer.revision)).status).toBe(201);

  // The email can still come back from the bin.
  expect((await send(`/auth/api/emails/${id}`, remove)).status).toBe(200);
  expect(await uses(kept)).toMatchObject({ versions: [{ id, inBin: true }], drafts: [] });
  await expectRefused(send(`${path}/${kept.id}`, remove), 409, 'picture-in-version');
  // Without it, nothing needs the picture any more.
  expect((await send(`/auth/api/bin/email/${id}`, remove)).status).toBe(200);
  expect(await uses(kept)).toEqual({
    ...{ versions: [], drafts: [] },
    ...{ templates: [], patterns: [], forms: [], pages: [] },
  });
  expect((await send(`${path}/${kept.id}`, remove)).status).toBe(200);
});

/** An email with every block that has a picture. */
const withBlocks = (...[image, gallery, cover, video]: Picture[]): Content => {
  const link = 'https://example.com/';
  const words = [{ type: 'text' as const, text: 'Clay' }];
  return {
    ...{ format: 3, subject: words, preview: [] },
    blocks: [
      { id: 'i', type: 'image', picture: sure(image).id, alt: '' },
      {
        id: 'g',
        type: 'gallery',
        perRow: 2,
        pictures: [{ picture: sure(gallery).id, alt: 'A cup' }],
      },
      {
        ...{ id: 'c', type: 'cover', picture: sure(cover).id },
        blocks: [{ id: 'h', type: 'heading', text: words }],
      },
      { id: 'v', type: 'video', picture: sure(video).id, alt: 'Watch the video', link },
    ],
  };
};

test('every block with a picture counts as a use, in drafts, versions and templates', async () => {
  const data = await blank().png().toBuffer();
  const pictures = [await upload(data), await upload(data), await upload(data), await upload(data)];
  const { id, revision } = await email('Blocks', withBlocks(...pictures));
  const template = await send('/auth/api/templates', { json: { email: id, name: 'Start' } });
  const templates = [{ id: (await template.json()).id, name: 'Start' }];
  const uses = async ({ id }: Picture) => (await send(`${path}/${id}/uses`)).json();
  for (const picture of pictures) {
    expect(await uses(picture)).toEqual({
      ...{ versions: [], templates, patterns: [], forms: [], pages: [] },
      drafts: [{ id, name: 'Blocks' }],
    });
  }

  expect((await publish(id, revision)).status).toBe(201);
  const { html } = await (await send(`/auth/api/emails/${id}/html`)).json();
  for (const [index, { id }] of pictures.entries()) {
    expect(html).toContain(`${vocator.publicUrl}/media/${id}${index === 3 ? '-play.jpg' : '.png'}`);
    await expectRefused(send(`${path}/${id}`, remove), 409, 'picture-in-version');
  }
  expect((await send(`/auth/api/emails/${id}`, remove)).status).toBe(200);
  expect((await send(`/auth/api/bin/email/${id}`, remove)).status).toBe(200);

  // Only the template has them now, and that does not keep them.
  expect(await uses(sure(pictures[0]))).toEqual({
    ...{ versions: [], drafts: [] },
    ...{ templates, patterns: [], forms: [], pages: [] },
  });
  expect((await send(`${path}/${sure(pictures[1]).id}`, remove)).status).toBe(200);
  const json = { name: 'From the template', template: sure(templates[0]).id };
  const made = await (await send('/auth/api/emails', { json })).json();
  const { problems } = await (await send(`/auth/api/emails/${made.id}`)).json();
  expect(problems).toEqual([{ at: expect.not.stringMatching(/^g$/), problem: 'gone', place: 1 }]);
});

test('a draft says right away which block lost its picture', async () => {
  const data = await blank().png().toBuffer();
  const pictures = [await upload(data), await upload(data), await upload(data), await upload(data)];
  const content = withBlocks(...pictures);
  const { id, revision } = await email('Gone', content);
  const problems = async () => (await (await send(`/auth/api/emails/${id}`)).json()).problems;
  expect(await problems()).toEqual([]);
  for (const { id } of pictures) {
    await send(`${path}/${id}`, remove);
  }
  const gone = [
    { at: 'i', problem: 'gone' },
    { at: 'g', problem: 'gone', place: 1 },
    { at: 'c', problem: 'gone' },
    { at: 'v', problem: 'gone' },
  ];
  expect(await problems()).toEqual(gone);
  await expectRefused(publish(id, revision), 409, 'picture-gone');
  // Saving says it too, and the preview still works.
  const json = { name: 'Gone', content, from: [revision], to: 'a'.repeat(32) };
  expect(await (await send(`/auth/api/emails/${id}`, put(json))).json()).toEqual({
    problems: gone,
  });
  expect((await send(`/auth/api/emails/${id}/preview`)).status).toBe(200);
  // In the order of the email, whatever is wrong.
  const blocks = content.blocks.map((block) =>
    block.type === 'gallery' || block.type === 'video' ? { ...block, link: 'x' } : block,
  );
  await save(id, 'Gone', { ...content, subject: [], blocks } as Content);
  expect((await problems()).map(({ at }: { at: string }) => at)).toEqual([
    ...['subject', 'i', 'g', 'c', 'v-link', 'v'],
  ]);
  // The blocks behind code are not in the email.
  await save(id, 'Gone', { ...content, mjml: '<mjml><mj-body></mj-body></mjml>' });
  expect(await problems()).toEqual([]);
});

test('a picture with a play button, as long as the picture is there', async () => {
  const wide = await upload(await blank(1800, 900, '#808080').jpeg().toBuffer());
  const play = `/media/${wide.id}-play.jpg`;
  const [one, other] = await Promise.all([load(play), load(play)]);
  expect(one.equals(other)).toBe(true);
  const { data, info } = await sharp(one).raw().toBuffer({ resolveWithObject: true });
  expect(info).toMatchObject({ width: 1200, height: 600 });
  const at = (x: number, y: number) => sure(data[(y * info.width + x) * info.channels]);
  // White in the triangle, dark next to it, and the picture itself further away.
  expect(at(600, 300)).toBeGreaterThan(240);
  expect(at(600 - 70, 300)).toBeLessThan(80);
  expect(Math.abs(at(200, 300) - 128)).toBeLessThan(4);

  const answer = await fetch(vocator.publicUrl + play);
  expect(answer.headers.get('content-type')).toBe('image/jpeg');
  expect(answer.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  for (const made of [
    await upload(await animation('gif')),
    await upload(await blank(60, 40, '#0000', 4).png().toBuffer()),
    await upload(await blank(1, 1).png().toBuffer()),
  ]) {
    const { format } = await sharp(await load(`/media/${made.id}-play.jpg`)).metadata();
    expect(format).toBe('jpeg');
  }

  // The kept copy goes away with the picture.
  expect((await send(`${path}/${wide.id}`, remove)).status).toBe(200);
  for (const address of [
    play,
    `/media/${wide.id}-play.png`,
    `/media/${crypto.randomUUID()}-play.jpg`,
  ]) {
    expect((await fetch(vocator.publicUrl + address)).status).toBe(404);
  }
});

test('code with the address of a play button keeps the picture too', async () => {
  const picture = await upload(await blank().png().toBuffer());
  const { id, revision } = await email('Play', content(`/media/${picture.id}-play.jpg`));
  expect((await publish(id, revision)).status).toBe(201);
  await expectRefused(send(`${path}/${picture.id}`, remove), 409, 'picture-in-version');
});

test('publishing and deleting at the same moment never leaves a version without its picture', async () => {
  const data = await blank().png().toBuffer();
  for (let round = 0; round < 10; round++) {
    const picture = await upload(data);
    const { id, revision } = await email('Race', content(picture.path));
    await Promise.all([publish(id, revision), send(`${path}/${picture.id}`, remove)]);
    const { versions } = await (await send(`${path}/${picture.id}/uses`)).json();
    const { status } = await fetch(vocator.publicUrl + picture.path);
    expect(status).toBe(versions.length ? 200 : 404);
  }
});

test('a picture never changes, also not in the database', async () => {
  const { id } = await upload(await blank().png().toBuffer());
  for (const change of [sql`type = 'gif'`, sql`id = gen_random_uuid()`]) {
    const statement = sql`update pictures set ${change} where id = ${id}`;
    await expect(statement.execute(db)).rejects.toThrow('never changes');
  }
});

test('one person uploads three pictures at a time, and others can go on', async () => {
  const other = await vocator.logInWithRole(rights);
  const picture = await blank(3000, 3000).jpeg().toBuffer();
  // Each of these waits for the rest of its file.
  const ends: (() => void)[] = [];
  const slow = () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(picture.subarray(0, 500));
        ends.push(() => {
          controller.enqueue(picture.subarray(500));
          controller.close();
        });
      },
    });
    return send(path, { ...file(picture), body, duplex: 'half' } as RequestInit);
  };
  const four = [slow(), slow(), slow(), slow()];
  // The first answer is the one that did not wait for the file.
  await expectRefused(Promise.race(four), 429, 'too-many-pictures');
  expect((await other(path, file(picture))).status).toBe(201);
  ends.forEach((end) => end());
  const statuses = (await Promise.all(four)).map(({ status }) => status);
  expect(statuses.sort()).toEqual([201, 201, 201, 429]);
  expect((await send(path, file(picture))).status).toBe(201);
});

test('everyone can load the icon of a network, in any colour', async () => {
  const pixel = async (colour: string, x: number, y: number) => {
    const icon = sharp(await load(`/media/icons/linkedin-${colour}.png`));
    const { width, height } = await icon.metadata();
    expect([width, height]).toEqual([128, 128]);
    const area = { left: x, top: y, width: 1, height: 1 };
    return [...(await icon.extract(area).raw().toBuffer())];
  };
  // The circle, a part of the icon, and outside the circle.
  expect(await pixel('7a1f45', 64, 8)).toEqual([0x7a, 0x1f, 0x45, 255]);
  expect(await pixel('7a1f45', 64, 34)).toEqual([255, 255, 255, 255]);
  expect(await pixel('ffcc00', 64, 34)).toEqual([0x1f, 0x1f, 0x1f, 255]);
  expect((await pixel('7a1f45', 0, 0))[3]).toBe(0);

  for (const network of networks) {
    await load(`/media/icons/${network}-1f1f1f.png`);
  }
  const response = await fetch(`${vocator.publicUrl}/media/icons/x-1f1f1f.png`);
  expect(response.headers.get('content-type')).toBe('image/png');
  expect(response.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
  for (const name of [
    'x.png',
    'x-1F1F1F.png',
    'x-fff.png',
    'nothing-1f1f1f.png',
    '..%2fx-1f1f1f.png',
  ]) {
    expect((await fetch(`${vocator.publicUrl}/media/icons/${name}`)).status).toBe(404);
  }
});
