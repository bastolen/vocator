import { createHash, randomInt } from 'node:crypto';

import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';

const letters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const pattern = /^voc_[0-9A-Za-z]{40}$/;
const random = () => Array.from({ length: 40 }, () => letters[randomInt(letters.length)]).join('');

/**
 * A new key, with 238 random bits. It starts with `voc_`, so tools that look for leaked keys can
 * recognise it.
 */
export const makeKey = () => `voc_${random()}`;

/** For OAuth. With `access` an app sends requests, and with `refresh` it gets new ones. */
export const makeToken = (kind: 'access' | 'refresh') => `voc_${kind}_${random()}`;
export const hashToken = (token: string) => createHash('sha256').update(token).digest('base64url');

/** What people see of a key later, such as `voc_abc…wxyz`. What is left out has 196 random bits. */
export const shorten = (key: string) => `${key.slice(0, 7)}…${key.slice(-4)}`;

/** A quick hash is enough, because nobody can guess a key. Nothing when it cannot be a key. */
export const hashKey = (key: string) => (pattern.test(key) ? hashToken(key) : undefined);

/**
 * Gives an app a new key, or a new secret for OAuth. The database only keeps a hash, so this is the only time that anyone sees it.
 * The old one stops right away, or after `hours`. When it stops right away, the access tokens that apps
 * got with it stop too. They renew them with the new secret, so nobody has to connect again.
 */
/**
 * Stops the tokens that an app uses now, for everyone or for one user. They stay for a day, so an app
 * that did not hear it yet does not look like someone who tries wrong keys.
 */
export const endTokens = (db: Kysely<Database>, appId: string, userId?: string) =>
  db
    .updateTable('oauthAccessTokens')
    // Without the link, they also stay when the refresh token goes away.
    .set({ expiresAt: new Date(), refreshId: null })
    .where('clientId', '=', appId)
    .where('expiresAt', '>', new Date())
    .$if(Boolean(userId), (query) => query.where('userId', '=', sure(userId)))
    .execute();

export async function giveKey(transaction: Kysely<Database>, appId: string, hours = 0) {
  if (hours) {
    // One that was stopping already does not get more time.
    await transaction
      .updateTable('appKeys')
      .set({ stopsAt: new Date(Date.now() + hours * 60 * 60 * 1000) })
      .where('appId', '=', appId)
      .where('stopsAt', 'is', null)
      .execute();
  } else {
    await transaction.deleteFrom('appKeys').where('appId', '=', appId).execute();
    await endTokens(transaction, appId);
  }
  const key = makeKey();
  await transaction
    .insertInto('appKeys')
    .values({ hash: sure(hashKey(key)), appId, short: shorten(key) })
    .execute();
  return key;
}
