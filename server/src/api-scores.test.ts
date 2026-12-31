import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import {
  createTestDatabase,
  makeTestApp,
  startVocator,
  type Send,
  type TestApp,
} from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
let shop: TestApp;
/** May change contacts, but not see scores. */
let without: TestApp;

const scores = '/auth/api/scores';

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  const make = (name: string, permissions: string[]) =>
    makeTestApp({ db, publicUrl: vocator.publicUrl }, name, permissions);
  const usual = ['contacts.view', 'contacts.edit'];
  shop = await make('Webshop', [...usual, 'scores.view', 'segments.view', 'segments.edit']);
  without = await make('Website', usual);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});
beforeEach(async () => {
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('segments').execute();
  await db.deleteFrom('scores').where('name', '<>', 'engagement').execute();
  await admin(scores, { json: { title: 'Donor', name: 'donor' } });
});

const refusal = ({ status, json }: { status: number; json: Json }) => [status, json.code];
const save = async (contact: object, app = shop): Promise<Json> => {
  const { json } = await app('POST', '/contacts', { contacts: [contact] });
  return json.results[0];
};
let count = 0;
const add = async (more: object = {}): Promise<string> =>
  (await save({ email: `ada${++count}@example.com`, ...more })).id;
const get = async (id: string, app = shop) => (await app('GET', `/contacts/${id}`)).json;
const give = (id: string, points: object, reason?: string, app = shop) =>
  app('POST', `/contacts/${id}/points`, { points, reason });
const timeline = async (id: string, app = shop): Promise<Json[]> =>
  (await app('GET', `/contacts/${id}/timeline`)).json.data;
const addAnonymous = async () =>
  (await db.insertInto('contacts').defaultValues().returning('id').executeTakeFirstOrThrow()).id;
const leaveOut = (id: string) =>
  admin(`/auth/api/contacts/${id}/scores/left-out`, { method: 'PUT', json: { leftOut: true } });

test('every answer with a contact has the scores and levels', async () => {
  const id = await add({ email: 'ada@example.com', scores: { donor: 52 } });
  const shown = {
    scores: { donor: 52, engagement: 0 },
    scoreLevels: { donor: 'High', engagement: 'Low' },
  };
  expect(await get(id)).toMatchObject(shown);
  expect((await shop('GET', '/contacts')).json.data[0]).toMatchObject(shown);
  const found = await shop('POST', '/contacts/find', { email: 'ada@example.com' });
  expect(found.json.data[0]).toMatchObject(shown);
  const segment = (await shop('POST', '/segments', { name: 'Donors' })).json.id;
  await shop('POST', `/segments/${segment}/contacts`, { contacts: [{ id, choice: 'add' }] });
  const inSegment = await shop('GET', `/segments/${segment}/contacts`);
  expect(inSegment.json.data[0]).toMatchObject(shown);

  const other = await get(id, without);
  expect(other).toMatchObject({ email: 'ada@example.com' });
  expect(other).not.toHaveProperty('scores');
  expect(other).not.toHaveProperty('scoreLevels');
});

test('saving a contact sets the scores that are given', async () => {
  const id = await add({ scores: { donor: 20 } });
  expect((await timeline(id)).map(({ kind }) => kind)).toEqual([
    ...['score.level', 'score.changed', 'contact.added'],
  ]);
  const { changedAt } = await get(id);
  expect(await save({ id, scores: { engagement: 5 } })).toMatchObject({ status: 'updated', id });
  expect((await shop('PATCH', `/contacts/${id}`, { scores: { donor: -3 } })).status).toBe(200);
  expect(await get(id)).toMatchObject({
    ...{ scores: { donor: -3, engagement: 5 }, scoreLevels: { donor: 'Low' } },
    // A system that asks who changed does not get everyone with another score.
    changedAt,
  });
  // The same again is no change.
  const before = (await timeline(id)).length;
  await shop('PATCH', `/contacts/${id}`, { scores: { donor: -3 } });
  expect(await timeline(id)).toHaveLength(before);
});

test('points are added and taken away, with the app and the reason in the timeline', async () => {
  const id = await add({ scores: { donor: 10, engagement: 10 } });
  const { status, json } = await give(id, { donor: 25, engagement: -5 }, ' Donation 7001 ');
  expect(status).toBe(200);
  expect(json).toEqual({
    ...{ id, scores: { donor: 35, engagement: 5 } },
    scoreLevels: { donor: 'Medium', engagement: 'Low' },
  });
  const [level, ...changed] = await timeline(id);
  expect(level).toMatchObject({
    ...{ kind: 'score.level', by: { type: 'app', name: 'Webshop' }, why: 'Donation 7001' },
    ...{ level: { score: 'Donor', from: 'Low', to: 'Medium' }, points: [] },
  });
  expect(changed.slice(0, 2)).toMatchObject([
    { kind: 'score.changed', why: 'Donation 7001', points: [{ score: 'Donor', add: 25 }] },
    { kind: 'score.changed', why: 'Donation 7001', points: [{ score: 'Engagement', add: -5 }] },
  ]);
  const { events } = await (await admin(`/auth/api/contacts/${id}/events`)).json();
  expect(events[1].details).toMatchObject({ app: { name: 'Webshop' }, why: 'Donation 7001' });
  // The graph has them too.
  const { scores: shown } = await (await admin(`/auth/api/contacts/${id}/scores`)).json();
  expect(shown.map(({ days }: Json) => days.at(-1).points).toSorted()).toEqual([35, 5]);
  expect((await timeline(id, without)).map(({ kind }) => kind)).toEqual(['contact.added']);
});

test('points of several systems at the same moment all count', async () => {
  const id = await add();
  const answers = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      give(id, index % 2 ? { donor: 3, engagement: 1 } : { engagement: 1, donor: 3 }),
    ),
  );
  expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 200));
  expect((await get(id)).scores).toEqual({ donor: 60, engagement: 20 });
});

test('the same Idempotency-Key counts once', async () => {
  const id = await add();
  const send = () =>
    shop(
      'POST',
      `/contacts/${id}/points`,
      { points: { donor: 25 } },
      { 'Idempotency-Key': '7001' },
    );
  const [first, second] = [await send(), await send()];
  expect(second).toMatchObject({ status: first.status, json: first.json });
  expect((await get(id)).scores.donor).toBe(25);
});

test('a score that does not exist is refused, and nothing changes', async () => {
  const id = await add();
  const wrong = await give(id, { donor: 5, donr: 5 });
  expect(refusal(wrong)).toEqual([400, 'no-score']);
  expect(wrong.json.errors).toEqual([{ field: 'points.donr', message: 'Unknown' }]);
  const changed = await shop('PATCH', `/contacts/${id}`, { firstName: 'Ada', scores: { donr: 5 } });
  expect(refusal(changed)).toEqual([400, 'no-score']);
  expect(changed.json.errors).toMatchObject([{ field: 'scores.donr' }]);
  expect(await save({ id, firstName: 'Ada', scores: { donr: 5 } })).toMatchObject({
    ...{ status: 'refused', problem: 'no-score', field: 'scores.donr' },
  });
  expect(await get(id)).toMatchObject({ firstName: null, scores: { donor: 0 } });
  for (const points of [{ donor: 1.5 }, { donor: 1_000_001 }, {}]) {
    expect(refusal(await give(id, points))).toEqual([422, 'check-input']);
  }
  expect(refusal(await give(crypto.randomUUID(), { donor: 5 }))).toEqual([404, 'no-contact']);
});

test('changing a score needs both permissions', async () => {
  const id = await add();
  expect(refusal(await give(id, { donor: 5 }, undefined, without))).toEqual([403, 'not-allowed']);
  const change = await without('PATCH', `/contacts/${id}`, { scores: { donor: 5 } });
  expect(refusal(change)).toEqual([403, 'not-allowed']);
  expect(await save({ id, scores: { donor: 5 } }, without)).toMatchObject({
    ...{ status: 'refused', problem: 'not-allowed', field: 'scores' },
  });
  const viewer = await makeTestApp({ db, publicUrl: vocator.publicUrl }, 'Report', [
    ...['contacts.view', 'scores.view'],
  ]);
  expect(refusal(await give(id, { donor: 5 }, undefined, viewer))).toEqual([403, 'not-allowed']);
  expect((await get(id, viewer)).scores).toEqual({ donor: 0, engagement: 0 });
});

test('an anonymous contact has no scores, and gets none', async () => {
  const id = await addAnonymous();
  expect(await get(id)).toMatchObject({ anonymous: true, scores: {}, scoreLevels: {} });
  expect(refusal(await give(id, { donor: 5 }))).toEqual([409, 'contact-anonymous']);
  const json = { firstName: 'Ada', scores: { donor: 5 } };
  expect(refusal(await shop('PATCH', `/contacts/${id}`, json))).toEqual([409, 'contact-anonymous']);
  expect(await save({ id, ...json })).toMatchObject({
    ...{ status: 'refused', problem: 'contact-anonymous', field: 'scores' },
  });
  expect((await get(id)).firstName).toBeNull();
  // With an email address they are not anonymous any more.
  await shop('PATCH', `/contacts/${id}`, { email: 'known@example.com', scores: { donor: 5 } });
  expect((await get(id)).scores).toEqual({ donor: 5, engagement: 0 });
});

test('someone who is left out of scores stays without any', async () => {
  const id = await add({ scores: { donor: 60 } });
  await leaveOut(id);
  const answer = await give(id, { donor: 5 }, 'Donation 7001');
  expect(answer).toMatchObject({ status: 200, json: { id, scores: {}, scoreLevels: {} } });
  // The other details are still saved.
  expect(await save({ id, firstName: 'Ada', scores: { donor: 5 } })).toMatchObject({
    status: 'updated',
  });
  expect(await get(id)).toMatchObject({ firstName: 'Ada', scores: {} });
  expect(sure((await timeline(id))[0]).kind).toBe('contact.changed');
  expect(await db.selectFrom('contactScores').selectAll().execute()).toEqual([]);
});

test('points for a merged contact go to the one that stayed', async () => {
  const [one, other] = [await add({ scores: { donor: 5 } }), await add({ scores: { donor: 7 } })];
  const both = await Promise.all(
    [one, other].map(async (id) => ({ id, changedAt: (await get(id)).changedAt })),
  );
  const merged = await admin('/auth/api/contacts/merge', {
    json: { contacts: both, main: { email: one }, fields: {} },
  });
  const { id } = await merged.json();
  const gone = id === one ? other : one;
  expect((await give(gone, { donor: 8 })).json).toMatchObject({ id, scores: { donor: 20 } });
});
