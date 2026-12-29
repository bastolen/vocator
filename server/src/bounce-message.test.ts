import { expect, test } from 'vitest';

import { readBounce } from './bounce-message.ts';
import { sure } from './sure.ts';
import { bounceMessage } from './testing-imap-server.ts';

const id = '6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a01';
const read = (text: string) => readBounce(Buffer.from(text));
const bounce = (more = {}) => read(bounceMessage({ id, ...more }));

test('finds the email that came back, and why', () => {
  const answer = '550 5.1.1 <ada@example.com>: No such user';
  const found = { id, bounce: { reason: 'no-mailbox', permanent: true, answer } };
  expect(bounce()).toEqual(found);
  expect(read(bounceMessage({ id }).replaceAll('\n', '\r\n'))).toEqual(found);
});

test.each([
  ['5.1.2', 'no such domain', 'no-domain', true],
  ['5.4.4', 'Host or domain name not found', 'no-domain', true],
  ['5.0.0', '550 5.1.1 unknown', 'no-mailbox', true],
  ['5.2.2', '552 5.2.2 over quota', 'full', false],
  ['4.2.2', '452 4.2.2 over quota', 'full', false],
  ['4.4.1', 'connect to mx.example.com: Connection timed out', 'unknown', false],
  ['5.2.3', 'too big', 'too-large', false],
  ['5.7.1', '550 5.7.1 blocked, user unknown to us', 'refused', false],
  ['5.0.0', '550 no', 'refused', false],
])('%s %s is %s', (status, said, reason, permanent) => {
  expect(bounce({ status, said })?.bounce).toEqual({ reason, permanent, answer: said });
});

test('one of both ids is enough', () => {
  expect(bounce({ original: `Message-ID: <${id}@example.com>` })?.id).toBe(id);
  const changed = `Message-ID: <other@mail.example.com>\nX-Vocator-ID: ${id}`;
  expect(bounce({ original: changed })?.id).toBe(id);
  expect(bounce({ original: 'Message-ID: <other@example.com>' })).toBeUndefined();
});

test('only looks at reports that an email failed', () => {
  expect(bounce({ action: 'delayed', status: '4.4.1' })).toBeUndefined();
  expect(bounce({ action: 'delivered', status: '2.0.0' })).toBeUndefined();
  const holiday = `Subject: On holiday\nIn-Reply-To: <${id}@example.com>\n\nBack on Monday.`;
  expect(read(holiday)).toBeUndefined();
  const seen = bounceMessage({ id }).replace('report-type=delivery-status', 'report-type=x');
  expect(read(seen)).toBeUndefined();
  expect(read('')).toBeUndefined();
});

test('reads parts with an encoding, and one that is cut off', () => {
  const whole = bounceMessage({ id });
  const [, status] = sure(whole.match(/message\/delivery-status\n\n([^]*?)\n\n--/));
  const encoded = whole.replace(
    `message/delivery-status\n\n${status}`,
    `message/delivery-status\nContent-Transfer-Encoding: base64\n\n${Buffer.from(sure(status)).toString('base64')}`,
  );
  expect(encoded).not.toBe(whole);
  expect(read(encoded)?.bounce.reason).toBe('no-mailbox');
  expect(read(whole.slice(0, whole.indexOf('Subject: News')))?.id).toBe(id);
});
