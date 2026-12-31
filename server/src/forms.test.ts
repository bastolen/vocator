import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import {
  fillable,
  FormContent,
  formAfter,
  formTexts,
  freeName,
  questionsIn,
  standardFields,
  unknownOptions,
  type FormBlock,
  type FormField,
  type FormLeaf,
  type Question,
} from './form-content.ts';
import { findFormProblems } from './form-problems.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const path = '/auth/api/forms';
const rights: Permissions = { 'forms.view': 'all', 'forms.edit': 'all', 'forms.delete': 'all' };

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

const make = async (name = 'Brochure'): Promise<string> =>
  (await answer(send(path, { json: { name } }), 201)).id;
const read = (id: string) => answer(send(`${path}/${id}`));

const content = (...blocks: FormBlock[]): FormContent => ({
  ...{ format: 1, blocks },
  texts: formTexts.en,
  after: formAfter.en,
});
const course: FormLeaf = {
  ...{ id: 'course', type: 'radio', title: 'Which course?', name: 'course' },
  options: [
    { label: 'Pottery', value: 'pottery' },
    { label: 'Drawing', value: 'drawing' },
  ],
};

async function save(id: string, draft: FormContent) {
  const { revision } = await read(id);
  const to = newRevision();
  const { problems } = await answer(
    send(`${path}/${id}`, put({ content: draft, from: [revision], to })),
  );
  return { revision: to, problems };
}

async function publish(id: string) {
  const { revision } = await read(id);
  return answer(send(`${path}/${id}/publish`, { json: { revision } }), 200);
}

test('every route needs its permission', async () => {
  const id = await make();
  const { revision, draft } = await read(id);
  const reader = await vocator.logInWithRole({ 'forms.view': 'all' });
  const nobody = await vocator.logInWithRole({ 'emails.view': 'all' });
  const views = [path, `${path}/fields`, `${path}/${id}`];
  for (const address of views) {
    await answer(reader(address));
    await expectRefused(nobody(address), 403, 'not-allowed');
  }
  const changes: [string, object][] = [
    [path, { json: { name: 'X' } }],
    [`${path}/${id}`, put({ content: draft, from: [revision], to: newRevision() })],
    [`${path}/${id}/name`, put({ name: 'X' })],
    [`${path}/${id}/copy`, { json: { name: 'X' } }],
    [`${path}/${id}/description`, put({ description: 'X' })],
    [`${path}/${id}/publish`, { json: { revision } }],
    [`${path}/${id}/discard`, { json: { revision } }],
    [`${path}/${id}`, remove],
  ];
  for (const [address, init] of changes) {
    await expectRefused(reader(address, init), 403, 'not-allowed');
  }
});

test('a new form is ready to publish, in the language of its maker', async () => {
  const { id } = await answer(
    send(path, { json: { name: 'Folder' }, headers: { 'Accept-Language': 'nl' } }),
    201,
  );
  const { draft, problems, published } = await read(id);
  expect(problems).toEqual([]);
  expect(published).toBeNull();
  expect(draft.texts.submit).toBe('Versturen');
  expect(questionsIn(draft.blocks).map(({ title, field }) => [title, field])).toEqual([
    ['Voornaam', 'first_name'],
    ['E-mailadres', 'email'],
  ]);
});

test('a draft saves, and only the published version is for visitors', async () => {
  const id = await make('Two versions');
  const first = await save(id, content(course));
  expect(first.problems).toEqual([]);
  await publish(id);
  const next = content({ ...course, title: 'Which one?' });
  const { revision } = await save(id, next);
  const form = await read(id);
  expect(form.published).toEqual(content(course));
  expect(form.draft).toEqual(next);
  const row = (await answer(send(path))).find((row: { id: string }) => row.id === id);
  expect(row).toMatchObject({ name: 'Two versions', published: true, changed: true });

  await answer(send(`${path}/${id}/discard`, { json: { revision } }));
  const after = await read(id);
  expect(after.draft).toEqual(content(course));
  // An editor that is still open cannot save over it.
  const late = put({ content: next, from: [revision], to: newRevision() });
  await expectRefused(send(`${path}/${id}`, late), 409, 'draft-changed');
  const again = { json: { revision: after.revision } };
  await expectRefused(send(`${path}/${id}/publish`, again), 409, 'nothing-new');
});

test('a form that is not finished is not published', async () => {
  const id = await make('Unfinished');
  const { revision, problems } = await save(id, content({ ...course, title: '' }));
  expect(problems).toEqual([{ at: 'course', problem: 'title' }]);
  const json = { revision };
  await expectRefused(send(`${path}/${id}/publish`, { json }), 400, 'form-not-finished');
});

test('the name of a question is fixed after publishing, but not in a copy', async () => {
  const id = await make('Names');
  await save(id, content(course));
  // Before that, it can still change.
  await save(id, content({ ...course, name: 'class' }));
  await publish(id);
  const { revision } = await read(id);
  const renamed = content({
    ...{ id: 'row', type: 'columns' },
    columns: [
      { width: 1, blocks: [{ ...course, name: 'other' }] },
      { width: 1, blocks: [] },
    ],
  });
  const json = { content: renamed, from: [revision], to: newRevision() };
  await expectRefused(send(`${path}/${id}`, put(json)), 400, 'question-name-fixed');
  await save(id, content({ ...course, name: 'class', title: 'Another title' }));

  const copy = await answer(send(`${path}/${id}/copy`, { json: { name: 'Copy' } }), 201);
  await save(copy.id, renamed);
  expect((await read(copy.id)).published).toBeNull();
});

test('someone can rename and delete a form, and the activity log says so', async () => {
  const id = await make('Old');
  await answer(send(`${path}/${id}/name`, put({ name: ' New ' })));
  await answer(send(`${path}/${id}/name`, put({ name: 'New' })));
  expect((await read(id)).name).toBe('New');
  await publish(id);
  await answer(send(`${path}/${id}`, remove));
  await expectRefused(send(`${path}/${id}`), 404, 'no-form');
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'subjectName'])
    .where('subjectId', '=', id)
    .orderBy('id')
    .execute();
  expect(entries.map(({ kind, subjectName }) => [kind, subjectName])).toEqual([
    ['form.made', 'Old'],
    ['form.renamed', 'New'],
    ['form.published', 'New'],
    ['form.deleted', 'New'],
  ]);
});

test('a form says what it is for, and so does its copy', async () => {
  const json = { name: 'Open day', description: ' For the open day in May. ' };
  const { id } = await answer(send(path, { json }), 201);
  expect((await read(id)).description).toBe('For the open day in May.');
  await answer(send(`${path}/${id}/description`, put({ description: 'For every open day.' })));
  const copy = await answer(send(`${path}/${id}/copy`, { json: { name: 'Copy' } }), 201);
  expect((await read(copy.id)).description).toBe('For every open day.');
  // Visitors never get it.
  const { revision } = await read(id);
  await answer(send(`${path}/${id}/publish`, { json: { revision } }));
  const page = await fetch(`${vocator.publicUrl}/e/forms/${id}`);
  expect([page.status, (await page.text()).includes('For every open day')]).toEqual([200, false]);
  const kinds = await db
    .selectFrom('activity')
    .select('kind')
    .where('kind', '=', 'form.described')
    .execute();
  expect(kinds).toHaveLength(1);
  const long = put({ description: 'x'.repeat(501) });
  expect((await send(`${path}/${id}/description`, long)).status).toBe(400);
  await answer(send(`${path}/${id}`, remove));
});

test('a contact field stays while a form fills it, also in columns', async () => {
  const admin = await vocator.logInAsAdmin();
  const field = { name: 'hobby', title: 'Hobby', type: 'text' };
  const { id: fieldId } = await answer(admin('/auth/api/contact-fields', { json: field }), 201);
  expect((await answer(send(`${path}/fields`))).fields).toContainEqual(
    expect.objectContaining({ name: 'hobby', title: 'Hobby', type: 'text' }),
  );
  const id = await make('With a field');
  const question: FormLeaf = {
    ...{ id: 'hobby', type: 'text', title: 'Hobby', name: 'hobby', field: 'hobby' },
  };
  const columns: FormBlock = {
    ...{ id: 'row', type: 'columns' },
    columns: [
      { width: 1, blocks: [question] },
      { width: 1, blocks: [] },
    ],
  };
  await save(id, content(columns));
  const address = `/auth/api/contact-fields/${fieldId}`;
  expect(await answer(admin(`${address}/use`))).toMatchObject({
    ...{ total: 1, forms: [{ id, name: 'With a field' }] },
  });
  await expectRefused(admin(address, remove), 409, 'field-in-use');
  await publish(id);
  // The published version still fills it.
  await save(id, content(course));
  await expectRefused(admin(address, remove), 409, 'field-in-use');
  await publish(id);
  await answer(admin(address, remove));
});

test('a picture stays while a published form shows it', async () => {
  const admin = await vocator.logInAsAdmin();
  const file = sharp({ create: { width: 60, height: 40, channels: 3, background: '#4a0d2b' } });
  const body = (await file.png().toBuffer()) as BodyInit;
  const headers = { 'Content-Type': 'image/png', 'Picture-Name': 'Clay' };
  // Whoever makes forms can add pictures, also without seeing emails.
  const upload = send('/auth/api/pictures', { method: 'POST', body, headers });
  const picture = await answer(upload, 201);
  await answer(send(`/auth/api/pictures/${picture.id}`));
  // Nobody has to write an alt text.
  const image: FormLeaf = { id: 'clay', type: 'image', picture: picture.id };
  const id = await make('With a picture');
  await save(id, content(image, course));
  await publish(id);
  const html = await (await fetch(`${vocator.publicUrl}/e/forms/${id}`)).text();
  expect(html).toContain(`<img src="${picture.path}" alt=""`);
  const address = `/auth/api/pictures/${picture.id}`;
  expect((await answer(admin(`${address}/uses`))).forms).toEqual([
    { id, name: 'With a picture', published: true, inBin: false },
  ]);
  await expectRefused(admin(address, remove), 409, 'picture-in-version');
  await save(id, content(course));
  await publish(id);
  await save(id, content(image, course));
  await answer(admin(address, remove));
  expect((await read(id)).problems).toEqual([{ at: 'clay', problem: 'gone' }]);
});

test('visitors see a text and a picture while the form is being sent', async () => {
  const admin = await vocator.logInAsAdmin();
  const file = sharp({ create: { width: 60, height: 40, channels: 3, background: '#4a0d2b' } });
  const body = (await file.png().toBuffer()) as BodyInit;
  const headers = { 'Content-Type': 'image/png', 'Picture-Name': 'Clay' };
  const picture = await answer(send('/auth/api/pictures', { method: 'POST', body, headers }), 201);
  const id = await make('With a picture while sending');
  const sending = { text: 'Please <wait>', picture: picture.id };
  await save(id, { ...content(course), sending });
  await publish(id);
  const shown = async () => (await fetch(`${vocator.publicUrl}/e/forms/${id}`)).text();
  const html = await shown();
  expect(html).toContain(`<div class="vf-sending"><div><img src="${picture.path}" alt=""`);
  expect(html).toContain('<p role="status" data-text="Please &lt;wait&gt;"></p>');

  const address = `/auth/api/pictures/${picture.id}`;
  await expectRefused(admin(address, remove), 409, 'picture-in-version');
  await save(id, content(course));
  await publish(id);
  expect(await shown()).not.toContain('class="vf-sending"');
  await save(id, { ...content(course), sending });
  await answer(admin(address, remove));
  expect((await read(id)).problems).toEqual([{ at: 'sending-picture', problem: 'gone' }]);
});

const own = (name: string, type: FormField['type'], values: string[] = []): FormField => ({
  ...{ name, title: name, type, sensitive: false },
  options: values.map((value) => ({ label: value.toUpperCase(), value })),
});
const fields = [...standardFields, own('course', 'choice', ['pottery']), own('news', 'yes-no')];
const problemsOf = (...blocks: FormBlock[]) =>
  findFormProblems(content(...blocks), fields, () => undefined).map(
    ({ at, problem }) => `${at} ${problem}`,
  );
const base = { id: 'q', title: 'Question', name: 'question' };

test.each<[string, FormBlock, string[]]>([
  ['no title', { ...course, title: ' ' }, ['course title']],
  ['a wrong name', { ...course, name: 'My course' }, ['course name']],
  ['no options', { ...course, options: [] }, ['course no-options']],
  ['an empty option', { ...course, options: [{ label: '', value: 'a' }] }, ['course option-empty']],
  [
    'the same option',
    { ...course, options: ['A', 'a'].map((value) => ({ label: value, value })) },
    ['course option-twice'],
  ],
  ['another default', { ...course, default: 'sewing' }, ['course default']],
  ['a wrong email address', { ...base, type: 'email', default: 'ada' }, ['q default']],
  ['a date that is none', { ...base, type: 'date', default: '2026-02-30' }, ['q default']],
  ['a range', { ...base, type: 'number', least: 5, most: 2 }, ['q range']],
  ['too high', { ...base, type: 'number', most: 2, default: 3 }, ['q default']],
  ['too many stars', { ...base, type: 'rating', most: 5, default: 6 }, ['q default']],
  ['a slider', { ...base, type: 'slider', least: 0, most: 5, step: 9 }, ['q step']],
  [
    'a dangerous link',
    { ...base, type: 'consent', link: 'javascript:alert(1)', linkText: 'Privacy' },
    ['q link'],
  ],
  [
    'a merge tag that says where a link goes',
    {
      ...{ id: 'q', type: 'paragraph' },
      lines: [
        { text: [{ type: 'text', text: 'Go', link: '{{contact:site|https://example.com}}' }] },
      ],
    },
    ['blocks empty', 'q link'],
  ],
  ['no such field', { ...course, field: 'gone' }, ['course field-gone']],
  ['another type of field', { ...course, field: 'news' }, ['course field-type']],
])('finds %s', (_name, block, problems) => {
  expect(problemsOf(block)).toEqual(problems);
});

test('finds what is wrong between questions, and in the layout', () => {
  expect(problemsOf()).toEqual(['blocks empty']);
  expect(problemsOf({ id: 'h', type: 'hidden', title: 'Source', name: 'source' })).toEqual([
    'blocks empty',
  ]);
  const email: FormLeaf = { ...base, type: 'email', field: 'email' };
  expect(problemsOf(email, { ...email, id: 'other' })).toEqual([
    'other name-taken',
    'other field-twice',
  ]);
  expect(
    problemsOf(
      course,
      { id: 'heading', type: 'heading', level: 2, text: '' },
      { id: 'image', type: 'image' },
      {
        ...{ id: 'row', type: 'columns' },
        columns: [1, 1].map((width) => ({ width, blocks: [] })),
      },
    ),
  ).toEqual(['heading words', 'image picture', 'row columns']);
  const texts = { ...formTexts.en, submit: ' ' };
  expect(findFormProblems({ ...content(course), texts }, fields, () => undefined)).toEqual([
    { at: 'texts-submit', problem: 'text' },
  ]);
});

test('knows which fields a question can fill, and which options they have', () => {
  const question = (type: string) => ({ ...base, type }) as Question;
  expect(fillable(question('checkbox'))).toEqual(['yes-no']);
  expect(fillable(question('checkboxes'))).toEqual(['choices']);
  expect(fillable(question('email'))).toContain('text');
  expect(fillable(question('text'))).not.toContain('email');
  expect(fillable(question('plugin'))).toEqual([]);
  expect(fillable(question('plugin'), 'number')).toContain('number');
  const field = sure(fields.find(({ name }) => name === 'course'));
  expect(unknownOptions(course as never, field).map(({ value }) => value)).toEqual(['drawing']);
  expect(unknownOptions(course as never, sure(standardFields[0]))).toEqual([]);
});

test('makes a name that is free', () => {
  expect(freeName('Favoriete cursus?', new Set())).toBe('favoriete_cursus');
  expect(freeName('Course', new Set(['course', 'course_2']))).toBe('course_3');
  const long = 'a'.repeat(80);
  expect(freeName(long, new Set(['a'.repeat(60)]))).toBe(`${'a'.repeat(58)}_2`);
});

test('refuses what can never be a form', () => {
  const refused = (...blocks: unknown[]) =>
    !FormContent.safeParse({ ...content(), blocks }).success;
  expect(refused(course, course)).toBe(true);
  expect(refused({ id: 'x', type: 'password', title: 'X', name: 'x' })).toBe(true);
  expect(refused({ id: 'row', type: 'columns', columns: [{ width: 1, blocks: [] }] })).toBe(true);
  const many = Array.from({ length: 201 }, (_, id) => ({ ...course, id: `q${id}` }));
  expect(refused(...many)).toBe(true);
});
