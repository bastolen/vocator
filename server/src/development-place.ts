import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Where this folder runs while you work on it. Someone who works on two things at once, each in a
 * folder of its own, gives the second one another database and port in .env. They share one
 * PostgreSQL. Of the other settings in .env only SECRET counts, because the rest is for real use.
 */
const file = resolve(import.meta.dirname, '../../.env');
const saved: NodeJS.Dict<string> = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
const env = { ...saved, ...process.env };

const database = env.DEV_DATABASE || 'vocator';
if (!/^[a-z][a-z0-9_]{0,62}$/.test(database)) {
  throw new Error('DEV_DATABASE can only have small letters, numbers and underscores.');
}

const port = Number(env.DEV_PORT || 4100);
if (!Number.isInteger(port) || port < 1024 || port > 65_534) {
  throw new Error('DEV_PORT has to be a number from 1024 to 65534.');
}

/** The screens are at `port`, and the server that they ask is at the next one. */
export const place = {
  ...{ database, port, serverPort: port + 1 },
  /** Browsers share cookies between ports, so without this the folders would sign each other out. */
  cookiePrefix: `vocator-${port}`,
  /** For who has something real in this database. */
  secret: saved.SECRET,
};
