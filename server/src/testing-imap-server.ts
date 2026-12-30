import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';

import { sure } from './sure.ts';

/**
 * A server with one mailbox and without encryption, for tests. It only knows what Vocator needs, so
 * anything that changes the mailbox fails. `got` is what it was asked.
 */
export async function startImapServer(login: { user: string; password: string }) {
  const got: string[] = [];
  const box = {
    ...{ validity: 1, emails: [] as { uid: number; at: Date; source: string }[] },
    /** Whether the connection stops when Vocator asks for an email. */
    hangsUp: false,
  };
  const server = createServer((socket) => {
    socket.on('error', () => {});
    const say = (...lines: string[]) => socket.write(lines.map((line) => `${line}\r\n`).join(''));
    say('* OK [CAPABILITY IMAP4rev1 AUTH=PLAIN] ready');
    let rest = '';
    /** The command that waits for a name and password. */
    let signingIn = '';
    socket.on('data', (data) => {
      const lines = (rest + data.toString()).split('\r\n');
      rest = sure(lines.pop());
      for (const line of lines) {
        answer(line);
      }
    });
    function answer(line: string) {
      if (signingIn) {
        const [, user, password] = Buffer.from(line, 'base64').toString().split('\0');
        const isRight = user === login.user && password === login.password;
        say(`${signingIn} ${isRight ? 'OK done' : 'NO [AUTHENTICATIONFAILED] no'}`);
        signingIn = '';
        return;
      }
      const [tag, first = '', ...more] = line.split(' ');
      const command = (first === 'UID' ? `UID ${more.shift()}` : first).toUpperCase();
      const about = more.join(' ');
      const done = (...lines: string[]) => say(...lines, `${tag} OK done`);
      if (command === 'AUTHENTICATE') {
        got.push(command);
        signingIn = sure(tag);
        return say('+ ');
      }
      got.push(`${command} ${about}`.trim());
      if (command === 'CAPABILITY') {
        return done('* CAPABILITY IMAP4rev1 AUTH=PLAIN');
      }
      if (command === 'LIST' || command === 'LSUB') {
        return done('* LIST () "/" INBOX');
      }
      if (command === 'EXAMINE') {
        const next = (box.emails.at(-1)?.uid ?? 0) + 1;
        say('* FLAGS ()', `* ${box.emails.length} EXISTS`, `* OK [UIDVALIDITY ${box.validity}] ok`);
        return say(`* OK [UIDNEXT ${next}] ok`, `${tag} OK [READ-ONLY] done`);
      }
      if (command === 'UID SEARCH') {
        const from = Number(about.match(/UID (\d+):\*/)?.[1] ?? 0);
        const last = box.emails.at(-1)?.uid;
        // As the standard says, * is always the last one.
        const found = box.emails.filter(({ uid }) => uid >= from || uid === last);
        return done(`* SEARCH ${found.map(({ uid }) => uid).join(' ')}`);
      }
      if (command === 'UID FETCH' && box.hangsUp) {
        return void socket.destroy();
      }
      if (command === 'UID FETCH') {
        const uids = sure(more[0])
          .split(',')
          .flatMap((part) => {
            const [from, to = from] = part.split(':').map(Number);
            return Array.from(
              { length: sure(to) - sure(from) + 1 },
              (_, index) => sure(from) + index,
            );
          });
        box.emails.forEach(({ uid, at, source }, index) => {
          if (!uids.includes(uid)) {
            return;
          }
          const day = at.toUTCString().slice(5, 16).replaceAll(' ', '-');
          const items = [
            `UID ${uid}`,
            `INTERNALDATE "${day} ${at.toISOString().slice(11, 19)} +0000"`,
          ];
          const wantsHeaders = about.includes('HEADER.FIELDS');
          const type = source.match(/^Content-Type:.*(\r\n[ \t].*)*/im)?.[0] ?? '';
          const text = wantsHeaders ? `${type}\r\n\r\n` : source;
          const name = wantsHeaders ? 'BODY[HEADER.FIELDS (CONTENT-TYPE)]' : 'BODY[]<0>';
          items.push(`${name} {${Buffer.byteLength(text)}}\r\n${text}`);
          say(`* ${index + 1} FETCH (${items.join(' ')})`);
        });
        return done();
      }
      if (command === 'LOGOUT') {
        done('* BYE');
        return void socket.end();
      }
      if (['NOOP', 'CLOSE', 'UNSELECT'].includes(command)) {
        return done();
      }
      say(`${tag} BAD unknown`);
    }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    ...{ got, box, port: (server.address() as AddressInfo).port },
    add: (source: string, at = new Date()) => {
      const uid = (box.emails.at(-1)?.uid ?? 0) + 1;
      box.emails.push({ uid, at, source: source.replace(/\r?\n/g, '\r\n') });
    },
    stop: () => server.close(),
  };
}

/** What a mail server sends when an email cannot arrive, as Postfix writes it. */
export const bounceMessage = ({
  id,
  status = '5.1.1',
  said = '550 5.1.1 <ada@example.com>: No such user',
  action = 'failed',
  original = `Message-ID: <${id}@example.com>\nX-Vocator-ID: ${id}\nSubject: News`,
}: {
  id?: string;
  status?: string;
  said?: string;
  action?: string;
  original?: string;
}) => `Return-Path: <>
From: MAILER-DAEMON@mail.example.com (Mail Delivery System)
Subject: Undelivered Mail Returned to Sender
To: bounces@example.com
MIME-Version: 1.0
Content-Type: multipart/report; report-type=delivery-status;
	boundary="AB12/mail.example.com"

This is a MIME-encapsulated message.

--AB12/mail.example.com
Content-Description: Notification
Content-Type: text/plain; charset=us-ascii

I'm sorry to have to inform you that your message could not be delivered.

--AB12/mail.example.com
Content-Description: Delivery report
Content-Type: message/delivery-status

Reporting-MTA: dns; mail.example.com
Arrival-Date: Mon, 28 Dec 2026 10:00:00 +0000 (UTC)

Final-Recipient: rfc822; ada@example.com
Action: ${action}
Status: ${status}
Remote-MTA: dns; mx.example.com
Diagnostic-Code: smtp; ${said}

--AB12/mail.example.com
Content-Description: Undelivered Message
Content-Type: message/rfc822

${original}

Hello

--AB12/mail.example.com--
`;
