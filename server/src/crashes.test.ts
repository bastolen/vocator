import { afterAll, beforeEach, expect, test, vi } from 'vitest';

import { createTestDatabase, startVocator } from './testing.ts';

const { db, drop } = await createTestDatabase();
const vocator = await startVocator({ db });
const log = vi.spyOn(console, 'error').mockImplementation(() => {});

beforeEach(() => void log.mockClear());
afterAll(async () => {
  vocator.stop();
  await drop();
});

const crash = { screen: '/auth/contacts', error: 'TypeError: x is not a function' };
const report = (send: typeof vocator.visitor, json: unknown = crash) =>
  send('/auth/api/crashes', { json });

test('writes one line that an administrator finds with the code', async () => {
  // Someone who may do nothing else can also have a crash.
  const send = await vocator.logInWithRole({});
  const response = await report(send);
  expect(response.status).toBe(200);
  const { code } = await response.json();
  expect(code).toMatch(/^[CDFHJKMNPQRTVWXY234679]{4}-[CDFHJKMNPQRTVWXY234679]{4}$/);
  expect(log).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(
      new RegExp(
        `^Crash ${code} at \\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z in Vocator \\S+ on /auth/contacts: TypeError: x is not a function$`,
      ),
    ),
  );
});

test('leaves out what can be about a person, and stays on one line', async () => {
  const send = await vocator.logInWithRole({});
  const response = await report(send, {
    screen: '/auth/contacts?q=Lotte#Bakker',
    error: `No lotte@example.com at https://example.com/a?name=Lotte#Bakker\nCrash FAKE-CODE\r\u2028\u202Eend ${'x'.repeat(5000)}`,
  });
  expect(response.status).toBe(200);
  const line = String(log.mock.calls[0]?.[0]);
  expect(line).toContain(
    'on /auth/contacts: No [email] at https://example.com/a Crash FAKE-CODE end xxx',
  );
  expect(line).not.toMatch(/Lotte|Bakker|lotte@|Someone|203\.0\.113|[\n\r\u2028\u202E]/);
  expect(line.length).toBeLessThan(1200);
});

test('takes a few a minute from one person', async () => {
  const [one, other] = [await vocator.logInWithRole({}), await vocator.logInWithRole({})];
  for (let count = 0; count < 5; count++) {
    expect((await report(one)).status).toBe(200);
  }
  expect((await report(one)).status).toBe(429);
  expect((await report(other)).status).toBe(200);
  expect(log).toHaveBeenCalledTimes(6);
});

test('writes nothing for who is not signed in, or without a crash', async () => {
  expect((await report(vocator.visitor)).status).toBe(401);
  expect((await report(await vocator.logInWithRole({}), { screen: 5 })).status).toBe(400);
  expect(log).not.toHaveBeenCalled();
});
