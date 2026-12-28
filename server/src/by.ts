import type { ApiApp, Database, User } from '@vocator/plugin-kit/server'
import type { Request } from 'express'
import type { Kysely } from 'kysely'
import { record, type Kind } from './activity.ts'
import type { AppName } from './contact-events.ts'

/** Who changes something: a colleague, or an app of the API. */
export interface By {
  user: Pick<User, 'may' | 'reach'>
  userId?: string
  app?: AppName
  /** The IP address, for the activity log. */
  address?: string
}

export const byPerson = ({ user, ip }: Request): By => ({ user, userId: user.id, address: ip })

/** Also with the user that the app acts for, if there is one. */
export const byApp = ({ id, name, user, may, reach }: ApiApp, address?: string): By => ({
  ...{ user: { may, reach }, userId: user?.id, app: { id, name }, address },
})

/** Writes it in the activity log, with the name of the person or the app. */
export const recordBy = (
  db: Kysely<Database>,
  { userId, app, address }: By,
  kind: Kind,
  subject?: { id?: string; name: string },
  details?: Record<string, unknown>,
) =>
  record(db, {
    ...{ kind, userId, address, subject },
    ...((details || app) && { details: { ...details, ...(app && { app: app.name }) } }),
  })
