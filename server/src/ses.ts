import { createHash, createHmac } from 'node:crypto';

import { z } from 'zod';

import type {
  Bounce,
  BounceReason,
  DnsRecord,
  DomainPart,
  MailProvider,
  MailReport,
} from '@vocator/plugin-kit/server';

import { addToSpf } from './domain-records.ts';
import { ascii, call, post, problem } from './mail-providers.ts';
import { readSns } from './sns.ts';
import { sure } from './sure.ts';

/** Amazon SES, through version 2 of its API. */
export const ses: MailProvider<'region' | 'keyId' | 'secret'> = {
  title: 'Amazon SES',
  description: 'With an access key of Amazon Web Services.',
  descriptions: { nl: 'Met een toegangssleutel van Amazon Web Services.' },
  settings: {
    region: {
      env: 'SES_REGION',
      title: 'Region',
      titles: { nl: 'Regio' },
      hint: 'Where you verified the sender at Amazon, such as eu-central-1',
      hints: { nl: 'Waar je de afzender bij Amazon hebt geverifieerd, zoals eu-central-1' },
      // It becomes a part of the address, so nothing else may be in it.
      pattern: /^[a-z]{2,4}(-[a-z]+){1,3}-\d{1,2}$/,
    },
    keyId: {
      env: 'SES_ACCESS_KEY_ID',
      title: 'Access key ID',
      titles: { nl: 'Toegangssleutel-ID' },
      hint: 'Starts with AKIA',
      hints: { nl: 'Begint met AKIA' },
      pattern: /^[A-Z\d]{16,128}$/,
    },
    secret: {
      env: 'SES_SECRET_ACCESS_KEY',
      title: 'Secret access key',
      titles: { nl: 'Geheime toegangssleutel' },
      pattern: /^\S{16,200}$/,
      secret: true,
    },
  },

  /** Sends one email. When Amazon refuses it, the reason comes from what kind of error it gave. */
  async send({ region, keyId, secret }, mail) {
    const { from, to, replyTo, subject, html, text, attachments, headers: more } = mail;
    const { mayTrackOpens, openCode } = mail;
    const data = (Data: string) => ({ Data, Charset: 'UTF-8' });
    const sender = ascii(from.address);
    const content = {
      FromEmailAddress: from.name ? `${encodeName(from.name)} <${sender}>` : sender,
      Destination: { ToAddresses: [ascii(to)] },
      ...(replyTo && { ReplyToAddresses: [ascii(replyTo)] }),
      Content: {
        Simple: {
          Subject: data(subject),
          Body: { Html: data(html), Text: data(text) },
          Attachments: attachments.map(({ filename, contentType, base64, cid }) => ({
            FileName: filename,
            ContentType: contentType,
            RawContent: base64,
            ContentId: cid,
            ContentDisposition: 'INLINE',
            ContentTransferEncoding: 'BASE64',
          })),
          ...(more && {
            Headers: Object.entries(more).map(([Name, Value]) => ({ Name, Value })),
          }),
        },
      },
      ...(openCode && { EmailTags: [{ Name: openTag, Value: openCode }] }),
    };
    const host = `email.${region}.amazonaws.com`;
    const path = '/v2/email/outbound-emails';
    async function ask(tracking: object) {
      const body = JSON.stringify({
        ...content,
        ConfigurationOverrides: { Tracking: tracking },
      });
      const { host: _, ...headers } = sign({
        ...{ path, body, region, keyId, secret, service: 'ses', date: new Date() },
        headers: { 'content-type': 'application/json', host },
      });
      const {
        status,
        headers: about,
        answer,
      } = await post(`https://${host}${path}`, headers, body);
      return { status, answer, kind: status === 200 ? '' : kindOf(about, answer) };
    }
    // Otherwise links to sign in with can go through a server that counts clicks. When nothing is
    // said about opens, the settings at Amazon count.
    const withoutClicks = { ClickTrackingEnabled: 'DISABLED' };
    const withoutBoth = { ...withoutClicks, OpenTrackingEnabled: 'DISABLED' };
    let result = await ask(mayTrackOpens ? withoutClicks : withoutBoth);
    // An older policy only allows to turn off both, and the email matters more than the opens.
    if (mayTrackOpens && result.kind === 'AccessDeniedException') {
      result = await ask(withoutBoth);
    }
    const { status, answer, kind } = result;
    if (status === 200) {
      return { id: String(answer.MessageId ?? '') || undefined };
    }
    const message = String(answer.message ?? answer.Message ?? '');
    throw problem(reasonOf(status, kind, message, sender, to), `Amazon SES: ${status} ${kind}`);
  },

  reports: {
    steps: [
      'In Amazon SNS, make a standard topic in the same region as above.',
      'Add a subscription to that topic, with the protocol HTTPS and the address below. Leave “raw message delivery” off. Vocator confirms it by itself.',
      'In Amazon SES, open the identity that you send from. Under Notifications, choose this topic for bounces, complaints and deliveries.',
      'To hear about opens too, make a configuration set that sends opens to this topic, and choose it as the default of the identity.',
    ],
    stepsIn: {
      nl: [
        'Maak in Amazon SNS een standaardtopic, in dezelfde regio als hierboven.',
        'Voeg aan dat topic een subscription toe, met het protocol HTTPS en het adres hieronder. Laat “raw message delivery” uit. Vocator bevestigt dit zelf.',
        'Open in Amazon SES de identity waarmee je verstuurt. Kies onder Notifications dit topic voor bounces, complaints en deliveries.',
        'Wil je ook over openingen horen? Maak dan een configuration set die openingen naar dit topic stuurt, en kies die als standaard van de identity.',
      ],
    },
    async read({ region }, { body }) {
      const { success, data } = Report.safeParse(await readSns(body, region));
      return success ? reportOf(data) : [];
    },
  },

  async checkDomain({ region, keyId, secret }, { address, domain }, { findTxt }) {
    async function find(identity: string) {
      const host = `email.${region}.amazonaws.com`;
      const path = `/v2/email/identities/${encode(identity)}`;
      const { host: _, ...headers } = sign({
        ...{ method: 'GET', path, body: '', region, keyId, secret, service: 'ses' },
        ...{ date: new Date(), headers: { host } },
      });
      const {
        status,
        headers: about,
        answer,
      } = await call('GET', `https://${host}${path}`, headers);
      if (status === 404) {
        return;
      }
      if (status !== 200) {
        const kind = kindOf(about, answer);
        throw problem(reasonOf(status, kind, '', address, ''), `Amazon SES: ${status} ${kind}`);
      }
      return Identity.parse(answer);
    }
    // A domain also counts for everything below it.
    const labels = domain.split('.');
    for (let start = 0; start <= labels.length - 2; start++) {
      const name = labels.slice(start).join('.');
      const identity = await find(name);
      if (!identity) {
        continue;
      }
      const { DkimAttributes: dkim, MailFromAttributes: from } = identity;
      return { dkim: dkimOf(name, dkim), spf: await spfOf(from, region, findTxt) };
    }
    const why = (await find(address)) ? 'only-address' : 'not-there';
    return { dkim: { state: 'wrong', why }, spf: { state: 'good', why: 'own-domain' } };
  },
};

const Identity = z.object({
  DkimAttributes: z
    .object({
      SigningEnabled: z.boolean().default(false),
      Status: z.string().default(''),
      Tokens: z.array(z.string()).default([]),
      SigningAttributesOrigin: z.string().default('AWS_SES'),
      SigningHostedZone: z.string().nullish(),
    })
    .prefault({}),
  MailFromAttributes: z
    .object({
      MailFromDomain: z.string().nullish(),
      MailFromDomainStatus: z.string().nullish(),
    })
    .nullish(),
});
type Identity = z.infer<typeof Identity>;

function dkimOf(domain: string, dkim: Identity['DkimAttributes']): DomainPart {
  const { SigningEnabled, Status, Tokens, SigningAttributesOrigin, SigningHostedZone } = dkim;
  if (Status === 'SUCCESS') {
    return SigningEnabled ? { state: 'good' } : { state: 'wrong', why: 'off' };
  }
  if (Status === 'TEMPORARY_FAILURE') {
    return { state: 'unknown', why: 'offline' };
  }
  // With a key of their own, only they know what is in the record.
  if (SigningAttributesOrigin === 'EXTERNAL') {
    return { state: 'wrong', why: 'at-service' };
  }
  if (!Tokens.length) {
    return { state: 'wrong', why: 'off' };
  }
  const records = Tokens.map((token): DnsRecord => ({
    ...{ type: 'CNAME', name: `${token}._domainkey.${domain}` },
    value: `${token}.${SigningHostedZone || 'dkim.amazonses.com'}`,
  }));
  return { state: 'wrong', why: Status === 'PENDING' ? 'pending' : 'missing', records };
}

/** Amazon sends with its own domain, unless someone chose another one for this. */
async function spfOf(
  from: Identity['MailFromAttributes'],
  region: string,
  findTxt: (name: string) => Promise<string[]>,
): Promise<DomainPart> {
  const name = from?.MailFromDomain;
  if (!name) {
    return { state: 'good', why: 'own-domain' };
  }
  if (from.MailFromDomainStatus === 'TEMPORARY_FAILURE') {
    return { state: 'unknown', why: 'offline' };
  }
  const found = (await findTxt(name)).find((text) => /^v=spf1( |$)/i.test(text));
  const hasSpf = found && /\binclude:amazonses\.com\b/i.test(found);
  const records: DnsRecord[] = [];
  if (from.MailFromDomainStatus !== 'SUCCESS') {
    records.push({ type: 'MX', name, value: `10 feedback-smtp.${region}.amazonses.com` });
  }
  if (!hasSpf) {
    const value = addToSpf(found, 'v=spf1 include:amazonses.com ~all');
    records.push({ type: 'TXT', name, value });
  }
  if (!records.length) {
    return { state: 'good', name, found };
  }
  return { state: 'wrong', why: 'missing', records, ...(found && { name, found }) };
}

/** For a part of an address, as Amazon wants it in a signature. */
const encode = (text: string) =>
  encodeURIComponent(text).replace(
    /[!'()*]/g,
    (one) => `%${one.charCodeAt(0).toString(16).toUpperCase()}`,
  );

const Report = z.object({
  /** It depends on the settings at Amazon which one is there. */
  notificationType: z.string().optional(),
  eventType: z.string().optional(),
  mail: z.object({
    messageId: z.string(),
    tags: z.record(z.string(), z.array(z.string())).nullish(),
  }),
  bounce: z
    .object({
      bounceType: z.string(),
      bounceSubType: z.string().default(''),
      bouncedRecipients: z.array(z.object({ diagnosticCode: z.string().optional() })).default([]),
      timestamp: z.coerce.date().optional(),
    })
    .optional(),
  complaint: z
    .object({
      complaintSubType: z.string().nullish(),
      complaintFeedbackType: z.string().nullish(),
      timestamp: z.coerce.date().optional(),
    })
    .optional(),
  delivery: z.object({ timestamp: z.coerce.date().optional() }).optional(),
  open: z
    .object({
      timestamp: z.coerce.date().optional(),
      userAgent: z.string().nullish(),
      isBotEvent: z.string().nullish(),
    })
    .optional(),
});

/** Amazon gives this tag back in the reports of a configuration set. */
const openTag = 'vocator-open';

const bounceReasons: Record<string, BounceReason> = {
  ...{ NoEmail: 'no-mailbox', MailboxFull: 'full', MessageTooLarge: 'too-large' },
  ...{ ContentRejected: 'content', AttachmentRejected: 'content', Suppressed: 'suppressed' },
  ...{ OnAccountSuppressionList: 'suppressed', OnTenantSuppressionList: 'suppressed' },
  EmailValidationSuppressed: 'suppressed',
};

/** What one report of Amazon says about an email. Nothing for what does not matter here. */
function reportOf(report: z.infer<typeof Report>): MailReport[] {
  const { mail, bounce, complaint, delivery, open } = report;
  const { messageId: id } = mail;
  const kind = report.eventType ?? report.notificationType;
  if (kind === 'Delivery') {
    return [{ id, kind: 'arrived', at: delivery?.timestamp }];
  }
  if (kind === 'Open' && open) {
    const { timestamp: at, userAgent, isBotEvent } = open;
    const code = mail.tags?.[openTag]?.[0];
    return isBotEvent === 'Likely'
      ? []
      : [{ id, at, kind: 'opened', code, userAgent: userAgent ?? undefined }];
  }
  if (kind === 'Complaint' && complaint) {
    const { complaintSubType, complaintFeedbackType, timestamp: at } = complaint;
    // Amazon did not even send it, because of an earlier report.
    if (complaintSubType?.endsWith('SuppressionList')) {
      return [{ id, at, kind: 'bounced', reason: 'suppressed', permanent: true }];
    }
    // Someone says that it is no spam, or a program found something else.
    const isSpam = !['not-spam', 'auth-failure', 'virus'].includes(complaintFeedbackType ?? '');
    return isSpam ? [{ id, at, kind: 'spam' }] : [];
  }
  if (kind !== 'Bounce' || !bounce) {
    return [];
  }
  const { bounceType, bounceSubType, bouncedRecipients, timestamp: at } = bounce;
  // Someone is on holiday, so it did arrive.
  if (bounceSubType === 'AutoReply') {
    return [];
  }
  const permanent = bounceType === 'Permanent';
  const said: Bounce = {
    permanent,
    reason: bounceReasons[bounceSubType] ?? (permanent ? 'refused' : 'unknown'),
    answer: bouncedRecipients.find(({ diagnosticCode }) => diagnosticCode)?.diagnosticCode,
  };
  return [{ id, at, kind: 'bounced', ...said }];
}

/** Such as `AccessDeniedException:http://…` or `com.amazon.coral.service#AccessDeniedException`. */
function kindOf(headers: Headers, answer: { __type?: unknown }) {
  const name = String(headers.get('x-amzn-errortype') ?? answer.__type ?? '');
  return name.match(/^(?:[\w.]+#)?(\w+)/)?.[1] ?? '';
}

/** The kind of problem behind an error of Amazon, which decides what someone gets to read. */
function reasonOf(status: number, kind: string, message: string, sender: string, to: string) {
  if (kind === 'AccessDeniedException' || kind === 'NotAuthorized') {
    return 'access';
  }
  if (status === 401 || status === 403) {
    return 'key';
  }
  if (status === 429 || /^(Throttling|LimitExceeded)/.test(kind)) {
    return 'limit';
  }
  if (status >= 500) {
    return 'offline';
  }
  if (kind === 'MailFromDomainNotVerifiedException') {
    return 'sender';
  }
  if (/not verified/i.test(message)) {
    // It names the addresses that are not verified. For a new account, that can be the other one.
    const named = message.toLowerCase();
    const isRecipient = named.includes(to.toLowerCase()) && !named.includes(sender.toLowerCase());
    return isRecipient ? 'recipient' : 'sender';
  }
  return 'refused';
}

/** Writes a name as in the header of an email, where each part has at most 75 characters. */
function encodeName(name: string) {
  if (/^[\x20-\x7e]*$/.test(name)) {
    return `"${name.replace(/["\\]/g, '\\$&')}"`;
  }
  const parts = [''];
  for (const character of name) {
    if (Buffer.byteLength(sure(parts.at(-1)) + character) > 45) {
      parts.push('');
    }
    parts[parts.length - 1] += character;
  }
  return parts.map((part) => `=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`).join(' ');
}

interface ToSign {
  method?: 'GET' | 'POST';
  path: string;
  /** All of them, with small letters and also `host`. */
  headers: Record<string, string>;
  body: string;
  date: Date;
  service: string;
  region: string;
  keyId: string;
  secret: string;
}

/** The headers of a request with a signature, by version 4 of how Amazon does this. */
export function sign(what: ToSign) {
  const { method = 'POST', path, headers, body, date, service, region, keyId, secret } = what;
  const time = date.toISOString().replace(/[-:]|\.\d+/g, '');
  const day = time.slice(0, 8);
  const all: Record<string, string> = { ...headers, 'x-amz-date': time };
  const names = Object.keys(all).sort();
  const signed = names.join(';');
  const request = [
    // Amazon encodes the path once more for this.
    ...[method, path.split('/').map(encode).join('/'), ''],
    ...names.map((name) => `${name}:${all[name]}`),
    ...['', signed, sha256(body)],
  ].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const text = ['AWS4-HMAC-SHA256', time, scope, sha256(request)].join('\n');
  const key = [day, region, service, 'aws4_request'].reduce<string | Buffer>(hmac, `AWS4${secret}`);
  const signature = hmac(key, text).toString('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
  return { ...all, authorization } as Record<string, string>;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const hmac = (key: string | Buffer, text: string) =>
  createHmac('sha256', key).update(text).digest();
