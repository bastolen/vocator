import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';

import nodemailer from 'nodemailer';

import type { Bounce } from '@vocator/plugin-kit/server';

import { ascii } from './mail-providers.ts';
import type { MailProblem, MailService } from './mail.ts';
import { describeServer, isThisComputer, serverUrl } from './server-url.ts';

/** The header with the id of an email. */
export const idHeader = 'X-Vocator-ID';

const smtpUrl = serverUrl('smtp', { tls: 465, starttls: 587 });

export const smtp: MailService<{ url: { env: string; rule: typeof smtpUrl.rule; secret: true } }> =
  {
    id: 'smtp',
    title: 'SMTP',
    description: 'With any mail server, such as the one of your email provider.',
    descriptions: { nl: 'Met elke mailserver, zoals die van je e-mailprovider.' },
    // The whole address is one setting, so its password never goes to another server.
    settings: { url: { env: 'SMTP_URL', rule: smtpUrl.rule, secret: true } },

    describe: ({ url }) => describeServer(url),
    complete: (typed, saved) => ({ url: smtpUrl.complete(typed, saved?.url) }),
    hasMailbox: true,

    async send(
      { url: { host, port, security, user, password } },
      { id = randomUUID(), returnTo, ...mail },
    ) {
      // These emails have links to log in with, so nobody on the way may read them.
      const local = isThisComputer(host);
      const transport = nodemailer.createTransport({
        host,
        port,
        secure: security === 'tls',
        requireTLS: !local,
        ignoreTLS: local,
        auth: user ? { user, pass: password } : undefined,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 40_000,
      });
      // An email that comes back has these in it. Some servers write a Message-ID of their own.
      const domain = ascii(mail.from.address).split('@').at(-1);
      const marks = {
        messageId: `<${id}@${domain}>`,
        headers: { ...mail.headers, [idHeader]: id },
      };
      let handedOver = false;
      transport.use('stream', ({ message }, done) => {
        message.transform(
          () =>
            new PassThrough({
              flush(done) {
                handedOver = true;
                done();
              },
            }),
        );
        done();
      });
      try {
        await transport.sendMail({
          ...{ ...mail, ...marks },
          // Who sends it stays the same for people. Only servers look at this one.
          ...(returnTo && { envelope: { from: returnTo, to: mail.to } }),
        });
        return { id };
      } catch (error) {
        const { responseCode } = error as { responseCode?: number };
        // The server had the email and then said nothing, so nobody knows whether it goes on.
        const bounce = bounceOf(error);
        const maybeSent = handedOver && !responseCode;
        throw Object.assign(error as Error, { id, maybeSent, ...(bounce && { bounce }) });
      }
    },

    isForNow(error) {
      const { responseCode } = error as { responseCode?: number };
      // Many servers refuse the first email of a new sender with a 4xx, and take it a bit later.
      if (responseCode) {
        return responseCode < 500;
      }
      return ['unreachable', 'timeout', 'tls'].includes(this.problemOf(error));
    },

    problemOf(error): MailProblem {
      const { code, syscall } = error as { code?: string; syscall?: string };
      if (code === 'ETIMEDOUT') {
        return 'timeout';
      }
      if (code === 'EAUTH') {
        return 'login';
      }
      if (code === 'EENVELOPE') {
        return 'address';
      }
      // After it connected, what goes wrong with the connection itself is the encryption.
      if (code === 'ETLS' || (code === 'ESOCKET' && syscall !== 'connect')) {
        return 'tls';
      }
      if (['ESOCKET', 'EDNS', 'ECONNECTION'].includes(code ?? '')) {
        return 'unreachable';
      }
      return 'refused';
    },
  };

/**
 * What a server says about an address that does not work. It also refuses an address when Vocator may not
 * send from there, so only an answer that is clearly about the mailbox counts.
 */
export function bounceOf(error: unknown): Bounce | undefined {
  const {
    command,
    response = '',
    responseCode = 0,
  } = (error ?? {}) as {
    command?: string;
    response?: string;
    responseCode?: number;
  };
  if (responseCode < 500 || !['RCPT TO', 'DATA'].includes(command ?? '')) {
    return;
  }
  const [, code = ''] = response.match(/^\d{3}[ -](5\.\d{1,3}\.\d{1,3})\b/) ?? [];
  // This is about who sends it.
  if (code.startsWith('5.7.')) {
    return;
  }
  const reason = addressProblem(code, response);
  if (reason) {
    return { reason, permanent: reason !== 'full', answer: response };
  }
}

/** What is wrong with the address, when the code or the words of a server clearly say so. */
export function addressProblem(code: string, said: string) {
  if (['5.1.2', '5.1.10', '5.4.4'].includes(code)) {
    return 'no-domain';
  }
  if (['5.1.1', '5.1.3', '5.1.6', '5.2.1'].includes(code) || noMailbox.test(said)) {
    return 'no-mailbox';
  }
  if (code === '5.2.2') {
    return 'full';
  }
}

const noMailbox =
  /\b(user unknown|unknown user|no such (user|mailbox)|(user|mailbox|recipient) (not found|does not exist))\b/i;
