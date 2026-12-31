import { z } from 'zod';

import type { BounceReason, DnsRecord, MailProvider, MailReport } from '@vocator/plugin-kit/server';

import { addToSpf } from './domain-records.ts';
import { ascii, call, post, problem } from './mail-providers.ts';

/** Accounts in the United States have their own address, and the other one does not know their key. */
const hosts = ['api.mailjet.com', 'api.us.mailjet.com'];

/** Mailjet, through version 3.1 of its Send API. */
export const mailjet: MailProvider<'key' | 'secret'> = {
  title: 'Mailjet',
  description: 'With an API key of Mailjet.',
  descriptions: { nl: 'Met een API-sleutel van Mailjet.' },
  settings: {
    key: {
      env: 'MAILJET_API_KEY',
      title: 'API key',
      titles: { nl: 'API-sleutel' },
      hint: 'In your account at Mailjet, under API Key management',
      hints: { nl: 'In je account bij Mailjet, onder API Key management' },
      pattern: /^\w{16,100}$/,
    },
    secret: {
      env: 'MAILJET_SECRET_KEY',
      title: 'Secret key',
      titles: { nl: 'Geheime sleutel' },
      pattern: /^\w{16,100}$/,
      secret: true,
    },
  },

  /** Sends one email, at the first server of Mailjet that knows the key. */
  async send({ key, secret }, mail) {
    const { from, to, replyTo, subject, html, text, attachments, headers: more } = mail;
    const headers = headersFor(key, secret);
    const body = JSON.stringify({
      Messages: [
        {
          From: { Email: ascii(from.address), ...(from.name && { Name: from.name }) },
          To: [{ Email: ascii(to) }],
          ...(replyTo && { ReplyTo: { Email: ascii(replyTo) } }),
          // Mailjet refuses a longer one.
          Subject: subject.slice(0, 255),
          HTMLPart: html,
          TextPart: text,
          InlinedAttachments: attachments.map(({ filename, contentType, base64, cid }) => ({
            Filename: filename,
            ContentType: contentType,
            Base64Content: base64,
            ContentID: cid,
          })),
          ...(more && { Headers: more }),
          // Both are in every report about this email.
          ...(mail.id && { CustomID: mail.id }),
          ...(mail.openCode && { EventPayload: mail.openCode }),
          // Otherwise links to sign in with go through a server that counts clicks.
          TrackClicks: 'disabled',
          // Without this, the choice in the account at Mailjet counts.
          ...(!mail.mayTrackOpens && { TrackOpens: 'disabled' }),
        },
      ],
    });
    let refusal: Error | undefined;
    for (const host of hosts) {
      const { status, answer } = await post(`https://${host}/v3.1/send`, headers, body);
      const [message] = Array.isArray(answer.Messages) ? answer.Messages : [];
      if (status === 200 && message?.Status === 'success') {
        return { id: mail.id };
      }
      // What is wrong with one email is in that email, sometimes next to status 200.
      const { StatusCode, ErrorCode } = message?.Errors?.[0] ?? answer;
      const code = Number(StatusCode) || status;
      refusal ??= problem(reasonOf(code, ErrorCode), `Mailjet: ${code}`);
      if (code !== 401) {
        break;
      }
    }
    throw refusal ?? problem('refused', 'Mailjet: no answer');
  },

  reports: {
    /**
     * Asks Mailjet to send its reports to this address, unless something else gets them already. Opens
     * are an extra: when those go somewhere else or are refused, the others still come.
     */
    async turnOn({ key, secret }, address) {
      const headers = headersFor(key, secret);
      const path = '/v3/REST/eventcallbackurl';
      for (const [index, host] of hosts.entries()) {
        const { status, answer } = await call('GET', `https://${host}${path}?Limit=100`, headers);
        if (status === 401 && index < hosts.length - 1) {
          continue;
        }
        if (status !== 200) {
          throw problem(reasonOf(status, undefined), `Mailjet: ${status}`);
        }
        const { Data: there } = Callbacks.parse(answer);
        const own = there.filter(({ IsBackup }) => !IsBackup);
        // Something else listens already, and there can be only one address for each kind.
        const taken = own.some(
          ({ EventType, Url }) => events.includes(EventType) && Url && !isOurs(Url, address),
        );
        if (taken) {
          throw problem('taken', 'Mailjet: another address gets the reports.');
        }
        for (const EventType of [...events, 'open']) {
          const isExtra = EventType === 'open';
          const old = own.find((one) => one.EventType === EventType);
          if (isExtra && old?.Url && !isOurs(old.Url, address)) {
            continue;
          }
          const wanted = { EventType, Url: address, Version: 2, Status: 'alive', IsBackup: false };
          const { status } = await call(
            old ? 'PUT' : 'POST',
            `https://${host}${path}${old ? `/${old.ID}` : ''}`,
            headers,
            JSON.stringify(wanted),
          );
          // 304 says that it was like this already.
          if (![200, 201, 304].includes(status) && !isExtra) {
            throw problem(reasonOf(status, undefined), `Mailjet: ${status}`);
          }
        }
        return;
      }
    },

    async read(_settings, { body }) {
      const all: unknown = JSON.parse(body);
      return (Array.isArray(all) ? all : [all]).flatMap((event) => {
        const { success, data } = Event.safeParse(event);
        return success ? reportOf(data) : [];
      });
    },
  },

  /**
   * Whether Mailjet finds the SPF and DKIM records of the domain, with what has to be in the DNS.
   */
  async checkDomain({ key, secret }, { domain }, { findTxt }) {
    const headers = headersFor(key, secret);
    for (const [index, host] of hosts.entries()) {
      const path = `https://${host}/v3/REST/dns/${encodeURIComponent(domain)}`;
      // Mailjet looks now and then by itself. This makes it look again.
      const { status } = await call('POST', `${path}/check`, headers, '{}');
      if (status === 401 && index < hosts.length - 1) {
        continue;
      }
      const known = status === 404 ? { status, answer: {} } : await call('GET', path, headers);
      if (known.status === 404) {
        const part = { state: 'wrong', why: 'not-there' } as const;
        return { spf: part, dkim: part };
      }
      if (known.status !== 200) {
        throw problem(reasonOf(known.status, undefined), `Mailjet: ${known.status}`);
      }
      const [dns] = Dns.parse(known.answer).Data;
      const found = (await findTxt(domain)).find((text) => /^v=spf1( |$)/i.test(text));
      const spf: DnsRecord = {
        ...{ type: 'TXT', name: domain, value: addToSpf(found, dns.SPFRecordValue) },
      };
      const dkim: DnsRecord = {
        ...{ type: 'TXT', name: dns.DKIMRecordName.replace(/\.$/, ''), value: dns.DKIMRecordValue },
      };
      const about = { ...(found && { name: domain, found }) };
      return {
        spf:
          dns.SPFStatus === 'OK'
            ? { state: 'good', ...about }
            : { state: 'wrong', why: 'missing', records: [spf], ...about },
        dkim:
          dns.DKIMStatus === 'OK'
            ? { state: 'good', name: dkim.name }
            : { state: 'wrong', why: 'missing', records: [dkim] },
      };
    }
    throw problem('key', 'Mailjet: 401');
  },
};

const Dns = z.object({
  Data: z.tuple(
    [
      z.object({
        ...{ DKIMRecordName: z.string(), DKIMRecordValue: z.string(), DKIMStatus: z.string() },
        ...{ SPFRecordValue: z.string(), SPFStatus: z.string() },
      }),
    ],
    z.unknown(),
  ),
});

const headersFor = (key: string, secret: string) => ({
  authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`,
  'content-type': 'application/json',
});

/** The kinds of reports that Vocator needs. */
const events = ['sent', 'bounce', 'blocked', 'spam', 'unsub'];

const Callbacks = z.object({
  Data: z.array(
    z.object({
      ID: z.number(),
      EventType: z.string(),
      Url: z.string().default(''),
      IsBackup: z.boolean().default(false),
    }),
  ),
});

/** An address of this Vocator, also when it had another secret. */
const isOurs = (url: string, address: string) =>
  url.slice(0, url.lastIndexOf('/')) === address.slice(0, address.lastIndexOf('/'));

const Event = z.object({
  event: z.string(),
  time: z.number().optional(),
  CustomID: z.string().nullish(),
  // Only for opens, so something strange in them never loses another report.
  Payload: z.string().nullish().catch(undefined),
  agent: z.string().nullish().catch(undefined),
  hard_bounce: z.boolean().optional(),
  error_related_to: z.string().optional(),
  error: z.string().optional(),
  comment: z.string().optional(),
});

/** What Mailjet calls it, and whether the address itself is wrong. */
const errors: Record<string, [BounceReason, isAddress?: true]> = {
  ...{ 'user unknown': ['no-mailbox', true], 'mailbox inactive': ['no-mailbox', true] },
  ...{ 'invalid domain': ['no-domain', true], 'no mail host': ['no-domain', true] },
  typofix: ['no-domain', true],
  ...{ 'quota exceeded': ['full'], preblocked: ['suppressed', true] },
  ...{ 'spam reporter': ['suppressed', true], blacklisted: ['suppressed', true] },
  ...{ 'content blocked': ['content'], 'policy issue': ['content'], 'sender blocked': ['refused'] },
  ...{ 'relay/access denied': ['refused'] },
};

/** What one event of Mailjet says about an email. Nothing for what does not matter here. */
function reportOf(event: z.infer<typeof Event>): MailReport[] {
  const { time, error = '', comment } = event;
  const id = event.CustomID ?? '';
  const at = time ? new Date(time * 1000) : undefined;
  if (event.event === 'open') {
    const code = event.Payload || undefined;
    return id || code
      ? [{ id, at, kind: 'opened', code, userAgent: event.agent ?? undefined }]
      : [];
  }
  if (!id) {
    return [];
  }
  if (event.event === 'sent') {
    return [{ id, at, kind: 'arrived' }];
  }
  if (event.event === 'spam') {
    return [{ id, at, kind: 'spam' }];
  }
  // Mailjet can put its own link in the place of ours, so the button of an inbox goes there.
  if (event.event === 'unsub') {
    return [{ id, at, kind: 'unsubscribed' }];
  }
  if (event.event !== 'bounce' && event.event !== 'blocked') {
    return [];
  }
  // Mailjet tries this one again by itself.
  if (error === 'greylisted') {
    return [];
  }
  const [reason, isAddress] = errors[error] ?? ['unknown' as const];
  const answer = comment || error;
  // A permanent error can also be about what is in the email, or about the sender.
  const permanent = Boolean(isAddress && (event.event === 'blocked' || event.hard_bounce));
  return [{ id, at, kind: 'bounced', reason, permanent, answer }];
}

function reasonOf(status: number, code: unknown) {
  if (status === 401) {
    return 'key';
  }
  if (code === 'send-0008') {
    return 'sender';
  }
  if (status === 403) {
    return 'access';
  }
  if (status === 429) {
    return 'limit';
  }
  return status >= 500 ? 'offline' : 'refused';
}
