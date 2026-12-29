import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import type { CampaignContent, CampaignStep } from './campaign-content.ts';
import { formAfter, formTexts, type FormBlock } from './form-content.ts';
import type { Rule } from './rules.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const path = '/auth/api/campaigns';
const rights: Permissions = {
  ...{ 'campaigns.view': 'all', 'campaigns.edit': 'all', 'campaigns.delete': 'all' },
};

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

const put = (json: unknown) => ({ method: 'PUT', json });
const remove = { method: 'DELETE' };
const newRevision = () => crypto.randomUUID().replaceAll('-', '');

async function answer(response: Promise<Response>, status = 200) {
  const found = await response;
  const body = await found.text();
  expect([found.status, found.status === status ? '' : body]).toEqual([status, '']);
  return JSON.parse(body);
}

async function expectRefused(response: Promise<Response>, status: number, code: string) {
  const answered = await response;
  expect([answered.status, (await answered.json()).code]).toEqual([status, code]);
}

const questions: FormBlock[] = [
  { id: 'a', type: 'text', title: 'Course', name: 'course' },
  { id: 'b', type: 'date', title: 'First lesson', name: 'start' },
];

async function addForm(name: string, { published = true, blocks = questions } = {}) {
  const draft = { format: 1 as const, blocks, texts: formTexts.en, after: formAfter.en };
  const revision = newRevision();
  const live = { published: draft, publishedRevision: revision, publishedAt: new Date() };
  const none = { published: null, publishedRevision: null, publishedAt: null };
  const { id } = await db
    .insertInto('forms')
    .values({
      name,
      draft,
      revision,
      ...(published ? live : none),
      createdBy: null,
      changedBy: null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function addEmail(name: string, published = true) {
  const revision = newRevision();
  const draft = { format: 3 as const, subject: [], preview: [], blocks: [] };
  const { id } = await db
    .insertInto('emails')
    .values({
      ...{ name, draft, revision, publishedRevision: published ? revision : null },
      ...{ createdBy: null, changedBy: null },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

const make = async (name: string, form?: string): Promise<string> =>
  (await answer(send(path, { json: { name, start: { type: 'form', form } } }), 201)).id;
const read = (id: string) => answer(send(`${path}/${id}`));

async function save(
  id: string,
  steps: unknown[],
  start: CampaignContent['start'] = { type: 'form' },
) {
  const { revision } = await read(id);
  const json = { content: { format: 1, start, steps }, from: [revision], to: newRevision() };
  return send(`${path}/${id}`, put(json));
}
const step = (
  id: string,
  type: string,
  settings: CampaignStep['settings'],
  more: Partial<CampaignStep> = {},
) => ({
  ...{ id, type, settings, ...more },
});
const day = { for: 'period', amount: 1, unit: 'days' };

test('someone makes, renames, copies and deletes a campaign, and the activity log says so', async () => {
  const form = await addForm('Sign up');
  const other = await addForm('Newsletter');
  const id = await make('Welcome', form);
  expect((await read(id)).draft).toEqual({ format: 1, start: { type: 'form', form }, steps: [] });
  await answer(save(id, [step('w', 'wait', day)], { type: 'form', form }));
  await answer(send(`${path}/${id}/name`, put({ name: 'Hello' })));

  const start = { type: 'form', form: other };
  const copy = await answer(send(`${path}/${id}/copy`, { json: { name: 'Copy', start } }), 201);
  expect((await read(copy.id)).draft).toEqual({
    ...{ format: 1, start, steps: [step('w', 'wait', day)] },
  });
  const list = await answer(send(path));
  expect(list.map(({ name, steps }: { name: string; steps: number }) => [name, steps])).toEqual([
    ['Copy', 1],
    ['Hello', 1],
  ]);

  await answer(send(`${path}/${id}`, remove));
  await expectRefused(send(`${path}/${id}`), 404, 'no-campaign');
  const kinds = await db
    .selectFrom('activity')
    .select(['kind', 'subjectName'])
    .where('kind', 'like', 'campaign.%')
    .orderBy('id')
    .execute();
  expect(kinds.map(({ kind, subjectName }) => [kind, subjectName])).toEqual([
    ['campaign.made', 'Welcome'],
    ['campaign.renamed', 'Hello'],
    ['campaign.copied', 'Copy'],
    ['campaign.deleted', 'Hello'],
  ]);
});

test('the check says what is missing, from the start to the last step', async () => {
  const id = await make('Empty');
  expect((await read(id)).problems).toEqual([
    { at: 'start', problem: 'no-form' },
    { at: 'steps', problem: 'no-steps' },
  ]);
  const draftForm = await addForm('Not yet', { published: false });
  const draftEmail = await addEmail('Reminder', false);
  const only = { days: [], from: '', to: '' };
  const { problems } = await answer(
    save(
      id,
      [
        step('none', 'email', {}),
        step('draft', 'email', { email: draftEmail }),
        step('gone', 'email', { email: crypto.randomUUID() }),
        step('zero', 'wait', { ...day, amount: 0 }),
        step('past', 'wait', { for: 'date', date: '2020-01-01', time: '09:00' }),
        step('field', 'wait', {
          for: 'field',
          field: 'entry:x',
          days: 1,
          side: 'before',
          time: '09:00',
        }),
        step('days', 'wait', { ...day, only }),
        step('hours', 'wait', { ...day, only: { days: [1], from: '17:00', to: '09:00' } }),
        step('when', 'email', {}, { when: { type: 'at', date: '', time: '' } }),
        step('plugin', 'shop:order', {}, { pluginName: 'Shop' }),
      ],
      { type: 'form', form: draftForm },
    ),
  );
  expect(
    problems.map(({ at, problem, detail }: Record<string, string>) => [at, problem, detail]),
  ).toEqual([
    ['start', 'form-draft', 'Not yet'],
    ['none', 'own', 'Choose an email.'],
    ['draft', 'own', 'Publish the email \u2068Reminder\u2069.'],
    ['gone', 'own', 'This email was deleted. Choose another one.'],
    ['zero', 'no-amount', undefined],
    ['past', 'date-past', undefined],
    ['field', 'own', 'The date entry:x is not there any more. Choose another one.'],
    ['days', 'no-days', undefined],
    ['hours', 'hours', undefined],
    ['when', 'no-date', undefined],
    ['when', 'own', 'Choose an email.'],
    ['plugin', 'plugin', 'Shop'],
  ]);
});

test('a finished campaign has nothing missing, until another form lacks an answer', async () => {
  const form = await addForm('Course');
  const id = await make('Course', form);
  const steps = [
    step('a', 'email', { email: await addEmail('Welcome') }),
    step('b', 'wait', {
      for: 'field',
      field: 'entry:start',
      days: 2,
      side: 'before',
      time: '09:00',
    }),
  ];
  expect(await answer(save(id, steps, { type: 'form', form }))).toEqual({ problems: [] });
  const other = await addForm('Other', { blocks: [sure(questions[0])] });
  const { problems } = await answer(save(id, steps, { type: 'form', form: other }));
  expect(problems).toMatchObject([{ at: 'b', problem: 'own' }]);
  await db.deleteFrom('forms').where('id', '=', other).execute();
  expect((await read(id)).problems).toMatchObject([
    { at: 'start', problem: 'form-gone' },
    { at: 'b', problem: 'own' },
  ]);
});

test.each([
  ['with settings of another step', [step('a', 'wait', { email: 'x' })]],
  ['that waits and has a time', [step('a', 'wait', day, { when: { type: 'now' } })]],
  ['with a strange type', [step('a', '../x', {})]],
  ['with a time that is not there', [step('a', 'wait', { ...day, time: '25:00' })]],
  ['with the id of another one', [step('a', 'wait', day), step('a', 'wait', day)]],
])('a step %s cannot be saved', async (_, steps) => {
  const id = await make('Wrong');
  await expectRefused(save(id, steps), 400, 'check-input');
});

const course: Rule = { on: 'entry:course', is: 'is', value: 'Ceramics' };
const rulesOf = (...rules: Rule[]) => ({ match: 'all', rules }) as unknown as string;
/** A split with one path for these rules, and one for everyone else. */
const split = (id: string, rules: Rule[], yes: object = {}, no: object = {}) => ({
  ...step(id, 'split', { paths: [{ id: 'yes', rules: rulesOf(...rules) }] }),
  paths: [
    { id: 'yes', steps: [], ...yes },
    { id: 'else', steps: [], ...no },
  ],
});
const divide = (id: string, ...percents: number[]) => ({
  ...step(id, 'random', { paths: percents.map((percent, n) => ({ id: `p${n}`, percent })) }),
  paths: percents.map((_, n) => ({ id: `p${n}`, steps: [] as object[] })),
});

test('a campaign keeps its paths, also when they join, and counts every step', async () => {
  const form = await addForm('Paths');
  const id = await make('Paths', form);
  const steps = [
    step('w', 'wait', day),
    split(
      's',
      [course],
      { steps: [step('a', 'wait', day), step('b', 'wait', day)] },
      { steps: [divide('r', 50, 50)] },
    ),
  ];
  sure(sure(sure(steps[1]).paths)[1]).steps[0] = {
    ...divide('r', 50, 50),
    paths: [
      { id: 'p0', steps: [step('c', 'wait', day)], to: 'b' },
      { id: 'p1', steps: [step('l', 'leave', {})] },
    ],
  };
  expect(await answer(save(id, steps, { type: 'form', form }))).toEqual({ problems: [] });
  expect((await read(id)).draft.steps).toEqual(steps);
  const list = await answer(send(path));
  expect(list.find((row: { id: string }) => row.id === id)).toMatchObject({
    steps: 7,
    // After the wait comes the split, with two steps on one path and a split on the other.
    shape: { next: [{ next: [{ next: [{ next: [{}] }, { next: [{}, {}] }] }] }] },
  });
});

const wait = (id: string) => step(id, 'wait', day);
test.each([
  ['a step after a split', [split('s', [course]), wait('a')]],
  ['a path to a step that is not there', [split('s', [course], { to: 'x' })]],
  ['a path back to an earlier step', [wait('a'), split('s', [course], { to: 'a' })]],
  [
    'two paths that go around',
    [split('s', [course], { steps: [wait('a')], to: 'b' }, { steps: [wait('b')], to: 'a' })],
  ],
  [
    'the same step on two paths',
    [split('s', [course], { steps: [wait('a')] }, { steps: [wait('a')] })],
  ],
  ['other paths than its settings say', [{ ...split('s', [course]), paths: [] }]],
  ['paths on a step that does not split', [{ ...wait('a'), paths: [{ id: 'x', steps: [] }] }]],
])('a campaign with %s cannot be saved', async (_, steps) => {
  const id = await make('Wrong paths');
  await expectRefused(save(id, steps), 400, 'check-input');
});

test('the check looks at the rules, the percentages and what comes after leaving', async () => {
  const form = await addForm('Rules');
  const id = await make('Rules', form);
  const problemsOf = async (...steps: object[]) => {
    const { problems } = await answer(save(id, steps, { type: 'form', form }));
    return problems.map(({ at, problem, detail }: Record<string, string>) => [
      at,
      detail ?? problem,
    ]);
  };
  const gone =
    'Change the rules of the path \u2068Yes\u2069. Something in them is not there any more.';
  expect(await problemsOf(split('s', []))).toEqual([
    ['s', 'Choose who takes the path \u2068Yes\u2069.'],
  ]);
  expect(await problemsOf(split('s', [{ ...course, on: 'entry:gone' }]))).toEqual([['s', gone]]);
  const segment: Rule = { on: 'segment', is: 'any', value: [crypto.randomUUID()] };
  expect(await problemsOf(split('s', [segment]))).toEqual([['s', gone]]);
  expect(await problemsOf(divide('r', 50, 40))).toEqual([
    ['r', 'Together, the paths have to be 100%. Now they are 90%.'],
  ]);
  expect(await problemsOf(divide('r', 100, 0))).toEqual([['r', 'Give every path at least 1%.']]);
  expect(await problemsOf(step('l', 'leave', {}), wait('a'), wait('b'))).toEqual([
    ['a', 'after-leave'],
  ]);
});

test('whoever deletes a segment hears which campaigns have a rule about it', async () => {
  const { id: segment } = await db
    .insertInto('segments')
    .values({ name: 'Students', description: '', rules: { match: 'all', rules: [] } } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const form = await addForm('Segment');
  const id = await make('For students', form);
  const inside = split('in', [{ on: 'segment', is: 'any', value: [segment] }]);
  const steps = [split('s', [course], { steps: [inside] })];
  expect(await answer(save(id, steps, { type: 'form', form }))).toEqual({ problems: [] });
  const user = await vocator.logInWithRole({
    ...{ 'campaigns.view': 'all', 'segments.view': 'all', 'segments.delete': 'all' },
  });
  expect(await answer(user(`${path}/uses?type=segment&id=${segment}`))).toEqual({
    ...{ count: 1, names: ['For students'] },
  });
});

test('nobody saves over what someone else saved', async () => {
  const id = await make('Two people');
  const { draft, revision } = await read(id);
  const change = () => ({ content: draft, from: [revision], to: newRevision() });
  await answer(send(`${path}/${id}`, put(change())));
  await expectRefused(send(`${path}/${id}`, put(change())), 409, 'draft-changed');
});

test('there is a choice of emails, forms with their answers, and fields of a contact', async () => {
  const form = await addForm('With answers');
  const email = await addEmail('For a choice', false);
  const { emails, forms, contact } = await answer(send(`${path}/choices`));
  expect(emails).toContainEqual({ id: email, name: 'For a choice', published: false });
  expect(forms).toContainEqual({
    ...{ id: form, name: 'With answers', published: true },
    fields: [
      { id: 'entry:course', title: 'Course', type: 'text' },
      { id: 'entry:start', title: 'First lesson', type: 'date' },
    ],
    subjects: [
      expect.objectContaining({ on: 'entry:course', kind: 'text', title: 'Course' }),
      expect.objectContaining({ on: 'entry:start', kind: 'date', title: 'First lesson' }),
    ],
  });
  expect(contact).toContainEqual({ id: 'contact:birthdate', title: 'Birthdate', type: 'date' });
});

test('whoever deletes an email, a form or a field hears which campaigns need it', async () => {
  const form = await addForm('Needed');
  const email = await addEmail('Needed');
  const id = await make('Needs a lot', form);
  const birthday = {
    for: 'field',
    field: 'contact:birthdate',
    days: 0,
    side: 'after',
    time: '09:00',
  };
  const steps = [step('a', 'email', { email }), step('b', 'wait', birthday)];
  await answer(save(id, steps, { type: 'form', form }));

  const uses = (send: Send, type: string, id: string) =>
    send(`${path}/uses?type=${type}&id=${encodeURIComponent(id)}`);
  const deletes: Permissions = {
    'emails.delete': 'all',
    'fields.delete': 'all',
    'forms.delete': 'all',
  };
  const both = await vocator.logInWithRole({ ...deletes, 'campaigns.view': 'all' });
  const found = { count: 1, names: ['Needs a lot'] };
  expect(await answer(uses(both, 'email', email))).toEqual(found);
  expect(await answer(uses(both, 'form', form))).toEqual(found);
  expect(await answer(uses(both, 'field', 'contact:birthdate'))).toEqual(found);
  expect(await answer(uses(both, 'field', 'contact:city'))).toEqual({ count: 0, names: [] });

  // Without the permission to see campaigns, only how many.
  const other = await vocator.logInWithRole({ 'emails.delete': 'all' });
  expect(await answer(uses(other, 'email', email))).toEqual({ count: 1, names: [] });
  expect((await uses(other, 'form', form)).status).toBe(403);
});

test('an email in a campaign can use the answers of its form', async () => {
  const id = await make('Tags', await addForm('Sign up for a course'));
  const sources = (send: Send) => answer(send(`/auth/api/merge-sources?campaign=${id}`));
  const writer = await vocator.logInWithRole({ 'emails.view': 'all', 'campaigns.view': 'all' });
  const [first] = await sources(writer);
  expect(first).toMatchObject({ id: 'entry', title: 'Entry of Sign up for a course' });
  expect(first.fields.map(({ id }: { id: string }) => id)).toEqual(['entry:course', 'entry:start']);
  const [other] = await sources(await vocator.logInWithRole({ 'emails.view': 'all' }));
  expect(other.id).toBe('contact');
});

test('a role decides who sees, changes and deletes campaigns', async () => {
  const id = await make('Rights');
  const nobody = await vocator.logInWithRole({});
  expect((await nobody(path)).status).toBe(403);
  expect((await nobody(`${path}/choices`)).status).toBe(403);
  const reader = await vocator.logInWithRole({ 'campaigns.view': 'all' });
  expect((await reader(`${path}/${id}`)).status).toBe(200);
  const json = { name: 'X', start: { type: 'form' } };
  expect((await reader(path, { json })).status).toBe(403);
  expect((await reader(`${path}/${id}/copy`, { json })).status).toBe(403);
  expect((await reader(`${path}/${id}`, remove)).status).toBe(403);
});
