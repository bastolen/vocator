import { createPublicKey, createVerify, type KeyObject } from 'node:crypto';

import { z } from 'zod';

import { problem } from './mail-providers.ts';

/** How Amazon passes on its reports: a signed message of its Simple Notification Service. */
const Message = z.object({
  Type: z.enum(['Notification', 'SubscriptionConfirmation', 'UnsubscribeConfirmation']),
  MessageId: z.string(),
  TopicArn: z.string(),
  Message: z.string(),
  Subject: z.string().nullish(),
  Timestamp: z.iso.datetime(),
  Token: z.string().optional(),
  SubscribeURL: z.string().optional(),
  SignatureVersion: z.enum(['1', '2']),
  Signature: z.string(),
  SigningCertURL: z.string(),
});
type Message = z.infer<typeof Message>;

/** What the signature is about, in the order of Amazon. */
const signedParts = {
  Notification: ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'],
  other: ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'],
} as const;

/** Amazon tries again for a while, but a message that is older than this is a copy of someone. */
const oldest = 24 * 60 * 60_000;
const certificates = new Map<string, KeyObject>();

/**
 * Checks that a message comes from Amazon, in the region that Vocator sends with. Says yes by itself
 * when Amazon asks whether the address is right. Gives what the message says, or nothing.
 */
export async function readSns(body: string, region: string): Promise<unknown> {
  const message = Message.parse(JSON.parse(body));
  if (message.TopicArn.split(':')[3] !== region) {
    throw new Error('it is from another region.');
  }
  await checkSignature(message, region);
  if (Date.now() - Date.parse(message.Timestamp) > oldest) {
    throw new Error('it is too old.');
  }
  if (message.Type === 'SubscriptionConfirmation') {
    const { ok } = await get(message.SubscribeURL ?? '', region);
    if (!ok) {
      throw new Error('Amazon did not take the answer to its question.');
    }
  }
  return message.Type === 'Notification' ? JSON.parse(message.Message) : undefined;
}

async function checkSignature(message: Message, region: string) {
  const { Type, Signature, SignatureVersion, SigningCertURL: address } = message;
  const parts = signedParts[Type === 'Notification' ? Type : 'other'];
  const text = parts
    .flatMap((part) => (message[part] == null ? [] : [part, message[part]]))
    .map((line) => `${line}\n`)
    .join('');
  let key = certificates.get(address);
  if (!key) {
    if (!URL.parse(address)?.pathname.endsWith('.pem')) {
      throw new Error('its certificate is not right.');
    }
    const answer = await get(address, region);
    if (!answer.ok) {
      throw new Error('its certificate is not there.');
    }
    key = createPublicKey(await answer.text());
    // There is one for each region, and a new one now and then.
    if (certificates.size > 20) {
      certificates.clear();
    }
    certificates.set(address, key);
  }
  const way = SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1';
  if (!createVerify(way).update(text).verify(key, Signature, 'base64')) {
    throw new Error('its signature is not right.');
  }
}

/** Only opens addresses of this service itself. Anyone can send a message with another one in it. */
function get(address: string, region: string) {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  const isRight =
    url?.protocol === 'https:' &&
    !url.port &&
    !url.username &&
    [`sns.${region}.amazonaws.com`, `sns.${region}.amazonaws.com.cn`].includes(url.hostname);
  if (!isRight) {
    throw new Error('it has an address that is not of Amazon.');
  }
  return fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => {
    throw problem('offline', 'Amazon cannot be reached.');
  });
}
