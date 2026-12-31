import { z } from 'zod';

import { openCover } from './email-blocks/old-cover.ts';
import { mostSelectors, scopeCss } from './email-css.ts';
import { Colour, EmailStyle, Style } from './email-style.ts';
import { sure } from './sure.ts';
import { webAddress } from './web-address.ts';

/**
 * What an email is made of: a subject, a line for the inbox and a list of blocks. It is stored as
 * JSON with the number of this format. For another block, add it to `Block` and to
 * email-render.ts. For a change that old emails do not fit in, raise `format`.
 */

/**
 * Where the data comes from, a colon and the field. After an option, `.value` is its value. Another
 * system chooses its own names for an event, such as `event:products.1.name`. Only the Vocator ID has a
 * capital, so it is never the name of a custom field.
 */
export const fieldId =
  '(?:event:[\\w.-]+|contact:vocatorId|[a-z][a-z0-9-]*:[a-z][a-z0-9_]*(?:\\.value)?)';
/** What is known about someone who gets the email, such as their `contact:first_name`. */
export type Person = Record<string, string | undefined>;

/** What a merge tag can be now. Without any, there is no place for merge tags at all. */
export interface KnownFields {
  ids: ReadonlySet<string>;
  /** Whether nothing else can come with a campaign or a plugin, as on a landing page. */
  complete?: true;
}

/**
 * Whether nothing can fill in this field. The fields of a contact and of the email itself are always
 * there, and the email says which extra data it can get. Another one can come with a campaign or
 * from a plugin, and without that people read the words for an empty field.
 */
const isMissing = (id: string, { ids, complete }: KnownFields) =>
  !ids.has(id) && (complete || /^(contact|email|data):/.test(id) || !ids.size);

/** PostgreSQL cannot keep these in JSON: a zero, and half of a character that takes two. */
export const Words = (most: number) =>
  z
    .string()
    .max(most)
    .transform((text) => text.toWellFormed().replaceAll('\0', ''));

const look = {
  bold: z.literal(true).optional(),
  italic: z.literal(true).optional(),
  underline: z.literal(true).optional(),
  strike: z.literal(true).optional(),
  color: Colour.optional(),
  link: Words(2000).optional(),
};
// `fallback` is for people of whom Vocator does not know this.
const field = {
  type: z.literal('field'),
  field: z
    .string()
    .max(200)
    .regex(new RegExp(`^${fieldId}$`)),
  fallback: Words(200),
};

/** A piece of text, or a place where something about the person comes. */
const Part = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: Words(50_000), ...look }),
  z.object({ ...field, ...look }),
]);
export const Parts = z.array(Part).max(500);
/** The same without formatting and links, for where an email program shows only letters. */
export const PlainParts = z
  .array(
    z.discriminatedUnion('type', [
      z.object({ type: z.literal('text'), text: Words(50_000) }),
      z.object(field),
    ]),
  )
  .max(500);

export { emailWidth, headingSizes, type HeadingLevel, type Style } from './email-style.ts';

const id = z.string().regex(/^[\w-]{1,40}$/);
const align = z.enum(['start', 'center', 'end']).optional();
const style = Style.optional();
const Line = z.object({ text: Parts });
/** How far in an item can be. 0 is the list itself. */
export const deepest = 4;
const Item = z.object({ text: Parts, level: z.int().min(1).max(deepest).optional() });
/** The first number of a list. */
export const firstNumber = { least: 0, most: 9999 };
/** The height of a spacer in pixels. */
export const spacerHeight = { least: 4, most: 200, standard: 20 };
/** A picture from the library, by its id. */
const picture = z.uuid().toLowerCase();
/** What is in the picture, if someone wants to say so. */
const alt = Words(500).optional();
/** How many pictures of a gallery are next to each other. */
export const perRow = [2, 3, 4] as const;
/** How much the colour of a cover hides its picture, in percent. */
export const standardOverlay = 60;
/** How large a table can be. */
export const tableLimits = { rows: 100, columns: 10 };
/** The networks with an icon in `social-icons/`. */
export const networks = [
  ...['facebook', 'instagram', 'linkedin', 'x', 'youtube', 'tiktok', 'threads', 'whatsapp'],
  ...['pinterest', 'snapchat', 'telegram', 'mastodon', 'discord', 'reddit', 'github'],
  ...['website', 'email'],
] as const;
/** In pixels. */
export const socialLimits = { size: { least: 24, most: 64 }, gap: { least: 0, most: 40 } };
/** How large a menu can be. */
export const menuLimits = { links: 50, text: 100 };
/** What a menu is called without a title. Many languages have this word. */
export const standardMenu = 'Menu';
const PluginName = z.string().regex(/^[a-z][\w-]{0,99}$/i);
/** How long the settings of a block from a plugin can be, as JSON. */
const mostSettings = 50_000;

/** The same as `Words`, for everything in a value. */
export const storable = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return value.toWellFormed().replaceAll('\0', '');
  }
  if (Array.isArray(value)) {
    return value.map(storable);
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [storable(key), storable(one)]),
  );
};

/** Blocks that can be anywhere. */
const simple = [
  z.object({
    id,
    type: z.literal('heading'),
    text: PlainParts,
    align,
    /** H1 to H6. A heading without it is an H1. */
    level: z.literal([1, 2, 3, 4, 5, 6]).optional(),
    style,
  }),
  z.object({ id, type: z.literal('text'), lines: z.array(Line).max(500), align, style }),
  z.object({
    id,
    type: z.literal('quote'),
    lines: z.array(Line).max(500),
    align,
    /** Who said it, below the quote. */
    by: Words(200).optional(),
    /** Large and in the middle, to draw attention. Without it, there is a line next to the quote. */
    look: z.literal('pull').optional(),
    style,
  }),
  z.object({
    id,
    type: z.literal('list'),
    items: z.array(Item).max(500),
    /** With numbers. Without it, a list has bullets. */
    ordered: z.literal(true).optional(),
    start: z.int().min(firstNumber.least).max(firstNumber.most).optional(),
    /** Counts down. */
    reversed: z.literal(true).optional(),
    style,
  }),
  z.object({ id, type: z.literal('button'), text: PlainParts, link: Words(2000), align, style }),
  z.object({ id, type: z.literal('line'), align, style }),
  z.object({
    id,
    type: z.literal('spacer'),
    /** In pixels. */
    height: z.int().min(spacerHeight.least).max(spacerHeight.most),
    style,
  }),
  z.object({
    ...{ id, type: z.literal('image'), align, style },
    ...{ picture: picture.optional(), alt, link: Words(2000).optional() },
  }),
  z.object({
    ...{ id, type: z.literal('gallery'), style },
    perRow: z.literal(perRow),
    pictures: z.array(z.object({ picture, alt, link: Words(2000).optional() })).max(50),
  }),
  z.object({
    ...{ id, type: z.literal('video'), align, style },
    /** What people see until they open the video. */
    ...{ picture: picture.optional(), alt, link: Words(2000) },
  }),
  z.object({
    id,
    type: z.literal('table'),
    /** The cells of each row. Every row has as many. */
    rows: z
      .array(z.array(Parts).min(1).max(tableLimits.columns))
      .min(1)
      .max(tableLimits.rows)
      .refine((rows) => rows.every(({ length }) => length === sure(rows[0]).length)),
    /** The text align of each column. */
    aligns: z.array(align.unwrap()).max(tableLimits.columns).optional(),
    headerRow: z.literal(true).optional(),
    headerColumn: z.literal(true).optional(),
    striped: z.literal(true).optional(),
    caption: PlainParts.optional(),
    style,
  }),
  z.object({ id, type: z.literal('preformatted'), text: PlainParts, style }),
  z.object({
    id,
    type: z.literal('details'),
    summary: PlainParts,
    lines: z.array(Line).max(500),
    /** Open at the start. */
    open: z.literal(true).optional(),
    style,
  }),
  z.object({
    id,
    type: z.literal('social'),
    links: z
      .array(z.object({ network: z.enum(networks), link: Words(2000), name: Words(100) }))
      .max(30),
    /** Shows the names next to the icons. */
    named: z.literal(true).optional(),
    size: z.int().min(socialLimits.size.least).max(socialLimits.size.most).optional(),
    gap: z.int().min(socialLimits.gap.least).max(socialLimits.gap.most).optional(),
    align,
    style,
  }),
  z.object({
    ...{ id, type: z.literal('menu'), align, style },
    links: z
      .array(z.object({ text: Words(menuLimits.text), link: Words(2000) }))
      .max(menuLimits.links),
    /** The links are below each other. */
    stacked: z.literal(true).optional(),
    /** On a phone, the links are behind a button. */
    folds: z.literal(true).optional(),
    /** What is on that button. A screen reader calls the menu by this name. */
    title: Words(menuLimits.text).optional(),
  }),
  z.object({
    ...{ id, type: z.literal('form'), align, style },
    /** The id of the form. Visitors get what is published of it at that moment. */
    form: z.uuid().optional(),
  }),
  z.object({
    ...{ id, type: z.literal('plugin'), align, style },
    /** Which block of which plugin. */
    ...{ plugin: PluginName, block: PluginName },
    /** What they are called, for when the plugin is not there any more. */
    ...{ name: Words(200), pluginName: Words(200) },
    /** What someone chose. Only the plugin knows what this has to be. */
    settings: z
      .record(z.string(), z.json())
      .refine((settings) => JSON.stringify(settings).length <= mostSettings)
      .transform((settings) => storable(settings) as typeof settings),
  }),
] as const;

/** The widths that a row can have: all the same, or in quarters. */
export const layouts: Record<number, number[][]> = {
  2: [
    [1, 1],
    [1, 3],
    [3, 1],
  ],
  3: [
    [1, 1, 1],
    [2, 1, 1],
    [1, 2, 1],
    [1, 1, 2],
  ],
  4: [[1, 1, 1, 1]],
};
const columnsOf = <Inside extends z.ZodType>(block: Inside) =>
  z.object({
    id,
    type: z.literal('columns'),
    style,
    columns: z
      .array(z.object({ width: z.number(), style, blocks: z.array(block).max(500) }))
      .refine((columns) =>
        layouts[columns.length]?.some((widths) =>
          widths.every((width, index) => width === sure(columns[index]).width),
        ),
      ),
  });

const InCover = z.discriminatedUnion('type', [
  ...simple,
  columnsOf(z.discriminatedUnion('type', simple)),
]);
/** Blocks on a picture. Everything can be in it, except a group, a synced pattern or another cover. */
const Cover = z
  .object({
    ...{ id, type: z.literal('cover'), align, style },
    /** Behind the blocks. It says nothing by itself, so it has no alt text. */
    picture: picture.optional(),
    overlay: z.int().min(0).max(100).optional(),
    blocks: z.array(InCover).max(500).optional(),
    /** What a cover had before it had blocks. Theme files can still have these. */
    level: z.literal([1, 2, 3, 4, 5, 6]).optional(),
    ...{ heading: PlainParts.optional(), text: PlainParts.optional() },
    ...{ button: PlainParts.optional(), link: Words(2000).optional() },
  })
  .refine(({ blocks, level }) => blocks ?? level, {
    path: ['blocks'],
    message: 'Needs blocks',
    abort: true,
  })
  .transform(({ level, heading, text, button, link, ...cover }) => {
    const { blocks, ...rest } = cover;
    if (blocks) {
      return { ...rest, blocks };
    }
    const opened = openCover({ ...rest, level, heading, text, button, link });
    return opened as typeof rest & { blocks: z.infer<typeof InCover>[] };
  });

const leaves = [...simple, Cover] as const;
const Leaf = z.discriminatedUnion('type', leaves);
const Columns = columnsOf(Leaf);
/** A box around blocks. People see it as a group. */
const Section = z.object({
  id,
  type: z.literal('section'),
  style,
  blocks: z.array(z.discriminatedUnion('type', [...leaves, Columns])).max(500),
});
/**
 * A synced pattern, by its id. What is in it is in patterns.ts, see `expand`. It is only in the
 * email itself: in a column, someone could later publish a pattern that does not fit there.
 */
const PatternBlock = z.object({
  id,
  type: z.literal('pattern'),
  pattern: z.uuid().toLowerCase(),
  /** Never there. Its look comes from what is in it, and from the email. */
  style: z.undefined().optional(),
});
export const Block = z.discriminatedUnion('type', [...leaves, Columns, Section, PatternBlock]);
/** How many blocks a pattern can have, and how many synced patterns an email. */
export const patternLimits = { blocks: 200, inEmail: 20 };

/** What comes behind the web links of an email, so a website can count where visitors come from. */
export const utmTags = ['source', 'medium', 'campaign', 'term', 'content'] as const;
const Utm = z.partialRecord(z.enum(utmTags), Words(200));

export const fewSelectors = ({ style, blocks }: { style?: EmailStyle; blocks: Block[] }) =>
  stylesOf(blocks, style).reduce(
    (sum, style) => sum + (style?.css ? scopeCss(style.css, 'v').selectors : 0),
    0,
  ) <= mostSelectors;
export const manySelectors = {
  path: ['blocks'],
  message: `More than ${mostSelectors} selectors`,
  params: { problem: 'size' },
};

/** What an app can send along with an email, such as an order number. */
const ExtraData = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_]{0,59}$/),
  /** What a preview and a test show. */
  example: Words(200),
});
export type ExtraData = z.infer<typeof ExtraData>;
export const mostExtraData = 50;
/** In front of the name in a merge tag. */
export const dataPrefix = 'data:';
export const dataFields = ({ data = [] }: { data?: ExtraData[] }): Person =>
  Object.fromEntries(data.map(({ name, example }) => [`${dataPrefix}${name}`, example]));

export const Content = z
  .object({
    format: z.literal(3),
    subject: PlainParts,
    /** What the inbox shows after the subject. */
    preview: PlainParts,
    /** The id of who it comes from. Without it, that is the default for its kind. */
    sender: z.union([z.uuid().toLowerCase(), z.literal('env')]).optional(),
    /** Where answers go. Without it, that is the sender. */
    replyTo: Words(254).optional(),
    utm: Utm.optional(),
    /** What an app can send along with it. Each name is in it once. */
    data: z
      .array(ExtraData)
      .max(mostExtraData)
      .refine((all) => new Set(all.map(({ name }) => name)).size === all.length)
      .optional(),
    /** Whether links go through Vocator, so it can count clicks. Without it, they do. */
    clicks: z.boolean().optional(),
    /** How opens count. Without it, the settings decide. */
    opens: z.enum(['person', 'totals', 'off']).optional(),
    /** The id of a theme. Without it, an email has the look of Vocator itself. */
    theme: z.uuid().optional(),
    style: EmailStyle.optional(),
    blocks: z.array(Block).max(1000),
    /** For someone who writes the email in MJML. The blocks only stay for when they go back. */
    mjml: Words(200_000).optional(),
  })
  .refine(({ blocks }) => patternsIn(blocks).length <= patternLimits.inEmail, {
    path: ['blocks'],
    message: `More than ${patternLimits.inEmail} synced patterns`,
  })
  .refine(({ blocks }) => !hasPageBlocks(blocks), {
    path: ['blocks'],
    message: 'A menu or a form can only be on a landing page',
  })
  .refine(fewSelectors, manySelectors);

/** The blocks of a pattern, normal or synced. */
export const PatternContent = z
  .object({ format: z.literal(3), blocks: z.array(Block) })
  .refine(({ blocks }) => countBlocks(blocks) <= patternLimits.blocks, {
    path: ['blocks'],
    message: `More than ${patternLimits.blocks} blocks`,
  })
  .refine(fewSelectors, manySelectors);

export type Part = z.infer<typeof Part>;
export type FieldPart = Extract<Part, { type: 'field' }>;
export type Line = z.infer<typeof Line>;
export type Item = z.infer<typeof Item>;
/** A block that can be in a column. */
export type Leaf = z.infer<typeof Leaf>;
export type Columns = z.infer<typeof Columns>;
export type Section = z.infer<typeof Section>;
export type PatternBlock = z.infer<typeof PatternBlock>;
export type PluginBlock = Extract<Leaf, { type: 'plugin' }>;
export type Block = Leaf | Columns | Section | PatternBlock;
export type PatternContent = z.infer<typeof PatternContent>;
export type Content = z.infer<typeof Content>;
export type Utm = z.infer<typeof Utm>;
export type { EmailStyle };

export const newContent = (): Content => ({
  format: 3,
  subject: [],
  preview: [],
  blocks: [
    { id: crypto.randomUUID(), type: 'heading', level: 1, text: [] },
    { id: crypto.randomUUID(), type: 'text', lines: [{ text: [] }] },
  ],
});

/**
 * A merge tag in code and in the address of a link: `{{contact:first_name|there}}`, with the id
 * of the field, and after the | what comes there when it is empty.
 */
export const fieldInText = new RegExp(
  `\\{\\{\\s*(${fieldId})\\s*(?:\\|([^{}]{0,200}))?\\}\\}`,
  'g',
);

/** A field that is a whole address by itself. Vocator makes those, so they are always safe. */
export const wholeLink = /^\{\{\s*(email:[a-z0-9_]+_link)\s*\}\}$/;

/** The address as it looks for someone, to check it. */
export const withoutFields = (link: string) => link.replace(fieldInText, 'x');

/** A link that starts with a merge tag: its field, its default address, and what comes after it. */
const fieldAtStart = new RegExp(`^${fieldInText.source}(.*)$`, 's');

/** The merge tag that says to which website a link goes, if there is one. */
export function websiteField(link: string) {
  const [, field = '', fallback = '', rest = ''] = link.trim().match(fieldAtStart) ?? [];
  return field && !isOwnLink(field) ? { field, fallback, rest } : undefined;
}

/** The links that Vocator makes for one person. */
export const isOwnLink = (field: string) => /^email:\w+_link$/.test(field);

export type LinkProblem = 'link' | 'link-field' | 'link-default' | 'tag';

/**
 * What is wrong with an address. Only those that are safe to open from an email are good, so never
 * `javascript:`. A merge tag can be the whole address of a website, with another one for who has
 * none. Behind a domain it can be anywhere, but never in the domain itself.
 */
export function linkProblem(link: string, known?: KnownFields): LinkProblem | undefined {
  const [, whole] = link.match(wholeLink) ?? [];
  if (whole) {
    return known && !known.ids.has(whole) ? 'tag' : undefined;
  }
  const website = websiteField(link);
  if (website) {
    const { field, fallback, rest } = website;
    if (known && isMissing(field, known)) {
      return 'tag';
    }
    if (rest && !/^[/?#]/.test(rest)) {
      return 'link-field';
    }
    return webAddress(fallback) ? linkProblem(`https://example.com${rest}`, known) : 'link-default';
  }
  const [start] = link.split(fieldInText, 1);
  if (start !== link && !/^https?:\/\/[^\s/?#\\]+[/?#]/i.test(sure(start))) {
    return 'link-field';
  }
  const bare = withoutFields(link);
  if (bare.includes('{{')) {
    return 'tag';
  }
  if (known && [...link.matchAll(fieldInText)].some(([, id]) => isMissing(sure(id), known))) {
    return 'tag';
  }
  const isGood = /^(https?:\/\/[^\s/]\S*|mailto:[^\s@]+@\S+|tel:\+?\d[\d().-]*)$/i.test(bare);
  return isGood && URL.canParse(bare) ? undefined : 'link';
}
export const isGoodLink = (link: string) => !linkProblem(link);

/** One email address, without a name. */
export const isGoodAddress = (address: string) =>
  /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]+$/.test(address);

export interface Problem {
  /** `subject`, `replyTo`, `blocks`, `mjml`, the id of a block, or that id with `-link`. */
  at: string;
  problem:
    | 'empty'
    | 'link'
    /** A merge tag in the wrong place of an address. */
    | 'link-field'
    /** An address that starts with a merge tag, without a good one for who has none. */
    | 'link-default'
    /** Something such as {{nobody}}, which is not a merge tag. It is in `detail`. */
    | 'tag'
    | 'address'
    | 'code'
    | 'picture'
    | 'gone'
    /** It links to a file that is gone. */
    | 'file-gone'
    | 'pattern'
    /** In an email: a block for landing pages, or a synced pattern with one. */
    | 'only-pages'
    /** On a page: a block for emails, or a synced pattern with one or with a merge tag. */
    | 'only-emails'
    | 'summary'
    | 'network'
    /** A menu without links, or with a link without a text. */
    | 'menu'
    | 'menu-text'
    /** No form is chosen, it was deleted, or nobody published it. */
    | 'form'
    | 'form-gone'
    | 'form-draft'
    /** The plugin is not there, something in its block is wrong, or it says so itself. */
    | 'plugin'
    | 'broken'
    | 'own';
  /** Which picture of a gallery, from 1. */
  place?: number;
  /** What MJML or a plugin says about it, in English. */
  detail?: string;
  /** The same in other languages. */
  details?: Record<string, string>;
}

/** What is wrong with the first link that is not good. */
const firstWrong = (parts: { link?: string }[], known?: KnownFields) =>
  parts
    .flatMap(({ link }) => (link === undefined ? [] : (linkProblem(link.trim(), known) ?? [])))
    .at(0);

type WrongTag = Pick<Problem, 'problem' | 'detail'>;

/** What is wrong with a field that nothing can fill in. */
const wrongField = (id: string, known?: KnownFields): WrongTag | undefined =>
  known && isMissing(id, known) ? { problem: 'tag', detail: `{{${id}}}` } : undefined;

/** The first tag in a text that is not a merge tag. The editor makes fields of the others. */
const wrongTag = (parts: Part[], known?: KnownFields): WrongTag | undefined =>
  parts
    .map((part): WrongTag | undefined => {
      if (part.type === 'field') {
        return wrongField(part.field, known);
      }
      const detail = /\{\{(?:[^{}\n]*\}\}|[^\s{}]*)/.exec(part.text)?.[0];
      return detail ? { problem: 'tag', detail } : undefined;
    })
    .find(Boolean);

/** The same for code. Only what looks like the name of a field is a tag there. */
const wrongTagInCode = (code: string, known?: KnownFields): WrongTag | undefined =>
  [...code.matchAll(/\{\{\s*([a-z][\w:.-]*)\s*(?:\|[^{}]*)?\}\}/gi)]
    .map(([detail, id]): WrongTag | undefined =>
      sure(id).includes(':') ? wrongField(sure(id), known) : { problem: 'tag', detail },
    )
    .find(Boolean);

/** The first link in code with a merge tag that says or changes to which website it goes. */
const wrongLinkInCode = (code: string, known?: KnownFields): WrongTag | undefined =>
  [...code.matchAll(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)]
    .map(([, double, single]) => (double ?? single ?? '').trim())
    .filter((link) => websiteField(link) || /^https?:\/\/[^/?#]*\{\{/i.test(link))
    .map((detail) => ({ detail, problem: linkProblem(detail, known) }))
    .flatMap(({ detail, problem }) =>
      problem === 'link-field' || problem === 'link-default' ? [{ detail, problem }] : [],
    )
    .at(0);

/** The merge tags in the settings of a block of a plugin, wherever they are. */
function fieldsInside(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const { type, field } = value as Record<string, unknown>;
  if (type === 'field' && typeof field === 'string') {
    return [field];
  }
  return Object.values(value).flatMap(fieldsInside);
}

const isField = ({ type }: Part) => type === 'field';
const isEmpty = (parts: Part[]) =>
  parts.every((part) => part.type === 'text' && part.text.trim() === '');

/** The lists of blocks that are in a block. */
const listsIn = (block: Block): Block[][] =>
  block.type === 'columns'
    ? block.columns.map(({ blocks }) => blocks)
    : block.type === 'section' || block.type === 'cover'
      ? [block.blocks]
      : [];

/** Every block from top to bottom, also those in columns, groups and covers. */
export const everyBlock = (blocks: Block[]): Block[] =>
  blocks.flatMap((block) => [block, ...listsIn(block).flatMap(everyBlock)]);

/** Every block with something to show. A cover is one too, for its picture. */
export const leavesOf = (blocks: Block[]): Leaf[] =>
  everyBlock(blocks).filter(
    (block): block is Leaf =>
      block.type !== 'columns' && block.type !== 'section' && block.type !== 'pattern',
  );

/** The blocks that only a landing page can have. No email program can fold a menu or send a form. */
export const pageKinds = ['menu', 'form'] as const;
export const isPageKind = (kind: string) => (pageKinds as readonly string[]).includes(kind);
export const hasPageBlocks = (blocks: Block[]) =>
  leavesOf(blocks).some(({ type }) => isPageKind(type));

/** Whether there is a merge tag in the text or in a link that is not in `known`. */
export const hasOtherFields = (blocks: Block[], known: KnownFields) =>
  tagsInside(blocks).some((id) => isMissing(id, known));

function tagsInside(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const { type, field, link } = value as Record<string, unknown>;
  return [
    ...(type === 'field' && typeof field === 'string' ? [field] : []),
    ...(typeof link === 'string' ? [...link.matchAll(fieldInText)].map(([, id]) => sure(id)) : []),
    ...Object.values(value).flatMap(tagsInside),
  ];
}

/** The ids of the synced patterns, one for every place. */
export const patternsIn = (blocks: Block[]) =>
  blocks.flatMap((block) => (block.type === 'pattern' ? [block.pattern] : []));

/** The same block, with ids of its own. */
export function duplicate<Any extends Block>(block: Any, newId: () => string): Any;
export function duplicate(block: Block, newId: () => string): Block {
  const id = newId();
  const copy = <Any extends Block>(blocks: Any[]) => blocks.map((one) => duplicate(one, newId));
  if (block.type === 'section') {
    return { ...block, id, blocks: copy(block.blocks) };
  }
  if (block.type === 'cover') {
    return { ...block, id, blocks: copy(block.blocks) };
  }
  if (block.type !== 'columns') {
    return { ...block, id };
  }
  return {
    ...block,
    id,
    columns: block.columns.map((column) => ({ ...column, blocks: copy(column.blocks) })),
  };
}

/**
 * Puts what is in synced patterns in their place. A pattern that is not in `known` stays. The ids
 * are the same every time, because a draft can be read more often before someone saves it.
 */
export const expand = (blocks: Block[], known: ReadonlyMap<string, Block[]>): Block[] =>
  blocks.flatMap((block) => {
    const inside = block.type === 'pattern' && known.get(block.pattern);
    if (!inside) {
      return [block];
    }
    let count = 0;
    return inside.map((one) => duplicate<Block>(one, () => `${block.id.slice(0, 32)}-${++count}`));
  });

const countBlocks = (blocks: Block[]) => everyBlock(blocks).length;

/** The styles of the email, its groups and its blocks. */
export const stylesOf = (
  blocks: Block[],
  email?: EmailStyle,
): (Omit<Style, 'width'> | undefined)[] => [
  email,
  ...everyBlock(blocks).flatMap((block) =>
    block.type === 'columns'
      ? [block.style, ...block.columns.map(({ style }) => style)]
      : [block.style],
  ),
];

export type Image = Extract<Leaf, { type: 'image' }>;
export type Gallery = Extract<Leaf, { type: 'gallery' }>;
export type Cover = Extract<Leaf, { type: 'cover' }>;
export type Video = Extract<Leaf, { type: 'video' }>;

/** Blocks with pictures and no text in the email itself. */
const isPicture = (block: Leaf) =>
  block.type === 'image' || block.type === 'gallery' || block.type === 'video';

/** The pictures that a block shows, with what someone says about each. */
export const picturesIn = (block: Leaf): { picture: string; alt?: string; link?: string }[] => {
  if (block.type === 'gallery') {
    return block.pictures;
  }
  if (block.type !== 'cover' && !isPicture(block)) {
    return [];
  }
  const { picture } = block;
  return picture ? [{ ...block, picture }] : [];
};

/** What someone wrote in a block. */
export const textOf = (block: Leaf): Part[] =>
  block.type === 'line' ||
  block.type === 'spacer' ||
  block.type === 'social' ||
  block.type === 'menu' ||
  block.type === 'form' ||
  block.type === 'plugin' ||
  block.type === 'cover' ||
  isPicture(block)
    ? []
    : block.type === 'text' || block.type === 'quote'
      ? block.lines.flatMap(({ text }) => text)
      : block.type === 'list'
        ? block.items.flatMap(({ text }) => text)
        : block.type === 'table'
          ? [...(block.caption ?? []), ...block.rows.flat(2)]
          : block.type === 'details'
            ? [...block.summary, ...block.lines.flatMap(({ text }) => text)]
            : block.text;

export type List = Extract<Leaf, { type: 'list' }>;
export type Quote = Extract<Leaf, { type: 'quote' }>;
export type Table = Extract<Leaf, { type: 'table' }>;
export type Details = Extract<Leaf, { type: 'details' }>;
export type Social = Extract<Leaf, { type: 'social' }>;
export type Menu = Extract<Leaf, { type: 'menu' }>;
export type FormPlace = Extract<Leaf, { type: 'form' }>;
export type Network = (typeof networks)[number];

/** An item with the items below it. */
export interface Branch {
  text: Part[];
  items: Branch[];
}

/** The items as a tree. An item is at most one step further in than the one before it. */
export function nest(items: Item[]): Branch[] {
  const open: Branch[][] = [[]];
  for (const { text, level = 0 } of items) {
    open.length = Math.min(level + 1, open.length);
    const branch: Branch = { text, items: [] };
    sure(open.at(-1)).push(branch);
    open.push(branch.items);
  }
  return sure(open[0]);
}

/** The number of the first item. A list that counts down ends with 1, unless someone chose a start. */
export const startOf = ({ items, start, reversed }: List) =>
  start ?? (reversed ? nest(items).length : 1);

function pictureProblems(block: Image | Gallery | Video, knownFields?: KnownFields): Problem[] {
  const { id: at, type } = block;
  const pictures = picturesIn(block);
  if (!pictures.length) {
    return [{ at, problem: 'picture' }];
  }
  return pictures.flatMap(({ link }, index): Problem[] => {
    const place = type === 'gallery' ? { place: index + 1 } : {};
    const isLink = type === 'video' || Boolean(link?.trim());
    const wrong = isLink && linkProblem((link ?? '').trim(), knownFields);
    return wrong ? [{ at: `${at}-link`, problem: wrong, ...place }] : [];
  });
}

/**
 * What has to change before this can be published. A draft may be unfinished. Without `known`, every
 * field that is written well is good.
 */
export function findProblems(
  { subject, preview, replyTo, blocks, mjml, data }: Content,
  always?: KnownFields,
): Problem[] {
  const known = always && { ids: new Set([...always.ids, ...Object.keys(dataFields({ data }))]) };
  const problems: Problem[] = [];
  if (isEmpty(subject)) {
    problems.push({ at: 'subject', problem: 'empty' });
  }
  for (const [at, parts] of Object.entries({ subject, preview })) {
    const wrong = wrongTag(parts, known);
    if (wrong) {
      problems.push({ at, ...wrong });
    }
  }
  if (replyTo?.trim() && !isGoodAddress(replyTo.trim())) {
    problems.push({ at: 'replyTo', problem: 'address' });
  }
  if (mjml !== undefined) {
    if (!mjml.trim()) {
      problems.push({ at: 'mjml', problem: 'empty' });
    }
    const wrong = wrongTagInCode(mjml, known) ?? wrongLinkInCode(mjml, known);
    if (wrong) {
      problems.push({ at: 'mjml', ...wrong });
    }
    return problems;
  }
  return [...problems, ...findBlockProblems(blocks, known)];
}

/** The same for blocks alone, also those of a pattern. */
export function findBlockProblems(blocks: Block[], known?: KnownFields): Problem[] {
  const problems: Problem[] = [];
  if (!blocks.length) {
    problems.push({ at: 'blocks', problem: 'empty' });
  }
  for (const block of everyBlock(blocks)) {
    const lists = listsIn(block);
    if (block.type === 'cover' && !block.picture) {
      problems.push({ at: block.id, problem: 'picture' });
    } else if (lists.length && lists.every((list) => !list.length)) {
      problems.push({ at: block.id, problem: 'empty' });
    }
    if (lists.length || block.type === 'pattern') {
      continue;
    }
    for (const leaf of leavesOf([block])) {
      if (leaf.type === 'line' || leaf.type === 'spacer') {
        continue;
      }
      if (leaf.type === 'plugin') {
        // What else can be wrong with it is in plugin-blocks.ts.
        const [wrong] = fieldsInside(leaf.settings).flatMap((id) => wrongField(id, known) ?? []);
        if (wrong) {
          problems.push({ at: leaf.id, ...wrong });
        }
        continue;
      }
      if (isPicture(leaf)) {
        problems.push(...pictureProblems(leaf, known));
        continue;
      }
      if (leaf.type === 'social') {
        if (!leaf.links.length) {
          problems.push({ at: leaf.id, problem: 'network' });
        }
        const problem = firstWrong(leaf.links, known);
        if (problem) {
          problems.push({ at: `${leaf.id}-link`, problem });
        }
        continue;
      }
      if (leaf.type === 'form') {
        // Whether visitors can get the form is in page-forms.ts.
        if (!leaf.form) {
          problems.push({ at: leaf.id, problem: 'form' });
        }
        continue;
      }
      if (leaf.type === 'menu') {
        if (!leaf.links.length) {
          problems.push({ at: leaf.id, problem: 'menu' });
        }
        if (leaf.links.some(({ text }) => !text.trim())) {
          problems.push({ at: leaf.id, problem: 'menu-text' });
        }
        const problem = firstWrong(leaf.links, known);
        if (problem) {
          problems.push({ at: `${leaf.id}-link`, problem });
        }
        continue;
      }
      const text = textOf(leaf);
      const inText = firstWrong(text, known);
      if (isEmpty(text)) {
        problems.push({ at: leaf.id, problem: 'empty' });
      } else if (
        leaf.type === 'details' &&
        (isEmpty(leaf.summary) || isEmpty(leaf.lines.flatMap(({ text }) => text)))
      ) {
        problems.push({ at: leaf.id, problem: 'summary' });
      } else if (inText) {
        problems.push({ at: leaf.id, problem: inText });
      }
      // A preformatted text can be about code.
      const parts = leaf.type === 'preformatted' ? text.filter(isField) : text;
      const wrong = wrongTag(parts, known);
      if (wrong) {
        problems.push({ at: leaf.id, ...wrong });
      }
      const ofButton = leaf.type === 'button' && firstWrong([leaf], known);
      if (ofButton) {
        problems.push({ at: `${leaf.id}-link`, problem: ofButton });
      }
    }
  }
  return problems;
}
