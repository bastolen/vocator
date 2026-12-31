import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { z } from 'zod';

import type {
  ApiApp,
  AttentionIcon,
  CategoryItem,
  CategoryKind,
  Database,
  User,
} from '@vocator/plugin-kit/server';

import { statusOf } from './campaign-live.ts';
import { coreKinds, type CoreKind } from './category-links.ts';
import { hasReached } from './guards.ts';
import { createUser } from './permissions.ts';
import { within } from './within.ts';

/** An item as the screens get it. What Vocator knows about its own kinds is in `about`. */
export interface FoundItem extends CategoryItem {
  changedAt?: Date | null;
  changedBy?: string | null;
  about?: ItemAbout;
}

/** Enough to show the same status as in the list of that kind. */
export interface ItemAbout {
  people?: number;
  status?: ReturnType<typeof statusOf>;
  version?: number | null;
  changed?: boolean;
  published?: boolean;
  isHome?: boolean;
}

interface Kind extends Omit<CategoryKind, 'load' | 'title' | 'icon'> {
  /** Such as `emails`, or `webshop:products` of a plugin. */
  id: string;
  /** Only of plugins, because the screens have the words and icons for those of Vocator. */
  plugin?: { title: string; titles: Record<string, string>; icon: AttentionIcon };
  load(about: Parameters<CategoryKind['load']>[0]): Promise<FoundItem[]>;
}

/** Who looks: a colleague or an app. */
export interface Viewer extends Pick<User, 'may' | 'reach'> {
  /** Whether a query left out what this permission does not cover, or did not have to. */
  hasReached(permission: string): boolean;
}

/** One of its own, so what another query selected does not count for this one. */
export function viewerOf(person: User | ApiApp): Viewer {
  const user = 'admin' in person ? person : person.user;
  if (!user) {
    return { ...person, hasReached: () => true };
  }
  const own = createUser(user);
  return {
    may: own.may,
    reach: own.reach,
    hasReached: (permission) =>
      own.admin || own.permissions[permission] === 'all' || hasReached(own, permission),
  };
}

/** After this many milliseconds the page is there without the items of a plugin. */
const patience = 5000;

const text = z.string().trim().min(1).max(200);
const Item = z.object({
  id: z.string().min(1).max(200),
  name: text,
  // A screen of Vocator, and not another website.
  to: z.string().regex(/^\/(?![/\\])/),
  detail: text.optional(),
  details: z.record(z.string(), text).optional(),
});

const mayEdit = ({ permission, editPermission = permission }: Kind, viewer: Pick<User, 'may'>) =>
  viewer.may(permission) && viewer.may(editPermission);

export type CategoryKinds = ReturnType<typeof createCategoryKinds>;

/** Everything that can be in a category. Plugins start later, and add their kinds then. */
export function createCategoryKinds(wait = patience) {
  const kinds: Kind[] = coreKinds.map((id) => ({
    id,
    permission: `${id}.view`,
    editPermission: `${id}.edit`,
    load: loaders[id],
  }));

  return {
    add: (id: string, { title, titles = {}, icon, load, ...kind }: CategoryKind) =>
      void kinds.push({
        ...{ ...kind, id, plugin: { title, titles, icon } },
        load: async (about) => z.array(Item).parse(await within(wait, load(about))),
      }),
    find: (id: string) => kinds.find((kind) => kind.id === id),
    /** The kinds that this person may see, those of Vocator first. */
    seenBy: (viewer: Pick<User, 'may'>) => kinds.filter(({ permission }) => viewer.may(permission)),
    mayEdit,
    /** The items by their name. It throws when a plugin does not work. */
    async load(kind: Kind, db: Kysely<Database>, viewer: Viewer, ids?: string[]) {
      if (ids && !ids.length) {
        return [];
      }
      const { may, reach } = viewer;
      const items = await kind.load({ db, ids, may, reach });
      if (kind.reach !== false && kind.plugin && !viewer.hasReached(kind.permission)) {
        throw new Error(
          `${kind.id} has to select its items with reach('${kind.permission}', …), because a role can be limited.`,
        );
      }
      const wanted = ids && new Set(ids);
      return items
        .filter(({ id }) => !wanted || wanted.has(id))
        .toSorted((one, other) => one.name.localeCompare(other.name, 'en', { numeric: true }));
    },
  };
}

/** What someone else made can be no id at all, and PostgreSQL would refuse the whole query. */
const isUuid = (id: string) => z.uuid().safeParse(id).success;

type Load = Kind['load'];
const loaders: Record<CoreKind, Load> = {
  campaigns: async ({ db, ids }) => {
    const rows = await db
      .selectFrom('campaigns')
      .leftJoin('users', 'users.id', 'campaigns.changedBy')
      .select(['campaigns.id', 'campaigns.name', 'changedAt', 'users.name as changedBy'])
      .select(['liveVersion', 'stoppedAt', 'pausedAt', 'plannedVersion'])
      .where('campaigns.deletedAt', 'is', null)
      .$if(Boolean(ids), (query) => query.where('campaigns.id', 'in', uuids(ids)))
      .execute();
    return rows.map(({ id, name, changedAt, changedBy, ...state }) => ({
      ...{ id, name, changedAt, changedBy, to: `/campaigns/${id}` },
      about: { status: statusOf(state) },
    }));
  },
  segments: async ({ db, ids }) => {
    const rows = await db
      .selectFrom('segments')
      .select(['id', 'name', 'people'])
      .where('deletedAt', 'is', null)
      .$if(Boolean(ids), (query) => query.where('id', 'in', uuids(ids)))
      .execute();
    return rows.map(({ id, name, people }) => ({
      ...{ id, name, to: `/segments/${id}`, about: { people } },
    }));
  },
  emails: async ({ db, ids }) => {
    const rows = await db
      .selectFrom('emails')
      .leftJoin('users', 'users.id', 'emails.changedBy')
      .select(['emails.id', 'emails.name', 'changedAt', 'users.name as changedBy'])
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select((row) =>
        row
          .selectFrom('emailVersions')
          .select((version) => version.fn.max('number').as('number'))
          .whereRef('emailId', '=', 'emails.id')
          .as('version'),
      )
      .where('emails.deletedAt', 'is', null)
      .$if(Boolean(ids), (query) => query.where('emails.id', 'in', uuids(ids)))
      .execute();
    return rows.map(({ id, name, changedAt, changedBy, ...about }) => ({
      ...{ id, name, changedAt, changedBy, to: `/emails/${id}`, about },
    }));
  },
  forms: async ({ db, ids }) => {
    const rows = await db
      .selectFrom('forms')
      .leftJoin('users', 'users.id', 'forms.changedBy')
      .select(['forms.id', 'forms.name', 'changedAt', 'users.name as changedBy'])
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select(sql<boolean>`published is not null`.as('published'))
      .where('forms.deletedAt', 'is', null)
      .$if(Boolean(ids), (query) => query.where('forms.id', 'in', uuids(ids)))
      .execute();
    return rows.map(({ id, name, changedAt, changedBy, ...about }) => ({
      ...{ id, name, changedAt, changedBy, to: `/forms/${id}`, about },
    }));
  },
  pages: async ({ db, ids }) => {
    const rows = await db
      .selectFrom('pages')
      .leftJoin('users', 'users.id', 'pages.changedBy')
      .select(['pages.id', 'pages.name', 'isHome', 'changedAt', 'users.name as changedBy'])
      .select(sql<boolean>`published_revision is distinct from revision`.as('changed'))
      .select(sql<boolean>`published is not null`.as('published'))
      .where('pages.deletedAt', 'is', null)
      .$if(Boolean(ids), (query) => query.where('pages.id', 'in', uuids(ids)))
      .execute();
    return rows.map(({ id, name, changedAt, changedBy, ...about }) => ({
      ...{ id, name, changedAt, changedBy, to: `/pages/${id}`, about },
    }));
  },
};

/** An empty list is no valid SQL, so then it asks for an id that nothing has. */
function uuids(ids: string[] = []) {
  const known = ids.filter(isUuid);
  return known.length ? known : ['00000000-0000-0000-0000-000000000000'];
}
