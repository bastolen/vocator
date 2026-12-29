import { readFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import { emails } from './index.tsx';
import { sure } from './sure.ts';
import { dark, light, wine } from './theme.ts';
import { words, type SecurityEvent } from './words.ts';

const link = 'https://vocator.example.com/auth/choose-password#abc';
const invited = { name: 'Ada', link, from: 'Bas' };

test.each(Object.keys(words))(
  'every email has its link and a plain text version in %s',
  async (language) => {
    const make = emails(language);
    for (const email of [
      await make.invitation(invited),
      await make.newPassword({ name: 'Ada', link, hours: 1 }),
    ]) {
      expect(email.html).toContain(`lang="${language}"`);
      expect(email.html).toContain(`href="${link}"`);
      expect(email.text.split(link)).toHaveLength(2);
      expect(email.text).toContain('Ada');
      expect(email.html).toContain(`cid:${sure(email.attachments[0]).cid}`);
    }
  },
);

const events: SecurityEvent[] = [
  { kind: 'appOn' },
  { kind: 'appOff' },
  { kind: 'emailOn' },
  { kind: 'emailOff' },
  { kind: 'codesNew' },
  { kind: 'codeUsed' },
  { kind: 'passkeyAdded', name: 'Laptop' },
  { kind: 'passkeyRemoved', name: 'Laptop' },
  { kind: 'reset', by: 'Bo' },
  { kind: 'passwordChanged' },
  { kind: 'wrongCodes' },
  { kind: 'emailChanged', by: 'Bo', before: 'ada@example.com', after: 'ada.lane@example.com' },
  { kind: 'emailDeclined', by: 'Bo', before: 'ada@example.com', after: 'ada.lane@example.com' },
];

test.each(Object.keys(words))(
  'there is an email for every security event in %s',
  async (language) => {
    expect(events.map(({ kind }) => kind)).toEqual(
      expect.arrayContaining(Object.keys(sure(words[language]).security.events)),
    );
    for (const event of events) {
      const about = { name: 'Ada', event, address: '203.0.113.7', link };
      const { subject, text, html } = await emails(language).security(about);
      expect(subject).not.toBe('');
      expect(text).toContain('203.0.113.7');
      expect(text).toContain(link);
      expect(html).toContain(`lang="${language}"`);
      for (const [key, value] of Object.entries(event)) {
        if (key !== 'kind') {
          expect(text).toContain(value);
        }
      }
    }
  },
);

test('a code is in the subject and the text, without a link', async () => {
  const { subject, text, html } = await emails('nl').code({
    name: 'Ada',
    code: '012345',
    minutes: 10,
  });
  expect(subject).toContain('012345');
  expect(text).toContain('012345');
  expect(html).not.toContain('<a');
});

test.each(Object.keys(words))(
  'a test email says that the settings are saved in %s',
  async (language) => {
    const { subject, text, html } = await emails(language).test({ name: 'Ada' });
    expect(subject).toContain('Vocator');
    expect(text).toContain('Ada');
    expect(text).toContain(sure(words[language]).test.next);
    expect(html).not.toContain('<a');
  },
);

test.each(Object.keys(words))(
  'an administrator reads who wants which address, with a link to the request, in %s',
  async (language) => {
    const request = 'https://vocator.example.com/auth/settings/users?request=1';
    const change = { name: 'Ada', before: 'ada@example.com', after: 'ada.lane@example.com' };
    const make = emails(language);
    const { subject, text, html } = await make.emailRequest({ to: 'Bo', ...change, link: request });
    expect(subject).toContain('Ada');
    for (const part of ['Bo', ...Object.values(change), request]) {
      expect(text).toContain(part);
    }
    // The only link, so nobody approves something by opening an email.
    const links = [...html.matchAll(/href="([^"]+)"/g)].map(([, link]) => link);
    expect(new Set(links)).toEqual(new Set([request]));
  },
);

test.each(['en', 'nl'])(
  'the end of an import has the numbers and the report, in %s',
  async (language) => {
    const link = 'https://vocator.example.com/auth/contacts/import/1';
    const counts = { added: 1200, updated: 3, skipped: 2, duplicates: 4 };
    const make = (isDone: boolean) =>
      emails(language).importEnd({ name: 'Bo', file: 'students.csv', isDone, counts, link });
    const { subject, text } = await make(true);
    expect(subject).toContain('students.csv');
    for (const part of ['Bo', language === 'en' ? '1,200' : '1.200', link]) {
      expect(text).toContain(part);
    }
    expect((await make(false)).subject).not.toBe(subject);
  },
);

test.each(['en', 'nl'])('the warning about an app says when it stops, in %s', async (language) => {
  const link = 'https://vocator.example.com/auth/settings/api/1';
  const lastMoment = new Date('2027-01-14T22:59:59Z');
  const about = { name: 'Bo', app: 'Webshop', lastMoment, timeZone: 'Europe/Amsterdam', link };
  const { subject, text } = await emails(language).appEnds(about);
  expect(subject).toContain('Webshop');
  for (const part of ['Bo', '14', '2027', link]) {
    expect(text).toContain(part);
  }
});

test.each(['en', 'nl'])('a sent form shows its answers as plain text in %s', async (language) => {
  const { subject, text, html } = await emails(language).formSent({
    ...{ name: 'Bo', form: 'Brochure', at: new Date('2027-01-14T22:59:59Z'), link },
    ...{ timeZone: 'Europe/Amsterdam', answers: [{ name: 'Why', value: '<b>Clay</b>' }] },
  });
  expect(subject).toContain('Brochure');
  for (const part of ['Bo', ':59', 'Why', '<b>Clay</b>', link]) {
    expect(text).toContain(part);
  }
  expect(html).toContain('&lt;b&gt;Clay&lt;/b&gt;');
});

test.each(['en', 'nl'])('says in %s that a campaign paused by itself', async (language) => {
  const about = { name: 'Bo', campaign: 'Brochure', failed: 1200, link };
  const { subject, text } = await emails(language).campaignPaused(about);
  expect(subject).toContain('Brochure');
  for (const part of ['Bo', language === 'nl' ? '1.200' : '1,200', link]) {
    expect(text).toContain(part);
  }
});

test('a language without translations gets English', async () => {
  expect((await emails('fr-FR,fr;q=0.9').invitation(invited)).subject).toBe(
    'Bas invited you to Vocator',
  );
  expect((await emails().invitation(invited)).html).toContain('lang="en"');
});

test('a name cannot add anything to an email', async () => {
  const { html } = await emails().invitation({ ...invited, name: '<img src=x>' });
  expect(html).not.toContain('<img src=x>');
});

test('the colours are the ones from the style guide', () => {
  const guide = readFileSync(new URL('../../ui-kit/src/theme.css', import.meta.url), 'utf8');
  for (const colour of [wine, ...Object.values(light), ...Object.values(dark)]) {
    expect(guide).toContain(colour);
  }
});
