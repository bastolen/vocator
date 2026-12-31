import type { Kysely } from 'kysely';

import type { Database, User } from '@vocator/plugin-kit/server';

import { readFields } from './contact-fields.ts';
import type { Person } from './email-content.ts';
import { addressOf, fieldsIn, piecesOf, websiteIn } from './email-render.ts';
import { hideAnswers } from './entry-values.ts';
import { hidden, hideSensitive, standardNames } from './merge-values.ts';
import { fieldsOfRun } from './run-values.ts';
import type { EmailSource } from './sending.ts';

/** What was filled in for someone, with the values that a colleague may not see hidden. */
export async function visibleFilled(
  db: Kysely<Database>,
  { source, filled }: { source: EmailSource; filled: Person },
  used: string[],
  user: Pick<User, 'may'>,
) {
  const entry = source.type === 'form' ? source.entry : undefined;
  const fields = source.type === 'campaign' ? ((await fieldsOfRun(db, source)) ?? {}) : undefined;
  return hideAnswers(db, await hideSensitive(db, filled, used, user), {
    ...{ entry, fields, used, user },
  });
}

/** Someone clicked this link in what they got. It still has its merge tags. */
interface Click {
  sent: string;
  link: string;
}
const keyOf = ({ sent, link }: Click) => `${sent} ${link}`;

/**
 * The addresses that clicks opened, for links where a merge tag says to which website. Without the
 * ones with something that this person may not see, or that nobody knows any more.
 */
export async function readOpened(
  db: Kysely<Database>,
  clicks: Click[],
  user: Pick<User, 'may'>,
): Promise<(click: Click) => string | undefined> {
  const wanted = new Map(
    clicks.filter(({ link }) => websiteIn(piecesOf(link))).map((click) => [keyOf(click), click]),
  );
  const found = new Map<string, string>();
  if (wanted.size) {
    const known = new Set([...standardNames, ...(await readFields(db)).map(({ name }) => name)]);
    const isGone = (id: string) => {
      const [, name] = id.match(/^contact:(\w+)/) ?? [];
      return name !== undefined && !known.has(name);
    };
    const isClosed = (id: string) => !/^(contact|entry):/.test(id) && !user.may('emails.view');
    const rows = await db
      .selectFrom('sentEmails')
      .select(['id', 'source', 'filled'])
      .where('id', 'in', [...new Set([...wanted.values()].map(({ sent }) => sent))])
      .execute();
    const emails = new Map(rows.map((row) => [row.id, row]));
    for (const [key, { sent, link }] of wanted) {
      const address = piecesOf(link);
      const used = fieldsIn(address);
      const email = emails.get(sent);
      if (!email || used.some((id) => isGone(id) || isClosed(id))) {
        continue;
      }
      const person = await visibleFilled(db, email, used, user);
      if (!used.some((id) => person[id] === hidden)) {
        found.set(key, addressOf({ number: 0, address, utm: {} }, person));
      }
    }
  }
  return (click) => found.get(keyOf(click));
}
