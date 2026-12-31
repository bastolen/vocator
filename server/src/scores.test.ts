import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';

import {
  changePoints,
  forgetDays,
  pointsOf,
  tellLevels,
  type PointChange,
} from './score-points.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let admin: Send;
/** The one that is there from the start. */
let engagement: Json;

beforeAll(async () => {
  vocator = await startVocator({ db });
  admin = await vocator.logInAsAdmin();
  engagement = sure((await list())[0]);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(async () => {
  await db.deleteFrom('contacts').execute();
  await db.deleteFrom('activity').execute();
  await db.deleteFrom('scores').where('name', '<>', 'engagement').execute();
});

const scores = '/auth/api/scores';
const contacts = '/auth/api/contacts';
const refusal = async (response: Response) => [response.status, (await response.json()).code];
const list = async () => (await (await admin(scores)).json()).scores as Json[];
const day = (ago: number) => Temporal.Now.plainDateISO('UTC').subtract({ days: ago }).toString();

async function makeScore(json: object) {
  const response = await admin(scores, { json });
  expect(response.status, await response.clone().text()).toBe(201);
  const { id } = await response.json();
  return sure((await list()).find((score) => score.id === id));
}

let made = 0;
async function makeContact() {
  const json = { email: `contact${++made}@example.com` };
  return (await (await admin(contacts, { json })).json()).id as string;
}

const change = (contact: string, ...changes: PointChange[]) =>
  db.transaction().execute((transaction) => changePoints(transaction, contact, changes, 'UTC'));

const byHand = (contact: string, json: object, send = admin) =>
  send(`${contacts}/${contact}/scores`, {
    json: { scoreId: engagement.id, way: 'add', points: 5, reason: 'She called us', ...json },
  });

async function read(contact: string, days = 90, send = admin) {
  const response = await send(`${contacts}/${contact}/scores?days=${days}`);
  expect(response.status).toBe(200);
  return response.json();
}

const leaveOut = (contact: string, leftOut = true, send = admin) =>
  send(`${contacts}/${contact}/scores/left-out`, { method: 'PUT', json: { leftOut } });

const events = async (contact: string, send = admin) =>
  (await (await send(`${contacts}/${contact}/events`)).json()).events as Json[];

async function merge(one: string, other: string) {
  const seen = await db
    .selectFrom('contacts')
    .select(['id', 'changedAt'])
    .where('id', 'in', [one, other])
    .execute();
  const response = await admin(`${contacts}/merge`, {
    json: { contacts: seen, main: { email: one } },
  });
  expect(response.status, await response.clone().text()).toBe(200);
  return (await response.json()).id as string;
}

test('Engagement is there from the start, with three levels', async () => {
  expect(await list()).toMatchObject([
    {
      ...{ name: 'engagement', title: 'Engagement' },
      levels: [
        { title: 'Low', least: null },
        { title: 'Medium', least: 20 },
        { title: 'High', least: 50 },
      ],
    },
  ]);
});

test('people make, change and delete scores, and the activity log says so', async () => {
  const donor = await makeScore({ title: ' Donor ', name: 'donor' });
  expect(donor).toMatchObject({ title: 'Donor', description: '', levels: { length: 3 } });
  const path = `${scores}/${donor.id}`;
  const json = { title: 'Giver', name: 'giver' };
  expect((await admin(path, { method: 'PATCH', json })).status).toBe(200);
  // The API name stays, because other systems use it.
  expect((await list())[1]).toMatchObject({ title: 'Giver', name: 'donor' });
  // Saving the same again is no change.
  await admin(path, { method: 'PATCH', json: { title: 'Giver', levels: donor.levels } });
  expect((await admin(path, { method: 'DELETE' })).status).toBe(200);
  expect(await refusal(await admin(path, { method: 'DELETE' }))).toEqual([404, 'no-score']);
  const log = await db
    .selectFrom('activity')
    .select(['kind', 'subjectName'])
    .orderBy('id')
    .execute();
  expect(log).toEqual([
    { kind: 'score.made', subjectName: 'Donor' },
    { kind: 'score.changed', subjectName: 'Giver' },
    { kind: 'score.deleted', subjectName: 'Giver' },
  ]);
});

test('names and API names are different for each score', async () => {
  const same = { title: 'engagement', name: 'other' };
  expect(await refusal(await admin(scores, { json: same }))).toEqual([409, 'score-title-taken']);
  const taken = { title: 'Other', name: 'engagement' };
  expect(await refusal(await admin(scores, { json: taken }))).toEqual([409, 'score-name-taken']);
  expect((await admin(scores, { json: { title: 'Other', name: 'Not a name' } })).status).toBe(400);
});

test('the limits of levels go up, and the lowest has none', async () => {
  const [low, medium, high] = engagement.levels;
  const wrong = [
    [],
    [{ ...low, least: 1 }],
    [low, { ...medium, least: null }],
    [low, { ...medium, least: 0 }],
    [low, { ...medium, least: 60 }, high],
    [low, { ...medium, title: 'low' }],
  ];
  const path = `${scores}/${engagement.id}`;
  for (const levels of wrong) {
    expect((await admin(path, { method: 'PATCH', json: { levels } })).status).toBe(400);
  }
  for (const levels of [
    [{ title: 'New', least: null }, high],
    [low, { ...high, id: low.id }],
  ]) {
    const response = await admin(path, { method: 'PATCH', json: { levels } });
    expect(await refusal(response)).toEqual([409, 'levels-changed']);
  }
});

test('a new limit says first who gets another level, and then tells it in their timelines', async () => {
  const score = await makeScore({ title: 'Donor', name: 'donor' });
  const [low, medium, high] = score.levels;
  const people = [];
  for (const points of [-5, 25, 30, 45, 80]) {
    const id = await makeContact();
    await change(id, { scoreId: score.id, set: points });
    people.push(id);
  }
  const count = async (levels: object[]) =>
    (await (await admin(`${scores}/${score.id}/levels/try`, { json: { levels } })).json()).contacts;
  expect(await count([low, medium, high])).toBe(0);
  // Another name is no other level.
  expect(await count([{ ...low, title: 'Cold' }, medium, high])).toBe(0);
  expect(await count([low, { ...medium, least: 30 }, high])).toBe(1);
  expect(await count([low, high])).toBe(3);
  // Two levels swap their limits.
  expect(await count([low, { ...high, least: 20 }, { ...medium, least: 50 }])).toBe(4);
  expect(await count([low, medium, { ...high, least: 40 }, { title: 'Top', least: 70 }])).toBe(2);

  const levels = [low, { ...high, least: 20 }, { ...medium, least: 50 }];
  const path = `${scores}/${score.id}`;
  expect((await admin(path, { method: 'PATCH', json: { levels } })).status).toBe(200);
  expect((await list())[1]?.levels.map(({ title }: Json) => title)).toEqual([
    ...['Low', 'High', 'Medium'],
  ]);
  const told = await Promise.all(people.map((id) => events(id)));
  expect(told.map((lines) => lines.filter(({ kind }) => kind === 'score.level').length)).toEqual([
    ...[0, 1, 1, 1, 1],
  ]);
  expect(told[4]?.[0]).toMatchObject({
    ...{ kind: 'score.level', userName: 'Admin' },
    details: { score: { title: 'Donor' }, level: ['High', 'Medium'], because: 'levels' },
  });
});

test('changes at the same moment all count', async () => {
  const contact = await makeContact();
  const donor = await makeScore({ title: 'Donor', name: 'donor' });
  await Promise.all(
    Array.from({ length: 40 }, (_, n) =>
      change(
        contact,
        // In another order each time, so two changes could wait for each other.
        ...[
          { scoreId: engagement.id, add: 3 },
          { scoreId: donor.id, add: -1 },
        ].toSorted(() => (n % 2 ? 1 : -1)),
      ),
    ),
  );
  expect((await read(contact)).scores).toMatchObject([
    { title: 'Engagement', points: 120, level: 'High', next: null },
    { title: 'Donor', points: -40, level: 'Low', next: { title: 'Medium', least: 20 } },
  ]);
  const days = await db.selectFrom('contactScoreDays').select('points').orderBy('points').execute();
  expect(days).toEqual([{ points: -40 }, { points: 120 }]);
});

test('a change gives what really happened, for the line in the timeline about it', async () => {
  const contact = await makeContact();
  const scoreId = engagement.id;
  const changed = await change(contact, { scoreId, add: 15 }, { scoreId, add: 10 });
  expect(changed).toEqual([
    {
      ...{ score: { id: scoreId, title: 'Engagement' }, from: 0, to: 25 },
      ...{ shown: { title: 'Engagement', add: 25 }, level: ['Low', 'Medium'] },
    },
  ]);
  expect(pointsOf(changed)).toEqual({ points: [{ title: 'Engagement', add: 25 }] });
  const form = { id: crypto.randomUUID(), name: 'Course', entry: crypto.randomUUID() };
  await tellLevels(db, contact, changed, { form });
  expect((await events(contact))[0]).toMatchObject({
    ...{ kind: 'score.level', userName: null },
    details: { level: ['Low', 'Medium'], form: { name: 'Course' } },
  });
  // The same number, and a score that is gone.
  expect(await change(contact, { scoreId, set: 25 })).toEqual([]);
  expect(await change(contact, { scoreId: crypto.randomUUID(), add: 5 })).toEqual([]);
  // It never becomes more than fits.
  const most = await change(contact, { scoreId, set: 2_000_000_000 }, { scoreId, add: 5 });
  expect(most).toMatchObject([{ to: 1_000_000_000 }]);
});

test('an anonymous contact has no scores', async () => {
  const { id } = await db
    .insertInto('contacts')
    .values({ email: null })
    .returning('id')
    .executeTakeFirstOrThrow();
  expect(await change(id, { scoreId: engagement.id, add: 5 })).toEqual([]);
  expect(await refusal(await byHand(id, {}))).toEqual([404, 'no-contact']);
});

test('someone changes a score by hand and says why', async () => {
  const contact = await makeContact();
  const { changedAt } = await (await admin(`${contacts}/${contact}`)).json();
  expect((await byHand(contact, { points: 30 })).status).toBe(200);
  expect((await byHand(contact, { way: 'take', points: 12 })).status).toBe(200);
  expect((await byHand(contact, { way: 'set', points: -3 })).status).toBe(200);
  // The same number again is nothing that happened.
  expect((await byHand(contact, { way: 'set', points: -3 })).status).toBe(200);
  expect((await read(contact)).scores).toMatchObject([{ points: -3, level: 'Low' }]);
  const lines = await events(contact);
  expect(lines.map(({ kind, details }) => [kind, details.points ?? details.level])).toEqual([
    ['score.changed', [{ title: 'Engagement', set: -3 }]],
    ['score.level', ['Medium', 'Low']],
    ['score.changed', [{ title: 'Engagement', add: -12 }]],
    ['score.level', ['Low', 'Medium']],
    ['score.changed', [{ title: 'Engagement', add: 30 }]],
    ['contact.added', undefined],
  ]);
  expect(lines[1]).toMatchObject({ userName: 'Admin', details: { why: 'She called us' } });
  // Other systems ask who changed, and this is no change of their details.
  expect((await (await admin(`${contacts}/${contact}`)).json()).changedAt).toBe(changedAt);
});

test('a change by hand needs a reason and a number that fits', async () => {
  const contact = await makeContact();
  expect(await refusal(await byHand(contact, { reason: ' ' }))).toEqual([400, 'reason-needed']);
  for (const change of [
    { points: 0 },
    { points: -5 },
    { points: 1e7 },
    { way: 'set', points: 2e9 },
  ]) {
    expect(await refusal(await byHand(contact, change))).toEqual([400, 'score-points']);
  }
  const gone = { scoreId: crypto.randomUUID() };
  expect(await refusal(await byHand(contact, gone))).toEqual([404, 'no-score']);
});

test('the graph has the days on which a score changed', async () => {
  const contact = await makeContact();
  await change(contact, { scoreId: engagement.id, set: 40 });
  const days = [
    { ago: 200, points: 10 },
    { ago: 100, points: 20 },
    { ago: 30, points: 30 },
  ];
  await db
    .insertInto('contactScoreDays')
    .values(
      days.map(({ ago, points }) => ({
        ...{ contactId: contact, scoreId: engagement.id },
        ...{ day: day(ago), points },
      })),
    )
    .execute();
  expect(await read(contact)).toMatchObject({
    ...{ from: day(89), to: day(0) },
    scores: [
      {
        before: 20,
        days: [
          { day: day(30), points: 30 },
          { day: day(0), points: 40 },
        ],
      },
    ],
  });
  // It starts with the first day that there is.
  expect(await read(contact, 730)).toMatchObject({ from: day(200), scores: [{ before: 0 }] });
  // Without anything, that is when Vocator got scores.
  expect(await read(await makeContact())).toMatchObject({ from: day(0), scores: [{ days: [] }] });
});

test('days that no graph shows go, except the last one before', async () => {
  const contact = await makeContact();
  await change(contact, { scoreId: engagement.id, set: 40 });
  const rows = [900, 800, 740, 700].map((ago) => ({
    ...{ contactId: contact, scoreId: engagement.id },
    ...{ day: day(ago), points: ago },
  }));
  await db.insertInto('contactScoreDays').values(rows).execute();
  await forgetDays(db);
  const left = await db.selectFrom('contactScoreDays').select('points').orderBy('day').execute();
  expect(left.map(({ points }) => points)).toEqual([740, 700, 40]);
  expect((await read(contact, 730)).scores[0].before).toBe(740);
});

test('merging adds up the points and the days of both', async () => {
  const [one, other] = [await makeContact(), await makeContact()];
  await change(one, { scoreId: engagement.id, set: 15 });
  await change(other, { scoreId: engagement.id, set: 10 });
  await db.deleteFrom('contactScoreDays').execute();
  const put = (contactId: string, ago: number, points: number) => ({
    ...{ contactId, scoreId: engagement.id, day: day(ago), points },
  });
  await db
    .insertInto('contactScoreDays')
    .values([put(one, 20, 5), put(one, 5, 15), put(other, 10, 4), put(other, 5, 10)])
    .execute();
  const id = await merge(one, other);
  expect((await read(id)).scores).toMatchObject([
    {
      ...{ points: 25, level: 'Medium' },
      days: [
        { day: day(20), points: 5 },
        { day: day(10), points: 9 },
        { day: day(5), points: 25 },
      ],
    },
  ]);
  expect((await events(id)).slice(0, 2)).toMatchObject([
    { kind: 'score.level', details: { level: ['Low', 'Medium'], because: 'merged' } },
    { kind: 'contact.merged', details: { points: [{ title: 'Engagement', add: 10 }] } },
  ]);
  // Points for the contact that is gone go to the one that stayed.
  await change(other === id ? one : other, { scoreId: engagement.id, add: 5 });
  expect((await read(id)).scores[0].points).toBe(30);
});

test('someone who is left out has no scores, and gets none', async () => {
  const contact = await makeContact();
  await byHand(contact, { points: 30 });
  // As a form or a campaign will do it.
  await db
    .insertInto('contactEvents')
    .values({ contactId: contact, kind: 'form.sent', ...{ userId: null, userName: null } })
    .execute();
  await db
    .updateTable('contactEvents')
    .set({ details: { form: { name: 'Course' }, points: [{ title: 'Engagement', add: 5 }] } })
    .where('kind', '=', 'form.sent')
    .execute();
  expect((await leaveOut(contact)).status).toBe(200);
  await leaveOut(contact);
  expect(await read(contact)).toMatchObject({ leftOutAt: expect.any(String), scores: [] });
  expect(await change(contact, { scoreId: engagement.id, add: 5 })).toEqual([]);
  expect(await refusal(await byHand(contact, {}))).toEqual([409, 'left-out-of-scores']);
  const page = await (await admin(`${contacts}/${contact}`)).json();
  expect(page).toMatchObject({ leftOutOfScoresAt: expect.any(String) });
  expect(await db.selectFrom('contactScoreDays').selectAll().execute()).toEqual([]);
  const lines = await events(contact);
  expect(lines.map(({ kind }) => kind)).toEqual(['score.left-out', 'form.sent', 'contact.added']);
  expect(lines[1]?.details).not.toHaveProperty('points');

  await leaveOut(contact, false);
  expect(await read(contact)).toMatchObject({ leftOutAt: null, scores: [{ points: 0 }] });
  expect((await events(contact))[0]?.kind).toBe('score.let-in');
});

test('merging with someone who is left out leaves the contact out', async () => {
  const [one, other] = [await makeContact(), await makeContact()];
  await byHand(one, { points: 30 });
  await leaveOut(other);
  const id = await merge(one, other);
  expect(await read(id)).toMatchObject({ leftOutAt: expect.any(String), scores: [] });
  expect((await events(id)).map(({ kind }) => kind)).not.toContain('score.changed');
});

test('a role decides who sees and changes scores', async () => {
  const contact = await makeContact();
  await byHand(contact, { points: 30 });
  await db
    .updateTable('contactEvents')
    .set({ details: { points: [{ title: 'Engagement', add: 5 }] } })
    .where('kind', '=', 'contact.added')
    .execute();

  const without = await vocator.logInWithRole({ 'contacts.view': 'all', 'contacts.edit': 'all' });
  expect((await without(scores)).status).toBe(403);
  expect((await without(`${contacts}/${contact}/scores`)).status).toBe(403);
  expect((await byHand(contact, {}, without)).status).toBe(403);
  const { events: lines, counts } = await (await without(`${contacts}/${contact}/events`)).json();
  expect(lines).toMatchObject([{ kind: 'contact.added' }]);
  expect(lines[0].details).not.toHaveProperty('points');
  expect(counts).toMatchObject({ all: 1, scores: 0 });

  const viewer = await vocator.logInWithRole({ 'contacts.view': 'all', 'scores.view': 'all' });
  expect(await read(contact, 90, viewer)).toMatchObject({
    mayEdit: false,
    scores: [{ points: 30 }],
  });
  expect((await byHand(contact, {}, viewer)).status).toBe(404);
  expect((await leaveOut(contact, true, viewer)).status).toBe(404);
  const path = `${scores}/${engagement.id}`;
  expect((await viewer(path, { method: 'PATCH', json: { title: 'X' } })).status).toBe(403);
  expect((await viewer(path, { method: 'DELETE' })).status).toBe(403);
  const only = await viewer(`${contacts}/${contact}/events?only=scores`);
  expect((await only.json()).events).toHaveLength(3);

  // Someone who only sees their own contacts sees the scores of those.
  const own = await vocator.logInWithRole({ 'contacts.view': 'own', 'scores.view': 'all' });
  expect((await own(`${contacts}/${contact}/scores`)).status).toBe(404);
});

test('deleting a contact deletes the scores', async () => {
  const contact = await makeContact();
  await change(contact, { scoreId: engagement.id, add: 5 });
  expect((await admin(`${contacts}/${contact}`, { method: 'DELETE' })).status).toBe(200);
  expect(await db.selectFrom('contactScores').selectAll().execute()).toEqual([]);
});
