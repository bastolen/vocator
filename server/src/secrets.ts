import { createHmac, timingSafeEqual } from 'node:crypto';

import { parseEnvelope, symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import type { Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { Encrypted } from './settings.ts';
import { sure } from './sure.ts';

/**
 * Reads SECRET: one secret, or several with their versions, such as `2:new,1:old`. The first one is
 * for everything new, and the others only read what they once encrypted. A secret without a version
 * is version 1.
 */
export function readSecrets(text: string) {
  const secrets = (/^\d+:/.test(text) ? text.split(/,\s*(?=\d+:)/) : [`1:${text}`]).map((part) => {
    const colon = part.indexOf(':');
    return { version: Number(part.slice(0, colon)), value: part.slice(colon + 1).trim() };
  });
  if (secrets.some(({ value }) => value.length < 32)) {
    throw new Error(
      'Set SECRET to at least 32 random characters. You can make them with: openssl rand -hex 32',
    );
  }
  if (new Set(secrets.map(({ version }) => version)).size < secrets.length) {
    throw new Error(
      'Two secrets in SECRET have the same version. Give the new one a higher number.',
    );
  }
  return secrets;
}

export type Vault = ReturnType<typeof createVault>;

/** Encrypts with SECRET what may not be readable in a copy of the database. */
export function createVault(secret: string) {
  const secrets = readSecrets(secret);
  const newest = sure(secrets[0]).version;
  const key = {
    keys: new Map(secrets.map(({ version, value }) => [version, value])),
    currentVersion: newest,
  };
  return {
    encrypt: (data: string) => symmetricEncrypt({ key, data }),
    decrypt: (data: string) => symmetricDecrypt({ key, data }),
    hasNewestSecret: (data: string) => parseEnvelope(data)?.version === newest,
  };
}

/**
 * Signs what a browser keeps for a while, so nobody can change it. It is not secret. `purpose` makes sure
 * that something signed for one thing does not count for another.
 */
export function createSigner(secret: string, purpose: string) {
  const keys = readSecrets(secret).map(({ value }) =>
    createHmac('sha256', value).update(`vocator ${purpose}`).digest(),
  );
  const sign = (key: Buffer, text: string) => createHmac('sha256', key).update(text).digest();
  return {
    sign(value: unknown) {
      const text = Buffer.from(JSON.stringify(value)).toString('base64url');
      return `${text}.${sign(sure(keys[0]), text).toString('base64url')}`;
    },
    /** What was signed, also with an older secret, or nothing when it is not right. */
    read(signed: string): unknown {
      const [text = '', signature = ''] = signed.split('.');
      const given = Buffer.from(signature, 'base64url');
      const isRight = keys.some((key) => {
        const right = sign(key, text);
        return right.length === given.length && timingSafeEqual(right, given);
      });
      return isRight ? JSON.parse(Buffer.from(text, 'base64url').toString()) : undefined;
    },
  };
}

const encrypted = ['secret', 'newSecret', 'backupCodes'] as const;

/**
 * Encrypts everything again that still has an older secret, so that one can go from SECRET. What
 * needs a secret that is not there stays as it is, for when someone puts that secret back. Vocator
 * then says so, also when a different secret has the same version.
 */
export async function encryptAgain(db: Kysely<Database>, vault: Vault) {
  await renewSettings(db, vault);
  await renewCampaignSecrets(db, vault);
  const rows = await db
    .selectFrom('secondSteps')
    .select(['userId', ...encrypted])
    .execute();
  const unreadable = new Set<string>();
  for (const { userId, ...row } of rows) {
    for (const column of encrypted) {
      const old = row[column];
      if (!old) {
        continue;
      }
      const text = await vault.decrypt(old).catch(() => undefined);
      if (text === undefined) {
        unreadable.add(userId);
      }
      if (text === undefined || vault.hasNewestSecret(old)) {
        continue;
      }
      await db
        .updateTable('secondSteps')
        .set({ [column]: await vault.encrypt(text) })
        .where('userId', '=', userId)
        // Another copy of Vocator can have changed it in the meantime.
        .where(column, '=', old)
        .execute();
    }
  }
  if (unreadable.size) {
    console.warn(
      `The authenticator apps and backup codes of ${unreadable.size} people do not work, because the secret they were made with is not in SECRET.`,
    );
  }
}

/** The same for the secret settings, see settings.ts. */
async function renewSettings(db: Kysely<Database>, vault: Vault) {
  const rows = await db.selectFrom('settings').select(['name', 'value', 'version']).execute();
  for (const { name, value, version } of rows) {
    const renewed: Record<string, unknown> = {};
    for (const [key, setting] of Object.entries(value)) {
      const old = (setting as Partial<Encrypted> | null)?.encrypted;
      if (!old) {
        continue;
      }
      const text = await vault.decrypt(old).catch(() => undefined);
      if (text !== undefined) {
        if (!vault.hasNewestSecret(old)) {
          renewed[key] = { encrypted: await vault.encrypt(text) };
        }
      } else {
        console.warn(
          `Vocator cannot read the saved setting "${name}", because the secret it was made with is not in SECRET.`,
        );
      }
    }
    if (!Object.keys(renewed).length) {
      continue;
    }
    await db
      .updateTable('settings')
      .set({ value: { ...value, ...renewed } })
      .where('name', '=', name)
      // Someone can have changed it in the meantime.
      .where('version', '=', version)
      .execute();
  }
}

/** The same for the keys that campaigns send to other systems, see campaign-secrets.ts. */
async function renewCampaignSecrets(db: Kysely<Database>, vault: Vault) {
  const rows = await db.selectFrom('campaignSecrets').select(['id', 'value']).execute();
  let unreadable = 0;
  for (const { id, value } of rows) {
    if (vault.hasNewestSecret(value)) {
      continue;
    }
    const text = await vault.decrypt(value).catch(() => undefined);
    if (text === undefined) {
      unreadable++;
    } else {
      const renewed = await vault.encrypt(text);
      await db
        .updateTable('campaignSecrets')
        .set({ value: renewed })
        .where('id', '=', id)
        .execute();
    }
  }
  if (unreadable) {
    console.warn(
      `Vocator cannot read ${unreadable} secret values in campaigns, because the secret they were made with is not in SECRET.`,
    );
  }
}
