import type { Request } from 'express';
import type { Kysely } from 'kysely';

import type { ApiApp, Database, User } from '@vocator/plugin-kit/server';

import { record, type Kind } from './activity.ts';
import type { AppName } from './contact-events.ts';

/** Who changes something: a colleague, an app of the API, or a campaign. */
export interface By {
  user: Pick<User, 'may' | 'reach'>;
  userId?: string;
  app?: AppName;
  /** With the run of the person that it is about. */
  campaign?: { id: string; name: string; run: string };
  /** The IP address, for the activity log. */
  address?: string;
}

export const byPerson = ({ user, ip }: Request): By => ({ user, userId: user.id, address: ip });

/** Also with the user that the app acts for, if there is one. */
export const byApp = ({ id, name, user, may, reach }: ApiApp, address?: string): By => ({
  ...{ user: { may, reach }, userId: user?.id, app: { id, name }, address },
});

/** Writes it in the activity log, with the name of the person or the app. */
export const recordBy = (
  db: Kysely<Database>,
  { userId, app, campaign, address }: By,
  kind: Kind,
  subject?: { id?: string; name: string },
  details?: Record<string, unknown>,
) =>
  record(db, {
    ...{ kind, userId, address, subject },
    ...((details || app || campaign) && {
      details: {
        ...{ ...details, ...(app && { app: app.name }) },
        ...(campaign && { campaign: campaign.name }),
      },
    }),
  });
