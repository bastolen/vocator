import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import { verifyPassword as verifyScrypt } from 'better-auth/crypto';
import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { sure } from './sure.ts';

const hashWith = promisify(argon2);

// Slow and memory-hungry on purpose, so a stolen database is hard to crack. The settings are stored
// with each hash, so they can be raised later without breaking the passwords people have.
const settings = { m: 64 * 1024, t: 3, p: 1 };

const calculate = (password: string, nonce: Buffer, { m, t, p }: typeof settings) =>
  hashWith('argon2id', {
    message: password.normalize('NFKC'),
    nonce,
    memory: m,
    passes: t,
    parallelism: p,
    tagLength: 32,
  });

/** Turns a password into `$argon2id$v=19$m=65536,t=3,p=1$<salt>$<hash>`. */
export async function hashPassword(password: string) {
  const { m, t, p } = settings;
  const salt = randomBytes(16);
  const hash = await calculate(password, salt, settings);
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${toText(salt)}$${toText(hash)}`;
}

const toText = (bytes: Buffer) => bytes.toString('base64').replaceAll('=', '');

export function createVerifyPassword(db: Kysely<Database>) {
  return async ({ hash, password }: { hash: string; password: string }) => {
    const parts = hash.match(/^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/);
    if (parts) {
      const [, m, t, p, salt, expected] = parts;
      const found = await calculate(password, Buffer.from(sure(salt), 'base64'), {
        m: +sure(m),
        t: +sure(t),
        p: +sure(p),
      });
      return timingSafeEqual(found, Buffer.from(sure(expected), 'base64'));
    }
    // Vocator used scrypt at first. Replace such a hash now that the password is known.
    if (!(await verifyScrypt({ hash, password }))) {
      return false;
    }
    await db
      .updateTable('userLogins')
      .set({ password: await hashPassword(password) })
      .where('password', '=', hash)
      .execute();
    return true;
  };
}
