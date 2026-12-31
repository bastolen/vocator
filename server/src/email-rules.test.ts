import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Rule, RuleGroup } from './rules.ts';
import { updateAll } from './segment-updates.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, makeTestApp, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** Works with segments, and may not see emails. */
let noEmails: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  noEmails = await vocator.logInWithRole({
    ...{ 'segments.view': 'all', 'segments.edit': 'all', 'contacts.view': 'all' },
  });
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  for (const table of ['campaigns', 'segments', 'contacts', 'emails'] as const) {
    await db.deleteFrom(table).execute();
  }
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

const segments = '/auth/api/segments';
const campaigns = '/auth/api/campaigns';
const all = (...rules: RuleGroup['rules']): RuleGroup => ({ match: 'all', rules });
const received = (is: Rule['is'] = 'at-least', value?: number, more: Partial<Rule> = {}): Rule => ({
  ...{ on: 'email:received', is, ...(is !== 'never' && { value: value ?? 1 }), ...more },
});
const oneOf = (...value: string[]) => ({ where: { email: { is: 'any' as const, value } } });

async function ok(response: Promise<Response>) {
  const found = await response;
  const body = await found.text();
  expect(found.status, body).toBeLessThan(300);
  return body ? JSON.parse(body) : undefined;
}
async function refusal(response: Promise<Response>) {
  const found = await response;
  const { code, errors = [] } = await found.json();
  return [found.status, code, ...errors.map(({ field }: Json) => field)];
}

const contact = async (name: string): Promise<string> =>
  (await ok(admin('/auth/api/contacts', { json: { email: `${name}@example.com` } }))).id;
async function email(name: string, kind: 'marketing' | 'service' = 'marketing') {
  const draft = { format: 1, blocks: [] } as never;
  const { id } = await db
    .insertInto('emails')
    .values({ name, kind, draft, revision: name, publishedRevision: name })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}
/** As if this email went out so many days ago. */
async function got(contactId: string, emailId: string | null, days = 0, more: object = {}) {
  const endedAt = new Date(Date.now() - days * 86_400_000);
  await db
    .insertInto('sentEmails')
    .values({
      ...{ contactId, emailId, name: 'News', address: 'x@example.com', status: 'sent', endedAt },
      ...{ code: crypto.randomUUID(), source: '{"type":"user"}', kind: 'marketing', ...more },
    } as never)
    .execute();
}

const make = async (rules: RuleGroup, send = admin): Promise<string> =>
  (await ok(send(segments, { json: { name: crypto.randomUUID(), rules } }))).id;
async function people(id: string): Promise<string[]> {
  const found = await ok(admin(`${segments}/${id}/people`, { json: { show: 'in' } }));
  return found.people.map(({ email }: Json) => email.split('@')[0]).toSorted();
}
async function update(only?: string) {
  for await (const _ of updateAll(db, new Map(), 'UTC', only)) {
    continue;
  }
}
async function fits(...rules: RuleGroup['rules']) {
  const id = await make(all(...rules));
  await update(id);
  return people(id);
}
const listed = async (rules: RuleGroup, send = admin) =>
  (await ok(send('/auth/api/contacts/search', { json: { rules } }))).contacts
    .map(({ email }: Json) => email.split('@')[0])
    .toSorted();

test('counts the emails that someone received', async () => {
  const [none, one, three] = [await contact('none'), await contact('one'), await contact('three')];
  const news = await email('News');
  await got(one, news);
  for (const days of [0, 1, 2]) {
    await got(three, news, days);
  }
  expect(none).toBeTruthy();
  expect(await fits(received())).toEqual(['one', 'three']);
  expect(await fits(received('at-least', 2))).toEqual(['three']);
  expect(await fits(received('exactly', 1))).toEqual(['one']);
  expect(await fits(received('at-most', 1))).toEqual(['none', 'one']);
  expect(await fits(received('at-most', 3))).toEqual(['none', 'one', 'three']);
  expect(await fits(received('never'))).toEqual(['none']);
  expect(await fits({ ...received(), not: true })).toEqual(['none']);
  expect(await fits({ ...received('never'), not: true })).toEqual(['one', 'three']);
});

test('only counts what went out and did not come back', async () => {
  const news = await email('News');
  for (const [name, more] of Object.entries({
    ...{ sent: {}, unclear: { status: 'unclear' } },
    ...{ bounced: { bouncedAt: new Date() }, waiting: { status: 'waiting', endedAt: null } },
    ...{ failed: { status: 'failed' }, held: { status: 'held' } },
  })) {
    await got(await contact(name), news, 0, more);
  }
  expect(await fits(received())).toEqual(['sent', 'unclear']);
  expect(await fits(received('never'))).toEqual(['bounced', 'failed', 'held', 'waiting']);
});

test('counts every email, a kind, or the ones that someone chose', async () => {
  const [autumn, open, invoice] = [
    await email('Autumn'),
    await email('Open day'),
    await email('Invoice', 'service'),
  ];
  const [ann, ben, cas, dee] = [
    await contact('ann'),
    await contact('ben'),
    await contact('cas'),
    await contact('dee'),
  ];
  await got(ann, autumn);
  await got(ann, open);
  await got(ben, open);
  await got(cas, invoice, 0, { kind: 'service' });
  // An email from before there were kinds, that someone deleted since then.
  await got(dee, null, 0, { kind: null });

  expect(await fits(received())).toEqual(['ann', 'ben', 'cas', 'dee']);
  expect(await fits(received('at-least', 1, oneOf('marketing')))).toEqual(['ann', 'ben', 'dee']);
  expect(await fits(received('at-least', 1, oneOf('service')))).toEqual(['cas']);
  expect(await fits(received('at-least', 1, oneOf(autumn, open)))).toEqual(['ann', 'ben']);
  expect(await fits(received('at-least', 2, oneOf(autumn, open)))).toEqual(['ann']);
  expect(await fits(received('at-least', 1, oneOf(autumn, 'service')))).toEqual(['ann', 'cas']);
  expect(await fits(received('never', 0, oneOf(open)))).toEqual(['cas', 'dee']);
  const both = [received('at-least', 1, oneOf(autumn)), received('at-least', 1, oneOf(open))];
  expect(await fits(...both)).toEqual(['ann']);
  expect(await fits({ match: 'any', rules: both })).toEqual(['ann', 'ben']);
});

test('looks at when an email went out', async () => {
  const news = await email('News');
  const [today, week, year] = [
    await contact('today'),
    await contact('week'),
    await contact('year'),
  ];
  await got(today, news);
  await got(week, news, 7);
  await got(year, news, 365);
  await got(year, news, 7);
  const during = (is: Rule['is'], value?: Rule['value']) => ({ when: { is, value } });
  expect(await fits(received('at-least', 1, during('today')))).toEqual(['today']);
  expect(await fits(received('at-least', 1, during('last', 30)))).toEqual([
    ...['today', 'week', 'year'],
  ]);
  expect(await fits(received('exactly', 2, during('last', 30)))).toEqual([]);
  expect(await fits(received('at-least', 1, during('longer-ago', 30)))).toEqual(['year']);
  expect(await fits(received('never', 0, during('last', 3)))).toEqual(['week', 'year']);
  const dayAt = (days: number) =>
    new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  expect(await fits(received('at-least', 1, during('on', dayAt(7))))).toEqual(['week', 'year']);
  expect(await fits(received('at-least', 1, during('before', dayAt(100))))).toEqual(['year']);
  expect(await fits(received('at-least', 1, during('between', [dayAt(8), dayAt(6)])))).toEqual([
    ...['week', 'year'],
  ]);
});

test('the list of contacts and changes for many filter with the same rules', async () => {
  const news = await email('News');
  await got(await contact('one'), news);
  await contact('none');
  expect(await listed(all(received()))).toEqual(['one']);
  expect(await listed(all(received('never')))).toEqual(['none']);
  expect(await listed(all(received('at-least', 1, oneOf(news))))).toEqual(['one']);
  const target = { rules: all(received()) };
  const count = admin('/auth/api/contacts/bulk/count', { json: { target, kind: 'tags' } });
  expect((await ok(count)).total).toBe(1);
});

test('an email in a rule of a segment stays', async () => {
  const [used, free] = [await email('Used'), await email('Free')];
  const id = await make(all({ match: 'any', rules: [received('never', 0, oneOf(used))] }));
  const { name } = await ok(admin(`${segments}/${id}`));
  const uses = (from: Send, of: string) => ok(from(`/auth/api/emails/${of}/segments`));
  expect(await uses(admin, used)).toMatchObject({ count: 1, segments: [{ id, name }] });
  expect(await uses(admin, free)).toMatchObject({ count: 0, segments: [] });
  const cleaner = await vocator.logInWithRole({ 'emails.view': 'all', 'emails.delete': 'all' });
  expect(await uses(cleaner, used)).toMatchObject({ count: 1, segments: [] });

  const remove = (of: string) => admin(`/auth/api/emails/${of}`, { method: 'DELETE' });
  expect(await refusal(remove(used))).toEqual([409, 'email-in-segment']);
  await ok(remove(free));
  await ok(admin(`${segments}/${id}`, { method: 'PATCH', json: { rules: all() } }));
  await ok(remove(used));
});

test('someone who may not see emails cannot make such a rule, and can keep one', async () => {
  const news = await email('Secret plans');
  const rule = received('at-least', 1, oneOf(news));
  expect((await refusal(noEmails(segments, { json: { name: 'No', rules: all(rule) } })))[0]).toBe(
    403,
  );
  const search = noEmails('/auth/api/contacts/search', { json: { rules: all(rule) } });
  expect((await refusal(search))[0]).toBe(403);
  const about = await ok(noEmails(`${segments}/about`));
  const subject = about.subjects.find(({ on }: Json) => on === 'email:received');
  expect(subject).toMatchObject({ closed: true, details: [{ key: 'email', options: [] }] });
  expect(JSON.stringify(about)).not.toContain('Secret plans');

  const id = await make(all(rule));
  const change = (...rules: Rule[]) =>
    noEmails(`${segments}/${id}`, { method: 'PATCH', json: { rules: all(...rules) } });
  const city: Rule = { on: 'contact:city', is: 'is', value: 'Utrecht' };
  await ok(change(rule, city));
  expect((await refusal(change({ ...rule, value: 2 }, city)))[0]).toBe(403);
  await ok(change(city));
});

test('a campaign splits on it, and keeps the email while it is live', async () => {
  const news = await email('News');
  const [yes, no] = [await contact('yes'), await contact('no')];
  await got(yes, news);
  const members = await make(all());
  const { id } = await ok(
    admin(campaigns, { json: { name: 'Welcome', start: { type: 'segment' } } }),
  );
  const { revision, draft } = await ok(admin(`${campaigns}/${id}`));
  const split = {
    ...{ id: 'split', type: 'split' },
    settings: { paths: [{ id: 'read', rules: all(received('at-least', 1, oneOf(news))) }] },
    paths: ['read', 'else'].map((id) => ({ id, steps: [] })),
  };
  const to = crypto.randomUUID().replaceAll('-', '');
  const content = { ...draft, start: { type: 'segment', segment: members }, steps: [split] };
  const json = { content, from: [revision], to };
  const saved = await ok(admin(`${campaigns}/${id}`, { method: 'PUT', json }));
  expect(saved.problems).toEqual([]);
  await ok(admin(`${campaigns}/${id}/live`, { json: { revision: to } }));
  for (const person of [yes, no]) {
    await ok(admin(`${campaigns}/${id}/people`, { json: { contact: person } }));
  }
  await vocator.app.campaigns.run(new AbortController().signal, { log() {}, error() {} });
  const { steps } = await ok(admin(`${campaigns}/${id}/results`));
  expect(steps.split).toMatchObject({
    paths: { read: 1, else: 1 },
  });

  const remove = admin(`/auth/api/emails/${news}`, { method: 'DELETE' });
  expect(await refusal(remove)).toEqual([409, 'campaign-live']);
});

test('an app makes and reads such a rule with the permission for emails', async () => {
  const at = { db, publicUrl: vocator.publicUrl };
  const own = ['segments.view', 'segments.edit'];
  const trusted = await makeTestApp(at, 'Webshop', [...own, 'emails.view']);
  const plain = await makeTestApp(at, 'Website', own);
  const news = await email('News');
  const rules = all(received('at-least', 2, { ...oneOf(news), when: { is: 'last', value: 90 } }));
  const made = await trusted('POST', '/segments', { name: 'Readers', rules });
  expect(made).toMatchObject({ status: 201, json: { rules } });
  expect((await plain('POST', '/segments', { name: 'No', rules })).status).toBe(403);

  const subject = async (app: typeof plain) =>
    (await app('GET', '/segment-subjects')).json.data.find(
      ({ on }: Json) => on === 'email:received',
    );
  expect(await subject(plain)).toBeUndefined();
  expect(await subject(trusted)).toMatchObject({
    ...{ operators: ['at-least', 'at-most', 'exactly', 'never'], periods: expect.any(Array) },
    details: [{ key: 'email', options: expect.arrayContaining([{ value: news, label: 'News' }]) }],
  });
});

test('an app hears what is not right about a rule', async () => {
  const at = { db, publicUrl: vocator.publicUrl };
  const app = await makeTestApp(at, 'Forms', ['segments.view', 'segments.edit', 'emails.view']);
  const wrong = async (rule: object) => {
    const rules = { match: 'all', rules: [rule] };
    const { status, json } = await app('POST', '/segments', { name: 'Wrong', rules });
    return [status, json.code, ...(json.errors ?? []).map(({ field }: Json) => field)];
  };
  const place = (part: string) => [400, 'segment-rules', `rules.rules.0.${part}`];
  expect(await wrong({ on: 'email:received', is: 'at-least' })).toEqual(place('value'));
  expect(await wrong(received('at-least', 0))).toEqual(place('value'));
  expect(await wrong({ on: 'email:received', is: 'filled' })).toEqual(place('is'));
  const next = { when: { is: 'next' as const, value: 3 } };
  expect(await wrong(received('never', 0, next))).toEqual(place('when'));
  expect(await wrong(received('never', 0, { when: { is: 'last' } }))).toEqual(place('when'));
  const gone = oneOf(crypto.randomUUID());
  expect(await wrong(received('never', 0, gone))).toEqual(place('where.email'));
  const shoes = { shoe: { is: 'any' as const, value: ['red'] } };
  expect((await wrong(received('never', 0, { where: shoes })))[0]).toBe(400);
});

/** As if someone clicked in the last email that this contact got, so many seconds ago. */
async function click(contactId: string, seconds = 3600, more: object = {}) {
  const { id } = await db
    .selectFrom('sentEmails')
    .select('id')
    .where('contactId', '=', contactId)
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();
  const at = new Date(Date.now() - seconds * 1000);
  await db
    .insertInto('emailClicks')
    .values({ sentId: id, number: 1, link: 'https://example.com', at, ...more })
    .execute();
}
const day = 86_400;
const opened = (...more: Parameters<typeof received>): Rule => ({
  ...{ ...received(...more), on: 'email:opened' },
});
const clicked = (...more: Parameters<typeof received>): Rule => ({
  ...{ ...received(...more), on: 'email:clicked' },
});

test('counts who opened, also when only a click says so', async () => {
  const news = await email('News');
  const [open, both, click1, nothing] = [
    await contact('open'),
    await contact('both'),
    await contact('click'),
    await contact('nothing'),
  ];
  const openedAt = new Date(Date.now() - 2 * day * 1000);
  await got(open, news, 9, { opens: 'person', openedAt });
  await got(both, news, 9, { opens: 'person', openedAt });
  await click(both);
  await click(both, 60);
  await got(click1, news, 9, { opens: 'totals' });
  await click(click1);
  await got(nothing, news, 9, { opens: 'person' });

  expect(await fits(opened())).toEqual(['both', 'click', 'open']);
  // Several clicks in one email are still one email.
  expect(await fits(opened('at-least', 2))).toEqual([]);
  expect(await fits(opened('never'))).toEqual(['nothing']);
  expect(await fits(received(), opened('never'))).toEqual(['nothing']);
  // The first time counts, so the click of today does not move an open of two days ago.
  expect(await fits(opened('at-least', 1, { when: { is: 'last', value: 1 } }))).toEqual(['click']);
  await got(open, news, 1, { opens: 'person', openedAt: new Date() });
  expect(await fits(opened('at-least', 2))).toEqual(['open']);
});

test('only counts clicks of people, once it is clear that a person did it', async () => {
  const [news, invoice] = [await email('News'), await email('Invoice', 'service')];
  const [person, program, early, other] = [
    await contact('person'),
    await contact('program'),
    await contact('early'),
    await contact('other'),
  ];
  for (const one of [person, program, early]) {
    await got(one, news);
  }
  await got(other, invoice, 0, { kind: 'service' });
  await click(person, 40 * day);
  await click(person);
  await click(program, 3600, { automatic: true });
  await click(early, 2);
  await click(other);

  expect(await fits(clicked())).toEqual(['other', 'person']);
  expect(await fits(clicked('never'))).toEqual(['early', 'program']);
  expect(await fits(clicked('at-least', 1, oneOf(news)))).toEqual(['person']);
  expect(await fits(clicked('at-least', 1, oneOf('service')))).toEqual(['other']);
  expect(await fits(clicked('at-least', 2))).toEqual([]);
  const recent = { when: { is: 'last' as const, value: 7 } };
  expect(await fits(clicked('at-least', 1, recent))).toEqual(['other']);
  expect(await listed(all(clicked()))).toEqual(['other', 'person']);
});

test('says for which emails it does not find out who opened or clicked', async () => {
  const version = async (name: string, content: object) => {
    const id = await email(name);
    await db
      .insertInto('emailVersions')
      .values([
        { emailId: id, number: 1, content: { opens: 'off', clicks: false }, makerName: 'Ada' },
        { emailId: id, number: 2, content, makerName: 'Ada' },
      ] as never)
      .execute();
    return id;
  };
  const person = await version('Person', { opens: 'person' });
  const totals = await version('Totals', { opens: 'totals', clicks: true });
  // Without a choice of its own, the usual setting counts: opens only in the totals.
  const usual = await version('Usual', {});
  const none = await version('None', { opens: 'person', clicks: false });
  const { subjects } = await ok(admin(`${segments}/about`));
  const unknown = (on: string) =>
    subjects
      .find((subject: Json) => subject.on === on)
      .details[0].options.filter(({ unknown }: Json) => unknown)
      .map(({ value }: Json) => value)
      .toSorted();
  expect(unknown('email:received')).toEqual([]);
  expect(unknown('email:opened')).toEqual([totals, usual].toSorted());
  expect(unknown('email:clicked')).toEqual([none]);
  expect(person).toBeTruthy();
});

test('looks at which link someone clicked', async () => {
  const news = await email('News');
  const [course, home] = [await contact('course'), await contact('home')];
  for (const one of [course, home]) {
    await got(one, news);
  }
  const ceramics = 'https://example.com/Courses/Ceramics?for={{contact:first_name}}';
  await click(course, 3600, { link: ceramics });
  await click(home);
  const link = (part: NonNullable<Rule['where']>[string]) => ({ where: { link: part } });
  const contains = (value: string) => fits(clicked('at-least', 1, link({ is: 'contains', value })));
  expect(await contains('/courses/ceramics')).toEqual(['course']);
  expect(await contains('example.com')).toEqual(['course', 'home']);
  // Nothing in it means something else, as in a pattern.
  expect(await contains('%')).toEqual([]);
  expect(await fits(clicked('at-least', 1, link({ is: 'any', value: [ceramics] })))).toEqual([
    'course',
  ]);
  expect(await fits(clicked('never', 0, link({ is: 'any', value: [ceramics] })))).toEqual(['home']);

  const wrong = (rule: Rule) =>
    refusal(admin(segments, { json: { name: 'No', rules: all(rule) } }));
  expect((await wrong(clicked('never', 0, link({ is: 'contains', value: ' ' }))))[0]).toBe(400);
  expect((await wrong(clicked('never', 0, link({ is: 'any', value: [] }))))[0]).toBe(400);
  expect((await wrong(opened('never', 0, link({ is: 'contains', value: 'x' }))))[0]).toBe(400);
  const part = { where: { email: { is: 'contains' as const, value: 'News' } } };
  expect((await wrong(received('never', 0, part)))[0]).toBe(400);
});

test('finds who received an email and did nothing with it, when Vocator knows that', async () => {
  const news = await email('News');
  const person = { opens: 'person', followsClicks: true };
  for (const [name, more, clicks] of [
    ['nothing', person, []],
    ['open', { ...person, openedAt: new Date() }, []],
    ['click', person, [3600]],
    ['program', person, [-1]],
    ['bounced', { ...person, bouncedAt: new Date() }, []],
    ['totals', { opens: 'totals' }, []],
  ] as [string, object, number[]][]) {
    const id = await contact(name);
    await got(id, news, 5, more);
    for (const seconds of clicks) {
      await click(id, Math.abs(seconds) * 60, { automatic: seconds < 0 });
    }
  }
  await contact('none');
  const not = (what: string, more: Partial<Rule> = {}): Rule => ({
    ...{ on: `email:not-${what}`, is: 'at-least', value: 1, ...more },
  });
  expect(await fits(not('opened'))).toEqual(['nothing', 'program']);
  expect(await fits(not('clicked'))).toEqual(['nothing', 'open', 'program']);
  // The moment is when the email went out.
  expect(await fits(not('opened', { when: { is: 'longer-ago', value: 3 } }))).toHaveLength(2);
  expect(await fits(not('opened', { when: { is: 'last', value: 3 } }))).toEqual([]);
  expect(await listed(all(not('clicked', oneOf(news))))).toEqual(['nothing', 'open', 'program']);
});

test('gives the links in the newest version of emails', async () => {
  const id = await ok(
    admin('/auth/api/emails', { json: { name: 'Links', kind: 'marketing' } }),
  ).then(({ id }) => id as string);
  expect(await ok(admin(`/auth/api/emails/links?emails=${id}`))).toEqual([]);
  expect((await refusal(noEmails(`/auth/api/emails/links?emails=${id}`)))[0]).toBe(403);
  expect((await refusal(admin('/auth/api/emails/links?emails=x')))[0]).toBe(400);
});
