import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Rule, RuleGroup } from './rules.ts';
import { changePoints } from './score-points.ts';
import { updateAll } from './segment-updates.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let donor: Json;
/** The IDs of the levels of Donor, from low to high. */
let levels: Record<'low' | 'medium' | 'high', string>;
let people: Record<string, string>;

const auth = '/auth/api';
async function answer(response: Promise<Response>) {
  const { ok, status } = await response;
  const text = await (await response).text();
  if (!ok) {
    throw new Error(`${status} ${text}`);
  }
  return JSON.parse(text);
}
const refusal = async (response: Promise<Response>) => {
  const { status } = await response;
  return [status, (await (await response).json()).code];
};

const points = {
  ...{ zero: undefined, 'set-to-zero': 0, below: -5, nineteen: 19, twenty: 20 },
  ...{ 'forty-nine': 49, fifty: 50, hundred: 100, 'left-out': undefined },
};

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  for (const table of ['campaigns', 'segments', 'contacts'] as const) {
    await db.deleteFrom(table).execute();
  }
  await db.deleteFrom('scores').where('name', '<>', 'engagement').execute();
  await answer(admin(`${auth}/scores`, { json: { title: 'Donor', name: 'donor' } }));
  donor = sure((await answer(admin(`${auth}/scores`))).scores[1]);
  const [low, medium, high] = donor.levels.map(({ id }: Json) => id);
  levels = { low, medium, high };
  people = {};
  for (const [name, count] of Object.entries(points)) {
    const json = { email: `${name}@example.com` };
    const { id } = await answer(admin(`${auth}/contacts`, { json }));
    people[name] = id;
    if (count !== undefined) {
      await give(id, count === 0 ? 5 : count);
      await give(id, count);
    }
  }
  const json = { leftOut: true };
  const path = `${auth}/contacts/${people['left-out']}/scores/left-out`;
  await answer(admin(path, { method: 'PUT', json }));
  // An anonymous contact.
  await db.insertInto('contacts').defaultValues().execute();
});

const give = (contact: string, set: number) =>
  db
    .transaction()
    .execute((transaction) =>
      changePoints(transaction, contact, [{ scoreId: donor.id, set }], 'UTC'),
    );
const all = (...rules: RuleGroup['rules']): RuleGroup => ({ match: 'all', rules });
const search = (json: object, send = admin) => send(`${auth}/contacts/search`, { json });
const nameOf = ({ email }: Json) => email?.split('@')[0] ?? 'anonymous';
/** Everyone who fits, with the anonymous contacts too when they would. */
const fits = async (...rules: RuleGroup['rules']): Promise<string[]> =>
  (await answer(search({ rules: all(...rules), anonymous: true }))).contacts.map(nameOf).toSorted();
const byPoints = (is: Rule['is'], value: Rule['value']) => ({ on: 'score:donor', is, value });
const byLevel = (is: 'any' | 'none', ...chosen: (keyof typeof levels)[]) => ({
  ...{ on: 'level:donor', is },
  value: chosen.map((level) => levels[level]),
});
const everyone = Object.keys(points)
  .filter((name) => name !== 'left-out')
  .toSorted();
const but = (...names: string[]) => everyone.filter((name) => !names.includes(name));

const segment = async (rules: RuleGroup, name = 'Donors'): Promise<string> =>
  (await answer(admin(`${auth}/segments`, { json: { name, rules } }))).id;
async function inSegment(id: string): Promise<string[]> {
  for await (const _ of updateAll(db, new Map(), 'UTC')) {
    // The update does the work.
  }
  const { people } = await answer(admin(`${auth}/segments/${id}/people`, { json: {} }));
  return people.map(nameOf).toSorted();
}
const levelsNow = (...least: number[]) =>
  donor.levels.map(({ id, title }: Json, place: number) => ({
    ...{ id, title, least: place ? least[place - 1] : null },
  }));
const patch = (json: object) => admin(`${auth}/scores/${donor.id}`, { method: 'PATCH', json });

test('a rule about points counts someone without points as zero', async () => {
  expect(await fits(byPoints('is', 0))).toEqual(['set-to-zero', 'zero']);
  expect(await fits(byPoints('is', 20))).toEqual(['twenty']);
  expect(await fits(byPoints('is', 1.5))).toEqual([]);
  expect(await fits(byPoints('is-not', 20))).toEqual(but('twenty'));
  expect(await fits(byPoints('is-not', 1.5))).toEqual(everyone);
  expect(await fits(byPoints('more', 49))).toEqual(['fifty', 'hundred']);
  expect(await fits(byPoints('more', 49.5))).toEqual(['fifty', 'hundred']);
  expect(await fits(byPoints('more', -1))).toEqual(but('below'));
  expect(await fits(byPoints('less', 0))).toEqual(['below']);
  expect(await fits(byPoints('less', 20))).toEqual(['below', 'nineteen', 'set-to-zero', 'zero']);
  expect(await fits(byPoints('between', [20, 50]))).toEqual(['fifty', 'forty-nine', 'twenty']);
  expect(await fits(byPoints('between', [-10, 0]))).toEqual(['below', 'set-to-zero', 'zero']);
  // More than any score can have.
  expect(await fits(byPoints('more', 1e15))).toEqual([]);
  expect(await fits(byPoints('less', 1e15))).toEqual(everyone);
});

test('a rule about a level has everyone with the points of it', async () => {
  const low = ['below', 'nineteen', 'set-to-zero', 'zero'];
  expect(await fits(byLevel('any', 'low'))).toEqual(low);
  expect(await fits(byLevel('any', 'medium'))).toEqual(['forty-nine', 'twenty']);
  expect(await fits(byLevel('any', 'high'))).toEqual(['fifty', 'hundred']);
  expect(await fits(byLevel('any', 'high', 'low'))).toEqual(but('forty-nine', 'twenty'));
  expect(await fits(byLevel('any', 'low', 'medium', 'high'))).toEqual(everyone);
  expect(await fits(byLevel('none', 'high'))).toEqual(but('fifty', 'hundred'));
  expect(await fits(byLevel('none', 'low', 'medium', 'high'))).toEqual([]);
  expect(await fits(byLevel('any', 'low'), byPoints('less', 0))).toEqual(['below']);
});

test('"and not" has everyone else, also who has no scores', async () => {
  expect(await fits({ ...byLevel('any', 'high'), not: true })).toEqual(
    [...but('fifty', 'hundred'), 'anonymous', 'left-out'].toSorted(),
  );
});

test('a segment keeps its level when that gets another name or limit', async () => {
  const id = await segment(all(byLevel('any', 'high')));
  expect(await inSegment(id)).toEqual(['fifty', 'hundred']);
  const other = levelsNow(20, 100);
  other[2].title = 'Major donor';
  const tried = await answer(
    admin(`${auth}/scores/${donor.id}/levels/try`, { json: { levels: other } }),
  );
  expect(tried).toEqual({ contacts: 1, segments: [{ id, name: 'Donors' }] });
  await answer(patch({ levels: other }));
  const saved = await answer(admin(`${auth}/segments/${id}`));
  expect(saved.rules).toEqual(all(byLevel('any', 'high')));
  expect(await inSegment(id)).toEqual(['hundred']);
  await give(sure(people.zero), 150);
  expect(await inSegment(id)).toEqual(['hundred', 'zero']);
});

test('a score and a level stay while a segment has a rule about them', async () => {
  const id = await segment(all(byLevel('any', 'medium')));
  const path = `${auth}/scores/${donor.id}`;
  expect(await answer(admin(`${path}/use`))).toEqual({
    uses: [{ type: 'segment', id, name: 'Donors', how: 'keeps' }],
    hidden: { keeps: 0, rule: 0, changes: 0 },
  });
  const [low, , high] = levelsNow(20, 50);
  expect(await refusal(patch({ levels: [low, high] }))).toEqual([409, 'level-in-use']);
  expect(await refusal(admin(`${path}/levels/try`, { json: { levels: [low, high] } }))).toEqual([
    409,
    'level-in-use',
  ]);
  expect(await refusal(admin(path, { method: 'DELETE' }))).toEqual([409, 'score-in-use']);
  await answer(admin(`${auth}/segments/${id}`, { method: 'DELETE' }));
  await answer(patch({ levels: [low, high] }));
  await answer(admin(path, { method: 'DELETE' }));
});

test('a segment in the bin does not keep a score, and says what is gone after it is back', async () => {
  const levelled = await segment(all(byLevel('any', 'medium')), 'Medium donors');
  const counted = await segment(all(byPoints('more', 10)), 'Donors');
  for (const id of [levelled, counted]) {
    await answer(admin(`${auth}/segments/${id}`, { method: 'DELETE' }));
  }
  const path = `${auth}/scores/${donor.id}`;
  expect(await answer(admin(`${path}/use`))).toMatchObject({ uses: [] });
  const [low, , high] = levelsNow(20, 50);
  const tried = await answer(admin(`${path}/levels/try`, { json: { levels: [low, high] } }));
  expect(tried.segments).toEqual([]);
  await answer(patch({ levels: [low, high] }));

  const restore = (id: string) =>
    answer(admin(`${auth}/bin/segment/${id}/restore`, { method: 'POST', json: {} }));
  const broken = async () =>
    (await answer(admin(`${auth}/segments`)))
      .filter(({ broken }: Json) => broken)
      .map(({ name }: Json) => name);
  await restore(levelled);
  expect(await broken()).toEqual(['Medium donors']);
  expect(await inSegment(levelled)).toEqual([]);

  // Without the level there is no rule about the score any more that counts, but the segment has one.
  expect(await refusal(admin(path, { method: 'DELETE' }))).toEqual([409, 'score-in-use']);
  await answer(admin(`${auth}/segments/${levelled}`, { method: 'DELETE' }));
  await answer(admin(path, { method: 'DELETE' }));
  await restore(counted);
  expect(await broken()).toEqual(['Donors']);
  expect(await inSegment(counted)).toEqual([]);
});

test('a rule needs a level that is there', async () => {
  const rules = all({ on: 'level:donor', is: 'any', value: [crypto.randomUUID()] });
  const json = { name: 'Gone', rules };
  expect(await refusal(admin(`${auth}/segments`, { json }))).toEqual([400, 'segment-rules']);
});

test('the list shows the points and can be in the order of them', async () => {
  const inOrder = async (json: object) =>
    (await answer(search({ sort: 'score:donor', ...json }))).contacts.map(nameOf);
  const down = ['hundred', 'fifty', 'forty-nine', 'twenty', 'nineteen'];
  const none = ['set-to-zero', 'zero'];
  expect(await inOrder({ down: true })).toEqual([...down, ...none, 'below', 'left-out']);
  expect(await inOrder({ down: false })).toEqual([
    ...['below', ...none.toReversed(), ...down.toReversed()],
    'left-out',
  ]);
  const { contacts } = await answer(search({ sort: 'score:donor' }));
  const scoresOf = (name: string) => contacts.find((one: Json) => nameOf(one) === name).scores;
  expect(scoresOf('fifty')).toEqual({ donor: 50 });
  expect(scoresOf('zero')).toEqual({});
  expect(scoresOf('left-out')).toBeNull();
  expect(await refusal(search({ sort: 'score:gone' }))).toEqual([404, 'no-score']);
});

test('an export has the points and the level, in the order of the list', async () => {
  const id = (what: string) => ({ id: what, title: what });
  const json = {
    ...{ target: {}, order: { sort: 'score:donor', down: true } },
    columns: ['email', 'score:donor', 'level:donor'].map(id),
  };
  const file = await (await admin(`${auth}/contacts/export`, { json })).text();
  const lines = file.trim().split('\r\n').slice(1);
  expect(lines[0]).toBe('"hundred@example.com","100","High"');
  expect(lines).toContain('"zero@example.com","0","Low"');
  expect(lines.at(-2)).toBe('"below@example.com","-5","Low"');
  expect(lines.at(-1)).toBe('"left-out@example.com","",""');
  expect(
    await refusal(
      admin(`${auth}/contacts/export`, { json: { ...json, columns: [id('score:gone')] } }),
    ),
  ).toEqual([404, 'no-score']);
});

test('someone who may not see scores finds nothing about them', async () => {
  const id = await segment(all(byLevel('any', 'high')));
  const send = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'contacts.export': 'all' },
    ...{ 'segments.view': 'all', 'segments.edit': 'all', 'campaigns.view': 'all' },
  });
  expect(await answer(send(`${auth}/contacts/about`))).not.toHaveProperty('scores');
  expect((await answer(search({}, send))).contacts[0]).not.toHaveProperty('scores');
  expect(await refusal(search({ sort: 'score:donor' }, send))).toEqual([403, 'not-allowed']);
  const rules = all(byPoints('more', 10));
  expect(await refusal(search({ rules }, send))).toEqual([403, 'not-allowed']);
  const columns = ['level:donor'].map((id) => ({ id, title: id }));
  expect(await refusal(send(`${auth}/contacts/export`, { json: { target: {}, columns } }))).toEqual(
    [403, 'not-allowed'],
  );
  for (const about of ['contacts/filters', 'segments/about', 'campaigns/about']) {
    const { subjects } = await answer(send(`${auth}/${about}`));
    const ours = subjects.filter(({ on }: Json) => /^(score|level):/.test(on));
    expect(ours).toHaveLength(4);
    for (const subject of ours) {
      expect(subject).toMatchObject({ closed: true, title: '', options: [] });
      expect(subject).not.toHaveProperty('score');
    }
  }
  // A rule that was there already can stay, next to a new one.
  const city = { on: 'contact:city', is: 'is' as const, value: 'Utrecht' };
  const change = (rules: RuleGroup) =>
    send(`${auth}/segments/${id}`, { method: 'PATCH', json: { rules } });
  await answer(change(all(byLevel('any', 'high'), city)));
  expect(await refusal(change(all(byLevel('any', 'low'), city)))).toEqual([403, 'not-allowed']);
});

test('a campaign uses the same rules to choose a path, to wait and to leave', async () => {
  const path = `${auth}/campaigns`;
  const json = { name: 'Thanks', start: { type: 'segment' } };
  const { id } = await answer(admin(path, { json }));
  const { revision, draft } = await answer(admin(`${path}/${id}`));
  const start = { type: 'segment', segment: await segment(all(byPoints('more', 1000)), 'Start') };
  const split = (rules: RuleGroup) => ({
    ...{ id: 'split', type: 'split', settings: { paths: [{ id: 'high', rules }] } },
    paths: ['high', 'else'].map((id) => ({ id, steps: [] })),
  });
  const high = all(byLevel('any', 'high'));
  const until = {
    ...{ for: 'contact', rules: all(byPoints('more', 200)) },
    ...{ amount: 1, unit: 'days' },
  };
  const content = {
    ...draft,
    ...{ start, exits: all(byPoints('less', 0)) },
    steps: [
      {
        ...{ id: 'until', type: 'until', settings: until },
        paths: [
          { id: 'happened', steps: [split(high)] },
          { id: 'else', steps: [] },
        ],
      },
    ],
  };
  const save = async (content: object, from: string) => {
    const to = crypto.randomUUID().replaceAll('-', '');
    const saved = { content, from: [from], to };
    return { to, ...(await answer(admin(`${path}/${id}`, { method: 'PUT', json: saved }))) };
  };
  const saved = await save(content, revision);
  expect(saved.problems).toEqual([]);
  await answer(admin(`${path}/${id}/live`, { json: { revision: saved.to } }));

  const run = () =>
    vocator.app.campaigns.run(new AbortController().signal, { log() {}, error() {} });
  const runs = async () =>
    Object.fromEntries(
      (await db.selectFrom('campaignRuns').select(['contactId', 'reason']).execute()).map(
        ({ contactId, reason }) => [contactId, reason],
      ),
    );
  const [waits, reaches, leaves] = [
    ...[sure(people.twenty), sure(people.fifty), sure(people.below)],
  ] as [string, string, string];
  for (const contact of [waits, reaches, leaves]) {
    await answer(admin(`${path}/${id}/people`, { json: { contact } }));
  }
  await run();
  expect(await runs()).toEqual({ [waits]: null, [reaches]: null, [leaves]: 'exit' });
  await give(reaches, 300);
  await run();
  expect(await runs()).toEqual({ [waits]: null, [reaches]: 'end', [leaves]: 'exit' });
  const { events } = await answer(admin(`${auth}/contacts/${reaches}/events`));
  const { run: shown } = events.find(({ kind }: Json) => kind === 'campaign.started');
  expect(shown.steps.map(({ path }: Json) => path)).toEqual(['happened', 'high']);

  // Which path it was says what their level is.
  const send = await vocator.logInWithRole({
    ...{ 'contacts.view': 'all', 'contacts.sensitive': 'all', 'campaigns.view': 'all' },
  });
  const hidden = (await answer(send(`${auth}/contacts/${reaches}/events`))).events.find(
    ({ kind }: Json) => kind === 'campaign.started',
  ).run;
  expect(hidden.steps.map(({ hidden, path }: Json) => [hidden, path])).toEqual([
    [true, undefined],
    [true, undefined],
  ]);

  await answer(
    admin(`${auth}/segments/${start.segment}`, { method: 'PATCH', json: { rules: all() } }),
  );
  const donorPath = `${auth}/scores/${donor.id}`;
  expect((await answer(admin(`${donorPath}/use`))).uses).toEqual([
    { type: 'campaign', id, name: 'Thanks', how: 'keeps' },
  ]);
  expect(await refusal(admin(donorPath, { method: 'DELETE' }))).toEqual([409, 'campaign-live']);
  const [low, medium] = levelsNow(20, 50);
  expect(await refusal(patch({ levels: [low, medium] }))).toEqual([409, 'campaign-live']);
  await sql`delete from campaigns`.execute(db);

  // A draft with a rule about a level that is gone says so.
  const draftOf = await answer(admin(path, { json }));
  const { revision: first } = await answer(admin(`${path}/${draftOf.id}`));
  const gone = all({ on: 'level:donor', is: 'any', value: [crypto.randomUUID()] });
  const to = crypto.randomUUID().replaceAll('-', '');
  const broken = { ...content, steps: [split(gone)] };
  const { problems } = await answer(
    admin(`${path}/${draftOf.id}`, {
      ...{ method: 'PUT', json: { content: broken, from: [first], to } },
    }),
  );
  expect(problems).toMatchObject([{ at: 'split', problem: 'own' }]);
});
