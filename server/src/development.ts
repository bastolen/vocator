/**
 * The settings for working on Vocator. They go before the ones in .env, which are for the Vocator
 * that you really use, so load this file before `config.ts`.
 */

/** The database that compose.dev.yaml starts, for `pnpm dev` and for the tests. */
export const developmentDatabase =
  process.env.DATABASE_URL || 'postgres://vocator:vocator@127.0.0.1:5434/vocator'

/** Mailpit from compose.dev.yaml, which catches every email. */
export const inbox = 'http://localhost:4103'

Object.assign(process.env, {
  DATABASE_URL: developmentDatabase,
  PORT: '4101',
  PUBLIC_URL: 'http://localhost:4100',
  SECRET: 'only for working on Vocator, so it can be public',
  SMTP_URL: 'smtp://127.0.0.1:4102',
  MAIL_FROM: 'Vocator <vocator@localhost>',
})
