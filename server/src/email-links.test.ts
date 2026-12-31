import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { readFollowed, responseProblems } from './campaign-responses.ts';
import type { Block, Content } from './email-content.ts';
import { emailEvents } from './email-events.ts';
import type { LinkToFix } from './email-links.ts';
import type { EmailResults } from './email-results.ts';
import type { SendMail } from './mail.ts';
import type { PatternToFix } from './pattern-fixes.ts';
import type { Part } from './rules.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
const mails: Parameters<SendMail>[0][] = [];
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let viewer: Send;
const patience = 150;

beforeAll(async () => {
  vocator = await startVocator({
    ...{ db, clickPatience: patience },
    sendMail: async (mail) => void mails.push(mail),
  });
  admin = await vocator.logInAsAdmin();
  viewer = await vocator.logInWithRole({ 'emails.view': 'all' });
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(() => {
  mails.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const wrong = 'https://example.com/wrong';
const right = 'https://example.com/right';
const words = (text: string) => [{ type: 'text' as const, text }];
const button = (text: string, link = wrong): Block => ({
  ...{ id: text.replace(/\W/g, ''), type: 'button', link },
  text: words(text),
});
const newRevision = () => crypto.randomUUID().replaceAll('-', '');

/** Saves and publishes. Gives the id. */
async function publish(blocks: Block[], more: Partial<Content> = {}, old?: string) {
  const id: string =
    old ?? (await (await admin('/auth/api/emails', { json: { name: 'News' } })).json()).id;
  const path = `/auth/api/emails/${id}`;
  const { revision } = await (await admin(path)).json();
  const to = newRevision();
  const content = {
    ...{ format: 3, subject: words('Hello'), preview: [], utm: { source: 'news' }, blocks },
    ...more,
  };
  const json = { name: 'News', content, from: [revision], to };
  const saved = await admin(path, { method: 'PUT', json });
  expect(saved.status, await saved.text()).toBe(200);
  const done = await admin(`${path}/publish`, { json: { revision: to, note: '' } });
  expect(done.status, await done.text()).toBe(201);
  return id;
}

let people = 0;
/** Sends the email to someone new, and gives their links that go through Vocator. */
async function sendTo(email: string, firstName = 'Ada') {
  const { id: contact } = await db
    .insertInto('contacts')
    .values({ firstName, email: `person${++people}@example.com`, activeAt: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  const answer = await admin(`/auth/api/contacts/${contact}/emails`, {
    json: { email, once: newRevision() },
  });
  expect(await answer.json()).toMatchObject({ status: 'sent' });
  const past = sql<Date>`now() - interval '1 hour'`;
  await db.updateTable('sentEmails').set({ startedAt: past }).execute();
  const { html } = sure(mails.at(-1));
  const all = [...html.matchAll(/href="([^"]+)"/g)].map(([, link]) =>
    sure(link).replaceAll('&#61;', '='),
  );
  return { contact, links: all.filter((link) => link.includes('/r/')) };
}

/** Where the link brings someone, as a person in their own browser. */
async function goTo(link: string | undefined) {
  const { headers } = await fetch(sure(link), {
    redirect: 'manual',
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) Safari/605' },
  });
  return headers.get('Location');
}
const settled = () => new Promise((resolve) => setTimeout(resolve, patience + 150));

const resultsOf = async (id: string) =>
  ((await (await admin(`/auth/api/emails/${id}/results`)).json()) as EmailResults).links;
const look = async (id: string, now: string) =>
  (await (
    await admin(`/auth/api/emails/${id}/links/fix?${new URLSearchParams({ now })}`)
  ).json()) as LinkToFix;
async function fix(
  id: string,
  address: string,
  {
    now = wrong,
    places,
    draft,
    patterns,
  }: {
    now?: string;
    places?: string[];
    draft?: boolean;
    patterns?: { id: string; draft?: boolean }[];
  } = {},
) {
  places ??= (await look(id, now)).places.map(({ key }) => key);
  const answer = await admin(`/auth/api/emails/${id}/links/fix`, {
    json: { now, address, places, draft, patterns, note: 'Link fixed' },
  });
  return answer.ok ? 'fixed' : (await answer.json()).code;
}

test('a fixed link opens the new address, also from what was sent before, and back again', async () => {
  const email = await publish([button('Order'), button('Other', 'https://example.com/other')]);
  const one = await sendTo(email);
  expect(await goTo(one.links[0])).toBe(`${wrong}?utm_source=news`);
  await settled();
  expect(await look(email, wrong)).toMatchObject({
    ...{ people: 1, followed: 1, notFollowed: 0 },
    places: [{ key: '1 Order', kind: 'button', label: 'Order', patterns: [] }],
  });
  expect(await fix(email, right)).toBe('fixed');
  const two = await sendTo(email);
  expect(await goTo(two.links[0])).toBe(`${right}?utm_source=news`);
  expect(await goTo(two.links[1])).toBe('https://example.com/other?utm_source=news');
  // Someone who clicked both counts once in the total.
  await db
    .updateTable('emailClicks')
    .set({ at: sql`now() - interval '1 minute'` })
    .execute();
  expect(await goTo(one.links[0])).toBe(`${right}?utm_source=news`);
  await settled();
  const [first] = await resultsOf(email);
  expect(first).toEqual({
    ...{ now: right, people: 2, clicks: 3, counted: true },
    addresses: [
      { address: right, people: 2, clicks: 2 },
      { address: wrong, people: 1, clicks: 1 },
    ],
  });

  expect(await fix(email, wrong, { now: right })).toBe('fixed');
  expect(await goTo((await sendTo(email)).links[0])).toBe(`${wrong}?utm_source=news`);
  const { rows } = await sql<{ details: object }>`
    select details from activity where kind = 'email.link-fixed' and subject_id = ${email}
    order by id`.execute(db);
  expect(rows.map(({ details }) => details)).toEqual([
    { link: [wrong, right], version: 2 },
    { link: [right, wrong], version: 3 },
  ]);
});

test('the timeline shows the fix only at a click after it', async () => {
  const email = await publish([button('Order')]);
  const { contact, links } = await sendTo(email);
  const clicks = async () => {
    const answer = await admin(`/auth/api/contacts/${contact}/events?only=emails`);
    const { events } = await answer.json();
    return events
      .filter(({ kind }: { kind: string }) => kind === 'email.clicked')
      .map(({ details }: { details: { click: { id: string } } }) => {
        const { id: _, ...click } = details.click;
        return click;
      });
  };
  await goTo(links[0]);
  await settled();
  await fix(email, right);
  expect(await clicks()).toEqual([{ link: wrong }]);
  await db
    .updateTable('emailClicks')
    .set({ at: sql`now() - interval '1 minute'` })
    .execute();
  await goTo(links[0]);
  await settled();
  expect(await clicks()).toEqual([{ link: right }, { link: wrong }]);
});

test('only the chosen places change, and the results then have two rows', async () => {
  const email = await publish([button('Order'), button('Shop'), button('Order')]);
  const { links } = await sendTo(email);
  const { places } = await look(email, wrong);
  expect(places.map(({ key }) => key)).toEqual(['1 Order', '1 Shop', '2 Order']);
  expect(await resultsOf(email)).toHaveLength(1);
  await goTo(links[1]);
  await settled();
  expect(await fix(email, right, { places: ['1 Shop'] })).toBe('fixed');
  // The earlier click went along with its place.
  expect(await resultsOf(email)).toMatchObject([
    { now: right, people: 1, clicks: 1 },
    { now: wrong, people: 0, clicks: 0, addresses: [] },
  ]);
  expect(await Promise.all(links.map(goTo))).toEqual([
    `${wrong}?utm_source=news`,
    `${right}?utm_source=news`,
    `${wrong}?utm_source=news`,
  ]);
  await settled();
});

const readEmail = async (id: string) =>
  (await (await admin(`/auth/api/emails/${id}`)).json()) as {
    draft: Content;
    revision: string;
    publishedRevision: string;
    versions: { id: string; number: number; note: string }[];
  };
const linksOf = ({ blocks }: Content) =>
  blocks.map((block) => (block.type === 'button' ? block.link : undefined));
async function saveDraft(id: string, blocks: Block[]) {
  const { draft, revision } = await readEmail(id);
  const json = {
    ...{ name: 'News', content: { ...draft, blocks }, from: [revision], to: newRevision() },
  };
  expect((await admin(`/auth/api/emails/${id}`, { method: 'PUT', json })).status).toBe(200);
}
async function publishDraft(id: string) {
  const { revision } = await readEmail(id);
  const json = { revision, note: '' };
  expect((await admin(`/auth/api/emails/${id}/publish`, { json })).status).toBe(201);
}

test('the live version and a draft without other changes get the new address', async () => {
  const email = await publish([button('Order'), button('Shop'), button('Order2')]);
  expect(await look(email, wrong)).toMatchObject({
    live: ['1 Order', '1 Shop', '1 Order2'],
    draft: [],
  });
  await fix(email, right, { places: ['1 Shop'] });
  const after = await readEmail(email);
  expect(linksOf(after.draft)).toEqual([wrong, right, wrong]);
  expect(after.revision).toBe(after.publishedRevision);
  expect(after.versions[0]).toMatchObject({ number: 2, note: 'Link fixed' });
  expect(await look(email, right)).toMatchObject({
    old: wrong,
    places: [{ key: '1 Shop', wasFixed: true }],
  });
  await fix(email, wrong, { now: right });
  expect(linksOf((await readEmail(email)).draft)).toEqual([wrong, wrong, wrong]);
  expect((await look(email, wrong)).places).toHaveLength(3);
});

test('a draft with other changes only gets it when someone says so', async () => {
  const email = await publish([button('Order'), button('Shop')]);
  await saveDraft(email, [button('New', 'https://example.com/new'), button('Shop')]);
  expect((await look(email, wrong)).draft).toEqual(['1 Shop']);

  await fix(email, right, { draft: false });
  const kept = await readEmail(email);
  expect(linksOf(kept.draft)).toEqual(['https://example.com/new', wrong]);
  expect(kept.revision).not.toBe(kept.publishedRevision);
  expect(await goTo((await sendTo(email)).links[0])).toBe(`${right}?utm_source=news`);

  await fix(email, wrong, { now: right });
  await fix(email, right, { draft: true });
  const changed = await readEmail(email);
  expect(linksOf(changed.draft)).toEqual(['https://example.com/new', right]);
  expect(changed.revision).not.toBe(changed.publishedRevision);
});

test('the next version opens the new address too when the draft kept the old one', async () => {
  const email = await publish([button('Order'), button('Shop')]);
  await saveDraft(email, [button('New', 'https://example.com/new'), button('Shop')]);
  await fix(email, right, { draft: false });
  await publishDraft(email);
  const { links } = await sendTo(email);
  expect(await goTo(links[1])).toBe(`${right}?utm_source=news`);
});

test('someone who writes an address again after the fix gets that one', async () => {
  const email = await publish([button('Order')]);
  await fix(email, right);
  await fix(email, wrong, { now: right });
  // The email with the right address was fixed back, and still someone wants it again.
  await saveDraft(email, [button('Order', right)]);
  await publishDraft(email);
  expect(await goTo((await sendTo(email)).links[0])).toBe(`${right}?utm_source=news`);
});

test('an old version that comes back keeps its fix', async () => {
  const email = await publish([button('Order')]);
  await fix(email, right);
  const { revision, versions } = await readEmail(email);
  const json = { revision, version: versions.at(-1)?.id };
  expect((await admin(`/auth/api/emails/${email}/put-back`, { json })).status).toBe(200);
  await publishDraft(email);
  expect(await goTo((await sendTo(email)).links[0])).toBe(`${right}?utm_source=news`);
});

test('links in text, pictures and code change in the live version', async () => {
  const mjml = (link: string) =>
    `<mjml><mj-body><mj-section><mj-column><mj-text>${wrong}?a=1&amp;b=2 <a href="${link}">Go</a>
    <a class='x' href='https://example.com/other'>No</a></mj-text></mj-column></mj-section></mj-body></mjml>`;
  const email = await publish([], { mjml: mjml(`${wrong}?a=1&amp;b=2`) });
  expect(await fix(email, `${right}?c=3&d=4`, { now: `${wrong}?a=1&b=2` })).toBe('fixed');
  expect((await readEmail(email)).draft.mjml).toBe(mjml(`${right}?c=3&amp;d=4`));

  const text = await publish([
    {
      ...{ id: 't', type: 'text' },
      lines: [{ text: [{ type: 'text', text: wrong, link: wrong }] }],
    },
  ]);
  await fix(text, right);
  expect((await readEmail(text)).draft.blocks).toMatchObject([
    { lines: [{ text: [{ text: wrong, link: right }] }] },
  ]);
});

test('a second fix and a link that went both ways stay one row', async () => {
  const email = await publish([button('Order')]);
  await sendTo(email);
  await fix(email, right);
  await sendTo(email);
  const third = 'https://example.com/third';
  await fix(email, third, { now: right });
  await sendTo(email);
  expect((await resultsOf(email)).map(({ now }) => now)).toEqual([third]);
  expect((await look(email, third)).old).toBe(right);
  await fix(email, wrong, { now: third });
  expect(await resultsOf(email)).toMatchObject([{ now: wrong, addresses: [] }]);
});

test('the same HTML in another email stays as it is', async () => {
  const [one, other] = [await publish([button('Order')]), await publish([button('Order')])];
  await fix(one, right);
  expect(await goTo((await sendTo(other)).links[0])).toBe(`${wrong}?utm_source=news`);
  expect(await goTo((await sendTo(one)).links[0])).toBe(`${right}?utm_source=news`);
});

test('the new address can have the merge tags of the email, and no others', async () => {
  const name = { type: 'field' as const, field: 'contact:first_name', fallback: 'you' };
  const email = await publish([button('Order')], { subject: [name] });
  const { links } = await sendTo(email, 'Ada & co');
  expect((await look(email, wrong)).fields).toEqual(['contact:first_name']);
  const address = 'https://example.com/for/{{contact:first_name|all}}';
  expect(await fix(email, address)).toBe('fixed');
  expect(await goTo(links[0])).toBe('https://example.com/for/Ada%20%26%20co?utm_source=news');
  // Also when a later version only has the merge tag in the address.
  await publish([button('Order', address)], {}, email);
  const later = await sendTo(email, 'Bo');
  expect(await goTo(later.links[0])).toBe('https://example.com/for/Bo?utm_source=news');
  const row = { now: address };
  expect(await fix(email, `${right}?{{contact:email}}`, row)).toBe('link-tag');
  expect(await fix(email, 'https://{{contact:first_name}}/', row)).toBe('link-field');
  for (const bad of ['javascript:alert(1)', 'mailto:ada@example.com', '/shop', 'https://']) {
    expect(await fix(email, bad, row), bad).toBe('link-wrong');
  }
});

async function makePattern(blocks: Block[], name = 'Footer') {
  const json = { name, synced: true, content: { format: 3, blocks } };
  const made = await admin('/auth/api/patterns', { json });
  const { id } = (await made.json()) as { id: string };
  expect(made.status).toBe(201);
  const block: Block = { id: `p-${name}`, type: 'pattern', pattern: id };
  return { id, block };
}
const readPattern = async (id: string) =>
  (await (await admin(`/auth/api/patterns/${id}`)).json()) as {
    draft: Content;
    revision: string;
    publishedRevision: string;
  };
async function savePattern(id: string, blocks: Block[]) {
  const { revision } = await readPattern(id);
  const json = { content: { format: 3, blocks }, from: [revision], to: newRevision() };
  expect((await admin(`/auth/api/patterns/${id}`, { method: 'PUT', json })).status).toBe(200);
}
async function publishPattern(id: string) {
  const { revision } = await readPattern(id);
  const response = await admin(`/auth/api/patterns/${id}/publish`, { json: { revision } });
  expect(response.status).toBe(200);
}
const lookPatterns = async (id: string, now = wrong) => {
  const places = (await look(id, now)).places.map(({ key }) => key);
  const response = await admin(`/auth/api/emails/${id}/links/patterns`, { json: { now, places } });
  return (await response.json()) as PatternToFix[];
};

test('a link in a synced pattern changes everywhere, once someone agrees', async () => {
  const { id, block } = await makePattern([button('Order'), button('Foot')]);
  const email = await publish([button('Order'), block, button('End')]);
  const other = await publish([block, button('Own')]);
  const [one, two] = [await sendTo(email), await sendTo(other)];

  const { places, patterns } = await look(email, wrong);
  expect(patterns).toEqual([{ id, name: 'Footer' }]);
  expect(places.map(({ key, patterns }) => [key, patterns])).toEqual([
    ['1 Order', []],
    ['2 Order', [id]],
    ['1 Foot', [id]],
    ['1 End', []],
  ]);
  expect(await lookPatterns(email)).toEqual([
    {
      ...{ id, name: 'Footer', draft: false, pages: [], isLive: false },
      emails: [{ id: other, name: 'News' }],
    },
  ]);
  expect(await fix(email, right)).toBe('link-in-pattern');
  expect(await goTo(two.links[0])).toBe(`${wrong}?utm_source=news`);

  expect(await fix(email, right, { patterns: [{ id }] })).toBe('fixed');
  for (const link of [one.links[1], one.links[2], one.links[3], two.links[0], two.links[1]]) {
    expect(await goTo(link)).toBe(`${right}?utm_source=news`);
  }
  // Its own button has nothing to do with the pattern.
  expect(await goTo(two.links[2])).toBe(`${wrong}?utm_source=news`);
  const after = await readPattern(id);
  expect(linksOf(after.draft)).toEqual([right, right]);
  expect(after.revision).toBe(after.publishedRevision);
  expect((await readEmail(other)).versions).toHaveLength(1);
  const later = await sendTo(other);
  expect(await goTo(later.links[0])).toBe(`${right}?utm_source=news`);

  await fix(email, wrong, { now: right, patterns: [{ id }] });
  expect(linksOf((await readPattern(id)).draft)).toEqual([wrong, wrong]);
  for (const link of [one.links[1], two.links[0], later.links[0]]) {
    expect(await goTo(link)).toBe(`${wrong}?utm_source=news`);
  }
});

test('only the chosen places in a pattern change, also when two patterns touch', async () => {
  const first = await makePattern([button('Order'), button('Foot')]);
  const second = await makePattern([button('Order')], 'Social');
  const email = await publish([first.block, second.block]);
  const other = await publish([first.block]);
  const [one, two] = [await sendTo(email), await sendTo(other)];
  expect((await look(email, wrong)).places.map(({ key, patterns }) => [key, patterns])).toEqual([
    ['1 Order', [first.id]],
    ['1 Foot', [first.id]],
    ['2 Order', [second.id]],
  ]);
  await fix(email, right, { places: ['1 Foot'], patterns: [{ id: first.id }] });
  const opens = async ({ links }: { links: string[] }) =>
    Promise.all(links.map(async (link) => (await goTo(link))?.split('?')[0]));
  expect(await opens(one)).toEqual([wrong, right, wrong]);
  expect(await opens(two)).toEqual([wrong, right]);
  expect(linksOf((await readPattern(first.id)).draft)).toEqual([wrong, right]);
  expect(linksOf((await readPattern(second.id)).draft)).toEqual([wrong]);
});

test('other changes in the draft of a pattern stay unpublished', async () => {
  const { id, block } = await makePattern([button('Order')]);
  const email = await publish([block]);
  const { links } = await sendTo(email);
  await savePattern(id, [button('Order'), button('More', 'https://example.com/more')]);
  expect(await lookPatterns(email)).toMatchObject([{ draft: true, emails: [] }]);

  await fix(email, right, { patterns: [{ id, draft: true }] });
  expect(linksOf((await readPattern(id)).draft)).toEqual([right, 'https://example.com/more']);
  expect((await sendTo(email)).links).toHaveLength(1);

  await fix(email, wrong, { now: right, patterns: [{ id, draft: false }] });
  expect(await goTo(links[0])).toBe(`${wrong}?utm_source=news`);
  expect(linksOf((await readPattern(id)).draft)).toEqual([right, 'https://example.com/more']);
});

test('a draft of a pattern that kept the old address opens the new one once it is live', async () => {
  const { id, block } = await makePattern([button('Order')]);
  const email = await publish([block]);
  await savePattern(id, [button('Order'), button('More', 'https://example.com/more')]);
  await fix(email, right, { patterns: [{ id, draft: false }] });
  expect(linksOf((await readPattern(id)).draft)).toEqual([wrong, 'https://example.com/more']);
  await publishPattern(id);
  expect(await goTo((await sendTo(email)).links[0])).toBe(`${right}?utm_source=news`);
});

test('someone who puts the old address back in a pattern gets that one', async () => {
  const { id, block } = await makePattern([button('Order')]);
  const email = await publish([block]);
  await fix(email, right, { patterns: [{ id }] });
  await savePattern(id, [button('Order')]);
  await publishPattern(id);
  expect(await goTo((await sendTo(email)).links[0])).toBe(`${wrong}?utm_source=news`);
});

test('a link in a pattern takes the permission to edit patterns', async () => {
  const { id, block } = await makePattern([button('Order')]);
  const email = await publish([block]);
  const noPatterns = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.edit': 'all' });
  const json = { now: wrong, address: right, places: ['1 Order'], patterns: [{ id }] };
  const response = await noPatterns(`/auth/api/emails/${email}/links/fix`, { json });
  expect(response.status).toBe(403);
  expect(linksOf((await readPattern(id)).draft)).toEqual([wrong]);
});

test('an email without Follow clicks says that its links cannot be fixed', async () => {
  const email = await publish([button('Order')], { clicks: false });
  expect((await sendTo(email)).links).toEqual([]);
  expect(await look(email, wrong)).toMatchObject({ followed: 0, notFollowed: 1 });
  expect(await resultsOf(email)).toMatchObject([{ now: wrong, counted: false }]);
});

test('only who may edit emails can do it, and not over the fix of someone else', async () => {
  const email = await publish([button('Order')]);
  const path = `/auth/api/emails/${email}/links/fix`;
  const json = { now: wrong, address: right, places: ['1 Order'] };
  expect((await viewer(path, { json })).status).toBe(403);
  expect((await viewer(`${path}?now=${wrong}`)).status).toBe(403);
  expect((await admin(path, { json })).status).toBe(200);
  expect((await admin(path, { json })).status).toBe(409);
});

test('without the email, its links open their old address again', async () => {
  const email = await publish([button('Order')]);
  const { links } = await sendTo(email);
  await fix(email, right);
  expect((await admin(`/auth/api/emails/${email}`, { method: 'DELETE' })).status).toBe(200);
  // In the bin, it still goes to the new one.
  expect(await goTo(links[0])).toBe(`${right}?utm_source=news`);
  expect((await admin(`/auth/api/bin/email/${email}`, { method: 'DELETE' })).status).toBe(200);
  expect(await goTo(links[0])).toBe(`${wrong}?utm_source=news`);
  await settled();
});

test('segments and campaigns count a click on the old and the new address', async () => {
  const email = await publish([button('Order'), button('Shop', 'https://example.com/shop')]);
  const one = await sendTo(email);
  await goTo(one.links[0]);
  await settled();
  await fix(email, right);
  const two = await sendTo(email);
  await goTo(two.links[0]);
  const three = await sendTo(email);
  await goTo(three.links[1]);
  await settled();
  await db
    .updateTable('emailClicks')
    .set({ at: sql`now() - interval '1 minute'` })
    .execute();
  const who = async (link: Part) => {
    const events = sure(emailEvents['email:clicked'])({
      email: { is: 'any', value: [email] },
      link,
    });
    const { rows } = await sql<{ contactId: string }>`${events}`.execute(db);
    return rows.map(({ contactId }) => contactId).toSorted();
  };
  const both = [one.contact, two.contact].toSorted();
  expect(await who({ is: 'any', value: [wrong] })).toEqual(both);
  expect(await who({ is: 'any', value: [right] })).toEqual(both);
  expect(await who({ is: 'contains', value: 'WRONG' })).toEqual(both);
  expect(await who({ is: 'any', value: ['https://example.com/shop'] })).toEqual([three.contact]);

  const followed = await readFollowed(db, email, { opens: 'person' });
  const problems = (link: string) =>
    responseProblems(
      { step: 'a', wants: [{ did: 'link', link }] },
      {
        before: [{ id: 'a', type: 'email', settings: { email } } as never],
        followed: async () => followed,
      },
    );
  expect(await problems(wrong)).toEqual([]);
  expect(await problems('https://example.com/never')).toHaveLength(1);
});
