import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { ownLook } from './email-style.ts';
import { formAfter, formTexts } from './form-content.ts';
import { createVisits } from './form-visits.ts';
import type { Rule } from './rules.ts';
import { updateAll } from './segment-updates.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  testSecret,
  type Send,
  type TestApp,
} from './testing.ts';
import { writeZip } from './zip.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let app: TestApp;

beforeAll(async () => {
  vocator = await startVocator({ db, sendMail: async () => undefined });
  admin = await vocator.logInAsAdmin();
  app = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Shop', [
    ...['forms.view', 'entries.view', 'entries.send', 'pages.view', 'campaigns.view'],
    ...['segments.view', 'segments.delete', 'patterns.view', 'emails.view', 'contacts.view'],
  ]);
});
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await sql`
    truncate emails, email_templates, themes, patterns, bin_items, contacts, contact_fields, forms,
      pages, broadcasts, campaigns, segments, categories, activity cascade`.execute(db);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

async function read(path: string, init?: Parameters<Send>[1], send = admin): Promise<Json> {
  const response = await send(`/auth/api${path}`, init);
  const text = await response.text();
  expect([path, response.status, response.ok ? '' : text]).toEqual([path, response.status, '']);
  return text ? JSON.parse(text) : undefined;
}
const post = (path: string, json: unknown = {}) => read(path, { json });
const put = (path: string, json: unknown) => read(path, { method: 'PUT', json });
const remove = (path: string) => read(path, { method: 'DELETE' });
const restore = (kind: string, id: string, json = {}) => post(`/bin/${kind}/${id}/restore`, json);
const refusal = async (path: string, init?: Parameters<Send>[1], send = admin) => {
  const response = await send(`/auth/api${path}`, init);
  return [response.status, ((await response.json()) as Json).code];
};
const newRevision = () => crypto.randomUUID().replaceAll('-', '');
const visit = async (address: string) =>
  fetch(vocator.publicUrl + address, { redirect: 'manual', headers: { Accept: 'text/html' } });

const line = (text: string): Json => [{ type: 'text', text }];
const button: Json = {
  ...{ id: 'order', type: 'button', link: 'https://example.com/order' },
  text: line('Order'),
};

/** Saves the draft and publishes it. */
async function publish(path: string, content: Json) {
  const { name, revision: from } = await read(path);
  const revision = newRevision();
  // Only an email saves its name with the draft.
  const named = path.startsWith('/emails') && { name };
  const saved = await put(path, { ...named, content, from: [from], to: revision });
  expect(saved).toMatchObject({ problems: [] });
  await post(`${path}/publish`, { revision, note: '' });
}
async function makeForm(name = 'Contact'): Promise<string> {
  const { id } = await post('/forms', { name });
  const field = { id: 'email', type: 'email', title: 'Email', name: 'email', field: 'email' };
  const { draft } = await read(`/forms/${id}`);
  const texts = { blocks: [field], texts: formTexts.en, after: formAfter.en };
  await publish(`/forms/${id}`, { ...draft, ...texts });
  return id;
}
async function makePage(name = 'Course', blocks: Json[] = [button]): Promise<string> {
  const { id } = await post('/pages', { name });
  await publish(`/pages/${id}`, {
    format: 1,
    title: name,
    description: '',
    language: 'en',
    blocks,
  });
  return id;
}
async function makeEmail(name: string, blocks: Json[] = [button], more = {}): Promise<string> {
  const { id } = await post('/emails', { name, ...more });
  const { draft } = await read(`/emails/${id}`);
  await publish(`/emails/${id}`, { ...draft, subject: line(name), blocks });
  return id;
}
const makePattern = async (name = 'Footer'): Promise<string> => {
  const { id } = await post('/patterns', {
    ...{ name, synced: true, content: { format: 3, blocks: [button] } },
  });
  const { publishedRevision, revision } = await read(`/patterns/${id}`);
  if (publishedRevision !== revision) {
    await post(`/patterns/${id}/publish`, { revision });
  }
  return id;
};
async function makeTheme(name = 'Autumn'): Promise<string> {
  const content = { format: 3, subject: [], preview: [], blocks: [button] };
  const body = writeZip({
    'theme.json': JSON.stringify({ ...ownLook, name }),
    'templates/start.json': JSON.stringify(content),
  });
  const headers = { 'Content-Type': 'application/zip' };
  return (await read('/themes', { method: 'POST', body: body as BodyInit, headers })).id;
}
const makeSegment = async (name: string, ...rules: Rule[]): Promise<string> =>
  (await post('/segments', { name, ...(rules.length && { rules: { match: 'all', rules } }) })).id;
const hour = { for: 'period', amount: 1, unit: 'hours' };
const wait: Json = { id: 'wait', type: 'wait', settings: hour };
async function makeCampaign(start: Json, steps: Json[] = [wait]) {
  const { id } = await post('/campaigns', { name: 'Welcome', start: { type: start.type } });
  const { revision: from } = await read(`/campaigns/${id}`);
  const revision = newRevision();
  const content = { format: 1, start, steps };
  const { problems } = await put(`/campaigns/${id}`, { content, from: [from], to: revision });
  return { id: id as string, revision, problems };
}
async function goLive(start: Json, steps?: Json[]) {
  const { id, revision } = await makeCampaign(start, steps);
  await post(`/campaigns/${id}/live`, { revision });
  return id;
}
const makeContact = async (email: string): Promise<string> =>
  (await post('/contacts', { email })).id;
const byHand = (segment: string, contactId: string, choice = 'in') =>
  post(`/segments/${segment}/by-hand`, { contactId, choice });
const update = () => Array.fromAsync(updateAll(db, new Map(), 'UTC'));

/** Sends the form as a visitor, a minute after it opened. */
async function send(form: string, email: string) {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() - 60_000);
  const { token } = createVisits(testSecret).open(form);
  clock.mockRestore();
  const body = new URLSearchParams({ _token: token, email });
  return (await fetch(`${vocator.publicUrl}/e/forms/${form}`, { method: 'POST', body })).status;
}

/** Every list and choice of Vocator and of the API. */
const lists = [
  ...['/forms', '/forms/action-choices', '/pages', '/campaigns', '/campaigns/choices'],
  ...['/campaigns/about', '/segments', '/segments/about', '/patterns', '/themes', '/categories'],
  ...['/categories/kinds/forms', '/categories/kinds/pages', '/categories/kinds/campaigns'],
  ...['/categories/kinds/segments', '/dashboard/parts/attention/count'],
];
const apiLists = ['/forms', '/pages', '/campaigns', '/segments', '/patterns', '/themes'];
async function whereIs(id: string) {
  const found: string[] = [];
  for (const path of lists) {
    const init = path.startsWith('/dashboard') ? { json: { force: true } } : {};
    if (JSON.stringify(await read(path, init)).includes(id)) {
      found.push(path);
    }
  }
  for (const path of apiLists) {
    if (JSON.stringify((await app('GET', path)).json).includes(id)) {
      found.push(`api ${path}`);
    }
  }
  return found;
}

interface Case {
  kind: string;
  path: string;
  make: () => Promise<string>;
  /** What someone types to find it, for what has a page of its own. */
  name?: string;
  /** Where it is listed. */
  in: string[];
  /** What a request about it gives, from Vocator and from the API. */
  requests: string[];
  api: string[];
}
const cases: Case[] = [
  {
    ...{ kind: 'form', name: 'Contact', path: '/forms', make: () => makeForm() },
    in: ['/forms', '/campaigns/choices', 'api /forms'],
    requests: ['', '/results', '/uses', '/preview'],
    api: ['', '/entries'],
  },
  {
    ...{ kind: 'page', name: 'Course', path: '/pages', make: () => makePage() },
    in: ['/pages', 'api /pages'],
    requests: ['', '/preview', '/views'],
    api: [''],
  },
  {
    kind: 'campaign',
    name: 'Welcome',
    path: '/campaigns',
    make: async () => {
      const id = await goLive({ type: 'segment', segment: await makeSegment('People') });
      await post(`/campaigns/${id}/stop`, { endRuns: true });
      return id;
    },
    in: ['/campaigns', '/campaigns/choices', '/campaigns/about', 'api /campaigns'],
    requests: ['', '/versions', '/versions/1', '/results', '/failed', '/event'],
    api: ['', '/results'],
  },
  {
    ...{ kind: 'segment', name: 'People', path: '/segments', make: () => makeSegment('People') },
    in: [
      ...['/forms/action-choices', '/campaigns/choices', '/campaigns/about', '/segments'],
      ...['/segments/about', 'api /segments'],
    ],
    requests: ['', '/history', '/use'],
    api: ['', '/contacts'],
  },
  {
    ...{ kind: 'pattern', path: '/patterns', make: () => makePattern() },
    in: ['/patterns', 'api /patterns'],
    requests: ['', '/preview'],
    api: [''],
  },
  {
    ...{ kind: 'theme', path: '/themes', make: () => makeTheme() },
    in: ['/themes', 'api /themes'],
    requests: ['/file'],
    api: [''],
  },
];

test.each(cases)('a deleted $kind is nowhere, until someone restores it', async (one) => {
  const { kind, path, make } = one;
  const id = await make();
  const statuses = async () => {
    const found: Record<string, number> = {};
    for (const end of one.requests) {
      found[`${path}${end}`] = (await admin(`/auth/api${path}/${id}${end}`)).status;
    }
    for (const end of one.api) {
      found[`api ${path}${end}`] = (await app('GET', `${path}/${id}${end}`)).status;
    }
    return found;
  };
  const isFound = async () =>
    JSON.stringify(await post('/search', { typed: one.name })).includes(id);
  const all = (status: number, found: Record<string, number>) =>
    expect(found).toEqual(Object.fromEntries(Object.keys(found).map((key) => [key, status])));
  expect(await whereIs(id)).toEqual(one.in);
  all(200, await statuses());
  if (one.name) {
    expect(await isFound()).toBe(true);
  }

  await remove(`${path}/${id}`);
  expect(await whereIs(id)).toEqual([]);
  if (one.name) {
    expect(await isFound()).toBe(false);
  }
  all(404, await statuses());
  const { items } = await read(`/bin?kind=${kind}`);
  expect(items).toMatchObject([{ id, kind, userName: 'Admin', daysLeft: 30 }]);

  await restore(kind, id);
  expect(await whereIs(id)).toEqual(one.in);
  all(200, await statuses());
  await remove(`${path}/${id}`);
  await remove(`/bin/${kind}/${id}`);
  const table = path.slice(1) as 'forms';
  expect(await db.selectFrom(table).select('id').execute()).toEqual([]);
});

test('a form comes back with its entries, which nobody sees meanwhile', async () => {
  const id = await makeForm();
  const place = { id: 'form', type: 'form', form: id };
  const page = await makePage('Course', [place]);
  expect(await send(id, 'ada@example.com')).toBe(200);
  const entry = await db.selectFrom('formEntries').select('id').executeTakeFirstOrThrow();
  const statuses = async () => [
    (await admin(`/auth/api/forms/${id}/entries/${entry.id}`)).status,
    (await app('GET', `/forms/${id}/entries/${entry.id}`)).status,
    (await visit(`/e/forms/${id}`)).status,
  ];
  expect(await statuses()).toEqual([200, 200, 200]);
  expect(await (await visit('/course')).text()).toContain(`/e/forms/${id}`);

  // Someone who may not delete entries may not delete a form that has some.
  const limited = await vocator.logInWithRole({ 'forms.view': 'all', 'forms.delete': 'all' });
  expect((await limited(`/auth/api/forms/${id}`, { method: 'DELETE' })).status).toBe(403);
  await remove(`/forms/${id}`);
  expect(await statuses()).toEqual([404, 404, 404]);
  expect(await send(id, 'bo@example.com')).toBeGreaterThan(399);
  const { problems } = await read(`/pages/${page}`);
  expect(problems).toHaveLength(1);
  expect(await attention()).toEqual([`/pages/${page}`]);

  await restore('form', id);
  expect(await statuses()).toEqual([200, 200, 200]);
  expect(await send(id, 'bo@example.com')).toBe(200);
  expect(await db.selectFrom('formEntries').select('id').execute()).toHaveLength(2);
  expect(await attention()).toEqual([]);
});

test('an anonymous contact goes with its last entry when the form is deleted for good', async () => {
  const id = await makeForm();
  const { draft } = await read(`/forms/${id}`);
  const question = { id: 'about', type: 'text', title: 'About', name: 'about' };
  await publish(`/forms/${id}`, { ...draft, blocks: [question] });
  const { json, status } = await app('POST', `/forms/${id}/entries`, {
    answers: { about: 'The wheel' },
  });
  expect([status, json.contactId]).toEqual([201, expect.any(String)]);
  const contacts = () => db.selectFrom('contacts').select(['id', 'known']).execute();

  await remove(`/forms/${id}`);
  expect(await contacts()).toEqual([{ id: json.contactId, known: false }]);
  await restore('form', id);
  expect(await contacts()).toHaveLength(1);
  await remove(`/forms/${id}`);
  await remove(`/bin/form/${id}`);
  expect(await contacts()).toEqual([]);
});

test('entries in the bin keep their end, and go away with their contact', async () => {
  const id = await makeForm();
  await put(`/forms/${id}/entries/keep`, { days: 30 });
  await send(id, 'ada@example.com');
  await send(id, 'bo@example.com');
  await remove(`/forms/${id}`);
  const contact = await db
    .selectFrom('contacts')
    .select('id')
    .where('email', '=', 'ada@example.com')
    .executeTakeFirstOrThrow();
  await remove(`/contacts/${contact.id}`);
  expect(await db.selectFrom('formEntries').select('id').execute()).toHaveLength(1);
});

/** The pages that the dashboard sends someone to. */
async function attention(sender = admin) {
  const init = { json: { force: true } };
  const { data } = await read('/dashboard/parts/attention/count', init, sender);
  const own = data.rows.filter(({ text }: Json) => text === '{name} misses something');
  return own.map(({ to }: Json) => to);
}

test('a live campaign that waits for a day which has passed misses nothing', async () => {
  const until = (date: string): Json => ({
    ...{ id: 'wait', type: 'wait' },
    settings: { for: 'date', date, time: '09:00' },
  });
  const form = await makeForm();
  const id = await goLive({ type: 'form', form }, [until('2090-01-01')]);
  const content = { format: 1, start: { type: 'form', form }, steps: [until('2020-01-01')] };
  await db
    .updateTable('campaignVersions')
    .set({ content: JSON.stringify(content) as never })
    .where('campaignId', '=', id)
    .execute();
  expect(await attention()).toEqual([]);
});

test('a landing page gets its addresses back, and stays the home page', async () => {
  const id = await makePage('Course');
  await put(`/pages/${id}/address`, { address: 'pottery' });
  await put(`/pages/${id}/home`, { isHome: true });
  const statuses = async () => {
    const all = await Promise.all(['/', '/pottery', '/course'].map(visit));
    return all.map(({ status, headers }) => headers.get('location') ?? status);
  };
  const before = await statuses();
  expect(before).not.toContain(404);
  await remove(`/pages/${id}`);
  expect((await visit('/pottery')).status).toBe(404);
  expect((await visit('/course')).status).toBe(404);
  await restore('page', id);
  expect(await statuses()).toEqual(before);

  // Another one is the home page now, and has the earlier address.
  await remove(`/pages/${id}`);
  const other = await makePage('Course');
  expect((await read(`/pages/${other}`)).address).toBe('course');
  await put(`/pages/${other}/home`, { isHome: true });
  expect((await read('/bin')).items[0].warning).toBeUndefined();
  await restore('page', id);
  expect(await read(`/pages/${id}`)).toMatchObject({ address: 'pottery', isHome: false });
  expect((await read(`/pages/${other}`)).isHome).toBe(true);
  expect((await visit('/course')).status).toBe(200);
});

test('says before restoring that another landing page has the address', async () => {
  const id = await makePage('Course');
  await remove(`/pages/${id}`);
  const other = await makePage('Course');
  expect((await read('/bin')).items[0].warning).toEqual({ address: 'course' });
  const init = { json: {} };
  expect(await refusal(`/bin/page/${id}/restore`, init)).toEqual([409, 'address-taken']);
  await restore('page', id, { warned: true });
  const { address, publishedAt } = await read(`/pages/${id}`);
  expect([address, publishedAt]).toEqual(['course-2', null]);
  expect((await visit('/course-2')).status).toBe(404);
  expect((await visit('/course')).status).toBe(200);
  // Both can go in the bin with the same address.
  await put(`/pages/${other}/address`, { address: 'clay' });
  await remove(`/pages/${other}`);
  await put(`/pages/${id}/address`, { address: 'course' });
  await restore('page', other);
  expect((await visit('/clay')).status).toBe(200);
});

test('a campaign has to be stopped, and comes back stopped without the people', async () => {
  const segment = await makeSegment('People');
  const ada = await makeContact('ada@example.com');
  const id = await goLive({ type: 'segment', segment });
  await post(`/campaigns/${id}/people`, { contact: ada });
  const deleting = { method: 'DELETE' };
  expect(await refusal(`/campaigns/${id}`, deleting)).toEqual([409, 'campaign-live']);
  await post(`/campaigns/${id}/stop`, { endRuns: false });
  const running = () =>
    db.selectFrom('campaignRuns').select('id').where('endedAt', 'is', null).execute();
  expect(await running()).toHaveLength(1);
  await remove(`/campaigns/${id}`);
  expect(await running()).toEqual([]);
  // It does not keep the segment.
  await remove(`/segments/${segment}`);
  await restore('segment', segment);

  await restore('campaign', id);
  const { state, problems } = await read(`/campaigns/${id}`);
  expect([state.status, problems]).toEqual(['stopped', []]);
  expect(await running()).toEqual([]);
  expect((await read(`/campaigns/${id}/versions`)).versions ?? []).toBeDefined();
});

test('a segment comes back with its rules and choices, and gets a free name', async () => {
  const id = await makeSegment('Newsletter', { on: 'contact:email', is: 'filled' } as Rule);
  const [ada, bo] = [await makeContact('ada@example.com'), await makeContact('bo@example.com')];
  await byHand(id, ada, 'out');
  await update();
  const people = async () => (await read(`/segments/${id}`)).people;
  expect(await people()).toBe(1);
  await remove(`/segments/${id}`);
  await makeContact('cy@example.com');
  await update();
  expect(await read(`/segments/of/${bo}`)).toEqual([]);
  await makeSegment('newsletter');
  expect(await restore('segment', id)).toEqual({ name: 'Newsletter 2' });
  await update();
  expect(await people()).toBe(2);
  const { events } = await read(`/contacts/${bo}/events`);
  const joins = events.filter(({ kind }: Json) => kind === 'segment.joined');
  expect(joins).toHaveLength(1);
});

test('a rule about a deleted segment is true for nobody, and says so where it matters', async () => {
  const gone = await makeSegment('Gone');
  const ada = await makeContact('ada@example.com');
  await byHand(gone, ada);
  await update();
  const about = (is: string) => ({ on: 'segment', is, value: [gone] }) as Rule;
  // While they are in the bin, they do not keep the other one.
  const inIt = await makeSegment('In it', about('any'));
  const notInIt = await makeSegment('Not in it', about('none'));
  await update();
  const people = async (id: string) => (await read(`/segments/${id}`)).people;
  expect([await people(inIt), await people(notInIt)]).toEqual([1, 0]);
  const deleting = { method: 'DELETE' };
  expect(await refusal(`/segments/${gone}`, deleting)).toEqual([409, 'segment-in-use']);
  await remove(`/segments/${inIt}`);
  await remove(`/segments/${notInIt}`);
  await remove(`/segments/${gone}`);
  await restore('segment', inIt);
  await restore('segment', notInIt);
  await update();
  expect([await people(inIt), await people(notInIt)]).toEqual([0, 1]);

  const broken = [inIt, notInIt].toSorted();
  const brokenIn = (segments: Json[]) =>
    segments.flatMap(({ id, broken }) => (broken ? [id] : [])).toSorted();
  expect(brokenIn(await read('/segments'))).toEqual(broken);
  expect(brokenIn((await read('/campaigns/choices')).segments)).toEqual(broken);
  expect((await attention()).toSorted()).toEqual(broken.map((id) => `/segments/${id}`));
  const viewer = await vocator.logInWithRole({ 'forms.view': 'all' });
  expect(await attention(viewer)).toEqual([]);

  await restore('segment', gone);
  await update();
  expect([await people(inIt), await people(notInIt)]).toEqual([1, 0]);
  expect(await attention()).toEqual([]);
});

test('a live campaign keeps its form and segment, and a stopped one shows what is gone', async () => {
  const form = await makeForm();
  const id = await goLive({ type: 'form', form });
  expect((await admin(`/auth/api/forms/${form}`, { method: 'DELETE' })).status).toBe(409);
  await post(`/campaigns/${id}/stop`, { endRuns: true });
  await remove(`/forms/${form}`);
  expect((await read(`/campaigns/${id}`)).problems).toMatchObject([{ problem: 'form-gone' }]);
  await restore('form', form);
  expect((await read(`/campaigns/${id}`)).problems).toEqual([]);
});

test('what has a pattern follows it again, except where someone saved its blocks', async () => {
  const pattern = await makePattern();
  const place = { id: 'place', type: 'pattern', pattern };
  const [email, saved] = [await makeEmail('One', [place]), await makeEmail('Two', [place])];
  const page = await makePage('Course', [place]);
  await remove(`/patterns/${pattern}`);
  const typesIn = async (path: string) =>
    (await read(path)).draft.blocks.map(({ type }: Json) => type);
  for (const path of [`/emails/${email}`, `/emails/${saved}`, `/pages/${page}`]) {
    expect(await typesIn(path)).toEqual(['button']);
  }
  const { draft } = await read(`/emails/${saved}`);
  await publish(`/emails/${saved}`, draft);

  await restore('pattern', pattern);
  expect(await typesIn(`/emails/${email}`)).toEqual(['pattern']);
  expect(await typesIn(`/pages/${page}`)).toEqual(['pattern']);
  expect(await typesIn(`/emails/${saved}`)).toEqual(['button']);

  // For good, but what has it keeps the blocks.
  await remove(`/patterns/${pattern}`);
  await remove(`/bin/pattern/${pattern}`);
  expect(await typesIn(`/emails/${email}`)).toEqual(['button']);
  expect((await read(`/emails/${email}`)).problems).toEqual([]);
});

test('a theme brings its templates along, and does not take the default back', async () => {
  const id = await makeTheme();
  const email = await makeEmail('One', [button], { theme: id });
  await put('/themes/default', { id });
  const templates = async () => {
    const { themes } = await read('/themes');
    return themes.find((theme: Json) => theme.id === id)?.templates.map(({ name }: Json) => name);
  };
  const isDefault = async () =>
    (await read('/themes')).themes.find((theme: Json) => theme.isDefault).id;
  expect(await templates()).toEqual(['Start']);
  await remove(`/themes/${id}`);
  expect(await isDefault()).toBeNull();
  expect((await read(`/emails/${email}`)).draft.theme).toBe(id);
  await restore('theme', id);
  expect([await templates(), await isDefault()]).toEqual([['Start'], id]);

  await remove(`/themes/${id}`);
  const other = await makeTheme();
  await put('/themes/default', { id: other });
  expect(await restore('theme', id)).toEqual({ name: 'Autumn 2' });
  expect(await isDefault()).toBe(other);
  const { themes } = await read('/themes');
  expect(themes.map(({ theme }: Json) => theme.name).toSorted()).toContain('Autumn 2');

  // An email keeps its look, also when the theme is gone for good.
  await remove(`/themes/${id}`);
  await remove(`/bin/theme/${id}`);
  expect((await read(`/themes/${id}`)).deleted).toBe(true);
  expect(await db.selectFrom('emailTemplates').select('themeId').execute()).toEqual([
    { themeId: other },
  ]);
});

test('an app puts a segment in the bin, and says who did it', async () => {
  const id = await makeSegment('People');
  expect((await app('DELETE', `/segments/${id}`)).status).toBe(204);
  expect((await app('GET', `/segments/${id}`)).status).toBe(404);
  expect((await read('/bin')).items).toMatchObject([{ id, userName: null, app: 'Shop' }]);
});
