import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import type { PluginRules } from './rule-query.ts';
import type { Rule, RuleGroup } from './rules.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';
import { runUpdates } from './update-segments.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  await db.deleteFrom('segments').execute();
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('contactFields').where('name', 'like', 'my\\_%').execute();
  await db.deleteFrom('activity').execute();
});

const address = '/auth/api/segments';
const all = (...rules: RuleGroup['rules']): RuleGroup => ({ match: 'all', rules });
const any = (...rules: RuleGroup['rules']): RuleGroup => ({ match: 'any', rules });

async function answer(response: Response | Promise<Response>) {
  const { status } = await response;
  const body = await (await response).json();
  if (status >= 400) {
    throw new Error(`${status} ${body.code}`);
  }
  return body;
}
const refusal = async (response: Promise<Response>) => {
  const { status } = await response;
  return [status, (await (await response).json()).code];
};

const contact = async (email: string, json: object = {}): Promise<string> =>
  (await answer(admin('/auth/api/contacts', { json: { email: `${email}@example.com`, ...json } })))
    .id;
const field = async (name: string, type: string, json: object = {}): Promise<string> =>
  (await answer(admin('/auth/api/contact-fields', { json: { name, title: name, type, ...json } })))
    .id;
const segment = async (name: string, rules?: RuleGroup, send = admin): Promise<string> =>
  (await answer(send(address, { json: { name, rules } }))).id;
const change = (id: string, json: object, send = admin) =>
  send(`${address}/${id}`, { method: 'PATCH', json });
const byHand = (id: string, contactId: string, choice: string | null, send = admin) =>
  send(`${address}/${id}/by-hand`, { json: { contactId, choice } });

/** Where the days of these tests are. */
const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

async function update(only?: string, plugins: PluginRules = new Map()) {
  const done = [];
  for await (const one of updateAll(db, plugins, here, only)) {
    done.push(one);
  }
  return done;
}
const nameOf = ({ email }: { email: string }) => email.split('@')[0];
async function people(id: string, show = 'in', send = admin): Promise<string[]> {
  const { people } = await answer(send(`${address}/${id}/people`, { json: { show } }));
  return people.map(nameOf).sort();
}
/** What the timelines say about it, the newest first. */
async function moves(id: string) {
  const moves = await db
    .selectFrom('contactEvents')
    .innerJoin('contacts', 'contacts.id', 'contactId')
    .select(['email', 'kind', 'userName'])
    .where('kind', 'like', 'segment.%')
    .where(sql`details ->> 'segmentId'`, '=', id)
    .orderBy('at', 'desc')
    .execute();
  return moves.map(({ email, kind, userName }) =>
    [nameOf({ email: sure(email) }), kind.split('.')[1], userName && 'by hand']
      .filter(Boolean)
      .join(' '),
  );
}
/** Who fits these rules. */
async function fits(rules: RuleGroup) {
  const id = await segment(crypto.randomUUID(), rules);
  await update(id);
  return people(id);
}

/** The day so many days from now. */
function day(days: number) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const two = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

test('a new segment stays empty until the update, and so do changed rules', async () => {
  await contact('anna', { firstName: 'Anna' });
  await contact('ben', { firstName: 'Ben' });
  const id = await segment('Anna', all({ on: 'contact:first_name', is: 'is', value: 'anna' }));
  expect(await people(id)).toEqual([]);
  expect(await answer(admin(`${address}/${id}`))).toMatchObject({ people: 0, updatedAt: null });

  expect(await update()).toMatchObject([{ name: 'Anna', people: 1, joined: 1, left: 0 }]);
  expect(await people(id)).toEqual(['anna']);
  const updated = await answer(admin(`${address}/${id}`));
  expect(updated).toMatchObject({ people: 1, joined: 1, left: 0 });
  expect(updated.updatedAt > updated.rulesChangedAt).toBe(true);

  await change(id, { rules: all({ on: 'contact:first_name', is: 'is', value: 'Ben' }) });
  expect(await people(id)).toEqual(['anna']);
  const changed = await answer(admin(`${address}/${id}`));
  expect(changed.updatedAt < changed.rulesChangedAt).toBe(true);
  await update();
  expect(await people(id)).toEqual(['ben']);
  expect((await moves(id)).toSorted()).toEqual(['anna joined', 'anna left', 'ben joined']);
});

test('a new name does not make it look as if the rules changed', async () => {
  const rules = all({ on: 'contact:first_name', is: 'is', value: 'Anna' });
  const id = await segment('Anna', rules);
  await update();
  await change(id, { name: 'Everyone called Anna', rules });
  const { updatedAt, rulesChangedAt, name } = await answer(admin(`${address}/${id}`));
  expect(name).toBe('Everyone called Anna');
  expect(updatedAt > rulesChangedAt).toBe(true);
});

test('groups go inside groups', async () => {
  await field('my_orders', 'number');
  await field('my_interests', 'choices', {
    options: ['ceramics', 'glass'].map((value) => ({ label: value, value })),
  });
  const tagged = { addTags: ['Student'] };
  await contact('ceramics', { fields: { country: 'NL', my_interests: ['ceramics'] } });
  await contact('orders', { fields: { country: 'NL', my_orders: 3 } });
  await contact('few', { fields: { country: 'NL', my_orders: 2 } });
  await contact('student', { fields: { country: 'NL', my_orders: 9 }, ...tagged });
  await contact('belgian', { fields: { country: 'BE', my_orders: 9 } });
  const { tags } = await answer(admin(`${address}/about`));
  const student = tags.find(({ name }: Json) => name === 'Student').id;
  const rules = all(
    { on: 'contact:country', is: 'any', value: ['NL'] },
    any(
      { on: 'contact:my_interests', is: 'any', value: ['ceramics'] },
      { on: 'contact:my_orders', is: 'more', value: 2 },
    ),
    { on: 'tags', is: 'any', value: [student], not: true },
  );
  expect(await fits(rules)).toEqual(['ceramics', 'orders']);
});

test('groups go five levels deep, and not further', async () => {
  const rule: Rule = { on: 'contact:email', is: 'filled' };
  const deep = (levels: number): RuleGroup => (levels ? all(deep(levels - 1)) : all(rule));
  await contact('anna');
  expect(await fits(deep(5))).toEqual(['anna']);
  expect((await admin(address, { json: { name: 'Deep', rules: deep(6) } })).status).toBe(400);
});

test.each<[string, Omit<Rule, 'on'>, string[]]>([
  ['text', { is: 'is', value: ' UTRECHT ' }, ['a']],
  ['text', { is: 'is-not', value: 'Utrecht' }, ['b', 'none']],
  ['text', { is: 'contains', value: 'TRE' }, ['a']],
  ['text', { is: 'contains', value: '%' }, ['b']],
  ['text', { is: 'contains-not', value: 'tre' }, ['b', 'none']],
  ['text', { is: 'starts', value: 'utr' }, ['a']],
  ['text', { is: 'ends', value: '%' }, ['b']],
  ['text', { is: 'empty' }, ['none']],
  ['text', { is: 'filled' }, ['a', 'b']],
  ['number', { is: 'is', value: 0 }, ['a']],
  ['number', { is: 'is-not', value: 0 }, ['b', 'none']],
  ['number', { is: 'more', value: 0 }, ['b']],
  ['number', { is: 'less', value: 2.5 }, ['a']],
  ['number', { is: 'between', value: [0, 2.5] }, ['a', 'b']],
  ['number', { is: 'empty' }, ['none']],
  ['yes_no', { is: 'is', value: true }, ['a']],
  ['yes_no', { is: 'is', value: false }, ['b']],
  ['yes_no', { is: 'empty' }, ['none']],
  ['choice', { is: 'any', value: ['x', 'y'] }, ['a', 'b']],
  ['choice', { is: 'none', value: ['x'] }, ['b', 'none']],
  ['choices', { is: 'any', value: ['x', 'z'] }, ['a']],
  ['choices', { is: 'all', value: ['x', 'y'] }, ['a']],
  ['choices', { is: 'none', value: ['x'] }, ['b', 'none']],
  ['choices', { is: 'filled' }, ['a', 'b']],
])('a rule about %s: %j', async (name, rule, expected) => {
  const options = ['x', 'y', 'z'].map((value) => ({ label: value.toUpperCase(), value }));
  await field('my_text', 'text');
  await field('my_number', 'number');
  await field('my_yes_no', 'yes-no');
  await field('my_choice', 'choice', { options });
  await field('my_choices', 'choices', { options });
  const a = { my_text: 'Utrecht', my_number: 0, my_yes_no: true, my_choice: 'x' };
  const b = { my_text: '100%', my_number: 2.5, my_yes_no: false, my_choice: 'y' };
  await contact('a', { fields: { ...a, my_choices: ['x', 'y'] } });
  await contact('b', { fields: { ...b, my_choices: ['y'] } });
  await contact('none');
  expect(await fits(all({ on: `contact:my_${name}`, ...rule }))).toEqual(expected);
});

test('letters with an accent are the same, however they are written', async () => {
  await field('my_text', 'text');
  await contact('one', { fields: { my_text: 'São Paulo'.normalize('NFC') } });
  await contact('two', { fields: { my_text: 'São Paulo'.normalize('NFD') } });
  await contact('three', { fields: { my_text: 'Sao Paulo' } });
  for (const form of ['NFC', 'NFD']) {
    const rule = { on: 'contact:my_text', value: 'SÃO'.normalize(form) };
    expect(await fits(all({ ...rule, is: 'starts' }))).toEqual(['one', 'two']);
    expect(await fits(all({ ...rule, is: 'contains-not' }))).toEqual(['three']);
  }
});

test.each<[Omit<Rule, 'on'>, number[]]>([
  [{ is: 'today' }, [0]],
  [{ is: 'last', value: 2 }, [-2, 0]],
  [{ is: 'next', value: 2 }, [0, 2]],
  [{ is: 'longer-ago', value: 2 }, [-3]],
  [{ is: 'on', value: day(2) }, [2]],
  [{ is: 'before', value: day(0) }, [-3, -2]],
  [{ is: 'after', value: day(0) }, [2, 3]],
  [{ is: 'between', value: [day(-2), day(2)] }, [-2, 0, 2]],
])('a rule about a day and about a moment: %j', async (rule, expected) => {
  await field('my_day', 'date');
  await field('my_moment', 'date-time');
  for (const days of [-3, -2, 0, 2, 3]) {
    const late = new Date(`${day(days)}T23:30:00`).toISOString();
    await contact(`day${days}`, { fields: { my_day: day(days), my_moment: late } });
  }
  await contact('none');
  const names = expected.map((days) => `day${days}`).sort();
  expect(await fits(all({ on: 'contact:my_day', ...rule }))).toEqual(names);
  expect(await fits(all({ on: 'contact:my_moment', ...rule }))).toEqual(names);
});

test('a birthday counts in every year', async () => {
  const born = (days: number) => `1980${day(days).slice(4)}`;
  // 1980 had a February 29, so any day of this year is in it.
  await contact('today', { fields: { birthdate: born(0) } });
  await contact('soon', { fields: { birthdate: born(5) } });
  await contact('later', { fields: { birthdate: born(20) } });
  const on = 'contact:birthdate';
  expect(await fits(all({ on, is: 'yearly-today' }))).toEqual(['today']);
  expect(await fits(all({ on, is: 'yearly-next', value: 7 }))).toEqual(['soon', 'today']);
});

test('rules about the owner, when someone was added, and the last activity', async () => {
  const { user } = await answer(admin('/auth/api/session'));
  await contact('mine', { ownerId: user.id });
  const old = await contact('old');
  const year = new Date(Date.now() - 365 * 86_400_000);
  await db
    .updateTable('contacts')
    .set({ createdAt: year, activeAt: year })
    .where('id', '=', old)
    .execute();
  expect(await fits(all({ on: 'owner', is: 'any', value: [user.id] }))).toEqual(['mine']);
  expect(await fits(all({ on: 'owner', is: 'empty' }))).toEqual(['old']);
  expect(await fits(all({ on: 'added', is: 'last', value: 7 }))).toEqual(['mine']);
  expect(await fits(all({ on: 'activity', is: 'longer-ago', value: 90 }))).toEqual(['old']);
  expect(await fits(all({ on: 'activity', is: 'empty' }))).toEqual(['mine']);
});

test('rules about tags', async () => {
  await contact('both', { addTags: ['One', 'Two'] });
  await contact('one', { addTags: ['One'] });
  await contact('none');
  const { tags } = await answer(admin(`${address}/about`));
  const value = ['One', 'Two'].map((name) => tags.find((tag: Json) => tag.name === name).id);
  expect(await fits(all({ on: 'tags', is: 'any', value }))).toEqual(['both', 'one']);
  expect(await fits(all({ on: 'tags', is: 'all', value }))).toEqual(['both']);
  expect(await fits(all({ on: 'tags', is: 'none', value }))).toEqual(['none']);
  expect(await fits(all({ on: 'tags', is: 'empty' }))).toEqual(['none']);
});

test('a segment about another one is updated after it', async () => {
  await contact('anna', { firstName: 'Anna' });
  await contact('ben', { firstName: 'Ben' });
  // The name comes first in the alphabet, but it needs the other one.
  const source = await segment('Z', all({ on: 'contact:first_name', is: 'is', value: 'Anna' }));
  const id = await segment('A', all({ on: 'segment', is: 'none', value: [source] }));
  expect((await update(id)).map(({ name }) => name)).toEqual(['Z', 'A']);
  expect(await people(id)).toEqual(['ben']);

  const circle = { rules: all({ on: 'segment', is: 'any', value: [id] }) };
  expect(await refusal(change(source, circle))).toEqual([400, 'segment-circle']);
  expect(await refusal(change(id, circle))).toEqual([400, 'segment-circle']);
  const remove = (id: string) => admin(`${address}/${id}`, { method: 'DELETE' });
  expect(await refusal(remove(source))).toEqual([409, 'segment-in-use']);
  expect(await answer(admin(`${address}/${source}/use`))).toEqual({
    segments: [{ id, name: 'A' }],
  });
  await answer(remove(id));
  await answer(remove(source));
});

test('who is added or removed by hand stays that way', async () => {
  const anna = await contact('anna', { firstName: 'Anna' });
  const ben = await contact('ben', { firstName: 'Ben' });
  const id = await segment('Anna', all({ on: 'contact:first_name', is: 'is', value: 'Anna' }));
  await update();
  await answer(byHand(id, anna, 'out'));
  await answer(byHand(id, ben, 'in'));
  await answer(byHand(id, ben, 'in'));
  expect(await people(id)).toEqual(['ben']);
  await update();
  expect(await people(id)).toEqual(['ben']);
  expect(await people(id, 'added')).toEqual(['ben']);
  expect(await people(id, 'removed')).toEqual(['anna']);
  expect(await moves(id)).toEqual(['ben joined by hand', 'anna left by hand', 'anna joined']);
  expect(await answer(admin(`${address}/of/${anna}`))).toMatchObject([
    { name: 'Anna', joinedAt: null, included: false, chosenBy: expect.any(String) },
  ]);

  await answer(byHand(id, anna, null));
  await answer(byHand(id, ben, null));
  expect(await people(id)).toEqual(['ben']);
  await update();
  expect(await people(id)).toEqual(['anna']);
});

test('a segment without rules only has people who were added by hand', async () => {
  const anna = await contact('anna');
  await contact('ben');
  const id = await segment('By hand');
  await answer(byHand(id, anna, 'in'));
  await update();
  expect(await people(id)).toEqual(['anna']);
});

test('remembers how many people were in it over time', async () => {
  const [one] = [await contact('one'), await contact('two')];
  const id = await segment('Over time', all({ on: 'added', is: 'last', value: 1 }));
  const history = () => answer(admin(`${address}/${id}/history`));
  /** The numbers of all periods together, and the last one. */
  async function sums() {
    const { points } = await history();
    const sum = (what: string) => points.reduce((sum: number, point: Json) => sum + point[what], 0);
    return [points.at(-1).people, sum('joined'), sum('left')];
  }
  expect(await history()).toEqual({ unit: 'hour', points: [] });
  await update();
  expect(await sums()).toEqual([2, 2, 0]);
  await update();
  expect(await db.selectFrom('segmentCounts').select('people').execute()).toHaveLength(1);

  await byHand(id, one, 'out');
  await contact('three');
  await update();
  expect(await sums()).toEqual([2, 3, 1]);
});

test('the graph has a point for every day, week or month, also when nothing changed', async () => {
  const id = await segment('Long ago');
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
  const add = (days: number, people: number, joined: number, left: number) =>
    db
      .insertInto('segmentCounts')
      .values({ segmentId: id, at: ago(days), people, joined, left })
      .execute();
  const history = () => answer(admin(`${address}/${id}/history`));
  await add(10, 100, 100, 0);
  await add(5, 103, 5, 2);
  await add(5.001, 100, 1, 1);
  const { unit, points } = await history();
  expect(unit).toBe('day');
  expect(points).toHaveLength(11);
  expect(points[0]).toEqual({
    ...{ at: ago(10).toISOString().slice(0, 10), people: 100, joined: 100, left: 0 },
  });
  expect(points[4]).toMatchObject({ people: 100, joined: 0, left: 0 });
  expect(points.at(-1)).toMatchObject({ people: 103, joined: 0, left: 0 });
  const total = (what: string) => points.reduce((sum: number, one: Json) => sum + one[what], 0);
  expect([total('joined'), total('left')]).toEqual([106, 3]);

  await add(200, 90, 90, 0);
  const weeks = await history();
  expect(weeks.unit).toBe('week');
  expect(weeks.points.length).toBeLessThanOrEqual(30);
  expect(new Date(weeks.points[1].at).getUTCDay()).toBe(1);
  await add(3000, 10, 10, 0);
  const months = await history();
  expect(months.unit).toBe('month');
  expect(months.points.length).toBeLessThanOrEqual(100);
  expect(months.points[1].at).toMatch(/-01$/);
});

test('knows how many people have an email address and a phone number', async () => {
  const both = await contact('both', { phone: '1' });
  const phone = await contact('phone', { email: null, externalId: 'phone', phone: '2' });
  await contact('email');
  const id = await segment('Reachable', all({ on: 'added', is: 'last', value: 1 }));
  async function numbers() {
    const { people, withEmail, withPhone } = await answer(admin(`${address}/${id}`));
    expect(await answer(admin(address))).toMatchObject([{ id, people, withEmail, withPhone }]);
    return [people, withEmail, withPhone];
  }
  expect(await numbers()).toEqual([0, 0, 0]);
  await update();
  expect(await numbers()).toEqual([3, 2, 2]);

  // Between two updates, they follow what someone does by hand.
  for (const again of ['out', 'out']) {
    await byHand(id, phone, again);
  }
  expect(await numbers()).toEqual([2, 2, 1]);
  await byHand(id, phone, 'in');
  expect(await numbers()).toEqual([3, 2, 2]);
  await admin(`/auth/api/contacts/${both}`, { method: 'DELETE' });
  expect(await numbers()).toEqual([2, 1, 1]);
  await update();
  expect(await numbers()).toEqual([2, 1, 1]);
});

test('an anonymous contact is in no segment', async () => {
  const { id: visitor } = await db
    .insertInto('contacts')
    .values({ firstName: 'Anna' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const id = await segment('Anna', all({ on: 'contact:first_name', is: 'filled' }));
  await update();
  expect(await people(id)).toEqual([]);
  expect(await refusal(byHand(id, visitor, 'in'))).toEqual([404, 'no-contact']);
});

test('nothing about a deleted contact stays', async () => {
  const anna = await contact('anna');
  const id = await segment('Everyone', all({ on: 'contact:email', is: 'filled' }));
  await update();
  await answer(byHand(id, anna, 'in'));
  await answer(admin(`/auth/api/contacts/${anna}`, { method: 'DELETE' }));
  expect(await moves(id)).toEqual([]);
  expect(await db.selectFrom('segmentChoices').selectAll().execute()).toEqual([]);
});

test('a copy has the rules and the choices by hand, and nobody in it yet', async () => {
  const anna = await contact('anna');
  const id = await segment('One', all({ on: 'contact:email', is: 'empty' }));
  await answer(byHand(id, anna, 'in'));
  const copy = await answer(admin(`${address}/${id}/copy`, { json: { name: 'Two' } }));
  expect(await people(copy.id)).toEqual([]);
  await update();
  expect(await people(copy.id)).toEqual(['anna']);
  // The rules did not do this.
  const who = (await answer(admin('/auth/api/session'))).user.name;
  expect((await told(anna))[0]).toBe(`segment.joined Two user ${who}`);
  const taken = admin(`${address}/${id}/copy`, { json: { name: 'two' } });
  expect(await refusal(taken)).toEqual([409, 'segment-name-taken']);
});

test.each<[string, RuleGroup]>([
  ['an unknown field', all({ on: 'contact:nothing', is: 'filled' })],
  ['an operator of another type', all({ on: 'contact:email', is: 'more', value: 1 })],
  ['no value', all({ on: 'contact:email', is: 'is' })],
  ['an empty value', all({ on: 'contact:email', is: 'is', value: ' ' })],
  ['a value too many', all({ on: 'contact:email', is: 'filled', value: 'x' })],
  ['no such option', all({ on: 'contact:country', is: 'any', value: ['XX'] })],
  ['no such day', all({ on: 'added', is: 'on', value: '2026-02-30' })],
  ['the future of the past', all({ on: 'added', is: 'next', value: 3 })],
  ['an empty group', all(all())],
  ['"or not"', any({ on: 'tags', is: 'empty' }, { on: 'tags', is: 'empty', not: true })],
  ['a tag that is no id', all({ on: 'tags', is: 'any', value: ['Student'] })],
  ['too many rules', all(...Array(200).fill(all(...Array(2).fill({ on: 'tags', is: 'empty' }))))],
])('refuses rules with %s', async (_what, rules) => {
  expect(await refusal(admin(address, { json: { name: 'Wrong', rules } }))).toEqual([
    400,
    'segment-rules',
  ]);
});

test('a sensitive field stays closed for who may not see it, also through another segment', async () => {
  await field('my_health', 'text', { sensitive: true });
  const anna = await contact('anna', { fields: { my_health: 'good' } });
  const rules = all({ on: 'contact:my_health', is: 'filled' });
  const id = await segment('Healthy', rules);
  const around = await segment('Around', all({ on: 'segment', is: 'any', value: [id] }));
  await update();
  const editor = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'segments.view': 'all', 'segments.edit': 'all' },
  });
  const about = await answer(editor(`${address}/about`));
  expect(about.subjects.map(({ on }: Json) => on)).not.toContain('contact:my_health');
  expect(about.segments).toEqual([]);
  expect(await answer(editor(`/auth/api/segments/of/${anna}`))).toEqual([]);
  const refused = [403, 'not-allowed'];
  expect(await refusal(editor(address, { json: { name: 'Mine', rules } }))).toEqual(refused);
  for (const one of [id, around]) {
    expect(await answer(editor(`${address}/${one}`))).toMatchObject({
      ...{ closed: true, rules: null, people: 1 },
    });
    const through = { name: 'Mine', rules: all({ on: 'segment', is: 'any', value: [one] }) };
    expect(await refusal(editor(address, { json: through }))).toEqual(refused);
    expect(await refusal(change(one, { name: 'Mine' }, editor))).toEqual(refused);
    expect(await refusal(byHand(one, anna, 'out', editor))).toEqual(refused);
    expect(await refusal(editor(`${address}/${one}/people`, { json: {} }))).toEqual(refused);
    const copy = editor(`${address}/${one}/copy`, { json: { name: 'Mine' } });
    expect(await refusal(copy)).toEqual(refused);
  }
});

test('without contacts, someone sees how many people there are, and not who', async () => {
  const anna = await contact('anna');
  const id = await segment('Everyone', all({ on: 'contact:email', is: 'filled' }));
  await update();
  const viewer = await vocator.logInWithRole({ 'segments.view': 'all', 'segments.edit': 'all' });
  expect(await answer(viewer(address))).toMatchObject([{ name: 'Everyone', people: 1 }]);
  const refused = [403, 'not-allowed'];
  expect(await refusal(viewer(`${address}/${id}/people`, { json: {} }))).toEqual(refused);
  expect(await refusal(viewer(`${address}/of/${anna}`))).toEqual(refused);
  expect(await refusal(byHand(id, anna, 'out', viewer))).toEqual(refused);

  const own = await vocator.logInWithRole({ 'segments.edit': 'all', 'contacts.view': 'own' });
  expect(await people(id, 'in', own).catch(String)).toContain('403');
  const reader = await vocator.logInWithRole({ 'segments.view': 'all', 'contacts.view': 'own' });
  expect(await people(id, 'in', reader)).toEqual([]);
  expect(await refusal(change(id, { name: 'Mine' }, reader))).toEqual(refused);
  expect(await refusal(reader(`${address}/${id}`, { method: 'DELETE' }))).toEqual(refused);
});

test('a field and an option stay while a segment uses them', async () => {
  const options = ['x', 'y'].map((value) => ({ label: value, value }));
  const own = await field('my_choice', 'choice', { options });
  const rules = all(any({ on: 'contact:my_choice', is: 'any', value: ['x'] }));
  const id = await segment('Choice', rules);
  const at = `/auth/api/contact-fields/${own}`;
  expect(await answer(admin(`${at}/use`))).toMatchObject({
    ...{ total: 1, segments: [{ id, name: 'Choice' }] },
  });
  expect(await refusal(admin(at, { method: 'DELETE' }))).toEqual([409, 'field-in-use']);
  const without = (value: string) =>
    admin(at, {
      method: 'PATCH',
      json: { options: options.filter((option) => option.value !== value), replace: { x: 'y' } },
    });
  expect(await refusal(without('x'))).toEqual([409, 'option-in-segment']);
  await answer(without('y'));
  await change(id, { rules: all() });
  await answer(admin(at, { method: 'DELETE' }));
});

test('rules of a plugin count, and without the plugin the people stay', async () => {
  const anna = await contact('anna');
  await contact('ben');
  const subject = {
    ...{ on: 'shop:orders', kind: 'number' as const, title: 'Orders', titles: {}, options: [] },
    sensitive: false,
  };
  const { sql } = await import('kysely');
  const plugins: PluginRules = new Map([
    [
      'shop:orders',
      { subject, value: (id) => sql`select case when ${id} = ${anna}::uuid then 3 end` },
    ],
  ]);
  const rules = all({ on: 'shop:orders', is: 'more', value: 2 });
  const { id } = await db
    .insertInto('segments')
    .values({ name: 'Orders', rules: JSON.stringify(rules) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await update(undefined, plugins);
  expect(await people(id)).toEqual(['anna']);
  expect(await update()).toEqual([
    { id, name: 'Orders', problem: 'unknown-rule', rule: 'shop:orders' },
  ]);
  expect(await people(id)).toEqual(['anna']);
});

/** What someone reads about segments on the page of a contact. */
async function told(contactId: string, send = admin) {
  const { events } = await answer(send(`/auth/api/contacts/${contactId}/events?only=segments`));
  return events.map(({ kind, userName, details }: Json) =>
    [kind, details.segment, details.cause, userName].filter(Boolean).join(' '),
  );
}

test('the timeline of a contact says that they joined and left, also when the segment is gone', async () => {
  const anna = await contact('anna', { firstName: 'Anna' });
  const id = await segment('Anna', all({ on: 'contact:first_name', is: 'is', value: 'Anna' }));
  await update();
  await update();
  expect(await told(anna)).toEqual(['segment.joined Anna rules']);
  const who = (await answer(admin('/auth/api/session'))).user.name;
  await answer(byHand(id, anna, 'out'));
  await change(id, { name: 'Other name' });
  await answer(admin(`${address}/${id}`, { method: 'DELETE' }));
  expect(await told(anna)).toEqual([`segment.left Anna user ${who}`, 'segment.joined Anna rules']);
  const role = { 'contacts.view': 'all', 'contacts.edit': 'all' } as const;
  expect(await told(anna, await vocator.logInWithRole(role))).toEqual([]);
});

test('the timeline does not give a sensitive field away, also later', async () => {
  await field('my_health', 'text', { sensitive: true });
  const anna = await contact('anna', { fields: { my_health: 'good' } });
  const rules = all({ on: 'contact:my_health', is: 'filled' });
  const open = await segment('Everyone', all({ on: 'contact:email', is: 'filled' }));
  const changed = await segment('Was healthy', rules);
  const deleted = await segment('Healthy', all({ on: 'contact:email', is: 'filled' }));
  await update();
  // It was about something else when anna joined, so only the rules of now say that it is sensitive.
  await change(deleted, { rules });
  const role = { 'contacts.view': 'all', 'segments.view': 'all' } as const;
  const viewer = await vocator.logInWithRole(role);
  expect(await told(anna, viewer)).toEqual(['segment.joined Everyone rules']);
  await change(changed, { rules: all({ on: 'contact:email', is: 'filled' }) });
  await answer(admin(`${address}/${deleted}`, { method: 'DELETE' }));
  expect(await told(anna, viewer)).toEqual(['segment.joined Everyone rules']);
  expect(await told(anna)).toHaveLength(3);
  expect(open).toBeTruthy();
});

test('two updates at the same time do not get in the way of each other', async () => {
  await Promise.all(Array.from({ length: 5 }, (_, index) => contact(`person${index}`)));
  const id = await segment('Everyone', all({ on: 'contact:email', is: 'filled' }));
  await Promise.all([update(), update(), update()]);
  expect(await people(id)).toHaveLength(5);
  expect(await moves(id)).toHaveLength(5);
});

test('the command says how many people joined and left, and nothing about them', async () => {
  const lines: string[] = [];
  const log = { ...console, log: (line: string) => lines.push(line), error: console.error };
  expect(await runUpdates(db, undefined, log)).toBe(true);
  await contact('anna');
  await segment('Everyone', all({ on: 'contact:email', is: 'filled' }));
  expect(await runUpdates(db, 'everyone', log)).toBe(true);
  expect(lines).toEqual(['There are no segments yet.', 'Everyone: 1 in it, 1 joined, 0 left']);
  await expect(runUpdates(db, 'Nothing', log)).rejects.toThrow('There is no segment "Nothing".');
});

test('the activity log says which segment, and who did it', async () => {
  const id = await segment('One');
  await change(id, { name: 'Two' });
  await answer(admin(`${address}/${id}/copy`, { json: { name: 'Three' } }));
  await answer(admin(`${address}/${id}`, { method: 'DELETE' }));
  const entries = await db.selectFrom('activity').select(['kind', 'subjectName']).orderBy('at');
  expect(
    (await entries.execute()).map(({ kind, subjectName }) => `${kind} ${subjectName}`),
  ).toEqual([
    'segment.made One',
    'segment.changed Two',
    'segment.copied Three',
    'segment.deleted Two',
  ]);
});
