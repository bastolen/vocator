import { once } from 'node:events';
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

import { onTestFinished, vi } from 'vitest';

import { sure } from './sure.ts';
import type { Json } from './testing-json.ts';

interface Request {
  url: string;
  headers: IncomingHttpHeaders;
  /** As it was sent, and as JSON. */
  text: string;
  body: Json;
}

interface Answer {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
}

/**
 * Stands in for the API of a mail provider, on this computer. Until the test is over, nothing goes
 * to any other address.
 */
export async function startProvider(
  answers: Answer | 'silent' | ((request: Request) => Answer) = {},
) {
  const got: Request[] = [];
  async function reply(request: IncomingMessage, response: ServerResponse) {
    let text = '';
    for await (const part of request) {
      text += part;
    }
    const { host, path } = JSON.parse(String(request.headers['x-meant-for']));
    got.push({
      url: `https://${host}${path}`,
      headers: request.headers,
      text,
      body: text ? JSON.parse(text) : undefined,
    });
    if (answers === 'silent') {
      return;
    }
    const answer = typeof answers === 'function' ? answers(sure(got.at(-1))) : answers;
    response.writeHead(answer.status ?? 200, answer.headers);
    response.end(JSON.stringify(answer.body ?? { MessageId: '1' }));
  }
  const server = createServer((request, response) => void reply(request, response)).listen(
    0,
    '127.0.0.1',
  );
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;

  const real = globalThis.fetch;
  vi.stubGlobal('fetch', (input: string | URL | globalThis.Request, init: RequestInit = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (['127.0.0.1', 'localhost'].includes(url.hostname)) {
      return real(input, init);
    }
    const meant = JSON.stringify({ host: url.host, path: url.pathname + url.search });
    const headers = { ...(init.headers as Record<string, string>), 'x-meant-for': meant };
    return real(`http://127.0.0.1:${port}/`, { ...init, headers });
  });
  function stop() {
    vi.unstubAllGlobals();
    server.closeAllConnections();
    server.close();
  }
  onTestFinished(stop);
  return { got, stop };
}
