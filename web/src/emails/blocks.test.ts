import { expect, test } from 'vitest';

import {
  Content,
  duplicate,
  textOf,
  type Block,
  type Cover,
  type Leaf,
  type Part,
  type Section,
} from '../../../server/src/email-content.ts';
import { sure } from '../sure.ts';
import {
  aroundLine,
  beside,
  closest,
  closestPlace,
  find,
  fromPieces,
  inOrder,
  insert,
  insertAll,
  insertBeside,
  isColumns,
  isGroup,
  kindOf,
  leaveList,
  leaveQuote,
  movePicture,
  moveTo,
  newBlock,
  pathTo,
  putBeside,
  putInGroup,
  rangeOf,
  remove,
  replace,
  replaceAll,
  setWidths,
  splitHeading,
  startList,
  step,
  swap,
  turnInto,
  ungroup,
} from './blocks.ts';

const line = (id: string): Leaf => ({ id, type: 'line' });
const row = (id: string, ...columns: string[][]): Block => ({
  id,
  type: 'columns',
  columns: columns.map((ids) => ({ width: 1, blocks: ids.map(line) })),
});
const group = (id: string, ...blocks: Block[]): Block => ({
  ...{ id, type: 'section' },
  blocks: blocks as Section['blocks'],
});
const cover = (id: string, ...blocks: Block[]): Leaf => ({
  ...{ id, type: 'cover' },
  blocks: blocks as Cover['blocks'],
});
/** Short to compare: `a [b|c d] (e f) {g}`. */
const show = (blocks: Block[]) => {
  // Whatever someone does, the server has to accept it.
  Content.parse({ format: 3, subject: [], preview: [], blocks });
  const write = (blocks: Block[]): string =>
    blocks
      .map((block) =>
        isColumns(block)
          ? `[${block.columns.map(({ blocks }) => write(blocks)).join('|')}]`
          : isGroup(block)
            ? `(${write(block.blocks)})`
            : block.type === 'cover'
              ? `{${write(block.blocks)}}`
              : block.id,
      )
      .join(' ');
  return write(blocks);
};
const email = [line('a'), row('r', ['b', 'c'], ['d']), line('e')];

test('blocks move up and down, and into and out of columns', () => {
  expect(show(moveTo(email, 'a', { index: 3 }))).toBe('[b c|d] e a');
  expect(show(moveTo(email, 'e', { index: 0 }))).toBe('e a [b c|d]');
  expect(moveTo(email, 'a', { index: 1 })).toBe(email);
  expect(show(moveTo(email, 'a', { row: 'r', column: 1, index: 0 }))).toBe('[b c|a d] e');
  expect(show(moveTo(email, 'b', { row: 'r', column: 0, index: 2 }))).toBe('a [c b|d] e');
  expect(show(moveTo(email, 'b', { index: 0 }))).toBe('b a [c|d] e');
  // The last one out takes the column with it.
  expect(show(moveTo(email, 'd', { index: 3 }))).toBe('a b c e d');
  // A row does not fit in a column.
  expect(moveTo(email, 'r', { row: 'r', column: 0, index: 0 })).toBe(email);
});

test('a block next to another one makes columns, four at most', () => {
  expect(show(putBeside(email, line('a'), { beside: 'e', at: 0 }, 'n'))).toBe('[b c|d] [a|e]');
  expect(show(putBeside(email, line('x'), { beside: 'r', at: 1 }, 'n'))).toBe('a [b c|x|d] e');
  // To the front of its own row: the column that it left goes away.
  expect(show(putBeside(email, line('d'), { beside: 'r', at: 0 }, 'n'))).toBe('a [d|b c] e');
  expect(show(putBeside(email, line('d'), { beside: 'a', at: 1 }, 'n'))).toBe('[a|d] b c e');
  const full = [row('r', ['a'], ['b'], ['c'], ['d']), line('e')];
  expect(putBeside(full, line('e'), { beside: 'r', at: 0 }, 'n')).toBe(full);
  expect(putBeside(email, line('a'), { beside: 'a', at: 0 }, 'n')).toBe(email);
});

test('the keyboard gets everywhere', () => {
  const go = (id: string, way: Parameters<typeof step>[2]) => {
    const to = step(email, id, way);
    return to && show(moveTo(email, id, to));
  };
  expect(go('a', 'up')).toBeUndefined();
  expect(go('a', 'down')).toBe('[b c|d] a e');
  expect(go('b', 'down')).toBe('a [c b|d] e');
  expect(go('c', 'down')).toBeUndefined();
  expect(go('b', 'after')).toBe('a [c|d b] e');
  expect(go('b', 'before')).toBeUndefined();
  expect(go('b', 'out')).toBe('a [c|d] b e');
  expect(go('a', 'out')).toBeUndefined();
  expect(inOrder(email).map(({ id }) => id)).toEqual(['a', 'r', 'b', 'c', 'd', 'e']);
});

test('other widths keep every block', () => {
  const four = row('r', ['a'], ['b'], ['c'], ['d']);
  if (!isColumns(four)) {
    throw new Error();
  }
  const two = setWidths(four, [1, 3]);
  expect(show([two])).toBe('[a|b c d]');
  expect(show([setWidths(two, [1, 2, 1])])).toBe('[a|b c d|]');
  expect(closest(2, 0, 0.3, [1, 1])).toEqual([1, 3]);
  expect(closest(2, 0, 0.55, [1, 3])).toEqual([1, 1]);
  expect(closest(3, 0, 0.5, [1, 1, 1])).toEqual([2, 1, 1]);
  expect(closest(3, 1, 0.75, [1, 1, 1])).toEqual([1, 2, 1]);
});

test('add, find, copy and remove', () => {
  let ids = 0;
  const newId = () => `n${++ids}`;
  const copy = duplicate(sure(email[1]), newId);
  expect(show(insert(email, copy, { index: 2 }))).toBe('a [b c|d] [n2 n3|n4] e');
  expect(find(email, 'c')?.place).toEqual({ row: 'r', column: 0, index: 1 });
  expect(find(email, 'x')).toBeUndefined();
  expect(show(remove(email, 'd'))).toBe('a [b c|] e');
  const kinds = ['heading', 'text', 'list', 'quote', 'button', 'line', 'spacer'] as const;
  for (const type of kinds) {
    expect(show([newBlock(type, 'a')])).toBe('a');
  }
  expect(show([newBlock('columns', 'a'), newBlock('section', 'b')])).toBe('[|] ()');
  expect(kindOf(newBlock('pullQuote', 'a'))).toBe('pullQuote');
  expect(kindOf(newBlock('quote', 'a'))).toBe('quote');
  const first = newBlock('heading', 'a');
  expect(first).toMatchObject({ level: 1 });
  expect(newBlock('heading', 'b', [first])).toMatchObject({ level: 2 });
});

test('the path goes from the outside to what someone selected', () => {
  const blocks = [line('a'), row('r', ['b'], ['c', 'd'])];
  expect(pathTo(blocks)).toEqual([]);
  expect(pathTo(blocks, { id: 'gone' })).toEqual([]);
  expect(pathTo(blocks, { id: 'a' })).toEqual([{ id: 'a' }]);
  expect(pathTo(blocks, { id: 'd' })).toEqual([{ id: 'r' }, { id: 'r', column: 1 }, { id: 'd' }]);
  expect(pathTo(blocks, { id: 'r', column: 0 })).toEqual([{ id: 'r' }, { id: 'r', column: 0 }]);
  // A column that is gone since then.
  expect(pathTo(blocks, { id: 'r', column: 3 })).toEqual([{ id: 'r' }]);
});

const grouped = [
  line('a'),
  group('g', line('b'), row('r', ['c'], ['d', 'e']), line('f')),
  line('h'),
];

test('blocks and rows go into, through and out of a group', () => {
  expect(show(grouped)).toBe('a (b [c|d e] f) h');
  expect(show(moveTo(grouped, 'a', { row: 'g', index: 1 }))).toBe('(b a [c|d e] f) h');
  expect(show(moveTo(grouped, 'b', { row: 'g', index: 3 }))).toBe('a ([c|d e] f b) h');
  expect(show(moveTo(grouped, 'r', { index: 0 }))).toBe('[c|d e] a (b f) h');
  expect(show(moveTo(grouped, 'h', { row: 'r', column: 0, index: 1 }))).toBe('a (b [c h|d e] f)');
  // An empty column goes away in a group too.
  expect(show(moveTo(grouped, 'c', { index: 3 }))).toBe('a (b d e f) h c');
  expect(show(moveTo(grouped, 'g', { index: 0 }))).toBe('(b [c|d e] f) a h');
  // The group keeps its look for the next block, so it stays when it is empty.
  expect(show(moveTo([group('g', line('a'))], 'a', { index: 1 }))).toBe('() a');
  // Not in another group, a column or itself.
  const two = [group('g'), group('i'), row('r', ['a'], ['b'])];
  for (const to of [{ row: 'i' }, { row: 'g' }, { row: 'r', column: 0 }]) {
    expect(moveTo(two, 'g', { ...to, index: 0 })).toBe(two);
    expect(insert(two, group('n'), { ...to, index: 0 })).toBe(two);
  }
});

test('blocks in a group can be next to each other', () => {
  expect(show(putBeside(grouped, line('b'), { beside: 'f', at: 0 }, 'n'))).toBe(
    'a ([c|d e] [b|f]) h',
  );
  expect(show(putBeside(grouped, line('h'), { beside: 'r', at: 1 }, 'n'))).toBe(
    'a (b [c|h|d e] f)',
  );
  expect(show(putBeside(grouped, line('c'), { beside: 'r', at: 2 }, 'n'))).toBe(
    'a (b [d e|c] f) h',
  );
  expect(show(putBeside(grouped, line('c'), { beside: 'a', at: 0 }, 'n'))).toBe(
    '[c|a] (b d e f) h',
  );
  expect(putBeside(grouped, line('a'), { beside: 'g', at: 0 }, 'n')).toBe(grouped);
  expect(putBeside(grouped, line('a'), { beside: 'c', at: 0 }, 'n')).toBe(grouped);
  expect(putBeside(grouped, sure(grouped[1]), { beside: 'a', at: 0 }, 'n')).toBe(grouped);
});

test('the keyboard gets into and out of a group', () => {
  const go = (blocks: Block[], id: string, way: Parameters<typeof step>[2]) => {
    const to = step(blocks, id, way);
    return to && show(moveTo(blocks, id, to));
  };
  expect(go(grouped, 'a', 'down')).toBe('(b [c|d e] f) a h');
  expect(go(grouped, 'a', 'in')).toBe('(a b [c|d e] f) h');
  expect(go(grouped, 'h', 'in')).toBe('a (b [c|d e] f h)');
  expect(go(grouped, 'b', 'in')).toBeUndefined();
  expect(go(grouped, 'b', 'up')).toBeUndefined();
  expect(go(grouped, 'b', 'down')).toBe('a ([c|d e] b f) h');
  expect(go(grouped, 'b', 'after')).toBeUndefined();
  expect(go(grouped, 'b', 'out')).toBe('a ([c|d e] f) b h');
  expect(go(grouped, 'r', 'out')).toBe('a (b f) [c|d e] h');
  expect(go(grouped, 'd', 'before')).toBe('a (b [c d|e] f) h');
  // One step at a time: first out of the columns, then out of the group.
  expect(go(grouped, 'd', 'out')).toBe('a (b [c|e] d f) h');
  expect(go(grouped, 'g', 'up')).toBe('(b [c|d e] f) a h');
  expect(go(grouped, 'g', 'out')).toBeUndefined();
  expect(go([group('g'), group('i')], 'g', 'in')).toBeUndefined();
  expect(go([row('r', ['a'], ['b']), group('g')], 'r', 'in')).toBe('([a|b])');
});

test('a group is made, copied, changed and taken away', () => {
  expect(show(putInGroup(grouped, 'h', 'n'))).toBe('a (b [c|d e] f) (h)');
  expect(show(putInGroup(email, 'r', 'n'))).toBe('a ([b c|d]) e');
  expect(show(putInGroup(grouped, 'g', 'n'))).toBe(show(grouped));
  expect(show(ungroup(grouped, 'g'))).toBe('a b [c|d e] f h');
  expect(show(ungroup(putInGroup(email, 'r', 'n'), 'n'))).toBe(show(email));

  let ids = 0;
  const copy = duplicate(sure(grouped[1]), () => `n${++ids}`);
  expect(inOrder([copy]).map(({ id }) => id)).toEqual(['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7']);
  const column = { width: 1, blocks: [], style: { background: 'main' } };
  const styled: Block = { id: 'r', type: 'columns', columns: [column, column] };
  expect(duplicate(styled, () => 'n')).toEqual({ ...styled, id: 'n' });

  expect(
    inOrder(grouped)
      .map(({ id }) => id)
      .join(''),
  ).toBe('agbrcdefh');
  expect(find(grouped, 'f')).toMatchObject({ place: { row: 'g', index: 2 }, count: 3 });
  expect(find(grouped, 'e')?.place).toEqual({ row: 'r', column: 1, index: 1 });
  expect(show(remove(grouped, 'e'))).toBe('a (b [c|d] f) h');
  expect(show(remove(grouped, 'g'))).toBe('a h');
  expect(show(swap(grouped, 'd', [line('x'), line('y')]))).toBe('a (b [c|x y e] f) h');
  const next = replace(grouped, { id: 'e', type: 'spacer', height: 50 });
  expect(find(next, 'e')?.block).toMatchObject({ height: 50 });
  // What did not change is still the same.
  expect(next[0]).toBe(grouped[0]);
  expect(pathTo(grouped, { id: 'e' })).toEqual([
    ...[{ id: 'g' }, { id: 'r' }, { id: 'r', column: 1 }, { id: 'e' }],
  ]);
  expect(pathTo(grouped, { id: 'r', column: 0 })).toHaveLength(3);
});

test('a new block that does not fit comes after what it does not fit in', () => {
  const inColumn = { row: 'r', column: 0, index: 0 };
  expect(closestPlace(grouped, 'line', inColumn)).toBe(inColumn);
  expect(closestPlace(grouped, 'columns', inColumn)).toEqual({ row: 'g', index: 2 });
  expect(closestPlace(grouped, 'section', inColumn)).toEqual({ index: 2 });
  expect(closestPlace(grouped, 'section', { row: 'g', index: 0 })).toEqual({ index: 2 });
});

const words = (text: string, more?: object) => ({ type: 'text' as const, text, ...more });
const item = (text: string, level?: number) => ({
  text: text ? [words(text)] : [],
  ...(level && { level }),
});
const ids = () => {
  let last = 0;
  return () => `n${++last}`;
};
/** Short to compare: `text(a,b) list(c,>d)`. */
const tell = (blocks: Leaf[]) => {
  show(blocks);
  const line = ({ text, level = 0 }: { text: Part[]; level?: number }) =>
    '>'.repeat(level) + text.map((part) => ('text' in part ? part.text : part.field)).join('');
  return blocks.map((block) =>
    block.type === 'text' || block.type === 'quote'
      ? `${block.type}(${block.lines.map(line)})`
      : block.type === 'list'
        ? `list(${block.items.map(line)})`
        : block.type,
  );
};

test('other blocks come in the place of one, also in a column', () => {
  expect(show(swap(email, 'a', [line('x'), line('y')]))).toBe('x y [b c|d] e');
  expect(show(swap(email, 'c', [line('x'), line('y')]))).toBe('a [b x y|d] e');
});

test('the start of a list in a text makes a list there', () => {
  const text = {
    ...{ id: 'a', type: 'text' as const, align: 'center' as const },
    lines: [item('One'), { text: [words('1. '), words('Two', { bold: true })] }, item('Three')],
  };
  const { blocks, at } = startList(text, 1, { ordered: true }, ids());
  expect(tell(blocks)).toEqual(['text(One)', 'list(Two)', 'text(Three)']);
  expect(blocks[1]).toMatchObject({ id: at, ordered: true });
  expect(blocks[0]).toMatchObject({ id: 'a', align: 'center' });
  // An empty text goes away completely.
  const empty = startList({ id: 'a', type: 'text', lines: [item('- ')] }, 0, {}, ids());
  expect(empty).toEqual({ blocks: [{ id: 'a', type: 'list', items: [{ text: [] }] }], at: 'a' });
});

test('someone gets out of a list at every item', () => {
  const list = {
    ...{ id: 'a', type: 'list' as const, ordered: true as const, start: 3 },
    items: [item('One'), item('Two'), item('Deep', 1), item('Three')],
  };
  const out = (index: number) => {
    const { blocks, at } = leaveList(list, index, ids());
    expect(sure(blocks.find(({ id }) => id === at)).type).toBe('text');
    return tell(blocks);
  };
  expect(out(0)).toEqual(['text(One)', 'list(Two,>Deep,Three)']);
  expect(out(1)).toEqual(['list(One)', 'text(Two)', 'list(Deep,Three)']);
  expect(out(3)).toEqual(['list(One,Two,>Deep)', 'text(Three)']);
  expect(tell(leaveList({ id: 'a', type: 'list', items: [item('')] }, 0, ids()).blocks)).toEqual([
    'text()',
  ]);
});

test('a list that someone pastes in a text becomes a block', () => {
  const text = { id: 'a', type: 'text' as const, lines: [] };
  const list = { items: [item('Two'), item('Deep', 1)] };
  const pieces = [{ lines: [item('One')] }, list, { lines: [item('')] }];
  expect(tell(fromPieces(text, pieces, ids()))).toEqual(['text(One)', 'list(Two,>Deep)']);
});

test('a quote keeps the name in every other kind, and someone gets out at the end', () => {
  const quote = {
    ...{ id: 'a', type: 'quote' as const, look: 'pull' as const, by: 'Noor' },
    lines: [item('One'), item('')],
  };
  const { blocks, at } = leaveQuote(quote, ids());
  expect(tell(blocks)).toEqual(['quote(One)', 'text()']);
  expect(blocks[0]).toMatchObject({ id: 'a', look: 'pull', by: 'Noor' });
  expect(at).toBe('n1');
  expect(tell([turnInto(quote, 'text', [])])).toEqual(['text(One,,Noor)']);
  expect(turnInto(quote, 'heading', [])).toMatchObject({
    text: [words('One'), words('\n'), words('Noor')],
  });
  const text: Leaf = { id: 'a', type: 'text', lines: [item('One')], align: 'end' };
  expect(turnInto(text, 'quote', [])).toEqual({ ...text, type: 'quote' });
});

test('a heading, a text and a list turn into each other with all their words', () => {
  const name = { type: 'field', field: 'contact:first_name', fallback: 'you', bold: true } as const;
  const text = {
    ...{ id: 'a', type: 'text' as const, align: 'end' as const },
    lines: [{ text: [words('Hi ', { link: 'https://example.com' }), name] }, item('Bye')],
  };
  const list = turnInto(text, 'list', []);
  expect(tell([list])).toEqual(['list(Hi contact:first_name,Bye)']);
  expect(turnInto(list as never, 'text', [])).toEqual({ ...text, align: undefined });
  const heading = turnInto(text, 'heading', []);
  expect(heading).toMatchObject({ id: 'a', type: 'heading', align: 'end' });
  expect(heading).toHaveProperty('text', [
    words('Hi '),
    { type: 'field', field: 'contact:first_name', fallback: 'you' },
    words('\n'),
    words('Bye'),
  ]);
  expect(show([heading])).toBe('a');
  expect(tell([turnInto(heading as never, 'list', [])])).toEqual([
    'list(Hi contact:first_name,Bye)',
  ]);
});

const covered = [
  line('a'),
  cover('k', line('b'), row('r', ['c'], ['d'])),
  {
    ...row('s', [], ['f']),
    columns: [
      { width: 1, blocks: [cover('l', line('e'))] },
      { width: 1, blocks: [line('f')] },
    ],
  } as Block,
];

test('everything goes into a cover, except a group, a pattern and another cover', () => {
  expect(show(covered)).toBe('a {b [c|d]} [{e}|f]');
  expect(show(moveTo(covered, 'a', { row: 'k', index: 1 }))).toBe('{b a [c|d]} [{e}|f]');
  expect(show(moveTo(covered, 'r', { row: 'l', index: 0 }))).toBe('a {b} [{[c|d] e}|f]');
  // Not in another cover, a column of one, or together with the row around it.
  for (const to of [{ row: 'k' }, { row: 'r', column: 0 }]) {
    for (const id of ['l', 's']) {
      expect(moveTo(covered, id, { ...to, index: 0 })).toBe(covered);
    }
  }
  expect(moveTo(covered, 'k', { row: 'k', index: 0 })).toBe(covered);
  const place = { row: 'r', column: 1, index: 0 };
  expect(closestPlace(covered, 'cover', place)).toEqual({ index: 2 });
  expect(closestPlace(covered, 'section', place)).toEqual({ index: 2 });
  expect(closestPlace(covered, 'columns', place)).toEqual({ row: 'k', index: 2 });
  // In a group and in a column it does fit.
  expect(show(moveTo([cover('k'), group('g')], 'k', { row: 'g', index: 0 }))).toBe('({})');
  expect(show(putBeside(covered, line('a'), { beside: 'k', at: 0 }, 'n'))).toBe(
    '[a|{b [c|d]}] [{e}|f]',
  );
  expect(show(putBeside(covered, line('a'), { beside: 'b', at: 1 }, 'n'))).toBe(
    '{[b|a] [c|d]} [{e}|f]',
  );
});

test('the keyboard gets into and out of a cover, also in a group or a column', () => {
  const go = (blocks: Block[], id: string, way: Parameters<typeof step>[2]) => {
    const to = step(blocks, id, way);
    return to && show(moveTo(blocks, id, to));
  };
  expect(go(covered, 'a', 'in')).toBe('{a b [c|d]} [{e}|f]');
  expect(go(covered, 's', 'in')).toBeUndefined();
  expect(go(covered, 'b', 'out')).toBe('a {[c|d]} b [{e}|f]');
  expect(go([group('g', line('a'), cover('k'))], 'a', 'in')).toBe('({a})');
  const column = {
    ...row('r', [], ['b']),
    columns: [
      { width: 1, blocks: [cover('k'), line('a')] },
      { width: 1, blocks: [line('b')] },
    ],
  } as Block;
  expect(go([column], 'a', 'in')).toBe('[{a}|b]');
});

test('a cover in another place has blocks of its own', () => {
  let count = 0;
  const copy = duplicate(sure(covered[1]), () => `n${count++}`);
  const ids = inOrder([copy]).map(({ id }) => id);
  expect(new Set(ids).size).toBe(5);
  expect(ids.every((id) => id.startsWith('n'))).toBe(true);
});

test('new blocks with pictures are empty, and the server accepts them', () => {
  const heading: Leaf = { id: 'h', type: 'heading', text: [] };
  const made = (['image', 'gallery', 'cover', 'video'] as const).map((type) =>
    newBlock(type, type, [heading]),
  );
  expect(show(made)).toBe('image gallery {cover-1} video');
  expect(made[2]).toMatchObject({ blocks: [{ type: 'heading', level: 2 }] });
  expect(newBlock('cover', 'c')).toMatchObject({ blocks: [{ level: 1 }] });
  // A cover has the title of the email too.
  expect(newBlock('heading', 'h', made)).toMatchObject({ level: 2 });
});

test('the pictures of a gallery change places', () => {
  const [a, b, c] = ['1', '2', '3'].map((end) => ({
    picture: `6f1c1f0e-5b0a-4c57-9d3e-0a4f6f1f0a0${end}`,
    alt: end,
  }));
  const gallery = {
    id: 'g',
    type: 'gallery',
    perRow: 2,
    pictures: [sure(a), sure(b), sure(c)],
  } as const;
  const order = (from: number, to: number) => {
    const next = movePicture({ ...gallery, pictures: [...gallery.pictures] }, from, to);
    show([next]);
    return next.pictures.map(({ alt }) => alt).join('');
  };
  expect([order(0, 2), order(2, 0), order(1, 2), order(1, 1)]).toEqual([
    '231',
    '312',
    '132',
    '123',
  ]);
});

test('every new block is one that the server takes', () => {
  for (const type of ['table', 'preformatted', 'details', 'social'] as const) {
    expect(show([newBlock(type, 'n')])).toBe('n');
  }
});

const pattern = (id: string): Block => ({ id, type: 'pattern', pattern: crypto.randomUUID() });

test('what a pattern brings stays together, where all of it fits', () => {
  const blocks = [group('g', row('r', ['a'], ['b'])), line('c')];
  const inColumn = { row: 'r', column: 0, index: 1 };
  const put = (...added: Block[]) => show(insertAll(blocks, added, inColumn));
  expect(put(line('x'), line('y'))).toBe('([a x y|b]) c');
  // Columns do not go in a column, but they do go in a group.
  expect(put(line('x'), row('y', ['z'], []))).toBe('([a|b] x [z|]) c');
  // A group and a synced pattern only go in the email itself.
  expect(put(line('x'), group('y', line('z')))).toBe('([a|b]) x (z) c');
  expect(put(line('x'), pattern('y'))).toBe('([a|b]) x y c');
});

test('several blocks can be next to another one, when all of them fit in a column', () => {
  const put = (added: Block[], beside: string, at: number) =>
    insertBeside(email, added, { beside, at }, 'n');
  expect(show(put([line('x'), line('y')], 'e', 1))).toBe('a [b c|d] [e|x y]');
  expect(show(put([line('x'), line('y')], 'r', 0))).toBe('a [x y|b c|d] e');
  for (const no of [[], [line('x'), row('y', ['z'], [])], [pattern('x')]]) {
    expect(put(no, 'e', 1)).toBe(email);
  }
  expect(put([line('x')], 'gone', 0)).toBe(email);
});

test('a synced pattern stays out of groups and columns', () => {
  const blocks = [group('g', line('a')), pattern('p'), line('b'), row('r', ['c'], ['d'])];
  expect(step(blocks, 'p', 'in')).toBeUndefined();
  expect(putInGroup(blocks, 'p', 'new')).toEqual(blocks);
  expect(moveTo(blocks, 'p', { row: 'g', index: 0 })).toBe(blocks);
  expect(moveTo(blocks, 'p', { row: 'r', column: 0, index: 0 })).toBe(blocks);
  expect(putBeside(blocks, sure(blocks[1]), { beside: 'b', at: 0 }, 'new')).toBe(blocks);
  expect(putBeside(blocks, sure(blocks[2]), { beside: 'p', at: 0 }, 'new')).toBe(blocks);
});

test('blocks take the place of others, unless they do not fit there', () => {
  const blocks = [group('g', line('a'), line('b'), line('c')), pattern('p')];
  expect(show(replaceAll(blocks, ['a', 'b'], [line('x')]))).toBe('(x c) p');
  expect(show(replaceAll(blocks, ['p'], [line('x'), line('y')]))).toBe('(a b c) x y');
  expect(replaceAll(blocks, ['a', 'b'], [pattern('x')])).toBe(blocks);
});

test('a selection is always of blocks next to each other', () => {
  const blocks = [line('a'), group('g', line('b'), row('r', ['c', 'd'], ['e'])), line('f')];
  const select = (start: string, end: string) => {
    const range = rangeOf(blocks, start, end);
    return range && `${range.blocks.map(({ id }) => id).join(' ')}, ${range.start} to ${range.end}`;
  };
  expect(select('a', 'f')).toBe('a g f, a to f');
  expect(select('f', 'a')).toBe('a g f, f to a');
  expect(select('c', 'd')).toBe('c d, c to d');
  // What is around them, when they are not in the same list.
  expect(select('a', 'd')).toBe('a g, a to g');
  expect(select('b', 'e')).toBe('b r, b to r');
  expect(select('c', 'e')).toBe('r, r to r');
  expect(select('c', 'g')).toBe('g, g to g');
  expect(select('a', 'x')).toBeUndefined();
  const next = (by: 1 | -1) => ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => beside(blocks, id, by));
  expect(next(1)).toEqual(['g', 'r', 'd', undefined, undefined, undefined]);
  expect(next(-1)).toEqual([undefined, undefined, undefined, 'c', undefined, 'g']);
});

test('Enter in a heading goes on as a text', () => {
  const heading = {
    id: 'a',
    type: 'heading' as const,
    level: 2 as const,
    text: [words('One two')],
  };
  const split = (before: Part[], after: Part[]) => {
    const { blocks, at } = splitHeading(heading, before, after, ids());
    return [...blocks.map((block) => `${block.type}(${textOf(block).map(tellPart).join('')})`), at];
  };
  const tellPart = (part: Part) => (part.type === 'text' ? part.text : part.field);
  expect(split([words('One two')], [])).toEqual(['heading(One two)', 'text()', 'n1']);
  expect(split([words('One')], [words('two')])).toEqual(['heading(One)', 'text(two)', 'n1']);
  // At the start, the heading keeps its words and its place for the cursor.
  expect(split([], [words('One two')])).toEqual(['text()', 'heading(One two)', 'a']);
  expect(splitHeading(heading, [words('One')], [], ids()).blocks[0]).toMatchObject({ level: 2 });
});

test('what someone adds with / comes between the paragraphs around it', () => {
  const style = { color: 'main' };
  const text = {
    ...{ id: 'a', type: 'text' as const, style },
    lines: [item('One'), item('/quote'), item('Two')],
  };
  const { before, after } = aroundLine(text, 1, ids());
  expect(tell([...before, ...after])).toEqual(['text(One)', 'text(Two)']);
  expect([...before, ...after]).toMatchObject([
    { id: 'a', style },
    { id: 'n1', style },
  ]);
  const alone = { ...text, lines: [item('/quote')] };
  expect(aroundLine(alone, 0, ids())).toEqual({ before: [], after: [] });
});
