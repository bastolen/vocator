/**
 * The settings for working on Vocator. They go before the ones in .env, which are for the Vocator
 * that you really use, so load this file before `config.ts`.
 */
import { resolve } from 'node:path';

import { place } from './development-place.ts';

/** In the PostgreSQL that compose.dev.yaml starts, for `pnpm dev` and for the tests. */
export const developmentDatabase =
  process.env.DATABASE_URL || `postgres://vocator:vocator@127.0.0.1:5434/${place.database}`;

const url = new URL(developmentDatabase);
export const name = url.pathname.slice(1);
url.pathname = 'postgres';
/** The database that is always there, to make and delete others from. */
export const server = url.href;

/** The pictures and imported files of this database. */
export const filesDir = resolve(import.meta.dirname, '../../docker/files', name);

/** Mailpit from compose.dev.yaml, which catches every email. */
export const inbox = 'http://localhost:4103';

Object.assign(process.env, {
  DATABASE_URL: developmentDatabase,
  FILES_DIR: filesDir,
  PORT: String(place.serverPort),
  PUBLIC_URL: `http://localhost:${place.port}`,
  // When the one from .env is gone, Vocator says at the start what it cannot read any more.
  SECRET: place.secret || 'only for working on Vocator, so it can be public',
  SMTP_URL: 'smtp://127.0.0.1:4102',
  MAIL_FROM: 'Vocator <vocator@localhost>',
});
