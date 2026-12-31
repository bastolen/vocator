import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { ApiApp, ApiRequest, Database } from '@vocator/plugin-kit/server';

import { readData } from './api-emails.ts';
import { refuse, type FieldError } from './api-errors.ts';
import { apiRequest, type ApiTools } from './api-request.ts';
import { currentId, noContact } from './contacts.ts';
import { noEmail, liveEmailId } from './emails.ts';
import { sure } from './sure.ts';

const Time = z.iso.datetime();
const when = (what: string) => Time.nullable().describe(what);

const NewEmail = z.strictObject({
  contactId: z.uuid().describe('The ID of the contact in Vocator.'),
  data: z
    .record(z.string(), z.union([z.string().max(2000), z.number()]))
    .optional()
    .describe(
      'What comes in the places for extra data, by its name. Send an amount or a date as people should read it. A name that you leave out is empty.',
    ),
});

const SentEmail = z.object({
  id: z.uuid(),
  contactId: z.uuid().describe('Another ID than you sent, when the contact was merged.'),
  emailId: z.uuid().nullable().describe('Empty when someone deleted the email.'),
  version: z.int().nullable().describe('The version that this person got.'),
  status: z
    .enum(['waiting', 'sending', 'sent', 'failed', 'held', 'unclear'])
    .describe(
      '`waiting` is for its first or next try. `held` means that this person may not get it, and `failed` that it did not work. With `unclear`, nobody knows whether it went out, so Vocator does not send it again.',
    ),
  problem: z
    .string()
    .nullable()
    .describe(
      'Why it did not go out, such as `unsubscribed`, `blocked`, `bounced`, `no-address`, `recipient` or `test-mode`.',
    ),
  createdAt: Time,
  sentAt: when('When the mail service took it.'),
  arrivedAt: when('When it arrived, if the mail service tells Vocator.'),
  openedAt: when(
    'When this person first opened it. Empty when the email does not follow who opens it.',
  ),
  clickedAt: when('When this person first clicked a link in it.'),
  bouncedAt: when('When it came back.'),
  bounce: z
    .object({
      permanent: z.boolean().describe('Whether trying again is of no use.'),
      reason: z.string().describe('Such as `no-mailbox` or `full`.'),
    })
    .nullable(),
  spamAt: when('When this person marked it as spam.'),
  unsubscribedAt: when('When this person unsubscribed with the link in it.'),
});

const emailId = '0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f';
const nothingYet = {
  ...{ sentAt: null, arrivedAt: null, openedAt: null, clickedAt: null, bouncedAt: null },
  ...{ bounce: null, spamAt: null, unsubscribedAt: null },
};
const example = {
  id: '0199f230-6a1b-7c2d-8e3f-4a5b6c7d8e9f',
  ...{ contactId: '0199f1c2-7a30-7c1e-9d5b-3f2a6c8e4b10', emailId, version: null },
  ...{ status: 'waiting' as const, problem: null, createdAt: '2027-01-14T09:30:00.000Z' },
  ...nothingYet,
};

/** Emails to one person, and what happened to them. */
export const sentEmailRequests = ({ mail, sending }: ApiTools): Record<string, ApiRequest> => ({
  'emails.send': apiRequest({
    ...{ method: 'POST', path: '/emails/{id}/send', permission: 'emails.send' },
    title: 'Send an email to one person',
    description:
      'Sends the newest published version to one contact. The answer comes before it went out, so its status is `waiting`. Get the sent email to see how it went. When it does not work right away, Vocator tries again for a day. Someone who unsubscribed gets no marketing emails, and the status is then `held`. The same goes for an address that test mode does not allow.',
    params: z.object({ id: z.uuid().describe('The ID of the email.') }),
    body: NewEmail,
    answer: SentEmail,
    example: {
      body: { contactId: example.contactId, data: { order_number: '1042', total: '€ 49.95' } },
      answer: example,
    },
    async run({ app, db, params: { id: emailId }, body: { contactId, data = {} }, afterwards }) {
      const contact = await db
        .selectFrom('contacts')
        .select(['id', 'email'])
        .where('id', '=', await currentId(db, contactId))
        .where(app.reach('contacts.view', 'contacts.ownerId'))
        .executeTakeFirst();
      if (!contact) {
        throw noContact();
      }
      if (!contact.email) {
        throw refuse('contact-no-email');
      }
      const names = await readNames(db, emailId);
      const errors = Object.keys(data)
        .filter((name) => !names.includes(name))
        .map((name): FieldError => ({
          field: `data.${name}`,
          message: 'The published email has no extra data with this name.',
        }));
      if (errors.length) {
        throw refuse('check-input', { errors });
      }
      if (!(await mail?.canSend())) {
        throw refuse('cannot-email');
      }
      const { id, status } = await sure(sending).add(db, {
        ...{ contactId: contact.id, emailId },
        source: {
          type: 'app',
          id: app.id,
          name: app.name,
          ...(app.user && { userId: app.user.id }),
        },
        data: Object.fromEntries(
          Object.entries(data).map(([name, value]) => [name, clean(String(value))]),
        ),
      });
      if (status === 'waiting') {
        afterwards(async () => sure(sending).soon(id));
      }
      return readSent(db, app, id);
    },
  }),

  'sent-emails.read': apiRequest({
    ...{ method: 'GET', path: '/sent-emails/{id}', permission: 'emails.send' },
    title: 'Get a sent email',
    description:
      'Gives what happened to an email to one person. An app only sees the ones that it sent itself.',
    params: z.object({ id: z.uuid().describe('The ID in the answer when you sent it.') }),
    answer: SentEmail,
    example: {
      answer: {
        ...{ ...example, version: 2, status: 'sent' as const },
        sentAt: '2027-01-14T09:30:01.000Z',
        arrivedAt: '2027-01-14T09:30:04.000Z',
      },
    },
    run: ({ app, db, params }) => readSent(db, app, params.id),
  }),
});

/** PostgreSQL cannot keep a zero in JSON, or half of a character that takes two. */
const clean = (text: string) => text.toWellFormed().replaceAll('\0', '');

/** The names of the extra data that the published email can get. */
async function readNames(db: Kysely<Database>, emailId: string) {
  const email = await db
    .selectFrom('emails')
    .select('publishedRevision')
    .where('id', '=', emailId)
    .where('deletedAt', 'is', null)
    .executeTakeFirst();
  if (!email) {
    throw noEmail();
  }
  if (!email.publishedRevision) {
    throw refuse('not-published');
  }
  return (await readData(db, emailId)).map(({ name }) => name);
}

async function readSent(db: Kysely<Database>, app: ApiApp, id: string) {
  const sent = await db
    .selectFrom('sentEmails')
    .select(['id', 'contactId', 'version', 'status', 'problem', 'createdAt'])
    .select(liveEmailId('sentEmails.emailId').as('emailId'))
    .select(['endedAt', 'arrivedAt', 'openedAt', 'bouncedAt', 'bounce', 'spamAt', 'unsubscribedAt'])
    .select((row) =>
      row
        .selectFrom('emailClicks')
        .select((click) => click.fn.min('at').as('at'))
        .whereRef('sentId', '=', 'sentEmails.id')
        .where('automatic', '=', false)
        .as('clickedAt'),
    )
    .where('id', '=', id)
    .where(sql<boolean>`source ->> 'type' = 'app' and source ->> 'id' = ${app.id}`)
    // An app that acts for a user never sees what another one sent with it.
    .where(sql<boolean>`source ->> 'userId' is not distinct from ${app.user?.id ?? null}`)
    .executeTakeFirst();
  if (!sent) {
    throw refuse('no-sent-email');
  }
  const { status, bounce, endedAt } = sent;
  const time = (at: Date | null) => at?.toISOString() ?? null;
  return {
    ...{ id, contactId: sent.contactId, emailId: sent.emailId, version: sent.version, status },
    ...{ problem: sent.problem, createdAt: sent.createdAt.toISOString() },
    sentAt: status === 'sent' ? time(endedAt) : null,
    ...{ arrivedAt: time(sent.arrivedAt), openedAt: time(sent.openedAt) },
    ...{ clickedAt: time(sent.clickedAt), bouncedAt: time(sent.bouncedAt) },
    bounce: bounce && { permanent: bounce.permanent, reason: bounce.reason },
    ...{ spamAt: time(sent.spamAt), unsubscribedAt: time(sent.unsubscribedAt) },
  };
}
