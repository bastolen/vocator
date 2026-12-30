import { afterAll, beforeAll, expect, test, vi } from 'vitest';

import type { Content, Part } from './email-content.ts';
import {
  askPlugins,
  mostForGmail,
  type EmailCheck,
  type PublishWarning,
} from './email-warnings.ts';
import type { Json } from './testing-json.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, drop } = await createTestDatabase();
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

beforeAll(async () => {
  vocator = await startVocator({ db });
  send = await vocator.logInAsAdmin();
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

const newRevision = () => crypto.randomUUID().replaceAll('-', '');
const words = (text: string): Part => ({ type: 'text', text });
const field = (field: string, fallback = ''): Part => ({ type: 'field', field, fallback });
const paragraph = (id: string, ...text: Part[]) => ({
  id,
  type: 'text' as const,
  lines: [{ text }],
});
const content = (change: Partial<Content> = {}): Content => ({
  ...{ format: 3, subject: [words('Hi')], preview: [], blocks: [paragraph('text', words('Hi'))] },
  ...change,
});

async function answer(path: string, init?: Parameters<Send>[1]): Promise<Json> {
  const response = await send(`/auth/api${path}`, init);
  expect(response.ok, `${path}: ${response.status}`).toBe(true);
  return response.json();
}

async function save(path: string, draft: object, json: object = {}) {
  const { revision } = await answer(path);
  const to = newRevision();
  const body = { name: 'Test', content: draft, from: [revision], to, ...json };
  expect((await answer(path, { method: 'PUT', json: body })).problems).toEqual([]);
  return to;
}

async function make(draft: Content, kind = 'marketing') {
  const { id } = await answer('/emails', { json: { name: 'Test', kind } });
  return { id: id as string, revision: await save(`/emails/${id}`, draft) };
}

const warningsOf = (id: string): Promise<PublishWarning[]> => answer(`/emails/${id}/warnings`);
const publish = (id: string, revision: string, seen?: string[]) =>
  send(`/auth/api/emails/${id}/publish`, { json: { revision, seen } });

test('names every merge tag without a default text once, with its first place', async () => {
  const { id } = await make(
    content({
      subject: [words('Hi '), field('contact:first_name')],
      preview: [field('contact:city')],
      blocks: [
        paragraph('one', field('contact:first_name'), field('contact:last_name', 'you')),
        {
          ...{ id: 'button', type: 'button', text: [words('Go')] },
          link: 'https://example.com/?phone={{contact:phone}}&from={{contact:country|nowhere}}',
        },
        // The same field with a default text in one place and without in another.
        paragraph('two', field('contact:last_name')),
      ],
    }),
  );
  const [warning, ...others] = await warningsOf(id);
  expect(others).toEqual([]);
  expect(warning?.kind === 'no-default' && warning.fields).toEqual([
    { field: 'contact:first_name', at: 'subject' },
    { field: 'contact:city', at: 'preview' },
    { field: 'contact:phone', at: 'button' },
    { field: 'contact:last_name', at: 'two' },
  ]);
});

test('says nothing about the address and the links of Vocator, which are always there', async () => {
  const link = '{{email:unsubscribe_link}}';
  const { id, revision } = await make(
    content({
      blocks: [
        paragraph('text', field('contact:email'), field('contact:first_name', 'you')),
        { id: 'button', type: 'button', text: [words('Stop')], link },
      ],
    }),
  );
  expect(await warningsOf(id)).toEqual([]);
  expect((await publish(id, revision)).status).toBe(201);
});

test('finds merge tags in code', async () => {
  const mjml =
    '<mjml><mj-body><mj-section><mj-column><mj-text>Hi {{contact:first_name}} {{contact:last_name|you}}</mj-text></mj-column></mj-section></mj-body></mjml>';
  const { id } = await make(content({ mjml }));
  expect(await warningsOf(id)).toMatchObject([
    { fields: [{ field: 'contact:first_name', at: 'mjml' }] },
  ]);
});

test('publishes an email with warnings only after someone saw all of them', async () => {
  const pattern = await answer('/patterns', { json: { name: 'Greeting', synced: true } });
  const path = `/patterns/${pattern.id}`;
  const publishPattern = async (...text: Part[]) => {
    const revision = await save(path, { format: 3, blocks: [paragraph('hello', ...text)] });
    await answer(`${path}/publish`, { json: { revision } });
  };
  await publishPattern(words('Hello'));
  const blocks: Content['blocks'] = [
    paragraph('text', field('contact:first_name')),
    { id: 'greeting', type: 'pattern', pattern: pattern.id },
  ];
  const { id, revision } = await make(content({ blocks }));
  const seen = (await warningsOf(id)).flatMap(({ keys }) => keys);
  expect(seen).toEqual(['no-default:contact:first_name']);

  // A colleague changes the pattern in the meantime.
  await publishPattern(field('contact:city'));
  for (const known of [undefined, seen]) {
    const refused = await publish(id, revision, known);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ code: 'new-warnings' });
  }
  expect((await answer(`/emails/${id}`)).versions).toEqual([]);

  const [warning] = await warningsOf(id);
  expect(warning).toMatchObject({
    fields: [{ at: 'text' }, { field: 'contact:city', at: 'greeting' }],
  });
  expect((await publish(id, revision, warning?.keys)).status).toBe(201);
});

test('warns when the email is too large for Gmail as it is sent', async () => {
  // Every paragraph has the same size, so this ends close to the limit.
  const long = (count: number) =>
    content({
      blocks: Array.from({ length: count }, (_, index) =>
        paragraph(`p${index}`, words('é'.repeat(5000))),
      ),
    });
  const small = await make(long(8));
  expect(await warningsOf(small.id)).toEqual([]);
  const large = await make(long(11));
  const [warning] = await warningsOf(large.id);
  expect(warning).toMatchObject({ kind: 'too-large', keys: ['too-large'], at: 'blocks' });
  expect(warning?.kind === 'too-large' && warning.size).toBeGreaterThan(mostForGmail);
});

test('a mistake of a plugin is no warning, and does not take away the others', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const check = (key: string, check: EmailCheck['check']) => ({ key, plugin: 'Shop', check });
  const looked = vi.fn(() => ({ text: 'Too many words', at: 'subject' as const }));
  const link = { number: 1, utm: {}, address: ['https://example.com/', field('contact:city')] };
  const made = {
    ...{ id: 'a', name: 'Test', kind: 'service' as const },
    draft: content({ subject: [field('contact:first_name', 'you')] }),
    html: ['<a href="', link, '">Go</a>'] as never,
    plain: ['Go'],
  };
  const checks = [
    check('broken', () => {
      throw new Error('No');
    }),
    check('none', async () => undefined),
    check('words', looked),
  ];
  expect(await askPlugins(checks, made, { line: { text: '' } })).toMatchObject([
    { kind: 'plugin', keys: ['words'], plugin: 'Shop', text: 'Too many words', at: 'subject' },
  ]);
  expect(looked).toHaveBeenCalledWith({
    ...{ id: 'a', name: 'Test', kind: 'service', text: 'Go' },
    subject: '{{contact:first_name|you}}',
    html: '<a href="https://example.com/{{contact:city}}">Go</a>',
  });
  expect(error).toHaveBeenCalledOnce();
  error.mockRestore();
});

test('only who may change emails sees the warnings', async () => {
  const { id } = await make(content());
  const reader = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect((await reader(`/auth/api/emails/${id}/warnings`)).status).toBe(403);
});
