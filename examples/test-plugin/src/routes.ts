import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { sign } from './mail-provider.ts';
import { log, pointsOf, readSettings } from './store.ts';
import { addTestVisit } from './visits.ts';

const Contact = z.object({ id: z.uuid() });
const Contacts = z.object({ ids: z.array(z.uuid()).max(100) });
const Note = z.object({ text: z.string().trim().min(1).max(500) });
const Way = z.object({ way: z.enum(['unsubscribed', 'subscribed', 'blocked', 'unblocked']) });
const Email = z.object({ emailId: z.uuid() });
const Link = z.object({ link: z.string().max(2000), address: z.string().max(2000) });
const Person = z.object({ email: z.email(), firstName: z.string().max(100) });
const Browser = z.object({ visitor: z.string().trim().min(1).max(100) });
const Settings = z.object({ spamWord: z.string().trim().min(1).max(100) });
const Address = z.object({ address: z.url() });
const Report = z.object({
  kind: z.enum(['arrived', 'opened', 'spam', 'unsubscribed', 'bounced']),
});

export type Give = (
  db: Kysely<Database>,
  contactId: string,
  given: { points: number; reason: string; userId?: string; why?: string },
) => Promise<number>;

/** The routes for the screens. Each one tries another function that a plugin gets. */
export function addRoutes(vocator: PluginContext, give: Give) {
  const { router, db, allow, record } = vocator;

  /** The contact that stayed after a merge, when this person may see it. */
  async function findContact(user: User, params: unknown) {
    const id = await vocator.currentContactId(db, Contact.parse(params).id);
    return db
      .selectFrom('contacts')
      .select('id')
      .where('id', '=', id)
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
  }

  router.get('/log', allow('test-plugin.view'), async (request, response) => {
    const lines = await db
      .selectFrom('testPluginLog')
      .leftJoin('contacts', 'contacts.id', 'contactId')
      .select(['testPluginLog.id', 'at', 'hook', 'detail'])
      .where(request.user.reach('test-plugin.view', 'testPluginLog.userId'))
      .orderBy('testPluginLog.id', 'desc')
      .limit(100)
      .execute();
    response.json(lines);
  });

  router.delete('/log', allow('test-plugin.edit'), async (request, response) => {
    await db.transaction().execute(async (transaction) => {
      const { numDeletedRows } = await transaction
        .deleteFrom('testPluginLog')
        .executeTakeFirstOrThrow();
      await record(transaction, {
        ...{ kind: 'cleared', userId: request.user.id, subject: { name: 'Test plugin' } },
        ...{ details: { lines: Number(numDeletedRows) }, address: request.ip },
      });
    });
    response.json({});
  });

  /** For the card and the column. */
  router.post('/points', allow('test-plugin.view', { reach: false }), async (request, response) => {
    const { ids } = Contacts.parse(request.body);
    const rows = await db
      .selectFrom('testPluginPoints')
      .innerJoin('contacts', 'contacts.id', 'contactId')
      .select(['contactId', 'points'])
      .where('contactId', 'in', ids)
      .where(request.user.reach('contacts.view', 'contacts.ownerId'))
      .execute();
    response.json(Object.fromEntries(rows.map(({ contactId, points }) => [contactId, points])));
  });

  router.post('/contacts/:id/points', allow('test-plugin.edit'), async (request, response) => {
    const contact = await findContact(request.user, request.params);
    if (!contact) {
      response.status(404).json({});
      return;
    }
    const given = { points: 1, reason: 'Button', userId: request.user.id };
    const points = await db
      .transaction()
      .execute((transaction) => give(transaction, contact.id, given));
    response.json({ points });
  });

  /** The choice in the menu of the planned line. */
  router.delete('/contacts/:id/points', allow('test-plugin.edit'), async (request, response) => {
    const contact = await findContact(request.user, request.params);
    if (!contact) {
      response.status(404).json({});
      return;
    }
    await db.transaction().execute(async (transaction) => {
      const ended = await transaction
        .deleteFrom('testPluginPoints')
        .where('contactId', '=', contact.id)
        .returning('points')
        .executeTakeFirst();
      if (ended) {
        await vocator.addContactEvent(transaction, {
          ...{ contactId: contact.id, kind: 'ended', userId: request.user.id },
          what: String(ended.points),
        });
      }
    });
    response.json({});
  });

  /** As if the contact did something themselves, a moment ago. */
  router.post('/contacts/:id/active', allow('test-plugin.edit'), async (request, response) => {
    const contact = await findContact(request.user, request.params);
    if (contact) {
      await vocator.contactWasActive(db, contact.id, new Date());
      await log(db, 'contactWasActive', { contactId: contact.id, userId: request.user.id });
    }
    response.status(contact ? 200 : 404).json({});
  });

  router.post(
    '/contacts/:id/notes',
    allow('test-plugin.contacts.note'),
    async (request, response) => {
      const { text } = Note.parse(request.body);
      const contact = await findContact(request.user, request.params);
      if (contact) {
        await vocator.addContactEvent(db, {
          ...{ contactId: contact.id, kind: 'note', userId: request.user.id },
          ...{ at: new Date(), detail: text },
        });
      }
      response.status(contact ? 200 : 404).json({});
    },
  );

  router.post('/contacts/:id/contactable', allow('test-plugin.edit'), async (request, response) => {
    const { way } = Way.parse(request.body);
    const contact = await findContact(request.user, request.params);
    if (!contact) {
      response.status(404).json({});
      return;
    }
    const changed = await db.transaction().execute(async (transaction) => {
      const changed = await vocator.setContactable(transaction, contact.id, way, 'Test plugin');
      await log(transaction, 'setContactable', {
        ...{ contactId: contact.id, userId: request.user.id, detail: way },
      });
      return changed;
    });
    response.json({ changed });
  });

  /** Gives a link in what was sent of an email another address. */
  router.post('/emails/:id/links', allow('test-plugin.edit'), async (request, response) => {
    const { id: emailId } = Contact.parse(request.params);
    const { link, address } = Link.parse(request.body);
    const userId = request.user.id;
    const { fixed, inPattern } = await vocator.fixEmailLink({ emailId, link, address, userId });
    await log(db, 'fixEmailLink', { userId, detail: `${fixed} fixed, ${inPattern} in a pattern` });
    response.json({ fixed, inPattern });
  });

  router.post('/contacts/:id/emails', allow('test-plugin.edit'), async (request, response) => {
    const { emailId } = Email.parse(request.body);
    const contact = await findContact(request.user, request.params);
    if (!contact) {
      response.status(404).json({});
      return;
    }
    const points = await pointsOf(db, contact.id);
    response.json(
      await vocator.sendEmail({
        ...{ contactId: contact.id, emailId, why: `Test with ${points} points` },
        once: crypto.randomUUID(),
      }),
    );
  });

  router.post('/contacts/:id/visit', allow('test-plugin.edit'), async (request, response) => {
    const contact = await findContact(request.user, request.params);
    const isDone = contact && (await addTestVisit(vocator, contact.id));
    response.status(contact ? 200 : 404).json({ isDone });
  });

  /** Sets every score to 10, and then adds 5. */
  router.post('/contacts/:id/scores', allow('test-plugin.edit'), async (request, response) => {
    const contact = await findContact(request.user, request.params);
    if (!contact) {
      response.status(404).json({});
      return;
    }
    const scores = await db.transaction().execute(async (transaction) => {
      const names = (await vocator.readScores(transaction)).map(({ name }) => name);
      const scores = await vocator.changeScores(transaction, contact.id, {
        set: Object.fromEntries(names.map((name) => [name, 10])),
        add: Object.fromEntries(names.map((name) => [name, 5])),
        reason: 'Test plugin',
      });
      await log(transaction, 'changeScores', {
        ...{ contactId: contact.id, userId: request.user.id, detail: JSON.stringify(scores) },
      });
      return scores;
    });
    response.json({ isDone: true, scores });
  });

  /** For the number that the test script on a landing page shows. */
  router.post('/contacts/:id/browser', allow('test-plugin.edit'), async (request, response) => {
    const { visitor } = Browser.parse(request.body);
    const contact = await findContact(request.user, request.params);
    const isDone =
      contact &&
      (await vocator.recognizeVisitor({
        visitor,
        contactId: contact.id,
        website: request.hostname,
      }));
    response.status(contact ? 200 : 404).json({ isDone });
  });

  router.post('/people', allow('test-plugin.edit'), async (request, response) => {
    const person = Person.parse(request.body);
    const saved = await db.transaction().execute(async (transaction) => {
      const saved = await vocator.saveContact(transaction, {
        ...{ ...person, fields: { test_plugin_text: 'Saved' }, addTags: ['Test plugin'] },
      });
      await log(transaction, 'saveContact', {
        ...{ contactId: saved.id, userId: request.user.id, detail: saved.status },
      });
      return saved;
    });
    response.json(saved);
  });

  router.get('/settings', allow('test-plugin.edit'), async (_request, response) => {
    response.json(await readSettings(db));
  });

  router.put('/settings', allow('test-plugin.edit'), async (request, response) => {
    const settings = Settings.parse(request.body);
    await db.updateTable('testPluginSettings').set(settings).execute();
    response.json(settings);
  });

  router.post('/setup', allow('test-plugin.edit'), async (request, response) => {
    await log(db, 'addSetupStep', { userId: request.user.id });
    response.json({});
  });

  router.post('/call', allow('test-plugin.edit'), async (request, response) => {
    const { address } = Address.parse(request.body);
    try {
      const { status } = await vocator.callSystem({
        ...{ address, method: 'POST', headers: { 'Content-Type': 'application/json' } },
        content: JSON.stringify({ from: 'test-plugin' }),
      });
      response.json({ status });
    } catch (error) {
      response.json({ problem: (error as Error).message });
    }
  });

  router.get(
    '/test-mode',
    allow('test-plugin.view', { reach: false }),
    async (_request, response) => {
      response.json(await vocator.readTestMode());
    },
  );

  router.get('/emails', allow('test-plugin.mail.view'), async (_request, response) => {
    const emails = await db
      .selectFrom('testPluginEmails')
      .select(['id', 'at', 'recipient', 'subject', 'countsOpens'])
      .where('deletedAt', 'is', null)
      .orderBy('id', 'desc')
      .limit(100)
      .execute();
    response.json(emails);
  });

  /** It goes in the bin, where people can restore it. */
  router.delete('/emails/:id', allow('test-plugin.mail.view'), async (request, response) => {
    const { id } = Contact.parse(request.params);
    const userId = request.user.id;
    await db.transaction().execute(async (transaction) => {
      const email = await transaction
        .updateTable('testPluginEmails')
        .set({ deletedAt: new Date() })
        .where('id', '=', id)
        .where('deletedAt', 'is', null)
        .returning('subject')
        .executeTakeFirst();
      if (email) {
        const item = { kind: 'email', id, name: email.subject || id, userId, ownerId: userId };
        await vocator.moveToBin(transaction, item);
      }
    });
    response.json({});
  });

  /**
   * Makes the report that a real provider would send, and says where it goes. The browser sends it,
   * because in Docker the server cannot always reach its own address.
   */
  router.post('/emails/:id/report', allow('test-plugin.mail.view'), async (request, response) => {
    const { id } = Contact.parse(request.params);
    const { kind } = Report.parse(request.body);
    const place = await db.selectFrom('testPluginReports').select('address').executeTakeFirst();
    const email = await db
      .selectFrom('testPluginEmails')
      .select('openCode')
      .where('id', '=', id)
      .executeTakeFirst();
    const code = kind === 'opened' ? (email?.openCode ?? undefined) : undefined;
    const body = JSON.stringify({ id, kind, code });
    response.json({ address: place?.address ?? null, body, signature: sign(body, id) });
  });

  /** For everyone who is signed in, whatever their role is. */
  router.get('/me', allow('signed-in'), (request, response) => {
    response.json({ name: request.user.name });
  });
}
