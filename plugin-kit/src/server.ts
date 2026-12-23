import type { Router } from 'express'
import type { Kysely } from 'kysely'

/** The database tables. Vocator and plugins add theirs with `declare module`. */
export interface Database {}

/** What Vocator gives to the server part of a plugin. */
export interface PluginContext {
  /** An Express router. Its routes live under `/api/plugins/<id>`. */
  router: Router
  db: Kysely<Database>
}

/** The default export of a plugin's `src/server.ts`. */
export type ServerPlugin = (vocator: PluginContext) => void | Promise<void>
