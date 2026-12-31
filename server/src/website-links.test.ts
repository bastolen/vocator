import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { ClickedEmail } from '@vocator/plugin-kit/server';

import { createEmailClicks } from './email-clicks.ts';
import type { Block, Content } from './email-content.ts';
import type { EmailResults } from './email-results.ts';
import type { PublishWarning } from './email-warnings.ts';
import { formAfter, formTexts, type FormBlock } from './form-content.ts';
import type { SendMail } from './mail.ts';
import { createScoreRules } from './point-rules.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

/** Links that start with a merge tag, from the email to the click. */

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
const patience = 150;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({
    ...{ db, clickPatience: patience },
    sendMail: async (mail) => void mails.push(mail),
  });
  admin = await vocator.logInAsAdmin();
  for (const [name, sensitive] of [
    ['site', false],
    ['secret_site', true],
  ]) {
    const json = { ...{ type: 'text', name, title: name, sensitive } };
    await answer(admin('/auth/api/contact-fields', { json }), 201);
  }
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(() => {
  mails.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const newRevision = () => crypto.randomUUID().replaceAll('-', '');
async function answer(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}

const button = (link: string, id = 'button'): Block => ({
  ...{ id, type: 'button', link, text: [{ type: 'text', text: 'Go' }] },
});

async function save(kind: 'emails' | 'pages', id: string, content: object) {
  const path = `/auth/api/${kind}/${id}`;
  const { revision } = await answer(admin(path));
  const to = newRevision();
  const json = { name: 'News', content, from: [revision], to };
  const { problems } = await answer(admin(path, { method: 'PUT', json }));
  expect(problems).toEqual([]);
  return { path, revision: to };
}

async function makeEmail(links: string[], more: Partial<Content> = {}) {
  const json = { name: 'News', kind: 'service' };
  const { id } = await answer(admin('/auth/api/emails', { json }), 201);
  const { path, revision } = await save('emails', id, {
    ...{ format: 3, subject: [{ type: 'text', text: 'Hello' }], preview: [] },
    ...{ blocks: links.map((link, index) => button(link, `b${index}`)), ...more },
  });
  return { id: id as string, path, revision };
}

async function publish({ id, path, revision }: Awaited<ReturnType<typeof makeEmail>>) {
  const warnings: PublishWarning[] = await answer(admin(`${path}/warnings`));
  const seen = warnings.flatMap(({ keys }) => keys);
  await answer(admin(`${path}/publish`, { json: { revision, seen } }), 201);
  return id;
}

let people = 0;
async function sendTo(email: string, fields: Record<string, string>) {
  const { id: contact } = await db
    .insertInto('contacts')
    .values({
      ...{ firstName: 'Noor', email: `person${++people}@example.com`, activeAt: null },
      fields: JSON.stringify(fields) as never,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const json = { email, once: newRevision() };
  const { id, status } = await answer(admin(`/auth/api/contacts/${contact}/emails`, { json }), 201);
  expect(status).toBe('sent');
  const past = sql<Date>`now() - interval '1 hour'`;
  await db.updateTable('sentEmails').set({ startedAt: past }).execute();
  const links = [...sure(mails.at(-1)).html.matchAll(/href="([^"]+)"/g)].map(([, link]) =>
    sure(link).replaceAll('&#61;', '=').replaceAll('&#38;', '&'),
  );
  return { id: id as string, contact, links };
}

async function goTo(link: string | undefined) {
  const { headers } = await fetch(sure(link), {
    redirect: 'manual',
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) Safari/605' },
  });
  return headers.get('Location');
}
const settled = () => new Promise((resolve) => setTimeout(resolve, patience + 150));

async function clicksOf(contact: string, as = admin) {
  const { events } = await answer(as(`/auth/api/contacts/${contact}/events?only=emails`));
  return (events as { kind: string; details: { click: { link: string } }; opened?: string }[])
    .filter(({ kind }) => kind === 'email.clicked')
    .map(({ details, opened }) => [details.click.link, opened]);
}

const site = '{{contact:site|https://example.com/all}}';

test('everyone goes to their own website, or to the default one', async () => {
  const link = `${site}/offer?fn={{contact:first_name|there}}`;
  const email = await publish(await makeEmail([link], { utm: { source: 'news' } }));
  const one = await sendTo(email, { site: 'shop.example/nl' });
  const two = await sendTo(email, { site: 'none' });
  // Nothing about this person is in the address itself.
  expect(one.links[0]).toMatch(/\/r\/[\w-]{32}\/1(\?o=[\w-]+)?$/);

  // What someone fills in later changes nothing.
  await db
    .updateTable('contacts')
    .set({ fields: JSON.stringify({ site: 'https://later.example' }) as never })
    .where('id', '=', one.contact)
    .execute();
  expect(await goTo(one.links[0])).toBe('https://shop.example/nl/offer?fn=Noor&utm_source=news');
  expect(await goTo(two.links[0])).toBe('https://example.com/all/offer?fn=Noor&utm_source=news');
  await settled();

  const { links }: EmailResults = await answer(admin(`/auth/api/emails/${email}/results`));
  expect(links).toMatchObject([{ now: link, people: 2, clicks: 2 }]);
  expect(await answer(admin(`/auth/api/emails/links?emails=${email}`))).toEqual([link]);
  expect(await clicksOf(one.contact)).toEqual([[link, 'https://shop.example/nl/offer?fn=Noor']]);
  expect(await clicksOf(two.contact)).toEqual([[link, 'https://example.com/all/offer?fn=Noor']]);
});

test('without following clicks, the link goes straight there with the same check', async () => {
  const email = await publish(await makeEmail([site], { clicks: false }));
  expect((await sendTo(email, { site: 'shop.example' })).links).toEqual(['https://shop.example/']);
  for (const bad of ['javascript:alert(1)', 'https://ada:secret@shop.example']) {
    expect((await sendTo(email, { site: bad })).links).toEqual(['https://example.com/all']);
  }
});

test('only who may see a sensitive field sees the address that opened', async () => {
  const link = '{{contact:secret_site|https://example.com}}';
  const email = await publish(await makeEmail([link]));
  const { contact, links, id } = await sendTo(email, { secret_site: 'shop.example' });
  expect(await goTo(links[0])).toBe('https://shop.example/');
  await settled();
  expect(await clicksOf(contact)).toEqual([[link, 'https://shop.example/']]);
  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all', 'emails.view': 'all' });
  expect(await clicksOf(contact, viewer)).toEqual([[link, undefined]]);
  const html = await (await viewer(`/auth/api/contacts/${contact}/emails/${id}/html`)).text();
  expect(html).not.toContain('shop.example');
});

test('a plugin hears which address opened, but not from a sensitive field', async () => {
  const secret = '{{contact:secret_site|https://example.com}}';
  const email = await publish(await makeEmail([site, secret]));
  const fields = { site: 'shop.example', secret_site: 'secret.example' };
  const told: ClickedEmail[] = [];
  const { router, whenClicked } = createEmailClicks({
    ...{ db, patience: 1, isColleague: async () => false },
    devices: { save: async () => undefined } as never,
    pageSite: { isOwn: async () => false } as never,
    forLink: async (address) => address,
    scores: createScoreRules({
      timeZone: async () => 'UTC',
      following: async () => ({ clicks: true, opens: 'person' }),
    }),
  });
  whenClicked(async (click) => void told.push(click));
  const { default: express } = await import('express');
  const server = express().use('/r', router).listen(0, '127.0.0.1');
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address() as { port: number };
    for (const number of [0, 1]) {
      const { links } = await sendTo(email, fields);
      const { pathname } = new URL(sure(links[number]));
      expect(await goTo(`http://127.0.0.1:${port}${pathname}`)).toBeTruthy();
    }
    await expect.poll(() => told.length).toBe(2);
  } finally {
    server.close();
  }
  const heard = told.toSorted((one, other) =>
    one.link === site ? -1 : other.link === site ? 1 : 0,
  );
  expect(heard.map(({ link, opened }) => [link, opened])).toEqual([
    [site, 'https://shop.example/'],
    [secret, undefined],
  ]);
});

test('such a link can get another default or another address', async () => {
  const email = await publish(await makeEmail([site]));
  const own = await sendTo(email, { site: 'shop.example' });
  const none = await sendTo(email, {});
  const fix = async (now: string, address: string) => {
    const path = `/auth/api/emails/${email}/links/fix`;
    const { places } = await answer(admin(`${path}?${new URLSearchParams({ now })}`));
    const keys = places.map(({ key }: { key: string }) => key);
    const response = await admin(path, { json: { now, address, places: keys } });
    return response.ok ? 'fixed' : (await response.json()).code;
  };
  expect(await fix(site, '{{contact:site}}')).toBe('link-default');
  expect(await fix(site, '{{contact:secret_site|https://example.com}}')).toBe('link-tag');
  const other = '{{contact:site|https://example.com/new}}';
  expect(await fix(site, other)).toBe('fixed');
  expect(await goTo(own.links[0])).toBe('https://shop.example/');
  expect(await goTo(none.links[0])).toBe('https://example.com/new');
  // New emails have it too.
  expect(await goTo((await sendTo(email, {})).links[0])).toBe('https://example.com/new');
  await settled();
  expect(await clicksOf(none.contact)).toEqual([[other, 'https://example.com/new']]);
  expect(await fix(other, 'https://example.com/same')).toBe('fixed');
  expect(await goTo(own.links[0])).toBe('https://example.com/same');
});

test('publishing warns when anyone can fill in the website with a form', async () => {
  const email = await makeEmail([`${site}/offer`, 'https://example.com/?a={{contact:site|x}}']);
  const warnings = (): Promise<PublishWarning[]> => answer(admin(`${email.path}/warnings`));
  const { id: form } = await answer(admin('/auth/api/forms', { json: { name: 'Shops' } }), 201);
  const path = `/auth/api/forms/${form}`;
  const { revision } = await answer(admin(path));
  const to = newRevision();
  const question = {
    ...{ id: 'q', type: 'text', title: 'Your website', name: 'website', field: 'site' },
  } as FormBlock;
  const content = {
    ...{ format: 1, blocks: [question], texts: formTexts.en, after: formAfter.en },
  };
  await answer(admin(path, { method: 'PUT', json: { content, from: [revision], to } }));
  // Nobody can send a draft.
  expect(await warnings()).toEqual([]);
  await answer(admin(`${path}/publish`, { json: { revision: to } }));
  expect(await warnings()).toEqual([
    {
      ...{ kind: 'open-link', field: 'contact:site', forms: ['Shops'], at: 'b0' },
      keys: [`open-link:contact:site:${form}`],
    },
  ]);
  const refused = await admin(`${email.path}/publish`, { json: { revision: email.revision } });
  expect((await refused.json()).code).toBe('new-warnings');
  await publish(email);
});

test('a preview shows the example of the field, and a page has the default for visitors', async () => {
  const json = { type: 'url', name: 'website', title: 'Website' };
  await answer(admin('/auth/api/contact-fields', { json }), 201);
  const link = '{{contact:website|https://example.org}}/a';
  const { path } = await makeEmail([link]);
  const preview = async (query: string) => (await admin(`${path}/preview?${query}`)).text();
  expect(await preview('person=sample')).toContain('href="https://example.com/a"');
  expect(await preview('person=tags')).toContain('href="https://example.org/a"');

  const made = await answer(
    admin('/auth/api/pages', { json: { name: 'Shops', address: 'shops' } }),
    201,
  );
  const page = await save('pages', made.id, {
    ...{ format: 1, title: 'Shops', description: '', language: 'en', blocks: [button(link)] },
  });
  await answer(admin(`${page.path}/publish`, { json: { revision: page.revision } }));
  const { publicUrl } = await answer(admin(page.path));
  const pageLink = `${publicUrl}/shops`;
  expect(await (await fetch(pageLink)).text()).toContain('href="https://example.org/a"');

  const email = await publish(await makeEmail([pageLink]));
  const { links } = await sendTo(email, { website: 'https://shop.example' });
  const personal = await (await fetch(sure(await goTo(links[0])))).text();
  expect(personal).toContain('href="https://shop.example/a"');
});
