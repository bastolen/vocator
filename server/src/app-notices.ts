import { sql, type Kysely } from 'kysely';

import { emails } from '@vocator/emails';
import type { Database } from '@vocator/plugin-kit/server';

import { warnings } from './apps.ts';
import type { Mail } from './mail.ts';
import { findPeople } from './notice-people.ts';
import { sure } from './sure.ts';

interface Tools {
  mail: Mail;
  publicUrl: string;
  timeZone: () => Promise<string>;
}

/**
 * Emails the maker of each app that stops soon, or the administrators when the maker is gone. Each
 * warning goes out once. Gives how many apps it was about, and whether every email went out.
 */
export async function tellAboutApps(
  db: Kysely<Database>,
  { mail, publicUrl, timeZone }: Tools,
  signal?: AbortSignal,
) {
  const [first] = warnings;
  const ending = await db
    .selectFrom('apps')
    .select(['id', 'name', 'madeBy', 'language', 'expiresAt', 'warnedDays'])
    .select(sql<number>`extract(epoch from expires_at - now()) / 86400`.as('days'))
    .where('expiresAt', '>', sql<Date>`now()`)
    .where('expiresAt', '<=', sql<Date>`now() + ${first} * interval '1 day'`)
    .execute();
  const due = ending.flatMap((app) => {
    const warning = sure(warnings.findLast((days) => Number(app.days) <= days));
    return app.warnedDays === null || app.warnedDays > warning ? [{ ...app, warning }] : [];
  });
  if (!due.length) {
    return { told: 0, failed: 0 };
  }
  if (!(await mail.canSend())) {
    return { told: 0, failed: due.length };
  }

  const zone = await timeZone();
  let told = 0;
  for (const { id, name: app, madeBy, language, expiresAt, warning } of due) {
    if (signal?.aborted) {
      break;
    }
    try {
      const people = await findPeople(db, madeBy);
      for (const { name, email } of people) {
        const about = {
          ...{ name, app, lastMoment: new Date(sure(expiresAt).getTime() - 1), timeZone: zone },
          link: `${publicUrl}/auth/settings/api/${id}`,
        };
        await mail.send({ to: email, ...(await emails(language).appEnds(about)) });
      }
      await db.updateTable('apps').set({ warnedDays: warning }).where('id', '=', id).execute();
      told++;
    } catch (error) {
      console.error(`Could not send an email about the app ${app}.`, error);
    }
  }
  return { told, failed: signal?.aborted ? 0 : due.length - told };
}
