import { sql, type Kysely } from 'kysely';

import { addFile, writePart } from '../files.ts';

/** Pictures and imported files go from the database to a folder, which is faster and keeps backups small. */
export async function files(db: Kysely<unknown>) {
  // One at a time, because all of them together can be larger than the memory.
  const { rows: pictures } = await sql<{ id: string; type: string }>`
    select id, type from pictures`.execute(db);
  for (const { id, type } of pictures) {
    const { rows } = await sql<{ data: Buffer }>`
      select data from pictures where id = ${id}`.execute(db);
    for (const { data } of rows) {
      await addFile(`pictures/${id}.${type}`, data);
    }
  }
  const { rows: parts } = await sql<{ id: string; position: string }>`
    select import_id as id, position from contact_import_files order by id, position`.execute(db);
  for (const { id, position } of parts) {
    const { rows } = await sql<{ bytes: Buffer }>`
      select bytes from contact_import_files
      where import_id = ${id} and position = ${position}`.execute(db);
    for (const { bytes } of rows) {
      await writePart(`imports/${id}`, Number(position), bytes);
    }
  }

  await sql`drop table contact_import_files`.execute(db);
  await sql`drop trigger keep_picture on pictures`.execute(db);
  await sql`alter table pictures drop column data`.execute(db);
  await sql`
    create trigger keep_picture before update of id, type, width, height, size on pictures
    for each row execute function keep_picture()`.execute(db);
  // Gives back the space on the disk right away.
  await sql`cluster pictures using pictures_pkey`.execute(db);

  // What can be deleted from the folder, in the same transaction as the row that needed it. See files.ts.
  await sql`create table deleted_files (path text primary key)`.execute(db);
  await sql`
    create function delete_picture_file() returns trigger language plpgsql as $$
    begin
      insert into deleted_files values ('pictures/' || old.id || '.' || old.type) on conflict do nothing;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger delete_picture_file after delete on pictures
    for each row execute function delete_picture_file()`.execute(db);
  await sql`
    create function delete_import_file() returns trigger language plpgsql as $$
    begin
      insert into deleted_files values ('imports/' || old.id) on conflict do nothing;
      return null;
    end $$`.execute(db);
  await sql`
    create trigger delete_import_file after delete on contact_imports
    for each row execute function delete_import_file()`.execute(db);
  // An import that is done stays in the list, but its file does not.
  await sql`
    create trigger forget_import_file after update of status on contact_imports
    for each row when (new.status = 'done' and old.status <> 'done')
    execute function delete_import_file()`.execute(db);
}
