import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { joinAnonymous } from './anonymous-contacts.ts';
import { addEvent, type AppName } from './contact-events.ts';
import type { FieldTypes } from './contact-fields.ts';
import { lockDuplicates, showPairs, type PluginWays } from './duplicates.ts';
import type { Details } from './form-answers.ts';
import type { Movers } from './merge-contacts.ts';
import { findIn, saveContact, type Tools } from './save-contact.ts';
import { sure } from './sure.ts';
import { recognize, type Browser } from './visitors.ts';

/**
 * Why an answer that can say who someone is was not used: no contact has this ID, more than one has it,
 * or it is of another contact than the one that the entry went to.
 */
export type WhyNot = 'unknown' | 'shared' | 'other-contact';

interface About {
  details: Details;
  form: { id: string; name: string; entry: string };
  app?: AppName;
  /** The browser that sent it, when Vocator follows it. */
  browser?: Browser;
}

interface Work {
  fieldTypes: FieldTypes;
  ways: PluginWays;
  movers: Movers;
}

interface Found {
  /** Nothing when something is wrong that nobody foresaw. */
  contactId?: string;
  known: boolean;
  /** Whether only the browser said who it is. */
  byBrowser: boolean;
  /** The contact fields that could not take the answer, with why if it is about who someone is. */
  notUsed: { field: string; why?: WhyNot }[];
  problem?: string;
}

/**
 * Gives the answers of an entry to the contact that they are about. The first of these that finds someone
 * decides: the Vocator ID, the external ID, the email address with the duplicate rules, and the browser.
 * Without any, it adds a contact. That one is anonymous when nothing says who it is. An answer that
 * points to someone else is left out, so an entry is never refused.
 */
export async function findForEntry(
  db: Kysely<Database>,
  { details: given, form, app, browser }: About,
  { fieldTypes, ways, movers }: Work,
): Promise<Found> {
  const { vocatorId, ...details } = { ...given, fields: { ...given.fields } };
  const notUsed: Found['notUsed'] = [];
  const save = (more: Partial<Tools> = {}) =>
    saveContact(db, details, { fieldTypes, ways, form, through: app, ...more });
  const drop = (name: 'email' | 'externalId', why?: WhyNot) => {
    delete details[name];
    notUsed.push({ field: name === 'email' ? 'email' : 'external_id', why });
  };
  const why = { form, ...(app && { app }) };

  // Before anything is read, so nobody merges or deletes one of them in the meantime.
  await lockDuplicates(db);
  const finder = findIn(db);
  const person = vocatorId === undefined ? undefined : await byVocatorId(vocatorId);
  if (vocatorId !== undefined && !person) {
    notUsed.push({ field: 'vocatorId', why: 'unknown' });
  }
  if (person?.known) {
    await leaveOthers(person);
  }

  for (;;) {
    const { saved, byBrowser = false } = await attempt();
    if (saved.status !== 'refused') {
      const contactId = sure(saved.id);
      if (person && !person.known && person.id !== contactId) {
        const joined = await joinAnonymous(db, { oldId: person.id, contactId }, movers);
        const details = { ...joined, wasAnonymous: true, ...why };
        await addEvent(db, { contactId, kind: 'contact.merged', details });
      }
      const known = await isKnown(contactId);
      const wasJoined = person?.id !== contactId && browser?.contactId === person?.id;
      // A browser of someone whom Vocator knows does not go to somebody who is anonymous.
      if (browser && !byBrowser && !wasJoined && (known || !browser.known)) {
        await recognize(db, browser, contactId, { form }, movers);
      }
      return { contactId, known, byBrowser, notUsed };
    }
    const { problem = 'failed', field } = saved;
    if (problem === 'external-id-shared') {
      drop('externalId', 'shared');
    } else if (problem === 'contact-email-taken') {
      drop('email', 'other-contact');
    } else if (field && field in details.fields) {
      // The type of a plugin can still refuse a value. The other answers go on without it.
      delete details.fields[field];
      notUsed.push({ field });
    } else if ((field === 'email' || field === 'externalId') && details[field] !== undefined) {
      drop(field);
    } else {
      return { known: false, byBrowser: false, notUsed, problem };
    }
  }

  /**
   * Saves the answers once, for the first who is there: the person with the Vocator ID, whoever has the
   * external ID or email address, or the browser. It can refuse, and then an answer is left out.
   */
  async function attempt(): Promise<{
    saved: Awaited<ReturnType<typeof saveContact>>;
    byBrowser?: boolean;
  }> {
    const saysWho = Boolean(details.email ?? details.externalId);
    if (person?.known || (person && !saysWho)) {
      return { saved: await save({ contactId: person.id }) };
    }
    if (person) {
      // The other answers can be about someone who is there already.
      const other = await save({ only: 'update' });
      if (!['import-not-there', 'import-unclear'].includes(other.problem ?? '')) {
        return { saved: other };
      }
      const itself = await save({ contactId: person.id });
      // Several contacts can share an address, and then this is one more of them.
      return itself.problem === 'contact-email-taken' ? { saved: await save() } : { saved: itself };
    }
    if (saysWho || !browser) {
      return { saved: await save() };
    }
    const { contactId, known } = browser;
    if (!known) {
      return { saved: await save({ contactId, byBrowser: true }), byBrowser: true };
    }
    // Two people can share a browser, so the answers change nothing about the contact.
    const event = { ...why, byBrowser: true };
    await addEvent(db, { contactId, kind: 'form.sent', details: event });
    return {
      saved: { status: 'updated', id: contactId, possibleDuplicates: [] },
      byBrowser: true,
    };
  }

  /** The contact with this ID, or the one that it was merged into. */
  async function byVocatorId(id: string) {
    const isId = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id);
    const found = isId ? await finder.byId(id.toLowerCase()) : undefined;
    return (
      found &&
      (await db
        .selectFrom('contacts')
        .select(['id', 'known', 'email'])
        .where('id', '=', found.id)
        .forUpdate()
        .executeTakeFirst())
    );
  }

  /** Someone never gets the external ID or email address of another contact. They may be one person. */
  async function leaveOthers({ id, email }: { id: string; email: string | null }) {
    const show = (others: { id: string }[]) =>
      showPairs(
        db,
        others.map((other) => ({ contactId: id, otherId: other.id, reason: 'received' })),
      );
    if (details.externalId) {
      const others = await finder.byExternalId(details.externalId);
      if (others.length && !others.some((other) => other.id === id)) {
        await show(others);
        drop('externalId', 'other-contact');
      }
    }
    if (details.email && details.email.toLowerCase() !== email?.toLowerCase()) {
      const others = await finder.byEmail(details.email.toLowerCase());
      if (others.length) {
        await show(others);
        drop('email', 'other-contact');
      }
    }
  }

  async function isKnown(id: string) {
    const { known } = await db
      .selectFrom('contacts')
      .select('known')
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    return known;
  }
}
