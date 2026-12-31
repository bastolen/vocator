import { expect, test } from 'vitest';

import { providerService } from './mail-providers.ts';
import { mailjet } from './mailjet.ts';
import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';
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

test('an email to a contact leaves opens to the account, with the code of the open', async () => {
  const { got } = await startProvider({ body: { Messages: [{ Status: 'success' }] } });
  await service.send(values, { ...mail, id: 'one', mayTrackOpens: true, openCode: 'code' });
  const [message] = sure(got[0]).body.Messages;
  expect(message).toMatchObject({ CustomID: 'one', EventPayload: 'code' });
  expect(message.TrackClicks).toBe('disabled');
  expect(message).not.toHaveProperty('TrackOpens');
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
    event('open', { agent: 'Safari', ip: '192.0.2.1' }),
    // With only totals, the code is enough.
    { event: 'open', time, Payload: 'code', agent: 'Safari' },
    { event: 'open', time },
    event('click'),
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
    { id: 'one', at, kind: 'opened', code: undefined, userAgent: 'Safari' },
    { id: '', at, kind: 'opened', code: 'code', userAgent: 'Safari' },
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
    ...['unsub', 'open'].map((kind) => [path, kind, address]),
  ]);
  there = [{ ...old, Url: 'https://other.example/mailjet' }];
  got.length = 0;
  await expect(sure(sure(mailjet.reports).turnOn)(values, address)).rejects.toMatchObject({
    problem: 'taken',
  });
  expect(got).toHaveLength(1);
});

test('opens are an extra: without them, the other reports still turn on', async () => {
  const address = 'https://vocator.example/webhooks/mail/mailjet/new';
  const turnOn = () => sure(sure(mailjet.reports).turnOn)(values, address);
  const kinds = (got: { body: Json }[]) => got.slice(1).map(({ body }) => body.EventType);
  const needed = ['sent', 'bounce', 'blocked', 'spam', 'unsub'];
  const elsewhere = { ID: 8, EventType: 'open', Url: 'https://other.example/opens' };
  const { got } = await startProvider(({ url }) =>
    url.includes('?') ? { body: { Data: [elsewhere] } } : { status: 201 },
  );
  await turnOn();
  expect(kinds(got)).toEqual(needed);
  const { got: asked } = await startProvider(({ url, body }) =>
    url.includes('?') ? { body: { Data: [] } } : { status: body.EventType === 'open' ? 400 : 201 },
  );
  await turnOn();
  expect(kinds(asked)).toEqual([...needed, 'open']);
});

/** The examples of https://dev.mailjet.com/docs/email-api/webhooks/event-types, on one day. */
const about = (event: string, more: object) => ({
  ...{ event, time: 1433333949, MessageID: 19421777835146490, email: 'api@mailjet.com' },
  ...{ Message_GUID: '1ab23cd4-e567-8901-2345-6789f0gh1i2j', mj_campaign_id: 7257 },
  ...{ mj_contact_id: 4, customcampaign: '', CustomID: 'helloworld', Payload: '', ...more },
});
const agent = 'Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0';
const web = { ip: '127.0.0.1', geo: 'US', agent };
const samples = {
  sent: about('sent', { mj_message_id: '19421777835146490', smtp_reply: 'sent (250 2.0.0 OK)' }),
  open: about('open', web),
  click: about('click', { url: 'https://mailjet.com', ...web }),
  bounce: about('bounce', {
    ...{ blocked: false, hard_bounce: true, error_related_to: 'recipient' },
    ...{ error: 'user unknown', comment: 'Host or domain name not found.' },
  }),
  blocked: about('blocked', { error_related_to: 'recipient', error: 'user unknown' }),
  spam: about('spam', { source: 'JMRPP' }),
  unsub: about('unsub', { mj_list_id: 1, ...web }),
};
const found = {
  ...{ sent: 'arrived', open: 'opened', click: undefined, bounce: 'bounced' },
  ...{ blocked: 'bounced', spam: 'spam', unsub: 'unsubscribed' },
};

test('reads the examples in the documentation of Mailjet, one by one and in a group', async () => {
  for (const [name, sample] of Object.entries(samples)) {
    const kind = found[name as keyof typeof found];
    expect(await read(sample), name).toMatchObject(kind ? [{ id: 'helloworld', kind }] : []);
  }
  const all = await read(Object.values(samples));
  expect(all.map(({ kind }) => kind)).toEqual(Object.values(found).filter(Boolean));
  // An IP address or country is not in what Vocator goes on with.
  expect(JSON.stringify(all)).not.toMatch(/127\.0\.0\.1|"US"/);
});

test('something strange in an open never loses another report', async () => {
  const { CustomID: _, Payload: __, ...bare } = samples.open;
  const strange = [
    ...[bare, { ...bare, Payload: '' }, { ...bare, CustomID: null, Payload: null }],
    { ...samples.sent, Payload: { a: 1 }, agent: 5 },
  ];
  expect(await read(strange)).toMatchObject([{ kind: 'arrived' }]);
});
