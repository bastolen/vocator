import { sql } from 'kysely';
import { expect, test } from 'vitest';

import { connect, migrate } from '../database.ts';
import { Content, type Cover } from '../email-content.ts';
import { ownLook, resolve, type Group } from '../email-style.ts';
import { migrations } from '../migrations/index.ts';
import { sure } from '../sure.ts';
import { createTestDatabase } from '../testing.ts';
import { openCover } from './old-cover.ts';

const words = (text: string) => [{ type: 'text' as const, text }];
const old = {
  ...{ id: 'c', type: 'cover', level: 2, link: 'https://example.com/' },
  ...{ heading: words('Clay'), text: words('Every\nTuesday'), button: words('Join') },
};
const read = (cover: object) =>
  Content.parse({ format: 3, subject: [], preview: [], blocks: [cover] }).blocks[0] as Cover;

test('an old cover gets a block for every part that it had', () => {
  const cover = read({ ...old, overlay: 20, align: 'start' });
  expect(cover).toEqual({
    ...{ id: 'c', type: 'cover', overlay: 20, align: 'start' },
    blocks: [
      { id: 'c-1', type: 'heading', level: 2, text: old.heading },
      { id: 'c-2', type: 'text', lines: [{ text: old.text }], style: { padding: { top: 6 } } },
      {
        ...{ id: 'c-3', type: 'button', text: old.button, link: old.link },
        style: { padding: { top: 6 } },
      },
    ],
  });
  // Reading it again changes nothing.
  expect(read(cover)).toEqual(cover);
  const empty = { heading: [], text: [], button: [], link: '' };
  expect(read({ ...old, ...empty }).blocks).toEqual([]);
  // A button that is not finished stays, so someone sees what is missing.
  expect(read({ ...old, ...empty, link: 'https://' }).blocks).toMatchObject([{ type: 'button' }]);
});

test('the style of an old cover goes to where it still means the same', () => {
  const style = { bold: true, fontSize: 20, height: 400, padding: { top: 50, end: 5 } };
  const cover = openCover({ ...old, style }) as unknown as Cover;
  expect(cover.style).toEqual({ fontSize: 20, height: 400, padding: { top: 40, end: 0 } });
  const [heading, text, button] = cover.blocks;
  expect(sure(heading).style).toEqual({ padding: { end: 5 } });
  expect(sure(text).style).toEqual({ bold: true, padding: { end: 5, top: 6 } });
  expect(sure(button).style).toEqual({ padding: { end: 5, top: 6 } });
});

test('blocks in a cover take its colours, and a button has them the other way around', () => {
  const lookOf = (type: string, cover: Partial<Group> = {}, style = {}) =>
    resolve(
      ownLook,
      { buttons: { background: '#00ff00' } },
      [
        { kind: 'section', style: { color: '#ff0000' } },
        { kind: 'cover', ...cover },
      ],
      { type, style },
    );
  const green = { style: { background: '#004400', color: '#eeffee' }, align: 'end' } as const;
  expect(lookOf('text')).toMatchObject({ color: '#ffffff', linkColor: '#ffffff', align: 'center' });
  expect(lookOf('heading', green)).toMatchObject({ color: '#eeffee', align: 'end' });
  expect(lookOf('button', green)).toMatchObject({ color: '#004400', background: '#eeffee' });
  expect(lookOf('social', green)).toMatchObject({ background: '#eeffee' });
  // What someone chose for the block itself wins.
  expect(lookOf('button', green, { background: '#112233' }).background).toBe('#112233');
});

test('everything that is stored gets the new covers, wherever they are', async () => {
  const { db, url, drop } = await createTestDatabase();
  const name = `${new URL(url).pathname.slice(1)}_old`;
  await sql`create database ${sql.id(name)}`.execute(db);
  const address = new URL(url);
  address.pathname = name;
  const before = connect(address.href);
  try {
    const first = Object.entries(migrations).filter(([name]) => name < '0046');
    await migrate(before, 'migrations', Object.fromEntries(first));
    const column = { width: 1, blocks: [{ ...old, id: 'in-column' }] };
    const row = { id: 'r', type: 'columns', columns: [column, { width: 1, blocks: [] }] };
    const blocks = [old, { id: 's', type: 'section', blocks: [row, { ...old, id: 'in-group' }] }];
    // A word that says cover is not a cover.
    const words = [{ type: 'text', text: 'cover' }];
    const content = JSON.stringify({ format: 3, subject: words, preview: [], blocks });
    const plain = JSON.stringify({ format: 3, subject: words, preview: [], blocks: [] });
    await sql`
      with email as (
        insert into emails (name, draft, revision) values ('One', ${content}, 'x')
      ), theme as (
        insert into themes (name, theme, css, file) values ('Clay', '{}', '', '') returning id
      ), page as (
        insert into pages (name, address, draft, revision) values ('One', 'one', ${content}, 'x')
      ), pattern as (
        insert into patterns (name, synced, draft, published, revision, published_revision)
        values ('One', false, ${content}, ${content}, 'x', 'x'), ('Two', true, ${plain}, null, 'y', null)
      ), template as (
        insert into email_templates (name, content) values ('One', ${content})
      )
      insert into theme_patterns (theme_id, about, content)
      select id, '{}', ${content} from theme`.execute(before);
    await migrate(before, 'migrations', migrations);

    const { rows } = await sql<{ content: Content }>`
      select draft as content from emails union all select draft from pages union all select content from email_templates
      union all select content from theme_patterns
      union all select draft from patterns where name = 'One'
      union all select published from patterns where name = 'One'`.execute(before);
    expect(rows).toHaveLength(6);
    // The same as when it is read from a file.
    const ready = Content.parse(JSON.parse(content));
    for (const { content } of rows) {
      expect(content).toEqual(ready);
    }
    const { rows: rest } = await sql`select draft from patterns where name = 'Two'`.execute(before);
    expect(rest).toEqual([{ draft: JSON.parse(plain) }]);
  } finally {
    await before.destroy();
    await sql`drop database ${sql.id(name)}`.execute(db);
    await drop();
  }
});
