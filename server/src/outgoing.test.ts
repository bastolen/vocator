import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';

import { AllowedHosts } from './allowed-hosts.ts';
import {
  allows,
  createCallSystem,
  isPublic,
  isStoppedByTest,
  OutgoingError,
  readAddress,
  sendOutgoing,
} from './outgoing.ts';

let found: string[];
// As if the owner of a domain lets it point into the own network, next to an address on the internet.
vi.mock('node:dns', () => ({
  lookup: (_name: string, _options: object, callback: (error: null, found: object[]) => void) =>
    callback(
      null,
      found.map((address) => ({ address, family: 4 })),
    ),
}));

const got: {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  content: string;
}[] = [];
async function answer(request: IncomingMessage, response: ServerResponse) {
  let content = '';
  for await (const part of request) {
    content += part;
  }
  got.push({ method: request.method, url: request.url, headers: request.headers, content });
  if (request.url === '/moved') {
    response.writeHead(302, { location: '/other' }).end();
  } else if (request.url === '/long') {
    response.end('a'.repeat(3_000_000));
  } else {
    response.writeHead(201).end('made');
  }
}
const server = createServer((request, response) => void answer(request, response));
let own: string;
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  own = `127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());
beforeEach(() => {
  got.length = 0;
  found = ['8.8.8.8', '127.0.0.1'];
});

const problemOf = async (work: () => unknown) => {
  try {
    await work();
  } catch (error) {
    if (error instanceof OutgoingError) {
      return error.problem;
    }
    throw error;
  }
};

test.each([
  ...['127.0.0.1', '10.1.2.3', '172.20.0.2', '192.168.1.1', '169.254.169.254', '100.64.0.1'],
  ...['0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1'],
  ...['::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::a00:1', '2002:7f00:1::', '2001:db8::1'],
  'no-address',
])('%s is not on the public internet', (address) => {
  expect(isPublic(address)).toBe(false);
});
test.each(['8.8.8.8', '172.32.0.1', '2606:4700::1111'])(
  '%s is on the public internet',
  (address) => {
    expect(isPublic(address)).toBe(true);
  },
);

test.each([
  ['nonsense', 'address'],
  ['ftp://example.com', 'address'],
  ['http://example.com', 'address'],
  ['http://8.8.8.8', 'address'],
  ['https://name:password@example.com', 'address'],
  ['https://other.com', 'host'],
  ['https://example.com.other.com', 'host'],
  ['https://notexample.com', 'host'],
  ['https://localhost', 'host'],
  ['https://127.0.0.1', 'host'],
  // Other ways to write the same address.
  ['https://2130706433', 'host'],
  ['https://[::ffff:127.0.0.1]', 'host'],
])('refuses %s', async (address, problem) => {
  expect(await problemOf(() => readAddress(address, ['example.com']))).toBe(problem);
});

test('without allowed hosts, nothing goes out', async () => {
  expect(await problemOf(() => readAddress('https://example.com', []))).toBe('host');
});

test.each([
  [
    'example.com',
    ['https://example.com/a', 'https://EXAMPLE.com.:8443'],
    ['https://www.example.com'],
  ],
  ['*.example.com', ['https://a.example.com', 'https://a.b.example.com'], ['https://example.com']],
  ['example.com:8443', ['https://example.com:8443'], ['https://example.com']],
  ['10.0.0.5', ['http://10.0.0.5:81'], ['http://10.0.0.6']],
  ['10.0.0.0/24', ['http://10.0.0.5', 'https://10.0.0.255'], ['http://10.0.1.0', 'https://a.nl']],
  ['fd00::/8', ['http://[fd12::1]'], ['https://[fe80::1]', 'http://10.0.0.1']],
  ['[fd00::1]:81', ['http://[fd00::1]:81'], ['http://[fd00::1]']],
  ['erp', ['http://erp:8080'], ['http://crm']],
])('%s allows only what it says', (host, yes, no) => {
  for (const address of yes) {
    expect(allows(new URL(address), [host]), address).toBe(true);
  }
  for (const address of no) {
    expect(allows(new URL(address), [host]), address).toBe(false);
  }
});

test('a domain that points into the own network needs its IP address in the list too', async () => {
  const send = (name: string, hosts: string[]) =>
    problemOf(() =>
      sendOutgoing({ address: `https://${name}:${own.split(':')[1]}`, method: 'GET' }, hosts),
    );
  expect(await send('shop.example', ['shop.example'])).toBe('private');
  expect(got).toEqual([]);
  // Now there is a connection, and only the encryption fails.
  expect(await send('shop.example', ['shop.example', '127.0.0.0/8'])).toBe('offline');
});

test('a name of the own network works with http, and never reaches the metadata of a server', async () => {
  found = ['127.0.0.1'];
  const port = own.split(':')[1];
  const send = () =>
    sendOutgoing({ address: `http://erp.internal:${port}/a`, method: 'GET' }, ['*.internal']);
  expect(await send()).toMatchObject({ status: 201 });
  found = ['169.254.169.254'];
  expect(await problemOf(send)).toBe('private');
  found = ['8.8.8.8'];
  expect(await problemOf(send)).toBe('private');
});

test('sends the request, and gives back the answer', async () => {
  const request = { method: 'POST', headers: { 'x-key': 'abc' }, content: '{"name":"Zoë"}' };
  expect(await sendOutgoing({ address: `http://${own}/orders?a=1`, ...request }, [own])).toEqual({
    ...{ status: 201, content: 'made' },
  });
  expect(got).toMatchObject([
    {
      ...{ method: 'POST', url: '/orders?a=1', content: '{"name":"Zoë"}' },
      headers: { 'x-key': 'abc', 'user-agent': 'Vocator', 'content-length': '15' },
    },
  ]);
});

test('never follows a redirect, and stops reading a very long answer', async () => {
  const { status } = await sendOutgoing({ address: `http://${own}/moved`, method: 'GET' }, [own]);
  expect([status, got.length]).toEqual([302, 1]);
  const long = await sendOutgoing({ address: `http://${own}/long`, method: 'GET' }, [own]);
  expect(long.content.length).toBeLessThan(1_000_001);
});

test('says when nothing answers', async () => {
  expect(
    await problemOf(() =>
      sendOutgoing({ address: 'http://127.0.0.1:1', method: 'GET' }, ['127.0.0.1']),
    ),
  ).toBe('offline');
});

test('reads the hosts that someone typed', () => {
  const typed =
    'ERP.internal, *.Example.com\n\n10.0.0.5:8080,[FD00::1]:81\nfd00:0::2,10.0.0.0/24,https://a.nl/b';
  expect(AllowedHosts.parse(typed)).toEqual([
    ...['erp.internal', '*.example.com', '10.0.0.5:8080', '[fd00::1]:81'],
    ...['fd00::2', '10.0.0.0/24', 'a.nl'],
  ]);
  for (const wrong of [
    ...['erp internal', '*', '*.', 'a.*.com', '*.10.0.0.1', 'erp:port', 'erp:99999'],
    ...['example.com/24', '10.0.0.0/33', '0.0.0.0/0', 'example.com/a', 'ftp://a.nl'],
  ]) {
    expect(AllowedHosts.safeParse(wrong).success, wrong).toBe(false);
  }
});

test('in test mode nothing goes out, but a wrong address still says so', async () => {
  let state = { isOn: true, addresses: [], sendsData: false };
  const hosts = AllowedHosts.parse(own);
  const call = createCallSystem(async () => hosts, { current: async () => state });
  const send = (address: string) => call({ address, method: 'POST', content: '{}' });
  expect(await problemOf(() => send(`http://${own}/orders`))).toBe('test-mode');
  expect(isStoppedByTest(await send(`http://${own}/orders`).catch((error) => error))).toBe(true);
  expect(await problemOf(() => send('https://other.example'))).not.toBe('test-mode');
  expect(got).toEqual([]);
  state = { ...state, sendsData: true };
  expect(await send(`http://${own}/orders`)).toMatchObject({ status: 201 });
});
