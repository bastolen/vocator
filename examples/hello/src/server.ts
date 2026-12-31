import { sql, type Generated, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, ServerPlugin } from '@vocator/plugin-kit/server';

import { countdownBlock } from './countdown-block.ts';
import { greetStep } from './greet-step.ts';
import { greetingBlock, greetingOnPage } from './greeting-block.ts';
import { scaleQuestion } from './scale-question.ts';
import { welcomePattern } from './welcome-pattern.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    helloGreetings: { id: Generated<string>; name: string; userId: string };
    helloContacts: { contactId: string; greetings: number };
    helloSettings: { word: string };
  }
}

const Greeting = z.object({ name: z.string().min(1) });
const Greetings = z.object({
  data: z.array(z.object({ id: z.uuid(), name: z.string().describe('Who was greeted.') })),
});
const Settings = z.object({ word: z.string().trim().min(1).max(40) });
const Contact = z.object({ id: z.uuid() });
const Contacts = z.object({ ids: z.array(z.uuid()).max(100) });

const plugin: ServerPlugin = async ({
  router,
  db,
  migrate,
  allow,
  record,
  addContactEvent,
  changeScores,
  readScores,
  addEmailBlock,
  addPageBlock,
  addEmailPattern,
  addMergeValues,
  addFormQuestion,
  addCampaignStep,
  startCampaigns,
  addSpamCheck,
  checkFieldType,
  addComparison,
  addImportSource,
  currentContactId,
  whenContactsMerge,
  addContactRule,
  addContactEventRule,
  addContactAction,
  addFormAction,
  addExportFormat,
  addApiRequest,
  addDashboardPart,
  addAttention,
  addSearchGroup,
  addSetupStep,
  addServerCheck,
}) => {
  addEmailBlock('greeting', greetingBlock);
  addPageBlock('greeting', greetingOnPage);
  addPageBlock('countdown', countdownBlock);
  addEmailPattern('welcome', welcomePattern);

  /** Counts a greeting, and adds it to the timeline of each contact. */
  async function greet(
    db: Kysely<Database>,
    contactIds: string[],
    event: { userId?: string; detail?: string; why?: string },
  ) {
    await sql`
      insert into hello_contacts (contact_id, greetings)
      select id, 1 from unnest(${contactIds}::uuid[]) id
      on conflict (contact_id) do update set greetings = hello_contacts.greetings + 1`.execute(db);
    for (const contactId of contactIds) {
      await addContactEvent(db, { contactId, kind: 'greeted', ...event });
    }
  }
  addCampaignStep('greet', greetStep(greet));

  /**
   * Gives a point to the score Engagement, for as long as that exists. People can delete it. Your own
   * plugin can let them choose a score in its settings, with the same list.
   */
  async function givePoint(db: Kysely<Database>, contactId: string) {
    const scores = await readScores(db);
    const contact = await db
      .selectFrom('contacts')
      .select('known')
      .where('id', '=', contactId)
      .executeTakeFirst();
    // An anonymous contact has no scores.
    if (contact?.known && scores.some(({ name }) => name === 'engagement')) {
      await changeScores(db, contactId, { add: { engagement: 1 }, reason: 'Greeting' });
    }
  }

  // Fills in {{greeting:from}}: who greeted this contact last. It gives nothing for someone who was never
  // greeted, and the email then has the words for when it is empty.
  addMergeValues('greeting', async (db, contactId) => {
    const { rows } = await sql<{ from: string }>`
      select users.name as "from" from contact_events join users on users.id = user_id
      where contact_id = ${contactId} and kind = 'hello:greeted'
      order by at desc limit 1`.execute(db);
    return { from: rows[0]?.from };
  });
  addFormQuestion('scale', scaleQuestion);
  // People rarely write more than two links in one answer.
  addSpamCheck('links', ({ answers }) =>
    Object.values(answers).some((answer) => String(answer).split(/https?:\/\//i).length > 3),
  );
  checkFieldType('stars', (stars: number) => {
    if (![1, 2, 3, 4, 5].includes(stars)) {
      throw new Error('Choose one to five stars.');
    }
    return stars;
  });

  // "Anna Maria" and "Maria Anna" are the same in a duplicate rule.
  const inOrder = (text: string) =>
    text.toLowerCase().split(/\s+/).filter(Boolean).toSorted().join(' ');
  addComparison('words', {
    keys: (text) => [inOrder(text)],
    same: (one, other) => inOrder(one) === inOrder(other),
  });

  // For segments. Without a line in the table, someone was never greeted.
  addContactRule(
    'greetings',
    (contact) => sql`coalesce(
      (select greetings from hello_contacts where contact_id = ${contact}), 0
    )`,
  );

  // How often someone was greeted in a period, and by whom. Each greeting is in the timeline already.
  addContactEventRule('greeted', {
    find: ({ by }) => sql`
      select contact_id, at from contact_events where kind = 'hello:greeted'
        and ${by ? sql`user_id = any(${by}::uuid[])` : sql`true`}`,
    options: async (db) => {
      const { rows } = await sql<{ value: string; label: string }>`
        select id as value, name as label from users order by lower(name)`.execute(db);
      return { by: rows };
    },
  });

  // Your own plugin gets them from somewhere else, such as a webshop.
  addImportSource('people', {
    read: async () => ({
      columns: ['Email', 'First name', 'City'],
      rows: [
        ['ada@example.com', 'Ada', 'London'],
        ['grace@example.com', 'Grace', null],
      ],
    }),
  });

  await migrate({
    '0001-greetings': async function (db) {
      await sql`
        create table hello_greetings (
          id uuid primary key default uuidv7(),
          name text not null,
          user_id uuid not null references users on delete cascade
        )`.execute(db);
    },
    '0002-contacts': async function (db) {
      // `on delete cascade`, so nothing about a contact stays when someone deletes it.
      await sql`
        create table hello_contacts (
          contact_id uuid primary key references contacts on delete cascade,
          greetings int not null
        )`.execute(db);
    },
    '0003-settings': async function (db) {
      await sql`create table hello_settings (word text not null)`.execute(db);
      await sql`insert into hello_settings (word) values ('hello')`.execute(db);
    },
  });

  // Two contacts become one, so the greetings of both count for the one that stays.
  whenContactsMerge(async (db, { oldId, contactId }) => {
    await sql`
      insert into hello_contacts (contact_id, greetings)
      select ${contactId}, greetings from hello_contacts where contact_id = ${oldId}
      on conflict (contact_id) do update
        set greetings = hello_contacts.greetings + excluded.greetings`.execute(db);
  });

  // For the contacts that someone selects in the list.
  addContactAction('greet', async (db, { contactIds, userId }) => {
    await greet(db, contactIds, { userId });
    // This starts the campaigns that begin with it. The step above does not, or a campaign that
    // greets would start itself again and again.
    for (const contactId of contactIds) {
      const { rows } = await sql<{ greetings: number }>`
        select greetings from hello_contacts where contact_id = ${contactId}`.execute(db);
      // Greeting them just now made sure that there is one.
      const greetings = rows[0]?.greetings ?? 0;
      const values = { greetings, at: new Date() };
      await startCampaigns(db, 'greeted', { contactId, once: `${contactId}:${greetings}`, values });
    }
  });

  // After someone sent a form. It only gets the forms where a colleague added this action.
  addFormAction('greet', async (db, { contactId, settings }) => {
    if (!contactId) {
      return;
    }
    await sql`
      insert into hello_contacts (contact_id, greetings) values (${contactId}, 1)
      on conflict (contact_id) do update set greetings = hello_contacts.greetings + 1`.execute(db);
    await addContactEvent(db, {
      ...{ contactId, kind: 'greeted' },
      ...(settings.note && { detail: settings.note }),
    });
  });

  // Contacts as JSON. It gives each part as soon as it is there, so a large file needs little memory.
  addExportFormat('json', async function* ({ columns, rows }) {
    let before = '[';
    for await (const row of rows) {
      const contact = Object.fromEntries(columns.map(({ title }, index) => [title, row[index]]));
      yield before + JSON.stringify(contact);
      before = ',\n';
    }
    yield before === '[' ? '[]' : ']';
  });

  // GET /api/v1/plugins/hello/greetings, for apps with a key. An app sees the greetings of everyone, so
  // this does not ask `reach`. The schemas are also the documentation of it.
  addApiRequest('greetings.list', {
    method: 'GET',
    path: '/greetings',
    permission: 'hello.view',
    title: 'List greetings',
    description: 'Gives the last greetings, with the newest one first.',
    query: z.object({ size: z.coerce.number().int().min(1).max(100).default(10) }),
    answer: Greetings,
    run: async ({ db, query }) => ({
      data: await db
        .selectFrom('helloGreetings')
        .select(['id', 'name'])
        .orderBy('id', 'desc')
        .limit(query.size)
        .execute(),
    }),
  });

  // For the dashboard. Vocator keeps the answer for everyone with the same rights. So there is no user here,
  // and `reach` selects the greetings that all of them may see.
  addDashboardPart('latest', {
    load: ({ db, reach }) =>
      db
        .selectFrom('helloGreetings')
        .select(['id', 'name'])
        .where(reach('hello.view', 'userId'))
        .orderBy('id', 'desc')
        .limit(5)
        .execute(),
  });

  // A line under "Needs attention" on the dashboard, only while there is something to do.
  addAttention('nobody', {
    permission: 'hello.greet',
    async load({ db }) {
      const greeting = await db
        .selectFrom('helloGreetings')
        .select('id')
        .limit(1)
        .executeTakeFirst();
      if (greeting) {
        return [];
      }
      return [
        {
          ...{ level: 'info', icon: 'people' },
          ...{ text: 'Nobody is greeted yet', texts: { nl: 'Er is nog niemand gegroet' } },
          ...{ action: 'Say hello', actions: { nl: 'Zeg hallo' }, to: '/plugins/hello' },
        },
      ];
    },
  });

  // In "Find anything". `matches` compares in the same way as the rest of Vocator, and `reach` leaves out
  // the greetings that someone may not see.
  addSearchGroup('greetings', {
    ...{ title: 'Greetings', titles: { nl: 'Groeten' }, icon: 'people' },
    permission: 'hello.view',
    async find({ db, matches, reach }) {
      const greetings = await db
        .selectFrom('helloGreetings')
        .select('name')
        .distinct()
        .where(matches('helloGreetings.name'))
        .where(reach('hello.view', 'helloGreetings.userId'))
        .limit(200)
        .execute();
      return greetings.map(({ name }) => ({ title: name, to: '/plugins/hello' }));
    },
  });

  const readSettings = () =>
    db.selectFrom('helloSettings').select('word').executeTakeFirstOrThrow();

  // GET and PUT /auth/api/plugins/hello/settings, for the page in the settings.
  router.get('/settings', allow('hello.settings'), async (_request, response) => {
    response.json(await readSettings());
  });
  router.put('/settings', allow('hello.settings'), async (request, response) => {
    const { word } = Settings.parse(request.body);
    await db.transaction().execute(async (transaction) => {
      await transaction.updateTable('helloSettings').set({ word }).execute();
      await record(transaction, {
        ...{ kind: 'word', userId: request.user.id, address: request.ip },
        subject: { name: word },
      });
    });
    response.json({ word });
  });

  const isAnyoneGreeted = async () =>
    Boolean(await db.selectFrom('helloGreetings').select('id').limit(1).executeTakeFirst());

  // A step of the setup, which administrators go through after installing Vocator. Your own plugin asks for
  // what it cannot work without, such as the key of a webshop.
  addSetupStep('first', { done: isAnyoneGreeted });

  // A line in the last step of the setup.
  addServerCheck('greetings', async () =>
    (await isAnyoneGreeted())
      ? {
          ...{ fine: true, title: 'Hello', titles: { nl: 'Hallo' } },
          ...{ text: 'Someone was greeted.', texts: { nl: 'Er is iemand begroet.' } },
        }
      : {
          ...{ fine: false, title: 'Hello', titles: { nl: 'Hallo' } },
          text: 'Nobody is greeted yet. You can do that on the page Hello.',
          texts: { nl: 'Er is nog niemand begroet. Dat kan op de pagina Hallo.' },
        },
  );

  // GET /auth/api/plugins/hello/greetings
  // Every route starts with `allow`, or the plugin does not start. A role can have "hello.view" only
  // for its own greetings, so `reach` selects the right ones.
  router.get('/greetings', allow('hello.view'), async (request, response) => {
    const greetings = await db
      .selectFrom('helloGreetings')
      .select(['id', 'name'])
      .where(request.user.reach('hello.view', 'userId'))
      .orderBy('id', 'desc')
      .limit(10)
      .execute();
    response.json(greetings);
  });

  // POST /auth/api/plugins/hello/greetings
  router.post('/greetings', allow('hello.greet'), async (request, response) => {
    const { name } = Greeting.parse(request.body);
    // The greeting and its line in the activity log belong together: both are saved, or neither.
    await db.transaction().execute(async (transaction) => {
      const userId = request.user.id;
      await transaction.insertInto('helloGreetings').values({ name, userId }).execute();
      await record(transaction, {
        kind: 'greeted',
        userId,
        subject: { name },
        address: request.ip,
      });
    });
    const { count } = await db
      .selectFrom('helloGreetings')
      .select((row) => row.fn.countAll<string>().as('count'))
      .executeTakeFirstOrThrow();
    const { word } = await readSettings();
    response.json({ from: request.user.name, word, to: name, count: Number(count) });
  });

  // POST /auth/api/plugins/hello/contacts, for the column and the card.
  // A role can also be limited to its own contacts, so this asks `reach` which ones someone may see.
  router.post('/contacts', allow('hello.greet'), async (request, response) => {
    const { ids } = Contacts.parse(request.body);
    const greeted = await db
      .selectFrom('helloContacts')
      .innerJoin('contacts', 'contacts.id', 'contactId')
      .select(['contactId', 'greetings'])
      .where('contactId', 'in', ids)
      .where(request.user.reach('contacts.view', 'contacts.ownerId'))
      .execute();
    response.json(
      Object.fromEntries(greeted.map(({ contactId, greetings }) => [contactId, greetings])),
    );
  });

  // POST /auth/api/plugins/hello/contacts/:id/greet
  router.post('/contacts/:id/greet', allow('hello.greet'), async (request, response) => {
    // Someone can still have the page open of a contact that was merged into another one.
    const id = await currentContactId(db, Contact.parse(request.params).id);
    const greeted = await db.transaction().execute(async (transaction) => {
      const greeted = await transaction
        .insertInto('helloContacts')
        .columns(['contactId', 'greetings'])
        .expression((row) =>
          row
            .selectFrom('contacts')
            .select(['id as contactId', sql<number>`1`.as('greetings')])
            .where('id', '=', id)
            .where(request.user.reach('contacts.view', 'contacts.ownerId')),
        )
        .onConflict((conflict) =>
          conflict
            .column('contactId')
            .doUpdateSet({ greetings: sql<number>`hello_contacts.greetings + 1` }),
        )
        .returning('greetings')
        .executeTakeFirst();
      // In the timeline of the contact, together with the greeting itself.
      if (greeted) {
        const userId = request.user.id;
        await addContactEvent(transaction, { contactId: id, kind: 'greeted', userId });
        await givePoint(transaction, id);
      }
      return greeted;
    });
    response.status(greeted ? 200 : 404).json({ greetings: greeted?.greetings ?? 0 });
  });
};

export default plugin;
