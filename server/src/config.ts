import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')

export const config = {
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://vocator:vocator@127.0.0.1:5433/vocator',
  pluginsDir: resolve(process.env.PLUGINS_DIR ?? `${root}/plugins`),
  webDir: `${root}/web/dist`,
}
