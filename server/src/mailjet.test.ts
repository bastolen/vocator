import { expect, test } from 'vitest';

import { providerService } from './mail-providers.ts';
import { mailjet } from './mailjet.ts';
import { sure } from './sure.ts';
import { startProvider } from './testing-provider.ts';

const service = providerService('mailjet', mailjet);
const values = { key: 'a1'.repeat(16), secret: 'b2'.repeat(16) };
const mail = {
  from: { name: 'Café Noord', address: 'vocator@bücher.example' },
  to: 'ada@example.com',
  subject: 'Héllo',
  html: '<img src="cid:header" />',
  text: 'Hello',
  attachments: [{ filename: 'a.png', path: 'data:image/png;base64,AAEC', cid: 'header' }],
};

test('sends an email without tracking', async () => {
  const { got } = await startProvider({ body: { Messages: [{ Status: 'success' }] } });
  await service.send(values, mail);
  await service.send(values, {
    ...mail,
    from: { ...mail.from, name: '' },
    subject: 'a'.repeat(300),
  });
  expect(got).toHaveLength(2);
  const [first, second] = got.map(({ body }) => body.Messages);
  expect(sure(got[0]).url).toBe('https://api.mailjet.com/v3.1/send');
  expect(sure(got[0]).headers.authorization).toBe(
    `Basic ${Buffer.from(`${values.key}:${values.secret}`).toString('base64')}`,
  );
  expect(first).toEqual([
    {
      From: { Email: 'vocator@xn--bcher-kva.example', Name: 'Café Noord' },
      To: [{ Email: 'ada@example.com' }],
      ...{ Subject: 'Héllo', HTMLPart: mail.html, TextPart: 'Hello' },
      InlinedAttachments: [
        {
          ...{ Filename: 'a.png', ContentType: 'image/png' },
          ...{ Base64Content: 'AAEC', ContentID: 'header' },
        },
      ],
      ...{ TrackClicks: 'disabled', TrackOpens: 'disabled' },
    },
  ]);
  expect(second[0].From).toEqual({ Email: 'vocator@xn--bcher-kva.example' });
  expect(second[0].Subject).toHaveLength(255);
});

test('answers go to another address than the sender', async () => {
  const { got } = await startProvider({ body: { Messages: [{ Status: 'success' }] } });
  await service.send(values, { ...mail, replyTo: 'answers@example.com' });
  expect(sure(got[0]).body.Messages[0].ReplyTo).toEqual({ Email: 'answers@example.com' });
});

const inEmail = (StatusCode: number, ErrorCode: string, status = StatusCode) => ({
  status,
  body: {
    Messages: [{ Status: 'error', Errors: [{ StatusCode, ErrorCode, ErrorMessage: 'internal' }] }],
  },
});
const unknownKey = { StatusCode: 401, ErrorCode: 'mj-0015', ErrorMessage: 'internal' };

test.each([
  ['key', { status: 401, body: unknownKey }],
  ['sender', inEmail(403, 'send-0008')],
  // Also when the answer as a whole looks fine.
  ['sender', inEmail(403, 'send-0008', 200)],
  ['access', { status: 403, body: { StatusCode: 403, ErrorCode: 'mj-0002' } }],
  ['refused', inEmail(400, 'mj-0013')],
  ['limit', { status: 429 }],
  ['offline', { status: 500 }],
  ['refused', { status: 200, body: {} }],
])('says %s for its answer %j', async (problem, answer) => {
  await startProvider(answer);
  const error = await service.send(values, mail).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(Error);
  expect(service.problemOf(error)).toBe(problem);
  expect((error as Error).message).not.toMatch(/internal|b2b2/);
});

test('finds an account in the United States, and only looks there for an unknown key', async () => {
  const { got } = await startProvider(({ url }) =>
    url.includes('api.us.')
      ? { body: { Messages: [{ Status: 'success' }] } }
      : { status: 401, body: unknownKey },
  );
  await service.send(values, mail);
  const both = ['https://api.mailjet.com/v3.1/send', 'https://api.us.mailjet.com/v3.1/send'];
  expect(got.map(({ url }) => url)).toEqual(both);

  const refusing = await startProvider(inEmail(403, 'send-0008'));
  await expect(service.send(values, mail)).rejects.toThrow('Mailjet: 403');
  expect(refusing.got).toHaveLength(1);
});

const read = (body: unknown) =>
  sure(mailjet.reports).read(values, { headers: {}, body: JSON.stringify(body) });

test('reads one report, and many at once', async () => {
  const time = 1_800_000_000;
  const at = new Date(time * 1000);
  const event = (kind: string, more = {}) => ({ event: kind, time, CustomID: 'one', ...more });
  expect(await read(event('sent'))).toEqual([{ id: 'one', at, kind: 'arrived' }]);
  const bounced = { hard_bounce: true, error: 'user unknown', comment: '550 nobody' };
  const all = [
    event('bounce', bounced),
    event('bounce', { hard_bounce: false, error: 'quota exceeded' }),
    event('blocked', { error: 'preblocked' }),
    event('blocked', { error: 'sender blocked' }),
    event('bounce', { hard_bounce: true, error: 'something new' }),
    event('spam', { source: 'JMRPP' }),
    event('unsub', { mj_list_id: 1 }),
    // Mailjet goes on with this one, and the others are not for Vocator.
    event('bounce', { error: 'greylisted' }),
    event('open'),
    { ...event('sent'), CustomID: '' },
  ];
  const kind = 'bounced';
  expect(await read(all)).toEqual([
    { id: 'one', at, kind, reason: 'no-mailbox', permanent: true, answer: '550 nobody' },
    { id: 'one', at, kind, reason: 'full', permanent: false, answer: 'quota exceeded' },
    { id: 'one', at, kind, reason: 'suppressed', permanent: true, answer: 'preblocked' },
    { id: 'one', at, kind, reason: 'refused', permanent: false, answer: 'sender blocked' },
    { id: 'one', at, kind, reason: 'unknown', permanent: false, answer: 'something new' },
    { id: 'one', at, kind: 'spam' },
    { id: 'one', at, kind: 'unsubscribed' },
  ]);
});

test('turns on its reports, and leaves those of something else alone', async () => {
  const address = 'https://vocator.example/webhooks/mail/mailjet/new';
  const old = {
    ID: 7,
    EventType: 'spam',
    Url: 'https://vocator.example/webhooks/mail/mailjet/old',
  };
  let there: object[] = [old];
  const { got } = await startProvider(({ url }) =>
    url.includes('?') ? { body: { Data: there } } : { status: 201 },
  );
  await sure(sure(mailjet.reports).turnOn)(values, address);
  const path = 'https://api.mailjet.com/v3/REST/eventcallbackurl';
  const sent = got.slice(1).map(({ url, body }) => [url, body.EventType, body.Url]);
  expect(sent).toEqual([
    ...['sent', 'bounce', 'blocked'].map((kind) => [path, kind, address]),
    [`${path}/7`, 'spam', address],
    [path, 'unsub', address],
  ]);
  there = [{ ...old, Url: 'https://other.example/mailjet' }];
  got.length = 0;
  await expect(sure(sure(mailjet.reports).turnOn)(values, address)).rejects.toMatchObject({
    problem: 'taken',
  });
  expect(got).toHaveLength(1);
});
