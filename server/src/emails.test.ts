import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import type { Email } from '@vocator/emails';

import { connect, migrate } from './database.ts';
import { newContent, type Content } from './email-content.ts';
import { migrations } from './migrations/index.ts';
import { sure } from './sure.ts';
import { createTestDatabase, startVocator, type Send } from './testing.ts';

const { db, url, drop } = await createTestDatabase();
const mails: (Email & { to: string })[] = [];
let mailWorks = true;
let vocator: Awaited<ReturnType<typeof startVocator>>;
let send: Send;

const path = '/auth/api/emails';
const rights = { 'emails.view': 'all', 'emails.edit': 'all', 'emails.delete': 'all' } as const;

beforeAll(async () => {
  const sendMail = async (mail: Email & { to: string }) => {
    if (!mailWorks) {
      throw new Error('No mail today');
    }
    mails.push(mail);
  };
  vocator = await startVocator({ db, sendMail });
  send = await vocator.logInWithRole(rights);
});

afterAll(async () => {
  vocator.stop();
  await drop();
});

beforeEach(() => void mails.splice(0));

const put = (json: unknown) => ({ method: 'PUT', json });
const remove = { method: 'DELETE' };
const newRevision = () => crypto.randomUUID().replaceAll('-', '');

const content = (words: string, link = 'https://example.com'): Content => ({
  format: 3,
  subject: [{ type: 'text', text: words }],
  preview: [],
  blocks: [
    {
      id: 'text',
      type: 'text',
      lines: [
        {
          text: [
            { type: 'text', text: `${words} for ` },
            { type: 'field', field: 'contact:first_name', fallback: 'you' },
          ],
        },
      ],
    },
    { id: 'button', type: 'button', text: [{ type: 'text', text: 'Go' }], link },
  ],
});

const read = async (id: string) => (await send(`${path}/${id}`)).json();

async function make(name = 'Newsletter') {
  const response = await send(path, { json: { name } });
  expect(response.status).toBe(201);
  return (await response.json()).id as string;
}

/** Saves over whatever is there now. */
async function save(id: string, draft: Content, name = 'Newsletter') {
  const to = newRevision();
  const { revision } = await read(id);
  const response = await send(`${path}/${id}`, put({ name, content: draft, from: [revision], to }));
  expect(response.status).toBe(200);
  return to;
}

const publish = (id: string, revision: string, note?: string) =>
  send(`${path}/${id}/publish`, { json: { revision, note } });

/** An email with one version for each of the words. The newest version comes first. */
async function published(...words: string[]) {
  const id = await make();
  for (const word of words) {
    expect((await publish(id, await save(id, content(word)), `About ${word}`)).status).toBe(201);
  }
  return { id, versions: (await read(id)).versions as { id: string; number: number }[] };
}

async function expectRefused(answer: Promise<Response>, status: number, code: string) {
  const response = await answer;
  expect([response.status, (await response.json()).code]).toEqual([status, code]);
}

const count = async (table: 'emails' | 'emailVersions' | 'activity') =>
  Number(
    sure(
      await db
        .selectFrom(table)
        .select((row) => row.fn.countAll().as('n'))
        .executeTakeFirst(),
    ).n,
  );

test('every route needs its permission', async () => {
  const { id, versions } = await published('One');
  const { revision } = await read(id);
  const save = { name: 'X', content: content('X'), from: [revision], to: newRevision() };
  const routes: [string, string, Parameters<Send>[1]?][] = [
    ['emails.view', path],
    ['emails.view', `${path}/${id}`],
    ['emails.view', `${path}/${id}/preview`],
    ['emails.view', `${path}/${id}/html`],
    ['emails.edit', `${path}/${id}/mjml`],
    ['emails.edit', path, { json: { name: 'X' } }],
    ['emails.edit', `${path}/${id}`, put(save)],
    ['emails.edit', `${path}/${id}/copy`, { json: { name: 'X' } }],
    ['emails.edit', `${path}/${id}/publish`, { json: { revision } }],
    [
      'emails.edit',
      `${path}/${id}/put-back`,
      { json: { revision, version: sure(versions[0]).id } },
    ],
    ['emails.edit', `${path}/${id}/test`, { json: { to: 'x@example.com' } }],
    ['emails.delete', `${path}/${id}`, remove],
  ];
  const before = [await count('emails'), await count('emailVersions'), await read(id)];
  for (const permission of [undefined, 'emails.view', 'emails.edit', 'emails.delete']) {
    const someone = await vocator.logInWithRole({
      'users.view': 'all',
      ...(permission && { [permission]: 'all' }),
    });
    for (const [needed, address, init] of routes) {
      if (needed !== permission) {
        await expectRefused(someone(address, init), 403, 'not-allowed');
      } else if (needed === 'emails.view') {
        expect((await someone(address, init)).status).toBe(200);
      }
    }
  }
  for (const [, address, init] of routes) {
    expect((await vocator.browser()(address, init)).status).toBe(401);
  }
  expect([await count('emails'), await count('emailVersions'), await read(id)]).toEqual(before);
  expect(mails).toEqual([]);
});

test('a new email has UTM tags, and its campaign follows the name', async () => {
  const id = await make('Spring & summer');
  const { draft, senders, usualSender } = await read(id);
  const utm = { source: 'newsletter', medium: 'email', campaign: 'spring-summer' };
  expect(draft.utm).toEqual(utm);
  expect({ senders, usualSender }).toEqual({ senders: [], usualSender: null });
  const copy = async (name: string) => {
    const response = await send(`${path}/${id}/copy`, { json: { name } });
    return (await read((await response.json()).id)).draft.utm;
  };
  expect(await copy('Autumn')).toEqual({ ...utm, campaign: 'autumn' });
  // What someone wrote themselves stays.
  await save(id, { ...draft, utm: { campaign: 'mine' } }, 'Spring & summer');
  expect(await copy('Winter')).toEqual({ campaign: 'mine' });
});

test('make, write, copy and delete an email, with entries in the activity log', async () => {
  await db.deleteFrom('activity').execute();
  const id = await make('Spring');
  await save(id, content('Hello'), 'Spring 2027');
  const { revision } = await read(id);
  await publish(id, revision, ' First try ');
  const copy = (await (await send(`${path}/${id}/copy`, { json: { name: 'Summer' } })).json()).id;
  expect(await read(copy)).toMatchObject({ name: 'Summer', draft: content('Hello'), versions: [] });
  const list = await (await send(path)).json();
  expect(list.slice(0, 2)).toMatchObject([
    { id: copy, version: null, changed: true, changedBy: 'Someone' },
    { id, name: 'Spring 2027', version: 1, changed: false },
  ]);

  expect((await send(`${path}/${id}`, remove)).status).toBe(200);
  await expectRefused(send(`${path}/${id}`), 404, 'no-email');
  expect((await read(copy)).name).toBe('Summer');
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'userName', 'subjectName', 'details'])
    .orderBy('at')
    .orderBy('id')
    .execute();
  expect(entries.map((entry) => Object.values(entry))).toEqual([
    ['email.made', 'Someone', 'Spring', {}],
    ['email.published', 'Someone', 'Spring 2027', { version: 1, note: 'First try' }],
    ['email.copied', 'Someone', 'Summer', { copyOf: 'Spring 2027' }],
    ['email.deleted', 'Someone', 'Spring 2027', {}],
  ]);
});

test('of two people who save at once only one succeeds, and the other hears it', async () => {
  const id = await make();
  const other = await vocator.logInWithRole(rights);
  const { revision } = await read(id);
  const answers = await Promise.all(
    Array.from({ length: 8 }, (_, index) => {
      const json = {
        name: `${index}`,
        content: content(`${index}`),
        from: [revision],
        to: newRevision(),
      };
      return (index % 2 ? send : other)(`${path}/${id}`, put(json));
    }),
  );
  const winners = answers.flatMap(({ status }, index) => (status === 200 ? [`${index}`] : []));
  expect(winners).toHaveLength(1);
  expect((await read(id)).name).toBe(winners[0]);
  const loser = sure(answers.find(({ status }) => status !== 200));
  await expectRefused(Promise.resolve(loser), 409, 'draft-changed');
});

test('a save of which the answer got lost does not get in the way of the next one', async () => {
  const id = await make();
  const { revision } = await read(id);
  const [lost, next] = [newRevision(), newRevision()];
  const draft = (words: string, from: string[], to: string) =>
    send(`${path}/${id}`, put({ name: 'A', content: content(words), from, to }));
  expect((await draft('one', [revision], lost)).status).toBe(200);
  // The browser does not know whether `lost` arrived, so it names both.
  expect((await draft('two', [revision, lost], next)).status).toBe(200);
  // The first one arrives again, much too late.
  await expectRefused(draft('one', [revision], lost), 409, 'draft-changed');
  expect((await read(id)).draft).toEqual(content('two'));
});

test('publishing takes exactly the draft that someone saw, once', async () => {
  const id = await make();
  const { revision } = await read(id);
  await expectRefused(publish(id, revision), 400, 'not-finished');
  const next = await save(id, content('One'));
  await expectRefused(publish(id, revision), 409, 'draft-changed');

  const answers = await Promise.all(Array.from({ length: 6 }, () => publish(id, next)));
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
  await expectRefused(publish(id, next), 409, 'nothing-new');
  expect((await read(id)).versions).toMatchObject([{ number: 1, note: '', maker: 'Someone' }]);

  // An address that is not safe can be in a draft, but never in a version.
  const bad = await save(id, content('Two', 'javascript:alert(1)'));
  expect((await read(id)).problems).toEqual([{ at: 'button-link', problem: 'link' }]);
  await expectRefused(publish(id, bad), 400, 'not-finished');
});

test('versions count on without a gap or a double, also when many people publish', async () => {
  const id = await make();
  let done = 0;
  const work = async () => {
    while (done < 12) {
      const { revision } = await read(id);
      const to = newRevision();
      const json = { name: 'A', content: content(to), from: [revision], to };
      if ((await send(`${path}/${id}`, put(json))).ok && (await publish(id, to)).ok) {
        done++;
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  const { versions } = await read(id);
  const numbers = versions.map(({ number }: { number: number }) => number);
  expect(numbers).toEqual(Array.from({ length: done }, (_, index) => done - index));
});

test('a version never changes, also not in the database', async () => {
  const { id, versions } = await published('One');
  const version = sure(versions[0]).id;
  const row = () =>
    db.selectFrom('emailVersions').selectAll().where('id', '=', version).executeTakeFirst();
  const before = await row();
  const page = await (await send(`${path}/${id}/preview?person=sample&version=${version}`)).text();
  await save(id, content('Two'));

  for (const statement of [
    sql`update email_versions set note = 'x' where id = ${version}`,
    sql`update email_versions set content = '{}'`,
    sql`delete from email_versions where id = ${version}`,
  ]) {
    await expect(statement.execute(db)).rejects.toThrow('never changes');
  }
  expect(await row()).toEqual(before);
  expect(await (await send(`${path}/${id}/preview?person=sample&version=${version}`)).text()).toBe(
    page,
  );
  expect(page).toContain('One for Noor');

  // Not when its maker is deleted either.
  const maker = await vocator.logInWithRole(rights);
  const { user } = await (await maker('/auth/api/session')).json();
  const { revision } = await read(id);
  await maker(`${path}/${id}/publish`, { json: { revision } });
  await db.deleteFrom('users').where('id', '=', user.id).execute();
  expect((await read(id)).versions[0]).toMatchObject({ number: 2, maker: 'Someone' });

  // The whole email can go, with its versions.
  expect((await send(`${path}/${id}`, remove)).status).toBe(200);
  expect(await row()).toBeDefined();
  expect((await send(`/auth/api/bin/email/${id}`, remove)).status).toBe(200);
  expect(await row()).toBeUndefined();
});

test('a cover from before it had blocks gets them when its version is put back', async () => {
  const { id } = await published('One');
  const words = [{ type: 'text', text: 'Clay' }];
  const cover = {
    id: 'c',
    type: 'cover',
    level: 1,
    heading: words,
    text: [],
    button: [],
    link: '',
  };
  const old = { ...content('One'), blocks: [cover] };
  const { id: version } = await db
    .insertInto('emailVersions')
    .values({ emailId: id, number: 2, content: JSON.stringify(old), makerName: 'Ada' } as never)
    .returning('id')
    .executeTakeFirstOrThrow();
  const { revision } = await read(id);
  const answer = await send(`${path}/${id}/put-back`, { json: { version, revision } });
  expect(answer.status).toBe(200);
  expect((await read(id)).draft.blocks).toEqual([
    { id: 'c', type: 'cover', blocks: [{ id: 'c-1', type: 'heading', level: 1, text: words }] },
  ]);
});

test('an old version becomes the draft again', async () => {
  const { id, versions } = await published('One', 'Two');
  const [two, one] = versions.map((version) => version.id);
  const putBack = (version: string, revision: string) =>
    send(`${path}/${id}/put-back`, { json: { version, revision } });
  const { revision } = await read(id);
  expect((await putBack(sure(one), revision)).status).toBe(200);
  await expectRefused(putBack(sure(one), revision), 409, 'draft-changed');
  let email = await read(id);
  expect(email.draft).toEqual(content('One'));
  expect((await (await publish(id, email.revision)).json()).number).toBe(3);

  // The newest one is what is published already.
  await save(id, content('Changed'));
  email = await read(id);
  await putBack(email.versions[0].id, email.revision);
  email = await read(id);
  expect(email.draft).toEqual(content('One'));
  expect(email.publishedRevision).toBe(email.revision);

  const other = await published('Other');
  await expectRefused(putBack(sure(other.versions[0]).id, email.revision), 404, 'no-version');
  await expectRefused(
    send(`${path}/${id}/preview?version=${sure(other.versions[0]).id}`),
    404,
    'no-version',
  );
  expect(two).toBeDefined();
});

test('the preview has headers of its own', async () => {
  const id = await make();
  await save(id, content('<script>alert(1)</script>'));
  const response = await send(`${path}/${id}/preview?person=sample`);
  const headers = Object.fromEntries(response.headers);
  expect(headers['content-type']).toBe('text/html; charset=utf-8');
  expect(headers['content-security-policy']).toBe(
    "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox",
  );
  expect(headers).toMatchObject({
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  const page = await response.text();
  expect(page).toContain('&#60;script&#62;alert(1)&#60;/script&#62; for Noor');
  expect(page).not.toContain('<script');
  const nobody = await (await send(`${path}/${id}/preview?person=nobody`)).text();
  expect(nobody).toContain('for you');
  // Marketing gets a line to unsubscribe, but not for sending it in another way.
  const line = /<div lang="en"><table[^]*?>You get this email[^]*?<\/div>/;
  expect(nobody).toMatch(line);
  const { html } = await (await send(`${path}/${id}/html`)).json();
  expect(html).toBe(nobody.replace(line, ''));
  // Everything else keeps the strict headers.
  const list = await send(path);
  expect(list.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
});

test('a test goes to one address, with the words of the sample person', async () => {
  const { id, versions } = await published('One');
  await save(id, content('Two'));
  await db.deleteFrom('activity').execute();
  const ask = (json: object) => send(`${path}/${id}/test`, { json });
  expect((await ask({ to: ' Bo@Example.com ' })).status).toBe(200);
  expect((await ask({ to: 'bo@example.com', version: sure(versions[0]).id })).status).toBe(200);
  const words = (text: string) => text.split('\n\n---')[0];
  expect(mails.map(({ to, subject, text }) => [to, subject, words(text)])).toEqual([
    ['bo@example.com', '[Test] Two', 'Two for Noor\n\nGo: https://example.com'],
    ['bo@example.com', '[Test] One', 'One for Noor\n\nGo: https://example.com'],
  ]);
  expect(sure(mails[0]).html).toContain('Two for Noor');
  expect(sure(mails[0]).html).toContain('/unsubscribe/example');
  for (const to of ['a@example.com, b@example.com', 'a@example.com\nBcc: b@example.com', 'a', '']) {
    await expectRefused(ask({ to }), 400, 'check-input');
  }

  mailWorks = false;
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  await expectRefused(ask({ to: 'bo@example.com' }), 400, 'not-sent');
  quiet.mockRestore();
  mailWorks = true;
  const entries = await db
    .selectFrom('activity')
    .select(['kind', 'details'])
    .orderBy('at')
    .execute();
  expect(entries).toEqual([
    { kind: 'email.tested', details: { to: 'bo@example.com' } },
    { kind: 'email.tested', details: { to: 'bo@example.com', version: 1 } },
  ]);
});

test('nobody sends more than 20 tests an hour, also not all at once', async () => {
  const { id } = await published('One');
  const someone = await vocator.logInWithRole(rights);
  const ask = () => someone(`${path}/${id}/test`, { json: { to: 'bo@example.com' } });
  const answers = await Promise.all(Array.from({ length: 30 }, ask));
  expect(answers.filter(({ ok }) => ok)).toHaveLength(20);
  expect(mails).toHaveLength(20);
  await expectRefused(ask(), 429, 'too-many-tests');
  // It counts for each person.
  const other = await vocator.logInWithRole(rights);
  expect((await other(`${path}/${id}/test`, { json: { to: 'bo@example.com' } })).status).toBe(200);

  await sql`update email_limits set since = now() - interval '61 minutes' where kind = 'test'`.execute(
    db,
  );
  expect((await ask()).status).toBe(200);
});

test('without a mail server a test says so, and too much text is refused', async () => {
  const without = await startVocator({ db });
  const someone = await without.logInWithRole(rights);
  const { id } = await published('One');
  await expectRefused(
    someone(`${path}/${id}/test`, { json: { to: 'a@example.com' } }),
    409,
    'cannot-email',
  );
  without.stop();
  const { revision } = await read(id);
  const json = {
    name: 'A',
    content: { ...content('A'), more: 'x'.repeat(2_100_000) } as Content,
    from: [revision],
    to: newRevision(),
  };
  await expectRefused(send(`${path}/${id}`, put(json)), 413, 'too-large');
});

test('the tables come to a database that is in use', async () => {
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const old = connect(address.href);
  try {
    const before = Object.entries(migrations).filter(([name]) => name < '0008');
    await migrate(old, 'migrations', Object.fromEntries(before));
    const role = await old
      .insertInto('roles')
      .values({ name: 'Writer', permissions: { 'users.view': 'all' } })
      .returning('id')
      .executeTakeFirstOrThrow();
    const user = await old
      .insertInto('users')
      .values({ name: 'Ada', email: 'ada@example.com', roleId: role.id })
      .returning('id')
      .executeTakeFirstOrThrow();
    await sql`insert into email_limits (user_id, kind) values (${user.id}, 'code')`.execute(old);

    await migrate(old, 'migrations', migrations);
    expect(await old.selectFrom('users').select('name').execute()).toEqual([{ name: 'Ada' }]);
    const email = {
      name: 'First',
      draft: newContent(),
      revision: newRevision(),
      createdBy: user.id,
    };
    await old.insertInto('emails').values(email).execute();
    // Someone can still be deleted, and their work stays.
    await old.deleteFrom('users').execute();
    expect(await old.selectFrom('emails').select(['name', 'createdBy']).execute()).toEqual([
      { name: 'First', createdBy: null },
    ]);
  } finally {
    await old.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
  }
});

test('the reply-to address is in a test and stays in the version', async () => {
  const id = await make();
  const test = async (json: object = {}) => {
    const response = await send(`${path}/${id}/test`, { json: { to: 'me@example.com', ...json } });
    expect(response.status).toBe(200);
    return mails.at(-1);
  };
  const revision = await save(id, { ...content('Hi'), replyTo: ' noor@example.com ' });
  const { id: version } = await (
    await send(`${path}/${id}/publish`, { json: { revision } })
  ).json();
  expect(await test()).toMatchObject({ replyTo: 'noor@example.com' });

  // Half an address in the draft is left out, and the version keeps its own.
  await save(id, { ...content('Hi'), replyTo: 'noor@' });
  expect(await test()).not.toHaveProperty('replyTo');
  expect(await test({ version })).toMatchObject({ replyTo: 'noor@example.com' });
});

test('the icons in an email have the full address of this Vocator', async () => {
  const id = await make();
  const links = [
    { network: 'mastodon' as const, link: 'https://example.com/@clay', name: 'Mastodon' },
  ];
  const draft: Content = { ...content('Hello'), blocks: [{ id: 's', type: 'social', links }] };
  const revision = await save(id, draft);
  const src = `src="${vocator.publicUrl}/media/icons/mastodon-1f1f1f.png"`;
  expect(await (await send(`${path}/${id}/preview`)).text()).toContain(src);
  expect((await (await send(`${path}/${id}/mjml`)).json()).mjml).toContain(src);
  const published = await send(`${path}/${id}/publish`, { json: { revision } });
  expect(published.status).toBe(201);
  const { id: version } = await published.json();
  const { html } = await (await send(`${path}/${id}/html?version=${version}`)).json();
  expect(html).toContain(src);
});
