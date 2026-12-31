import express, { Router } from 'express';
import { sql, type Kysely } from 'kysely';
import { z } from 'zod';

import type { Database } from '@vocator/plugin-kit/server';

import { contactWasActive } from './contacts.ts';
import { Words } from './email-content.ts';
import { escape } from './email-render.ts';
import { stylesOf } from './form-page.ts';
import type { FormLook } from './form-style.ts';
import { formPageHeaders } from './headers.ts';
import { exampleCode } from './merge-sources.ts';
import type { ScoreRules } from './point-rules.ts';
import { sure } from './sure.ts';
import { defaultTheme, formLookOf } from './themes.ts';
import { setContactable } from './unsubscribing.ts';

type Language = 'en' | 'nl';
type Step = 'ask' | 'done' | 'thanks' | 'back' | 'gone' | 'example';

/** The button of an inbox sends no `do`, only `List-Unsubscribe=One-Click`. */
const Sent = z.object({
  do: z.enum(['unsubscribe', 'undo', 'reason']).default('unsubscribe'),
  reason: Words(500).pipe(z.string().trim()).default(''),
});

/**
 * Where people unsubscribe, at `/unsubscribe/<code>`. The code in their email is all they need.
 * Opening the page changes nothing, because security scanners open every link.
 */
export function unsubscribeRouter(db: Kysely<Database>, scores: ScoreRules) {
  const router = Router();
  const languageOf = (request: express.Request): Language =>
    request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en';

  const page = async (language: Language, step: Step) =>
    draw(language, step, await formLookOf(db, await defaultTheme(db)));

  const find = (code: string) =>
    /^[\w-]{32}$/.test(code)
      ? db
          .selectFrom('sentEmails')
          .innerJoin('contacts', 'contacts.id', 'contactId')
          .select(['contactId', 'emailId', 'sentEmails.id as sent', 'name', 'version'])
          .select('contacts.unsubscribedAt')
          .where('code', '=', code)
          .executeTakeFirst()
      : undefined;

  router.get('/:code', async (request, response) => {
    const { code } = request.params;
    const language = languageOf(request);
    response.set(formPageHeaders).type('html');
    if (code === exampleCode) {
      return void response.send(await page(language, 'example'));
    }
    const found = await find(code);
    if (!found) {
      return void response.status(404).send(await page(language, 'gone'));
    }
    response.send(await page(language, found.unsubscribedAt ? 'done' : 'ask'));
  });

  router.post(
    '/:code',
    express.urlencoded({ extended: false, limit: '10kb' }),
    async (request, response) => {
      const language = languageOf(request);
      response.set(formPageHeaders).type('html');
      const found = await find(sure(request.params.code));
      if (!found) {
        return void response.status(404).send(await page(language, 'gone'));
      }
      const { do: what, reason } = Sent.parse(request.body ?? {});
      const { contactId, emailId, sent, name, version } = found;
      const email = {
        ...{ name, sent },
        ...(emailId && { id: emailId }),
        ...(version !== null && { version }),
      };
      if (what === 'reason') {
        if (reason) {
          await addReason(contactId, sent, reason);
        }
        return void response.send(await page(language, 'thanks'));
      }
      const way = what === 'undo' ? 'subscribed' : 'unsubscribed';
      await db.transaction().execute(async (transaction) => {
        // First the email and then the contact, as an open does. The other way around, the two can wait
        // for each other, and then PostgreSQL stops one of them.
        await transaction
          .updateTable('sentEmails')
          .set({ unsubscribedAt: what === 'undo' ? null : sql`coalesce(unsubscribed_at, now())` })
          .where('id', '=', sent)
          .execute();
        await setContactable(transaction, contactId, way, { scores, details: { email } });
      });
      await contactWasActive(db, contactId);
      response.send(await page(language, what === 'undo' ? 'back' : 'done'));
    },
  );

  /** Only when they unsubscribed with this email, so an old link changes nothing of someone else. */
  const addReason = (contactId: string, sent: string, reason: string) =>
    db.transaction().execute(async (transaction) => {
      const contact = await transaction
        .selectFrom('contacts')
        .select('id')
        .where('id', '=', contactId)
        .where('unsubscribedAt', 'is not', null)
        .forUpdate()
        .executeTakeFirst();
      const last = await transaction
        .selectFrom('contactEvents')
        .select(['id', sql<string | null>`details #>> '{email,sent}'`.as('sent')])
        .where('contactId', '=', contactId)
        .where('kind', '=', 'contact.unsubscribed')
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (!contact || last?.sent !== sent) {
        return;
      }
      await transaction
        .updateTable('contacts')
        .set({ unsubscribedReason: reason, changedAt: sql`now()` })
        .where('id', '=', contactId)
        .execute();
      await transaction
        .updateTable('contactEvents')
        .set({ details: sql`details || ${JSON.stringify({ why: reason })}::jsonb` })
        .where('id', '=', last.id)
        .execute();
    });

  return router;
}

const words = {
  en: {
    ask: ['Unsubscribe?', 'You then get no more news and offers from us by email.'],
    done: ['You are unsubscribed', 'You get no more news and offers from us by email.'],
    thanks: ['Thank you', 'You are unsubscribed, and we got your answer.'],
    back: ['You are subscribed again', 'You get our news and offers by email, as before.'],
    gone: ['This link does not work', 'It may be old, or it is not complete.'],
    example: ['This is an example', 'In a real email, this link lets someone unsubscribe.'],
    unsubscribe: 'Unsubscribe',
    undo: 'Subscribe again',
    reason: 'Why did you unsubscribe? You do not have to answer.',
    send: 'Send',
  },
  nl: {
    ask: ['Uitschrijven?', 'Je krijgt dan geen nieuws en aanbiedingen meer van ons per e-mail.'],
    done: [
      'Je bent uitgeschreven',
      'Je krijgt geen nieuws en aanbiedingen meer van ons per e-mail.',
    ],
    thanks: ['Bedankt', 'Je bent uitgeschreven, en we hebben je antwoord ontvangen.'],
    back: [
      'Je bent weer ingeschreven',
      'Je krijgt ons nieuws en onze aanbiedingen weer per e-mail.',
    ],
    gone: ['Deze link werkt niet', 'Misschien is hij oud, of hij is niet compleet.'],
    example: [
      'Dit is een voorbeeld',
      'In een echte e-mail kan iemand zich met deze link uitschrijven.',
    ],
    unsubscribe: 'Uitschrijven',
    undo: 'Weer inschrijven',
    reason: 'Waarom heb je je uitgeschreven? Je hoeft niet te antwoorden.',
    send: 'Versturen',
  },
} as const satisfies Record<
  Language,
  Record<Step, readonly [string, string]> & Record<string, unknown>
>;

/** A page without scripts, so it works everywhere. It looks like a form with the default theme. */
function draw(language: Language, step: Step, look: FormLook) {
  const text = words[language];
  const [title, line] = text[step];
  const button = (what: string, label: string, kind = 'vf-send') =>
    `<div class="vf-block"><button class="${kind}" name="do" value="${what}">${escape(label)}</button></div>`;
  const form = (inside: string) => `<form method="post">${inside}</form>`;
  const undo = form(button('undo', text.undo, 'vf-back'));
  const more = {
    ...{ ask: form(button('unsubscribe', text.unsubscribe)), thanks: undo },
    ...{ back: '', gone: '', example: '' },
    done: `${form(
      `<div class="vf-block"><label for="reason">${escape(text.reason)}</label><textarea class="vf-field" id="reason" name="reason" rows="3" maxlength="500"></textarea></div>${button('reason', text.send)}`,
    )}${undo}`,
  }[step];
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${stylesOf(look)}body{margin:0;padding:8vh 16px 32px}label{display:block;margin-bottom:6px}.vf-block textarea{display:block;width:100%}</style>
</head>
<body class="vocator-room">
<main class="vocator-form"><div class="vf-block"><h1>${escape(title)}</h1><p>${escape(line)}</p></div>${more}</main>
</body>
</html>
`;
}
