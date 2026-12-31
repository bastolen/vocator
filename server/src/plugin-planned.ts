import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PlannedLine, PlannedSource, User } from '@vocator/plugin-kit/server';

import { hasReached } from './guards.ts';
import { createUser } from './permissions.ts';
import { within } from './within.ts';

/** A line of a plugin in what is planned for a contact. */
export interface PlannedByPlugin extends Omit<PlannedLine, 'at' | 'paused' | 'choices'> {
  type: 'plugin';
  id: string;
  state: 'planned' | 'paused';
  paused: boolean;
  /** Empty when it is paused, or when the plugin does not know it. */
  at: Date | null;
  /** The parts that it can open, such as `webshop:cancel`. */
  choices: string[];
}

interface Source extends PlannedSource {
  /** Such as `webshop:deliveries`. */
  id: string;
  /** The keys of the parts that its lines can open. */
  known: string[];
}

/** More of one kind would push away what else is planned. */
const mostLines = 20;
/** After this many milliseconds the list is there without the lines of a plugin. */
const patience = 5000;

const text = z.string().trim().min(1).max(200);
const texts = z.record(z.string(), text).optional();
const Line = z.object({
  icon: z.string(),
  ...{ title: text, titles: texts, detail: text, details: texts },
  at: z.date().optional(),
  paused: z.boolean().default(false),
  ...{ action: text, actions: texts },
  // A screen of Vocator, and not another website.
  to: z.string().regex(/^\/(?![/\\])/),
  choices: z.array(z.string()).max(10).default([]),
  item: z.string().max(200).optional(),
});

type About = Parameters<PlannedSource['load']>[0];
export type PluginPlanned = ReturnType<typeof createPluginPlanned>;

/** What plugins add to what is planned for a contact. */
export function createPluginPlanned(wait = patience) {
  const sources: Source[] = [];

  async function readOne(
    { id, known, permission, reach = true, load }: Source,
    user: User,
    about: Pick<About, 'db' | 'contactId'>,
  ): Promise<PlannedByPlugin[]> {
    // One of its own, so the reach of another source does not count for this one.
    const viewer = createUser(user);
    const work = load({
      ...about,
      may: (permission) => viewer.may(permission),
      reach: (permission, column) => viewer.reach(permission, column),
    });
    const lines = z.array(Line).parse(await within(wait, work));
    const isLimited = permission && !user.admin && user.permissions[permission] !== 'all';
    if (isLimited && reach && !hasReached(viewer, permission)) {
      throw new Error(
        `It has to select its rows with reach('${permission}', …), because a role can be limited.`,
      );
    }
    const missing = lines.flatMap(({ choices }) => choices).find((key) => !known.includes(key));
    if (missing) {
      throw new Error(`There is no part "${missing}" for "planned.action" in the package.json.`);
    }
    const [plugin] = id.split(':');
    return lines
      .toSorted((one, other) => timeOf(one) - timeOf(other))
      .slice(0, mostLines)
      .map(({ at, icon, paused, choices, ...line }, index) => ({
        ...{ ...line, type: 'plugin', id: `${id}:${index}`, paused },
        icon: icon as PlannedLine['icon'],
        state: paused ? 'paused' : 'planned',
        at: paused ? null : (at ?? null),
        choices: choices.map((key) => `${plugin}:${key}`),
      }));
  }

  return {
    add: (source: Source) => void sources.push(source),
    /** One that does not work is left out, so the rest of the list is still there. */
    async readPlanned(
      db: Kysely<Database>,
      user: User,
      contactId: string,
    ): Promise<PlannedByPlugin[]> {
      const mine = sources.filter(({ permission }) => !permission || user.may(permission));
      const found = await Promise.all(
        mine.map((source) =>
          readOne(source, user, { db, contactId }).catch((error: unknown) => {
            console.error(`Could not read what ${source.id} has planned for a contact.`, error);
            return [];
          }),
        ),
      );
      return found.flat();
    },
  };
}

const timeOf = ({ at, paused }: { at?: Date; paused: boolean }) =>
  paused || !at ? Number.MAX_VALUE : at.getTime();
