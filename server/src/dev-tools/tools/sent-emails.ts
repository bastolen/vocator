import { randomBytes } from 'node:crypto';

import { sql } from 'kysely';

import type { MailReport } from '@vocator/plugin-kit/server';

import { createBounces } from '../../bounces.ts';
import { asTag, fill } from '../../email-render.ts';
import { readPerson } from '../../merge-values.ts';
import type { SentStatus } from '../../sending.ts';
import { pick, random, since, type Tool } from '../tool.ts';

const answer = { permanent: true, answer: '550 5.1.1 User unknown' };
const problems = { failed: 'address', unclear: 'timeout' } as const;

export default {
  title: 'Sent emails',
  description:
    'Published emails that contacts got, with opens, clicks and bounces. It sends nothing.',
  order: 7,
  count: 100,
  /** Makes emails that were sent, with a few that failed, and adds them to the timelines. */
  async add(db, count) {
    const versions = await db
      .selectFrom('emailVersions')
      .innerJoin('emails', 'emails.id', 'emailId')
      .innerJoin('emailVersionHtml', 'versionId', 'emailVersions.id')
      .distinctOn('emailVersions.id')
      .innerJoin('emailHtml', 'emailHtml.id', 'htmlId')
      .select(['emailId', 'name', 'number', 'content', 'htmlId', 'emailVersions.createdAt'])
      .select('html')
      .where('emails.deletedAt', 'is', null)
      .orderBy('emailVersions.id')
      .orderBy('emailVersionHtml.id', 'desc')
      .execute();
    const contacts = await db
      .selectFrom('contacts')
      .select(['id', 'email'])
      .where('email', 'is not', null)
      .limit(count)
      .execute();
    const users = await db.selectFrom('users').select(['id', 'name']).execute();
    if (!versions.length || !contacts.length || !users.length) {
      return 0;
    }
    const used = ['contact:first_name', 'contact:last_name', 'contact:email'];
    const tools = { values: new Map(), timeZone: async () => 'UTC' };
    for (let n = 0; n < count; n++) {
      const [version, contact, user] = [pick(versions), pick(contacts), pick(users)];
      const { emailId, name, number, htmlId } = version;
      const status: SentStatus = n % 20 === 19 ? 'unclear' : n % 10 === 9 ? 'failed' : 'sent';
      const problem = status === 'sent' ? null : problems[status as keyof typeof problems];
      const went = status !== 'failed';
      const at = since(version.createdAt);
      const id = crypto.randomUUID();
      const filled = went ? await readPerson(db, contact.id, used, tools) : {};
      await db
        .insertInto('sentEmails')
        .values({
          ...{ id, contactId: contact.id, emailId, name, version: number, address: contact.email },
          ...{ htmlId: went ? htmlId : null, filled: JSON.stringify(filled) },
          ...(went && { subject: JSON.stringify(version.content.subject) }),
          source: JSON.stringify({ type: 'user', ...user }),
          ...{ code: randomBytes(24).toString('base64url'), status, problem, tries: 1 + random(2) },
          ...{ createdAt: at, tryAt: at, startedAt: at, endedAt: at },
          ...{ followsClicks: went, opens: went ? 'totals' : null },
        })
        .execute();
      const email = { id: emailId, name, version: number, sent: id };
      await db
        .insertInto('contactEvents')
        .values({
          ...{ contactId: contact.id, kind: `email.${status}`, at, userId: user.id },
          details: { email, ...(problem && { problem }) },
        })
        .execute();
      if (status === 'sent' && n % 25 === 7) {
        const serviceId = `example:${id}`;
        await db.updateTable('sentEmails').set({ serviceId }).where('id', '=', id).execute();
        const report =
          n % 50 === 7
            ? { ...{ kind: 'bounced', reason: 'no-mailbox' }, ...answer }
            : { kind: 'spam' as const };
        await createBounces(db).save({ id, at, ...report } as MailReport, serviceId);
        continue;
      }
      if (!went || random(2)) {
        continue;
      }
      // Most people open an email soon, or never.
      const later = new Date(
        Math.min(Date.now(), at.getTime() + (random(90) * random(90) + 5) * 60_000),
      );
      const hour = new Date(Math.floor(later.getTime() / 3_600_000) * 3_600_000);
      await db
        .insertInto('emailOpens')
        .values({ emailId, broadcastId: null, hour, opens: 1 })
        .onConflict((row) =>
          row
            .columns(['emailId', 'broadcastId', 'hour'])
            .doUpdateSet({ opens: sql`email_opens.opens + 1` }),
        )
        .execute();
      const links = version.html.filter((piece) => typeof piece === 'object' && 'address' in piece);
      if (!links.length || random(3)) {
        continue;
      }
      const { number: place, address } = pick(links);
      const link = fill(address, asTag);
      const click = await db
        .insertInto('emailClicks')
        .values({ sentId: id, number: place, link, at: later })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('contactEvents')
        .values({
          ...{ contactId: contact.id, kind: 'email.clicked', at: later },
          details: { email, click: { ...click, link } },
        })
        .execute();
    }
  },
} satisfies Tool;
