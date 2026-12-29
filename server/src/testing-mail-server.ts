import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';

import { onTestFinished } from 'vitest';

interface Options {
  /** Asks for this name and password. */
  login?: { user: string; password: string };
  /** What it answers to a command, such as `{ RCPT: '550 no' }`. */
  answers?: Record<string, string>;
  /** Only accepts an email after this. */
  hold?: Promise<unknown>;
  /** Never says anything. */
  silent?: boolean;
}

/** A mail server without encryption, for one test. Says what it was sent. */
export async function startMailServer({ login, answers = {}, hold, silent }: Options = {}) {
  const got: string[] = [];
  const right = login && Buffer.from(`\0${login.user}\0${login.password}`).toString('base64');
  const server = createServer((socket) => {
    let inMail = false;
    socket.on('error', () => {});
    if (silent) {
      return;
    }
    socket.write('220 mail\r\n');
    socket.on('data', (data) => {
      for (const line of data.toString().split('\r\n').filter(Boolean)) {
        got.push(line);
        if (inMail && line !== '.') {
          continue;
        }
        if (line === 'QUIT') {
          return void socket.end('221 bye\r\n');
        }
        inMail = line === 'DATA';
        const [command = ''] = line.split(' ');
        const answer =
          answers[command] ??
          (command === 'EHLO' && login
            ? '250-mail\r\n250 AUTH PLAIN'
            : command === 'AUTH'
              ? line === `AUTH PLAIN ${right}`
                ? '235 ok'
                : '535 the secret answer of the server'
              : inMail
                ? '354 go'
                : '250 ok');
        const say = () => void socket.write(`${answer}\r\n`);
        if (hold && line === '.') {
          void hold.then(say);
        } else {
          say();
        }
      }
    });
    // Without this address it can get a port that another program uses there, which then gets the emails.
  }).listen(0, '127.0.0.1');
  onTestFinished(() => void server.close());
  await once(server, 'listening');
  return { got, port: (server.address() as AddressInfo).port };
}
