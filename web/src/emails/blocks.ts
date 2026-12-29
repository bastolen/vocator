import {
  leavesOf,
  nest,
  spacerHeight,
  textOf,
  type Block,
  type Branch,
  type Columns,
  type Cover,
  type Gallery,
  type Item,
  type Leaf,
  type Line,
  type List,
  type Part,
  type PluginBlock,
  type Quote,
  type Section,
} from '../../../server/src/email-content.ts';
import { fits } from '../editor/tree.ts';
import { sure } from '../sure.ts';

/** The blocks of an email. What moves, adds and removes them is the same for a form. */
export * from '../editor/tree.ts';

/** A pull quote is a quote with another look. */
export type Kind = Block['type'] | 'pullQuote';
/** What someone can add without a pattern. */
export type NewKind = Exclude<Kind, 'pattern' | 'plugin'>;
/** A block that a plugin can add, with the settings it starts with. */
export type PluginKind = Pick<PluginBlock, 'plugin' | 'block' | 'name' | 'pluginName' | 'settings'>;
/** Everything that someone can add without a pattern. */
export type Added = NewKind | PluginKind;
export const typeOf = (added: Added): Kind => (typeof added === 'string' ? added : 'plugin');
export const kindOf = (block: Block): Kind =>
  block.type === 'quote' && block.look === 'pull' ? 'pullQuote' : block.type;
export const isColumns = (block: Block): block is Columns => block.type === 'columns';
export const isGroup = (block: Block): block is Section => block.type === 'section';

const nextLevel = (blocks: Block[]) =>
  leavesOf(blocks).some(({ type }) => type === 'heading') ? 2 : 1;

/** The first heading in an email is its title, and the ones after it are below that. */
export function newBlock(type: Added, id: string, blocks: Block[] = []): Block {
  if (typeof type !== 'string') {
    return { ...type, id, type: 'plugin', settings: structuredClone(type.settings) };
  }
  switch (type) {
    case 'line':
      return { id, type };
    case 'button':
      return { id, type, text: [], link: '' };
    case 'text':
      return { id, type, lines: [{ text: [] }] };
    case 'list':
      return { id, type, items: [{ text: [] }] };
    case 'quote':
      return { id, type, lines: [{ text: [] }] };
    case 'pullQuote':
      return { id, type: 'quote', lines: [{ text: [] }], look: 'pull' };
    case 'heading':
      return {
        id,
        type,
        level: nextLevel(blocks),
        text: [],
      };
    case 'image':
      return { id, type };
    case 'gallery':
      return { id, type, perRow: 3, pictures: [] };
    case 'cover': {
      // Most have a title. Whoever wants something else can take it away.
      const heading = newBlock('heading', `${id}-1`, blocks) as Cover['blocks'][number];
      return { id, type, blocks: [heading] };
    }
    case 'video':
      return { id, type, link: '' };
    case 'table':
      return {
        ...{ id, type, headerRow: true },
        rows: Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => [])),
      };
    case 'preformatted':
      return { id, type, text: [] };
    case 'details':
      return { id, type, summary: [], lines: [{ text: [] }] };
    case 'menu':
      return { id, type, links: [], folds: true };
    case 'form':
      return { id, type };
    case 'social':
      return { id, type, links: [] };
    case 'columns':
      return { id, type, columns: [1, 1].map((width) => ({ width, blocks: [] })) };
    case 'spacer':
      return { id, type, height: spacerHeight.standard };
    case 'section':
      // A thin line, so it is a box right away with the colors of every theme.
      return {
        ...{ id, type, blocks: [] },
        style: {
          padding: { top: 10, end: 0, bottom: 10, start: 0 },
          border: { width: 1, style: 'solid', color: 'line' },
        },
      };
  }
}

/** Puts one block in a new group. Others can go in after that. */
export const putInGroup = (blocks: Block[], id: string, newId: string): Block[] =>
  blocks.map((block) =>
    block.id === id && fits(blocks, block, { row: '' })
      ? { ...(newBlock('section', newId) as Section), blocks: [block as Section['blocks'][number]] }
      : block,
  );

/** Takes the group away and keeps what is in it. */
export const ungroup = (blocks: Block[], id: string): Block[] =>
  blocks.flatMap((block) => (block.id === id && isGroup(block) ? block.blocks : [block]));

/** The fields for a person in a block, with what to write when one is empty. */
export const partsOf = (block: Block): Part[] =>
  isColumns(block) || isGroup(block) || block.type === 'pattern' ? [] : textOf(block);

/** Puts a picture of a gallery in another place. */
export const movePicture = (block: Gallery, from: number, to: number): Gallery => ({
  ...block,
  pictures: block.pictures.toSpliced(from, 1).toSpliced(to, 0, sure(block.pictures[from])),
});

/** The kinds that can become each other. */
export const written = ['heading', 'text', 'list', 'quote'] as const;
export type WrittenKind = (typeof written)[number];
export type Text = Extract<Leaf, { type: 'text' }>;

const isEmpty = (parts: Part[]) =>
  parts.every((part) => part.type === 'text' && part.text.trim() === '');

/** Makes every level fit after some items are gone. */
function tidyLevels(items: Item[]): Item[] {
  const flat = (branches: Branch[], level: number): Item[] =>
    branches.flatMap(({ text, items }) => [
      { text, ...(level && { level }) },
      ...flat(items, level + 1),
    ]);
  return flat(nest(items), 0);
}

/** A part of what someone wrote: some paragraphs, or a list. */
export type Piece = Pick<Text, 'lines'> | Pick<List, 'items' | 'ordered' | 'start'>;

/** Makes a block of every piece. The first one keeps the id. */
export function fromPieces(block: Text, pieces: Piece[], newId: () => string): Leaf[] {
  const full = pieces.filter(
    (piece) => 'items' in piece || !piece.lines.every((line) => isEmpty(line.text)),
  );
  const { id, align } = block;
  return full.map((piece, index) => {
    const own = index ? newId() : id;
    return 'items' in piece
      ? { id: own, type: 'list', ...piece }
      : { id: own, type: 'text', ...piece, ...(align && { align }) };
  });
}

const marker = /^\s*(?:[-*•]|\d+[.)])\s/;

/** Makes a list of the paragraph where someone typed `- ` or `1. `. */
export function startList(
  block: Text,
  index: number,
  list: Pick<List, 'ordered' | 'start'>,
  newId: () => string,
) {
  const [first, ...rest] = sure(block.lines[index]).text;
  const start =
    first?.type === 'text'
      ? [{ ...first, text: first.text.replace(marker, '') }]
      : first
        ? [first]
        : [];
  const text = [...start, ...rest].filter((part) => part.type !== 'text' || part.text);
  const made = fromPieces(
    block,
    [
      { lines: block.lines.slice(0, index) },
      { ...list, items: [{ text }] },
      { lines: block.lines.slice(index + 1) },
    ],
    newId,
  );
  return { blocks: made, at: sure(made.find(({ type }) => type === 'list')).id };
}

/** Takes one item out of a list. It becomes a text, and what is after it stays a list. */
export function leaveList(block: List, index: number, newId: () => string) {
  const { id, items, start: _, ...rest } = block;
  const before = items.slice(0, index);
  const after = tidyLevels(items.slice(index + 1));
  const at = before.length ? newId() : id;
  const blocks: Leaf[] = [
    ...(before.length ? [{ ...block, items: before }] : []),
    { id: at, type: 'text', lines: [{ text: sure(items[index]).text }] },
    ...(after.length ? [{ ...rest, id: newId(), items: after }] : []),
  ];
  return { blocks, at };
}

/** Goes on with a text after a quote, where someone pressed Enter twice. */
export function leaveQuote(block: Quote, newId: () => string) {
  const at = newId();
  const text: Leaf = { id: at, type: 'text', lines: [{ text: [] }] };
  return { blocks: [{ ...block, lines: block.lines.slice(0, -1) }, text], at };
}

type Heading = Extract<Leaf, { type: 'heading' }>;

/** Enter in a heading: what is after the cursor goes on as a text. */
export function splitHeading(block: Heading, before: Part[], after: Part[], newId: () => string) {
  const id = newId();
  const text = (text: Part[]): Leaf => ({ id, type: 'text', lines: [{ text }] });
  // At the start, that makes room above it, and the heading stays a heading.
  if (!before.length && after.length) {
    return { blocks: [text([]), block], at: block.id };
  }
  return { blocks: [{ ...block, text: before }, text(after)], at: id };
}

/** What stays before and after a paragraph, when something else comes in its place. */
export function aroundLine(block: Text | Heading, index: number, newId: () => string) {
  const part = (lines: Line[], id: string): Leaf[] =>
    lines.every(({ text }) => isEmpty(text)) ? [] : [{ ...(block as Text), id, lines }];
  const lines = block.type === 'text' ? block.lines : [];
  return {
    before: part(lines.slice(0, index), block.id),
    after: part(lines.slice(index + 1), newId()),
  };
}

/** Every line on its own. The name below a quote is one too, so no words get lost. */
const linesOf = (block: Extract<Leaf, { type: WrittenKind }>): Line[] => {
  if (block.type === 'text') {
    return block.lines;
  }
  if (block.type === 'quote') {
    const by = block.by?.trim();
    return [...block.lines, ...(by ? [{ text: [{ type: 'text' as const, text: by }] }] : [])];
  }
  if (block.type === 'list') {
    return block.items.map(({ text }) => ({ text }));
  }
  const lines: Line[] = [{ text: [] }];
  for (const part of block.text) {
    if (part.type !== 'text') {
      sure(lines.at(-1)).text.push(part);
    } else {
      part.text.split('\n').forEach((text, index) => {
        if (index) {
          lines.push({ text: [] });
        }
        if (text) {
          sure(lines.at(-1)).text.push({ type: 'text', text });
        }
      });
    }
  }
  return lines;
};

/** The same words in another kind of block. A heading has no bold, italic or links. */
export function turnInto(
  block: Extract<Leaf, { type: WrittenKind }>,
  type: WrittenKind,
  blocks: Block[],
): Leaf {
  if (block.type === type) {
    return block;
  }
  const { id } = block;
  const align = block.type === 'list' ? undefined : block.align;
  const lines = linesOf(block);
  const { style } = block;
  const own = { id, ...(align && { align }), ...(style && { style }) };
  if (type === 'text' || type === 'quote') {
    return { ...own, type, lines };
  }
  if (type === 'list') {
    return { id, ...(style && { style }), type, items: lines };
  }
  const text = lines
    .filter((line) => !isEmpty(line.text))
    .flatMap((line, index) => [
      ...(index ? [{ type: 'text' as const, text: '\n' }] : []),
      ...line.text.map((part) =>
        part.type === 'text'
          ? { type: part.type, text: part.text }
          : { type: part.type, field: part.field, fallback: part.fallback },
      ),
    ]);
  return { ...(newBlock(type, id, blocks) as Extract<Leaf, { type: 'heading' }>), ...own, text };
}
