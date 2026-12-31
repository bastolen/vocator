import { expect, test, vi } from 'vitest';

import { providerService } from './mail-providers.ts';
import { ses, sign } from './ses.ts';
import { sure } from './sure.ts';
import { startProvider } from './testing-provider.ts';

const service = providerService('ses', ses);
const values = {
  region: 'eu-central-1',
  keyId: 'AKIDEXAMPLE',
  secret: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};
const mail = {
  from: { name: 'Vocator', address: 'vocator@example.com' },
  to: 'ada@example.com',
  subject: 'Héllo',
  html: '<img src="cid:header" />',
  text: 'Hello',
  attachments: [{ filename: 'a.png', path: 'data:image/png;base64,AAEC', cid: 'header' }],
};

/** The examples that Amazon publishes, from the test suite for version 4 of its signatures. */
test.each([
  {
    name: 'post-header-key-case',
    headers: {},
    body: '',
    signature: '5da7c1a2acd57cee7505fc6676e4e544621c30862966e37dddb68e92efbe5d6b',
  },
  {
    name: 'post-x-www-form-urlencoded',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'content-length': '13',
      'x-amz-content-sha256': '9095672bbd1f56dfc5b65f3e153adc8731a4a654192329106275f4c7b24d0b6e',
    },
    body: 'Param1=value1',
    signature: 'd3875051da38690788ef43de4db0d8f280229d82040bfac253562e56c3f20e0b',
  },
  {
    ...{ name: 'get-vanilla', method: 'GET' as const, headers: {}, body: '' },
    signature: '5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31',
  },
])('signs as in the example $name of Amazon', (example) => {
  const { headers, body, signature } = example;
  const method = 'method' in example ? example.method : 'POST';
  const signed = sign({
    ...values,
    ...{ method, path: '/', body, region: 'us-east-1', service: 'service' },
    headers: { host: 'example.amazonaws.com', ...(headers as Record<string, string>) },
    date: new Date('2015-08-30T12:36:00Z'),
  });
  expect(signed['x-amz-date']).toBe('20150830T123600Z');
  expect(signed.authorization).toContain(
    'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, ',
  );
  expect(signed.authorization).toMatch(new RegExp(`Signature=${signature}$`));
});

test('sends an email without tracking, and with a signature of exactly what it sends', async () => {
  const { got } = await startProvider();
  await service.send(values, mail);
  const [{ url, headers, text, body }] = got as [(typeof got)[0]];
  expect(url).toBe('https://email.eu-central-1.amazonaws.com/v2/email/outbound-emails');
  expect(body).toEqual({
    FromEmailAddress: '"Vocator" <vocator@example.com>',
    Destination: { ToAddresses: ['ada@example.com'] },
    Content: {
      Simple: {
        Subject: { Data: 'Héllo', Charset: 'UTF-8' },
        Body: {
          Html: { Data: mail.html, Charset: 'UTF-8' },
          Text: { Data: 'Hello', Charset: 'UTF-8' },
        },
        Attachments: [
          {
            ...{ FileName: 'a.png', ContentType: 'image/png', RawContent: 'AAEC' },
            ...{ ContentId: 'header', ContentDisposition: 'INLINE' },
            ContentTransferEncoding: 'BASE64',
          },
        ],
      },
    },
    ConfigurationOverrides: {
      Tracking: { ClickTrackingEnabled: 'DISABLED', OpenTrackingEnabled: 'DISABLED' },
    },
  });
  const time = String(headers['x-amz-date']);
  const date = new Date(time.replace(/(....)(..)(..)T(..)(..)(..)Z/, '$1-$2-$3T$4:$5:$6Z'));
  const again = sign({
    ...{ ...values, service: 'ses', path: '/v2/email/outbound-emails', body: text, date },
    headers: { 'content-type': 'application/json', host: 'email.eu-central-1.amazonaws.com' },
  });
  expect(headers.authorization).toBe(again.authorization);
  expect(headers['content-type']).toBe('application/json');
  expect(JSON.stringify([url, headers, body])).not.toContain(values.secret);
});

test('an email to a contact leaves opens to Amazon, with the code of the open', async () => {
  const { got } = await startProvider();
  await service.send(values, { ...mail, id: 'one', mayTrackOpens: true, openCode: 'code' });
  const { ConfigurationOverrides, EmailTags } = sure(got[0]).body;
  expect(ConfigurationOverrides).toEqual({ Tracking: { ClickTrackingEnabled: 'DISABLED' } });
  expect(EmailTags).toEqual([{ Name: 'vocator-open', Value: 'code' }]);
});

test('with the older policy, an email to a contact still goes out, without tracking', async () => {
  const { got } = await startProvider(({ body }) =>
    body.ConfigurationOverrides.Tracking.OpenTrackingEnabled
      ? { body: { MessageId: 'one' } }
      : refusal(403, 'AccessDeniedException'),
  );
  expect(await service.send(values, { ...mail, mayTrackOpens: true })).toEqual({ id: 'one' });
  expect(got).toHaveLength(2);
});

test('answers go to another address than the sender', async () => {
  const { got } = await startProvider();
  await service.send(values, { ...mail, replyTo: 'info@bücher.example' });
  expect(sure(got[0]).body.ReplyToAddresses).toEqual(['info@xn--bcher-kva.example']);
});

test('without an answer it can have been sent, without a connection it was not', async () => {
  const wrong = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
  for (const [code, maybeSent] of [
    ['UND_ERR_SOCKET', true],
    ['ECONNREFUSED', false],
  ] as const) {
    vi.stubGlobal('fetch', () => Promise.reject(wrong(code)));
    const error = await service.send(values, mail).catch((error: unknown) => error);
    vi.unstubAllGlobals();
    expect(error).toMatchObject({ maybeSent });
    expect(service.isForNow(error)).toBe(true);
  }
});

test('writes names and domains that are not ASCII as email wants them', async () => {
  const { got } = await startProvider();
  const name = 'Café Zoë, “met een hele lange naam” 株式会社 en nog veel meer woorden erachter';
  await service.send(values, {
    ...mail,
    from: { name, address: 'info@zoë.example' },
    to: 'ada@bücher.example',
  });
  const { FromEmailAddress: from, Destination } = sure(got[0]).body;
  expect(Destination.ToAddresses).toEqual(['ada@xn--bcher-kva.example']);
  expect(from).toMatch(/^[\x20-\x7e]+ <info@xn--zo-ija\.example>$/);
  const words = from.split(' <')[0].split(' ');
  for (const word of words) {
    expect(word.length).toBeLessThanOrEqual(75);
  }
  const read = words.map((word: string) => Buffer.from(word.slice(10, -2), 'base64').toString());
  expect(read.join('')).toBe(name);

  await service.send(values, { ...mail, from: { name: 'A "B" \\', address: 'a@example.com' } });
  expect(sure(got[1]).body.FromEmailAddress).toBe('"A \\"B\\" \\\\" <a@example.com>');
});

const refusal = (status: number, kind: string, message = '') => ({
  status,
  headers: { 'x-amzn-errortype': `${kind}:http://internal.amazon.com/coral/` },
  body: { message },
});
const notVerified = (...who: string[]) =>
  refusal(
    400,
    'MessageRejected',
    `Email address is not verified. The following identities failed the check in region EU-CENTRAL-1: ${who.join(', ')}`,
  );

test.each([
  ['key', refusal(403, 'UnrecognizedClientException')],
  ['key', refusal(403, 'InvalidSignatureException')],
  ['access', refusal(403, 'AccessDeniedException')],
  ['limit', refusal(429, 'TooManyRequestsException')],
  ['limit', refusal(400, 'ThrottlingException')],
  ['offline', refusal(503, 'ServiceUnavailable')],
  ['sender', refusal(400, 'MailFromDomainNotVerifiedException')],
  ['sender', notVerified(mail.from.address)],
  ['recipient', notVerified(mail.to)],
  // The sender first: without that one, nothing works.
  ['sender', notVerified(mail.from.address, mail.to)],
  ['refused', refusal(400, 'AccountSuspendedException')],
  ['refused', refusal(400, 'BadRequestException')],
])('says %s for its answer %j', async (problem, answer) => {
  await startProvider(answer);
  const error = await service.send(values, mail).catch((error: unknown) => error);
  expect(error).toBeInstanceOf(Error);
  expect(service.problemOf(error)).toBe(problem);
  expect((error as Error).message).not.toMatch(/identities|@|wJalr/);
});

test('says when Amazon cannot be reached, does not answer, or sends it on', async () => {
  const problem = () => service.send(values, mail).then(() => 'sent', service.problemOf);
  await startProvider({ status: 302, headers: { location: 'https://elsewhere.example.com' } });
  expect(await problem()).toBe('offline');
  await startProvider('silent');
  vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(AbortSignal.abort(new Error('timeout')));
  expect(await problem()).toBe('offline');
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('fetch failed')));
  expect(await problem()).toBe('offline');
});
