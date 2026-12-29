import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';

import { sure } from './sure.ts';

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest();

/** The few kinds of CBOR that a passkey needs. */
function cbor(value: number | string | Buffer | Map<number | string, unknown>): Buffer {
  const head = (type: number, size: number) =>
    size < 24
      ? Buffer.from([(type << 5) | size])
      : size < 256
        ? Buffer.from([(type << 5) | 24, size])
        : Buffer.from([(type << 5) | 25, size >> 8, size & 255]);
  if (typeof value === 'number') {
    return value < 0 ? head(1, -1 - value) : head(0, value);
  }
  if (typeof value === 'string') {
    return Buffer.concat([head(3, value.length), Buffer.from(value)]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([head(2, value.length), value]);
  }
  const parts = [...value].flatMap(([key, item]) => [cbor(key), cbor(item as number)]);
  return Buffer.concat([head(5, value.size), ...parts]);
}

/** A passkey for the tests. `verified` is whether it asked for a fingerprint, face or PIN. */
export function makePasskey(origin: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const id = randomBytes(16);
  const rpHash = sha256(new URL(origin).hostname);
  const base = { id: id.toString('base64url'), rawId: id.toString('base64url') };
  const rest = { type: 'public-key', clientExtensionResults: {} };
  const flags = (verified: boolean, more = 0) => Buffer.from([1 | (verified ? 4 : 0) | more]);
  const client = (type: string, challenge: string, from: string) =>
    Buffer.from(JSON.stringify({ type, challenge, origin: from, crossOrigin: false }));

  return {
    /** The answer to the options for a new passkey. */
    create({ challenge }: { challenge: string }, { verified = true, from = origin } = {}) {
      const key = cbor(
        new Map<number, number | Buffer>([
          [1, 2],
          [3, -7],
          [-1, 1],
          [-2, Buffer.from(sure(x), 'base64url')],
          [-3, Buffer.from(sure(y), 'base64url')],
        ]),
      );
      const size = Buffer.from([0, id.length]);
      const about = Buffer.concat([
        rpHash,
        flags(verified, 64),
        Buffer.alloc(4),
        Buffer.alloc(16),
        size,
        id,
        key,
      ]);
      const attestation = cbor(
        new Map<string, unknown>([
          ['fmt', 'none'],
          ['attStmt', new Map()],
          ['authData', about],
        ]),
      );
      return {
        ...base,
        ...rest,
        response: {
          clientDataJSON: client('webauthn.create', challenge, from).toString('base64url'),
          attestationObject: attestation.toString('base64url'),
          transports: ['internal'],
        },
      };
    },

    /** The answer to the options for signing in. */
    get({ challenge }: { challenge: string }, { verified = true, from = origin } = {}) {
      const data = client('webauthn.get', challenge, from);
      const about = Buffer.concat([rpHash, flags(verified), Buffer.alloc(4)]);
      const signature = sign('sha256', Buffer.concat([about, sha256(data)]), privateKey);
      return {
        ...base,
        ...rest,
        response: {
          clientDataJSON: data.toString('base64url'),
          authenticatorData: about.toString('base64url'),
          signature: signature.toString('base64url'),
        },
      };
    },
  };
}
