import { sql, type ColumnType, type Generated, type Kysely } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import { leavesOf, picturesIn, type Content, type Problem } from './email-content.ts';
import { fail } from './errors.ts';
import { addressesIn, addressName, readAddress, type MediaType } from './media-address.ts';
import type { PictureType } from './picture-file.ts';
import type { Maker } from './plugin-blocks.ts';

declare module '@vocator/plugin-kit/server' {
  interface Database {
    /** The library: every picture and PDF. */
    mediaFiles: {
      id: Generated<string>;
      name: string;
      alt: Generated<string>;
      type: ColumnType<MediaType, MediaType, never>;
      /** In pixels, for a picture. */
      width: ColumnType<number | null, number | null | undefined, never>;
      height: ColumnType<number | null, number | null | undefined, never>;
      size: ColumnType<number, number, never>;
      /** What comes after `/media/`. */
      address: string;
      /** Where it is in the folder for files. */
      stored: ColumnType<string, string, never>;
      hidden: Generated<boolean>;
      /** Since when it is in the bin, and the address that it had. */
      deletedAt: ColumnType<Date | null, never, Date | null>;
      oldAddress: string | null;
      createdBy: string | null;
      createdAt: Generated<Date>;
    };
    /** The address that a deleted file had. A new file there also takes its place in blocks. */
    mediaOldIds: { id: string; address: string; width: number | null; height: number | null };
    /** The files in finished HTML. */
    emailHtmlFiles: { htmlId: string; address: string };
  }
}

/** Where everyone can load a file. In an email, the address of this Vocator comes before it. */
export const mediaPath = ({ address }: { address: string }) => `/media/${address}`;

/** Where Vocator itself is, and its landing pages. */
export const sitesOf = async ({ publicUrl, sites }: Pick<Maker, 'publicUrl' | 'sites'>) =>
  sites ? sites() : [publicUrl];

/** Do this before looking for a free address, so two people never get the same one. */
export const lockAddresses = (transaction: Kysely<Database>) =>
  sql`select pg_advisory_xact_lock(hashtext('media addresses'))`.execute(transaction);

/** The address itself, or with the first number that no other file has. */
async function freeAddress(transaction: Kysely<Database>, name: string, type: MediaType) {
  const found = await transaction
    .selectFrom('mediaFiles')
    .select('address')
    .where(sql<boolean>`starts_with(address, ${name}) and type = ${type}`)
    .execute();
  const taken = new Set(found.map(({ address }) => address));
  let free = `${name}.${type}`;
  for (let number = 2; taken.has(free); number++) {
    free = `${name}-${number}.${type}`;
  }
  return free;
}

/** An address with the name of the file in it. */
export const addressFor = (transaction: Kysely<Database>, name: string, type: MediaType) =>
  freeAddress(transaction, addressName(name, type), type);

/** An address that nobody can guess. It is never used again. */
export const hiddenAddress = (type: MediaType) => `${crypto.randomUUID()}.${type}`;

/** The address in the bin, which only people who may see it there can open. */
export const trashedAddress = (transaction: Kysely<Database>, address: string, type: MediaType) =>
  freeAddress(transaction, `trashed/${address.replace(/\.\w+$/, '')}`, type);

/** The address to go back to from the bin, or one with a number when another file has it now. */
export const addressBack = (transaction: Kysely<Database>, address: string, type: MediaType) =>
  freeAddress(transaction, address.replace(/\.\w+$/, ''), type);

/** Adds a file that is on the disk already, at a free address. */
export async function addMediaFile(
  transaction: Kysely<Database>,
  file: {
    id?: string;
    name: string;
    type: MediaType;
    width?: number;
    height?: number;
    size: number;
    stored: string;
    createdBy: string | null;
  },
) {
  await lockAddresses(transaction);
  const address = await addressFor(transaction, file.name, file.type);
  return transaction
    .insertInto('mediaFiles')
    .values({ ...file, address })
    .returning(fileColumns)
    .executeTakeFirstOrThrow();
}

/** Where a new file goes on the disk. */
export const placeFor = (type: MediaType) =>
  `${type === 'pdf' ? 'documents' : 'pictures'}/${crypto.randomUUID()}.${type}`;

export const fileColumns = [
  ...(['id', 'name', 'alt', 'type', 'width', 'height', 'size'] as const),
  ...(['address', 'hidden', 'createdAt'] as const),
] as const;

/** A picture that a block points to. */
export interface FoundPicture {
  /** Another one than in the block when a new file took the place of a deleted one. */
  id: string;
  type: PictureType;
  path: string;
  width: number;
  height: number;
  /** Not when it was deleted. This then says where it was, because a new file can come there. */
  isThere: boolean;
}

/** The pictures by the IDs that blocks have. One that nobody ever knew is not in it. */
export async function findPictures(db: Kysely<Database>, ids: string[]) {
  if (!ids.length) {
    return new Map<string, FoundPicture>();
  }
  const { rows } = await sql<Omit<FoundPicture, 'path'> & { wanted: string; address: string }>`
    select wanted.id as wanted, coalesce(file.id, old.id) as id,
      coalesce(file.address, old.address) as address,
      coalesce(file.type, substring(old.address from '[a-z]+$')) as type,
      coalesce(file.width, old.width) as width, coalesce(file.height, old.height) as height,
      file.id is not null as is_there
    from (select distinct unnest(${ids}::uuid[]) as id) wanted
    left join media_old_ids old on old.id = wanted.id
    left join media_files file on file.deleted_at is null
      and (file.id = wanted.id or file.address = old.address)
    where coalesce(file.width, old.width) is not null`.execute(db);
  return new Map(
    rows.map(({ wanted, address, ...picture }) => [
      wanted,
      { ...picture, path: mediaPath({ address }) },
    ]),
  );
}

/** What an email or a landing page has to know about the pictures in its blocks. */
export const picturesOf = (db: Kysely<Database>, { blocks }: Pick<Content, 'blocks'>) =>
  findPictures(
    db,
    leavesOf(blocks).flatMap((block) => picturesIn(block).map(({ picture }) => picture)),
  );

/** The files that a text links to or shows, with whether each is there. */
export async function filesIn(db: Kysely<Database>, value: unknown, sites: string[]) {
  const wanted = addressesIn(JSON.stringify(value) ?? '', sites).map((address) => ({
    address,
    maybe: readAddress(address).addresses,
  }));
  const all = wanted.flatMap(({ maybe }) => maybe);
  if (!all.length) {
    return [];
  }
  const { rows } = await sql<{ address: string; isThere: boolean }>`
    select address, true as is_there from media_files
      where deleted_at is null and address = any(${all})
    union all select distinct address, false from media_old_ids where address = any(${all})`.execute(
    db,
  );
  const there = new Set(rows.flatMap(({ address, isThere }) => (isThere ? [address] : [])));
  const known = new Set(rows.map(({ address }) => address));
  return wanted.flatMap(({ maybe }) => {
    const address =
      maybe.find((one) => there.has(one)) ?? maybe.find((one) => known.has(one)) ?? maybe[0];
    return address === undefined ? [] : [{ address, isThere: there.has(address) }];
  });
}

/** Whether it links to a file that is gone. */
export const missesFile = async (db: Kysely<Database>, value: unknown, sites: string[]) =>
  (await filesIn(db, value, sites)).some(({ isThere }) => !isThere);

/** The places in an email or a landing page with a picture that is gone, or a link to a file that is. */
export async function findGone(
  db: Kysely<Database>,
  content: Pick<Content, 'blocks' | 'mjml'>,
  maker: Pick<Maker, 'publicUrl' | 'sites'>,
): Promise<Problem[]> {
  // The blocks behind code are not in the email.
  if (content.mjml !== undefined) {
    return [];
  }
  const pictures = await picturesOf(db, content);
  const sites = await sitesOf(maker);
  const problems: Problem[] = [];
  for (const block of leavesOf(content.blocks)) {
    picturesIn(block).forEach(({ picture }, index) => {
      if (!pictures.get(picture)?.isThere) {
        const place = block.type === 'gallery' ? { place: index + 1 } : {};
        problems.push({ at: block.id, problem: 'gone', ...place });
      }
    });
    if (await missesFile(db, block, sites)) {
      problems.push({ at: block.id, problem: 'file-gone' });
    }
  }
  return problems;
}

/** Publishing stops here, because nobody chose to send an email without its pictures. */
export async function refuseGone(...about: Parameters<typeof findGone>) {
  if ((await findGone(...about)).length) {
    throw fail(409, 'A picture or PDF in this was deleted. Choose another one.', 'picture-gone');
  }
}

/** Writes down which files finished HTML has, to show where a file is used and what misses one. */
export async function keepHtmlFiles(
  transaction: Kysely<Database>,
  htmlId: string,
  made: unknown,
  maker: Pick<Maker, 'publicUrl' | 'sites'>,
) {
  const found = await filesIn(transaction, made, await sitesOf(maker));
  if (!found.length) {
    return;
  }
  const addresses = [...new Set(found.map(({ address }) => address))];
  await transaction
    .insertInto('emailHtmlFiles')
    .values(addresses.map((address) => ({ htmlId, address })))
    .onConflict((row) => row.doNothing())
    .execute();
}
