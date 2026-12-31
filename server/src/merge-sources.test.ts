import { sql } from 'kysely';
import { afterAll, beforeAll, expect, test } from 'vitest';

import { connect, migrate } from './database.ts';
import { newContent, type Block, type Content, type Part } from './email-content.ts';
import type { PublishWarning } from './email-warnings.ts';
import { findHtml, keepHtml } from './finished-html.ts';
import { migrations } from './migrations/index.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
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

const field = (id: string, fallback = ''): Part => ({ type: 'field', field: id, fallback });
const paragraph = (...text: Part[]): Block => ({ id: 'a', type: 'text', lines: [{ text }] });
const button = (link: string): Block => ({
  ...{ id: 'b', type: 'button', link },
  text: [{ type: 'text', text: 'Go' }],
});
const content = (blocks: Block[], more: Partial<Content> = {}): Content => ({
  ...newContent(),
  subject: [{ type: 'text', text: 'Clay' }],
  blocks,
  ...more,
});
const newRevision = () => crypto.randomUUID().replaceAll('-', '');
const json = async (path: string, send = admin) => (await send(`/auth/api${path}`)).json();

/** Makes an email with this draft. */
async function email(draft: Content, name = 'Newsletter') {
  const { id } = await (await admin('/auth/api/emails', { json: { name } })).json();
  return { id: id as string, ...(await save(id, draft, name)) };
}
async function save(id: string, draft: Content, name = 'Newsletter') {
  const { revision } = await json(`/emails/${id}`);
  const to = newRevision();
  const response = await admin(`/auth/api/emails/${id}`, {
    method: 'PUT',
    json: { name, content: draft, from: [revision], to },
  });
  expect(response.status).toBe(200);
  return { revision: to, problems: (await response.json()).problems };
}
/** Publishes it with all its warnings. */
async function publish(id: string, revision: string) {
  const warnings: PublishWarning[] = await json(`/emails/${id}/warnings`);
  const seen = warnings.flatMap(({ keys }) => keys);
  return admin(`/auth/api/emails/${id}/publish`, { json: { revision, seen } });
}

async function addField(name: string, more: object = {}): Promise<string> {
  const response = await admin('/auth/api/contact-fields', {
    json: { name, title: name, type: 'text', ...more },
  });
  expect(response.status).toBe(201);
  return (await response.json()).id;
}
const deleteField = (id: string) => admin(`/auth/api/contact-fields/${id}`, { method: 'DELETE' });

test('the editor gets every contact field, and the label and value of a choice', async () => {
  const [contact, email, entry] = await json('/merge-sources');
  expect(email).toMatchObject({
    id: 'email',
    fields: [{ id: 'email:view_online_link' }, { id: 'email:unsubscribe_link' }],
  });
  expect(contact).toMatchObject({ id: 'contact', title: 'Contact' });
  const ids = contact.fields.map(({ id }: { id: string }) => id);
  expect(ids.slice(0, 5)).toEqual(
    ['first_name', 'last_name', 'email', 'phone', 'external_id'].map((name) => `contact:${name}`),
  );
  expect(ids).toEqual(expect.arrayContaining(['contact:country', 'contact:country.value']));
  expect(ids).not.toContain('contact:city.value');
  const writer = await vocator.logInWithRole({ 'emails.view': 'all' });
  expect(await json('/merge-sources', writer)).toEqual([contact, email, entry]);
  const other = await vocator.logInWithRole({ 'contacts.view': 'all' });
  expect((await other('/auth/api/merge-sources')).status).toBe(403);
});

test('a preview has the label or the value, and what to use when it is empty', async () => {
  const words = [field('contact:country'), field('contact:country.value', 'unknown')];
  const { id } = await email(
    content([paragraph(...words), button('https://example.com/?c={{contact:country.value|none}}')]),
  );
  const preview = async (person: string) =>
    (await admin(`/auth/api/emails/${id}/preview?person=${person}`)).text();
  expect(await preview('sample')).toContain('NetherlandsNL');
  expect(await preview('sample')).toContain('https://example.com/?c=NL');
  expect(await preview('nobody')).toContain('unknown');
  expect(await preview('nobody')).toContain('https://example.com/?c=none');
});

test('a preview of a sensitive field shows an example', async () => {
  await addField('diet', { sensitive: true });
  const { id } = await email(content([paragraph(field('contact:diet'))]));
  const send = await vocator.logInWithRole({ 'emails.view': 'all' });
  const page = await send(`/auth/api/emails/${id}/preview?person=sample`);
  expect(await page.text()).toContain('Example');
});

test.each([
  ['in a text', content([paragraph(field('contact:town'))]), 'a', 'tag'],
  ['of the email itself', content([paragraph(field('email:nothing'))]), 'a', 'tag'],
  ['in a link', content([button('https://example.com/?a={{contact:town}}')]), 'b-link', 'tag'],
  [
    'in the subject',
    content([button('https://a.com')], { subject: [field('contact:y')] }),
    'subject',
    'tag',
  ],
  ['in code', content([], { mjml: '<mjml>{{firstName}}</mjml>' }), 'mjml', 'tag'],
  [
    'in a block of a plugin',
    content([
      {
        ...{ id: 'c', type: 'plugin', plugin: 'hello', block: 'greeting' },
        ...{ name: 'Greeting', pluginName: 'Hello' },
        settings: { text: [field('contact:town')] },
      },
    ]),
    'c',
    'tag',
  ],
])('a field that does not exist %s stops publishing', async (_, draft, at, problem) => {
  const { id, revision, problems } = await email(draft);
  expect(problems).toContainEqual(expect.objectContaining({ at, problem }));
  const response = await publish(id, revision);
  expect([response.status, (await response.json()).code]).toEqual([400, 'not-finished']);
});

test('a field of a campaign or of a plugin that is not there does not stop publishing', async () => {
  const { id, revision, problems } = await email(
    content([
      paragraph(field('entry:course', 'a course')),
      button('https://example.com/?c={{entry:course|all}}'),
    ]),
  );
  expect(problems).toEqual([]);
  expect((await publish(id, revision)).status).toBe(201);
  const page = await admin(`/auth/api/emails/${id}/preview?person=sample`);
  expect(await page.text()).toContain('a course');
});

test('a field without a source, or with a wrong name, cannot be saved', async () => {
  const { id } = await email(newContent());
  const { revision } = await json(`/emails/${id}`);
  for (const wrong of ['firstName', 'contact:', 'contact:a.b', 'Contact:email', 'contact:a}}']) {
    const response = await admin(`/auth/api/emails/${id}`, {
      method: 'PUT',
      json: {
        ...{ name: 'X', content: content([paragraph(field(wrong))]) },
        ...{ from: [revision], to: newRevision() },
      },
    });
    expect(response.status).toBe(400);
  }
});

test('a field that an email or a pattern uses cannot be deleted', async () => {
  const course = await addField('course');
  await addField('course_level');
  const nothing = { contacts: 0, emails: [], patterns: [], forms: [], segments: [], rules: 0 };
  const uses = (send = admin) => json(`/contact-fields/${course}/use`, send);
  // Another field with the same start, and normal text, do not count.
  const text: Part = { type: 'text', text: 'contact:course' };
  await email(content([paragraph(field('contact:course_level'), text)]));
  expect(await uses()).toEqual({ ...nothing, total: 0 });

  const inText = await email(content([paragraph(field('contact:course'))]), 'A text');
  const inLink = await email(
    content([button('https://example.com/?c={{contact:course|none}}')]),
    'B link',
  );
  const inCode = await email(content([], { mjml: '<mjml>{{ contact:course }}</mjml>' }), 'C code');
  const pattern = await (
    await admin('/auth/api/patterns', {
      json: {
        ...{ name: 'Header', synced: false },
        content: { format: 3, blocks: [paragraph(field('contact:course'))] },
      },
    })
  ).json();
  expect(await uses()).toEqual({
    contacts: 0,
    emails: [
      { id: inText.id, name: 'A text' },
      { id: inLink.id, name: 'B link' },
      { id: inCode.id, name: 'C code' },
    ],
    patterns: [{ id: pattern.id, name: 'Header' }],
    forms: [],
    rules: 0,
    segments: [],
    total: 4,
  });
  // The names are only for people who may see them.
  const other = await vocator.logInWithRole({ 'fields.view': 'all' });
  expect(await uses(other)).toEqual({ ...nothing, total: 4 });
  const refused = await deleteField(course);
  expect([refused.status, (await refused.json()).code]).toEqual([409, 'field-in-use']);

  // What people get now counts as well, but not the versions before it.
  expect((await publish(inText.id, inText.revision)).status).toBe(201);
  await admin(`/auth/api/emails/${inLink.id}`, { method: 'DELETE' });
  await admin(`/auth/api/emails/${inCode.id}`, { method: 'DELETE' });
  await admin(`/auth/api/patterns/${pattern.id}`, { method: 'DELETE' });
  const { revision } = await save(inText.id, content([button('https://example.com')]));
  expect((await uses()).total).toBe(1);
  expect((await publish(inText.id, revision)).status).toBe(201);
  expect((await uses()).total).toBe(0);
  expect((await deleteField(course)).status).toBe(200);
});

test('a version from before still fills in its fields, also after putting it back', async () => {
  const { id, revision } = await email(content([paragraph(field('contact:first_name'))]));
  expect((await publish(id, revision)).status).toBe(201);
  const was = content([paragraph(field('firstName', 'you'))], { subject: [field('email')] });
  const { rows } = await sql<{ id: string }>`
    insert into email_versions (email_id, number, content, maker_name, note)
    values (${id}, 2, ${JSON.stringify(was)}, 'Ada', 'Old') returning id`.execute(db);
  const version = sure(rows[0]).id;
  const address = ['https://a.com/?a=', { field: 'lastName', fallback: '' }];
  const old = {
    html: ['Hi ', { field: 'firstName', fallback: 'you' }, { address, utm: {} }],
    plain: ['Hi'],
  };
  await keepHtml(db, version, old as never, { publicUrl: vocator.publicUrl });

  const { versions } = await json(`/emails/${id}`);
  expect(versions[0]).toMatchObject({ number: 2, note: 'Old', subject: [field('contact:email')] });
  expect(Date.parse(versions[0].createdAt)).toBeGreaterThan(0);
  const preview = async (person: string) => {
    const query = `version=${version}&person=${person}`;
    return (await admin(`/auth/api/emails/${id}/preview?${query}`)).text();
  };
  // It also gets the line to unsubscribe now.
  expect(await preview('sample')).toMatch(
    /^Hi Noorhttps:\/\/a\.com\/\?a=Bakker<div.*>Unsubscribe</,
  );
  expect(await preview('nobody')).toMatch(/^Hi youhttps:\/\/a\.com\/\?a=<div/);

  const now = await json(`/emails/${id}`);
  const back = await admin(`/auth/api/emails/${id}/put-back`, {
    json: { revision: now.revision, version },
  });
  expect(back.status).toBe(200);
  const { draft, problems } = await json(`/emails/${id}`);
  expect(problems).toEqual([]);
  expect(draft.blocks).toEqual([paragraph(field('contact:first_name', 'you'))]);
  expect(await findHtml(db, version)).toEqual(old);
});

test('the tags of existing emails and patterns get their source once', async () => {
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  try {
    const before = Object.entries(migrations).filter(([name]) => name < '0019');
    await migrate(old, 'migrations', Object.fromEntries(before));
    const draft = (first: string, email: string) =>
      content(
        [
          paragraph(field(first, 'you'), { type: 'text', text: '{{firstName}} and firstName' }),
          button(`https://example.com/?a={{${first}|dear friend}}&b={{${email}}}`),
          {
            ...{ id: 'c', type: 'plugin', plugin: 'hello', block: 'greeting' },
            ...{ name: 'Greeting', pluginName: 'Hello' },
            settings: {
              ...{ text: [field(email)], more_text: 'firstName' },
              to: `https://a.com/{{${email}}}`,
            },
          },
        ],
        { mjml: `<mjml>{{${first}|you}} {{town}}</mjml>`, subject: [field(first)] },
      );
    const pieces = (first: string) => ({
      html: ['<p>{{firstName}}', { field: first, fallback: 'you' }],
      plain: [{ number: 1, address: ['https://a.com/', { field: first, fallback: '' }], utm: {} }],
    });
    const was = JSON.stringify(draft('firstName', 'email'));
    const now = draft('contact:first_name', 'contact:email');
    const { rows } = await sql<{ id: string }>`
      insert into emails (name, draft, revision) values ('A', ${was}, 'x') returning id`.execute(
      old,
    );
    const { rows: versions } = await sql<{ id: string }>`
      insert into email_versions (email_id, number, content, maker_name)
      values (${sure(rows[0]).id}, 1, ${was}, 'Ada') returning id`.execute(old);
    const { html, plain } = pieces('firstName');
    await sql`
      with made as (
        insert into email_html (hash, html, plain)
        values ('old', ${JSON.stringify(html)}, ${JSON.stringify(plain)}) returning id
      )
      insert into email_version_html (version_id, html_id)
      select ${sure(versions[0]).id}, id from made`.execute(old);
    await sql`insert into email_templates (name, content) values ('T', ${was})`.execute(old);
    await sql`
      insert into patterns (name, synced, draft, revision, published)
      values ('P', true, ${was}, 'x', ${was}), ('Q', true, ${was}, 'x', null)`.execute(old);

    await migrate(old, 'migrations', migrations);
    const read = async (table: string, column: string) => {
      const { rows } = await sql<{ json: string }>`
        select ${sql.ref(column)}::text as json from ${sql.table(table)} order by id`.execute(old);
      return rows.map(({ json }) => JSON.parse(json));
    };
    expect(await read('emails', 'draft')).toEqual([now]);
    // What was published never changes, not even the names in it.
    expect(await read('email_versions', 'content')).toEqual([JSON.parse(was)]);
    expect(await read('email_templates', 'content')).toEqual([now]);
    expect(await read('patterns', 'draft')).toEqual([now, now]);
    expect(await read('patterns', 'published')).toEqual([now, null]);
    expect(await findHtml(old, sure(versions[0]).id)).toEqual(pieces('firstName'));
    await expect(sql`update email_versions set note = 'x'`.execute(old)).rejects.toThrow('never');
    await expect(sql`update email_html set html = '[]'`.execute(old)).rejects.toThrow('never');
  } finally {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  }
});
