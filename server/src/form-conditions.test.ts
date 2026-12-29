import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import type { Permissions } from '@vocator/plugin-kit/server';

import { readAnswers } from './form-answers.ts';
import { isMatch, shownQuestions, subjectsBefore } from './form-conditions.ts';
import { formAfter, FormContent, formTexts, type FormBlock } from './form-content.ts';
import { findFormProblems } from './form-problems.ts';
import { createPluginQuestions } from './form-questions.ts';
import { createVisits } from './form-visits.ts';
import { formSteps } from './migrations/0044-form-steps.ts';
import { operatorsOf, type Kind, type Rule, type RuleGroup } from './rules.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, testSecret, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;
const rights: Permissions = { 'forms.view': 'all', 'forms.edit': 'all' };

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInWithRole(rights);
});
afterAll(async () => {
  vocator.stop();
  await drop();
});

const nobody = () => undefined;
const plugins = createPluginQuestions();
const when = (on: string, is: Rule['is'], value?: Rule['value']): RuleGroup => ({
  ...{ match: 'all', rules: [{ on, is, ...(value !== undefined && { value }) }] },
});
const block = (type: string, id: string, more: object = {}) =>
  ({ id, type, title: `Question ${id}`, name: id, ...more }) as unknown as FormBlock;
const step = (id: string, showIf?: RuleGroup) =>
  ({ id, type: 'step', ...(showIf && { showIf }) }) as FormBlock;

const kind = block('radio', 'kind', {
  options: ['course', 'visit'].map((value) => ({ label: value, value })),
});
const isCourse = when('kind', 'any', ['course']);
/** Someone chooses a course or a visit. Only a course asks for more, also in a step of its own. */
const blocks: FormBlock[] = [
  kind,
  {
    ...{ id: 'group', type: 'section', showIf: isCourse },
    blocks: [block('text', 'level', { required: true }), block('checkbox', 'clay')],
  } as FormBlock,
  step('second', isCourse),
  block('date', 'day', { required: true }),
  step('third'),
  block('email', 'email', { required: true }),
  block('text', 'about_level', { showIf: when('level', 'filled') }),
];
const content = (blocks: FormBlock[], more: Partial<FormContent> = {}): FormContent => ({
  ...{ format: 1, blocks, texts: formTexts.en, after: formAfter.en },
  ...more,
});
const namesIn = (sent: Record<string, string[]>) =>
  shownQuestions(blocks, sent, nobody).map(({ block }) => block.name);

test('a group, a step and a question are only there when the answers fit', () => {
  expect(namesIn({})).toEqual(['kind', 'email']);
  expect(namesIn({ kind: ['course'], level: ['High'] })).toEqual([
    ...['kind', 'level', 'clay', 'day', 'email', 'about_level'],
  ]);
  // The answer to a question that is not there does not count for the next one.
  expect(namesIn({ kind: ['visit'], level: ['High'] })).toEqual(['kind', 'email']);
  const steps = shownQuestions(blocks, { kind: ['course'] }, nobody).map(({ step }) => step);
  expect(steps).toEqual([0, 0, 0, 1, 2]);
});

describe('answers', () => {
  const read = (sent: Record<string, string[]>, how: { hasScript: boolean; upTo?: number }) => {
    const { answers, errors } = readAnswers(content(blocks), sent, plugins, how);
    return { answers, wrong: [...errors.keys()] };
  };
  const visit = { kind: ['visit'], level: ['High'], day: ['no day'], email: ['ada@example.com'] };

  test('of questions that are not there are not kept, and not checked', () => {
    expect(read(visit, { hasScript: true })).toEqual({
      ...{ answers: { kind: 'visit', email: 'ada@example.com' }, wrong: [] },
    });
  });

  test('are only required with a condition when the script can hide the question', () => {
    const course = { kind: ['course'], email: ['ada@example.com'] };
    expect(read(course, { hasScript: true }).wrong).toEqual(['level', 'day']);
    expect(read(course, { hasScript: false }).wrong).toEqual([]);
    expect(read({}, { hasScript: false }).wrong).toEqual(['email']);
  });

  test('are checked up to the step where someone is', () => {
    expect(read({ kind: ['course'] }, { hasScript: true, upTo: 0 }).wrong).toEqual(['level']);
    expect(read({ kind: ['visit'] }, { hasScript: true, upTo: 0 }).wrong).toEqual([]);
  });
});

test.each<[Kind, Rule['is'], Rule['value'], string[], boolean]>([
  ['text', 'is', 'JOSÉ', ['  Jose\u0301 '], true],
  ['text', 'is-not', 'a', [], true],
  ['text', 'contains', 'b.c', ['ab.cd'], true],
  ['text', 'contains', 'b.c', ['abxcd'], false],
  ['text', 'contains-not', 'b', ['b'], false],
  ['text', 'starts', 'a', ['Abc'], true],
  ['text', 'ends', 'c', ['Abc'], true],
  ['text', 'filled', undefined, [' '], false],
  ['text', 'empty', undefined, [' '], true],
  ['number', 'is', 1.5, ['1,5'], true],
  ['number', 'is-not', 2, [''], true],
  ['number', 'more', 9, ['10'], true],
  ['number', 'less', 10, ['9'], true],
  ['number', 'less', 10, [''], false],
  ['number', 'between', [1, 3], ['3'], true],
  ['date', 'on', '2026-05-01', ['2026-05-01'], true],
  ['date', 'before', '2026-05-01', ['2026-04-30'], true],
  ['date', 'after', '2026-05-01', ['2026-05-01'], false],
  ['date', 'between', ['2026-05-01', '2026-05-03'], ['2026-05-03'], true],
  ['yes-no', 'is', true, ['yes'], true],
  ['yes-no', 'is', false, [], true],
  ['choice', 'any', ['a', 'b'], ['b'], true],
  ['choice', 'none', ['a'], [], true],
  ['choices', 'all', ['a', 'b'], ['a'], false],
  ['choices', 'any', ['a', 'b'], ['a'], true],
])('%s %s %j with the answer %j is %s', (kind, is, value, sent, expected) => {
  expect(isMatch({ match: 'all', rules: [{ name: 'q', kind, is, value }] }, { q: sent })).toBe(
    expected,
  );
});

test('and, or, not and groups work as in segments', () => {
  const rule = (name: string, not?: true) => ({
    ...{ name, kind: 'text' as const, is: 'filled' as const, ...(not && { not }) },
  });
  const match = (match: 'all' | 'any', ...rules: Parameters<typeof isMatch>[0]['rules']) =>
    isMatch({ match, rules }, { a: ['1'], b: [] });
  expect(match('all', rule('a'), rule('b'))).toBe(false);
  expect(match('any', rule('a'), rule('b'))).toBe(true);
  expect(match('all', rule('a'), rule('b', true))).toBe(true);
  expect(match('all', rule('a'), { match: 'any', rules: [rule('b'), rule('a')] })).toBe(true);
});

test('a condition can only be about earlier questions, and never about today', () => {
  const before = (id: string) => subjectsBefore(blocks, id, nobody, []).map(({ on }) => on);
  expect(before('kind')).toEqual([]);
  expect(before('level')).toEqual(['kind']);
  expect(before('third')).toEqual(['kind', 'level', 'clay', 'day']);
  const day = sure(subjectsBefore(blocks, 'third', nobody, []).at(-1));
  expect(operatorsOf(day)).toEqual(['on', 'before', 'after', 'between', 'filled', 'empty']);
});

test('a form is only published when its steps and conditions are right', () => {
  const problemsOf = (...blocks: FormBlock[]) =>
    findFormProblems(content(blocks), [], nobody).map(({ at, problem }) => `${at} ${problem}`);
  expect(problemsOf(...blocks)).toEqual([]);
  const text = block('text', 'text');
  expect(problemsOf(step('first'), text, step('two'), step('last'))).toEqual([
    ...['first step-empty', 'two step-empty', 'last step-empty'],
  ]);
  expect(problemsOf(text, { id: 'group', type: 'section', blocks: [] })).toEqual(['group columns']);
  const withRule = (showIf: RuleGroup) => problemsOf(kind, { ...text, showIf } as FormBlock);
  expect(withRule(when('kind', 'any', ['visit']))).toEqual([]);
  expect(withRule(when('kind', 'any', ['gone']))).toEqual(['text condition']);
  expect(withRule(when('kind', 'contains', 'visit'))).toEqual(['text condition']);
  expect(withRule(when('text', 'filled'))).toEqual(['text condition']);
  const texts = { ...formTexts.en, next: '' };
  const one = (blocks: FormBlock[]) => findFormProblems(content(blocks, { texts }), [], nobody);
  expect(one([text])).toEqual([]);
  expect(one(blocks)).toEqual([{ at: 'texts-next', problem: 'text' }]);
});

test('steps and groups are only in the form itself', () => {
  const isRefused = (...blocks: unknown[]) =>
    !FormContent.safeParse({ ...content([]), blocks }).success;
  const group = (inside: unknown) => ({ id: 'one', type: 'section', blocks: [inside] });
  expect(isRefused(group(block('text', 'a')))).toBe(false);
  expect(isRefused(group(step('a')))).toBe(true);
  expect(isRefused(group({ ...group(block('text', 'a')), id: 'two' }))).toBe(true);
  expect(isRefused({ ...block('text', 'a'), showIf: { match: 'some', rules: [] } })).toBe(true);
});

async function add(draft: FormContent, published: FormContent | null = null) {
  const { id } = await db
    .insertInto('forms')
    .values({
      ...{ name: 'Form', draft, revision: 'a', createdBy: null, changedBy: null },
      ...{ published, publishedRevision: published && 'a', publishedAt: published && new Date() },
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
}

async function post(id: string, answers: Record<string, string>, kind?: 'script' | 'step') {
  const { token } = createVisits(testSecret).open(id);
  const response = await fetch(`${vocator.publicUrl}/e/forms/${id}`, {
    ...{ method: 'POST', body: new URLSearchParams({ _token: token, ...answers }) },
    headers: kind && { 'Vocator-Form': kind },
  });
  return { status: response.status, text: await response.text() };
}
const countEntries = async (id: string) =>
  (await db.selectFrom('formEntries').select('answers').where('formId', '=', id).execute()).map(
    ({ answers }) => answers,
  );

test('someone goes to the next step when it is right, and nothing is saved yet', async () => {
  const id = await add(content(blocks), content(blocks));
  const wrong = await post(id, { kind: 'course', _step: '0' }, 'step');
  const { html } = JSON.parse(wrong.text);
  expect(html).toContain('<a href="#q-level">Question level</a>: Fill in this question.');
  expect(html).not.toContain('<a href="#q-day">');
  const right = await post(id, { kind: 'visit', _step: '0' }, 'step');
  expect(JSON.parse(right.text)).toEqual({ isRight: true });
  expect(await countEntries(id)).toEqual([]);
});

test('without the script, everything is on one page and only what counts is saved', async () => {
  const id = await add(content(blocks), content(blocks));
  const html = await (await fetch(`${vocator.publicUrl}/e/forms/${id}`)).text();
  const [page = ''] = html.split('<script>');
  expect(page.match(/class="vf-step"/g)).toHaveLength(3);
  expect(page).not.toMatch(/<fieldset[^>]* (hidden|disabled)/);
  // Only the email address is required for everyone.
  expect(page.match(/ required>/g)).toHaveLength(1);
  expect(page.match(/ data-required>/g)).toHaveLength(2);
  const { status } = await post(id, { kind: 'visit', level: 'High', email: 'ada@example.com' });
  expect(status).toBe(200);
  expect(await countEntries(id)).toEqual([{ kind: 'visit', email: 'ada@example.com' }]);
});

test('the preview checks a draft as visitors do, saves nothing, and is not for websites', async () => {
  const id = await add(
    content(blocks, { after: { ...formAfter.en, type: 'page', link: 'https://a.example' } }),
  );
  const path = `/auth/api/forms/${id}/preview?version=draft`;
  const page = await send(path);
  expect(page.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'self'");
  expect(await page.text()).toContain('Question level');
  const sendForm = async (answers: Record<string, string>) => {
    const body = new URLSearchParams(answers);
    const type = 'application/x-www-form-urlencoded';
    const headers = { 'Vocator-Form': 'script', 'Content-Type': type };
    return (await (await send(path, { method: 'POST', body, headers })).json()).html as string;
  };
  expect(await sendForm({ kind: 'visit' })).toContain('Fill in this question.');
  expect(await sendForm({ kind: 'visit', email: 'ada@example.com' })).toContain(
    'Visitors now go to https://a.example',
  );
  expect(await countEntries(id)).toEqual([]);
  expect((await send(`/auth/api/forms/${id}/preview?version=live`)).status).toBe(404);
  const other = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await other(path)).status).toBe(403);
});

test('forms from before get the texts for steps, in their own language', async () => {
  const old = (language: 'en' | 'nl') => {
    const { next: _next, back: _back, step: _step, ...texts } = formTexts[language];
    return content([kind], { texts: { ...texts, submit: 'Go' } as FormContent['texts'] });
  };
  const [dutch, english] = [await add(old('nl')), await add(old('en'), old('en'))];
  await formSteps(db as never);
  const read = (id: string) =>
    db
      .selectFrom('forms')
      .select(['draft', 'published'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
  expect((await read(dutch)).draft.texts).toEqual({ ...formTexts.nl, submit: 'Go' });
  expect((await read(dutch)).published).toBeNull();
  expect(sure((await read(english)).published).texts).toEqual({ ...formTexts.en, submit: 'Go' });
});
