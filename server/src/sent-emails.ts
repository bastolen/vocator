import { Router } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext, User } from '@vocator/plugin-kit/server';

import { record } from './activity.ts';
import { currentId, noContact } from './contacts.ts';
import { followedLink } from './email-clicks.ts';
import { fieldsIn, fillHtml, fillSubject } from './email-render.ts';
import { noEmail } from './emails.ts';
import { hideAnswers } from './entry-values.ts';
import { fail } from './errors.ts';
import type { Finished } from './finished-html.ts';
import { previewHeaders, viewHeaders } from './headers.ts';
import type { Mail } from './mail.ts';
import { exampleCode, linksFor } from './merge-sources.ts';
import { hidden, hideSensitive } from './merge-values.ts';
import type { PageSite } from './page-site.ts';
import { linksToPages } from './personal-pages.ts';
import { fieldsOfRun } from './run-values.ts';
import type { Sending } from './sending.ts';
import { drawPage, languageOf } from './small-page.ts';
import { withLine } from './unsubscribe-line.ts';
import type { Line } from './unsubscribe-text.ts';

const Contact = z.object({ id: z.uuid() });
const Sent = Contact.extend({ sent: z.uuid() });
const NewEmail = z.object({
  email: z.uuid(),
  /** Made by the screen, so an answer that got lost never means a second email. */
  once: z.string().regex(/^[0-9a-f]{32}$/),
});

interface Options {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  mail: Mail;
  sending: Sending;
  publicUrl: string;
}

/** The emails that one contact got, at `/auth/api/contacts/<id>/emails`. */
export function sentEmailsRouter({ db, allow, mail, sending, publicUrl }: Options) {
  const router = Router();

  /** A contact that this person may see. */
  async function findContact(user: User, id: string) {
    const contact = await db
      .selectFrom('contacts')
      .select(['id', 'email'])
      .where('id', '=', await currentId(db, id))
      .where(user.reach('contacts.view', 'contacts.ownerId'))
      .executeTakeFirst();
    if (!contact) {
      throw noContact();
    }
    return contact;
  }

  router.post('/:id/emails', allow('emails.send'), async (request, response) => {
    const { user, ip: address } = request;
    const { email: emailId, once } = NewEmail.parse(request.body);
    const contact = await findContact(user, Contact.parse(request.params).id);
    if (!contact.email) {
      throw fail(400, 'This contact has no email address.', 'contact-no-email');
    }
    if (!(await mail.canSend())) {
      throw fail(409, 'This Vocator cannot send email yet.', 'cannot-email');
    }
    const email = await db
      .selectFrom('emails')
      .select(['name', 'publishedRevision'])
      .where('id', '=', emailId)
      .executeTakeFirst();
    if (!email) {
      throw noEmail();
    }
    if (!email.publishedRevision) {
      throw fail(409, 'Publish this email before you send it.', 'not-published');
    }
    const result = await sending.send({
      ...{ contactId: contact.id, emailId, once: `${user.id}:${once}` },
      source: { type: 'user', id: user.id, name: user.name },
    });
    // Without who got it, because this log stays when someone deletes the contact.
    await record(db, {
      ...{ kind: 'email.sent', userId: user.id, address },
      subject: { id: emailId, name: email.name },
    });
    response.status(201).json(result);
  });

  /** What this person got, with the values of sensitive fields only for who may see those. */
  async function findSent(user: User, params: unknown) {
    const { id, sent } = Sent.parse(params);
    const contact = await findContact(user, id);
    const found = await db
      .selectFrom('sentEmails')
      .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
      .select(['sentEmails.id', 'name', 'version', 'subject', 'filled', 'address', 'startedAt'])
      .select('source')
      .select(['html', 'plain', 'line'])
      .where('sentEmails.id', '=', sent)
      .where('contactId', '=', contact.id)
      .executeTakeFirst();
    if (!found) {
      throw noSent();
    }
    const subject = (found.subject ?? []).map((part) => (part.type === 'text' ? part.text : part));
    const used = [found.html, found.plain, subject].flatMap(fieldsIn);
    const { source } = found;
    const entry = source.type === 'form' ? source.entry : undefined;
    const fields = source.type === 'campaign' ? ((await fieldsOfRun(db, source)) ?? {}) : undefined;
    const open = await hideSensitive(db, found.filled, used, user);
    const person = {
      ...(await hideAnswers(db, open, { entry, fields, used, user })),
      // The real page shows everything to whoever has its address, so a colleague never gets it here.
      ...linksFor(publicUrl, exampleCode),
    };
    return { ...found, ...shown(found), person, hides: Object.values(person).includes(hidden) };
  }

  router.get('/:id/emails/:sent', allow('emails.view'), async ({ user, params }, response) => {
    const { name, version, subject, address, startedAt, person, hides } = await findSent(
      user,
      params,
    );
    response.json({
      ...{ name, version, to: address, at: startedAt, hides },
      subject: fillSubject(subject ?? [], person),
    });
  });

  // A page of its own, for in a frame.
  router.get('/:id/emails/:sent/html', allow('emails.view'), async ({ user, params }, response) => {
    const { html, person } = await findSent(user, params);
    response.set(previewHeaders).type('html').send(fillHtml(html, person));
  });

  return router;
}

/**
 * Emails in a browser, for who got them, at `/v/<code>`. The code is the only thing that someone needs,
 * so nothing may pass it on or remember the page.
 */
export function viewRouter(db: Kysely<Database>, publicUrl: string, pageSite: PageSite) {
  const router = Router();

  router.get('/:code', async (request, response) => {
    const { code } = request.params;
    response.set(viewHeaders).type('html');
    const language = languageOf(request);
    if (code === exampleCode) {
      return void response.send(drawPage(language, 'example'));
    }
    const found = /^[\w-]{32}$/.test(code) ? await find(code) : undefined;
    if (!found) {
      return void response.status(404).send(drawPage(language, 'gone'));
    }
    // Clicks count here too, but looking at the email here is not an open.
    const { filled: person, pageCode } = found;
    const made = shown(found);
    const linkTo = found.followsClicks
      ? followedLink(publicUrl, code)
      : await linksToPages(db, pageSite, made, { person, code: pageCode });
    response.send(fillHtml(made.html, person, linkTo));
  });

  const find = (code: string) =>
    db
      .selectFrom('sentEmails')
      .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
      .select(['html', 'plain', 'filled', 'line', 'followsClicks', 'pageCode'])
      .where('code', '=', code)
      .executeTakeFirst();

  return router;
}

/** With the line to unsubscribe, when Vocator added it to what this person got. */
const shown = <Row extends Finished & { line: Line | null }>(row: Row) =>
  row.line ? withLine(row, row.line) : row;

const noSent = () => fail(404, 'This email is not there any more.', 'no-sent-email');
