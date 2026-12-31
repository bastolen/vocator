import { createHmac, timingSafeEqual } from 'node:crypto';

import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, MailProvider, MailReport } from '@vocator/plugin-kit/server';

const Report = z.object({
  id: z.string(),
  kind: z.enum(['arrived', 'opened', 'spam', 'unsubscribed', 'bounced']),
  /** With only totals, Vocator gave this along with the email. */
  code: z.string().optional(),
});

/** Signs a report as this made-up provider does. */
export const sign = (body: string, id: string) =>
  createHmac('sha256', `test-plugin ${id}`).update(body).digest('hex');

const fail = (message: string, more: object) => Object.assign(new Error(message), more);

/** Keeps every email in a table, so nothing ever goes to a real person. */
export const mailProvider = (db: Kysely<Database>): MailProvider<'box' | 'key'> => ({
  title: 'Test plugin: keep emails',
  titles: { nl: 'Testplugin: e-mails bewaren' },
  description: 'Sends nothing. The emails are on a screen of the test plugin.',
  descriptions: { nl: 'Verstuurt niets. De e-mails staan op een scherm van de testplugin.' },
  settings: {
    box: {
      env: 'TEST_PLUGIN_BOX',
      title: 'Name of the box',
      titles: { nl: 'Naam van de doos' },
      hint: 'Small letters, such as "attic".',
      hints: { nl: 'Kleine letters, zoals "zolder".' },
      pattern: /^[a-z]+$/,
    },
    key: {
      env: 'TEST_PLUGIN_KEY',
      title: 'Key',
      titles: { nl: 'Sleutel' },
      hint: 'Everything works, except "wrong".',
      hints: { nl: 'Alles werkt, behalve "wrong".' },
      secret: true,
    },
  },
  async send({ key }, { to, subject, mayTrackOpens, openCode }) {
    if (key === 'wrong') {
      throw fail('The key is not right.', { problem: 'key' });
    }
    // Vocator then stops sending to this address.
    if (to.startsWith('bounce@')) {
      const bounce = { reason: 'no-mailbox', permanent: true, answer: 'There is no such box.' };
      throw fail('The address does not exist.', { problem: 'recipient', bounce });
    }
    return db
      .insertInto('testPluginEmails')
      .values({ recipient: to, subject, countsOpens: Boolean(mayTrackOpens), openCode })
      .returning('id')
      .executeTakeFirstOrThrow();
  },
  reports: {
    async turnOn(_settings, address) {
      await db
        .insertInto('testPluginReports')
        .values({ address })
        .onConflict((conflict) => conflict.column('id').doUpdateSet({ address }))
        .execute();
    },
    async read(_settings, { headers, body }): Promise<MailReport[]> {
      const { id, kind, code } = Report.parse(JSON.parse(body));
      const given = Buffer.from(String(headers['x-test-plugin-signature'] ?? ''));
      const right = Buffer.from(sign(body, id));
      if (given.length !== right.length || !timingSafeEqual(given, right)) {
        throw new Error('The signature is not right.');
      }
      if (kind === 'bounced') {
        return [{ id, kind, reason: 'full', permanent: false, answer: 'The box is full.' }];
      }
      return [kind === 'opened' ? { id, kind, code } : { id, kind }];
    },
  },
  /** SPF is always right, and DKIM needs a record, to see both on the page about email. */
  async checkDomain(_settings, { domain }, { findTxt }) {
    const name = `test-plugin._domainkey.${domain}`;
    const [found] = await findTxt(name);
    const value = 'v=DKIM1; p=test';
    return {
      spf: { state: 'good', why: 'own-domain' },
      dkim:
        found === value
          ? { state: 'good', name, found }
          : { state: 'wrong', why: 'missing', records: [{ type: 'TXT', name, value }] },
    };
  },
});
