import { z } from 'zod';

import { findCssMistake } from './email-css.ts';
import { sure } from './sure.ts';

/**
 * The look of emails: what can be chosen for the whole email, a group and a block, what a theme
 * holds, and which choice wins. The editor calculates with this too, so nothing in here needs the
 * server.
 */

const hex = /^#[0-9a-f]{6}$/;
const key = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/);
/** `#rrggbb` stays as it is. Anything else is the name of a colour of the theme. */
export const Colour = z.union([z.string().regex(hex), key]);
/** Pixels, or a size of the theme. */
export const Size = z.union([z.number().min(8).max(96), z.enum(['s', 'm', 'l', 'xl'])]);
const Font = key;

const pixels = (most: number, least = 0) => z.number().min(least).max(most).optional();
const Sides = z.object({
  top: pixels(200),
  end: pixels(200),
  bottom: pixels(200),
  start: pixels(200),
});
const Border = z.object({
  width: z.number().min(0).max(8),
  style: z.enum(['solid', 'dashed', 'dotted']),
  color: Colour,
});
const ClassName = z
  .string()
  .regex(/^[a-z][\w-]{0,40}$/i)
  // Vocator and MJML use these themselves, so with one of them a block could get another's CSS.
  .refine((name) => !/^(v|mj|mso)-/i.test(name));

const Css = z
  .string()
  .max(10_000)
  .superRefine((css, context) => {
    const mistake = findCssMistake(css);
    if (!mistake) {
      return;
    }
    const { line, detail } = mistake;
    context.addIssue({ code: 'custom', message: `Line ${line}: ${detail}`, params: mistake });
  });

const box = {
  background: Colour.optional(),
  padding: Sides.optional(),
  border: Border.optional(),
  borderRadius: pixels(100),
};
const look = {
  ...box,
  color: Colour.optional(),
  linkColor: Colour.optional(),
  font: Font.optional(),
  fontSize: Size.optional(),
  /** Times the font size. */
  lineHeight: pixels(3, 1),
  letterSpacing: pixels(20, -2),
  bold: z.boolean().optional(),
  italic: z.boolean().optional(),
  underline: z.boolean().optional(),
  uppercase: z.boolean().optional(),
  align: z.enum(['start', 'center', 'end']).optional(),
  classes: z.array(ClassName).max(10).optional(),
  css: Css.optional(),
};

/** The look of a block or a group. What nobody chose is not in here. */
export const Style = z.object({
  ...look,
  innerPadding: Sides.optional(),
  /** `full` is as wide as there is room. */
  width: z.union([z.number().min(1).max(900), z.literal('full')]).optional(),
  height: pixels(900, 1),
  /** Behind a button, where `background` is the colour of the button itself. */
  containerBackground: Colour.optional(),
  /** Between the columns of a row. */
  gap: pixels(100),
  /** Of the columns of a row. */
  verticalAlign: z.enum(['top', 'middle', 'bottom']).optional(),
  /** The last column comes first, but not on a phone, where they are under each other. */
  reverse: z.boolean().optional(),
  /** A second box in a column, inside its padding. */
  inner: z
    .object({ background: box.background, border: box.border, borderRadius: box.borderRadius })
    .optional(),
});
export type Style = z.infer<typeof Style>;

/** The width of an email in pixels. */
export const emailWidth = { least: 320, most: 900, standard: 600 };

const Heading = z.object({
  color: look.color,
  fontSize: look.fontSize,
  lineHeight: look.lineHeight,
  bold: look.bold,
  uppercase: look.uppercase,
});

/** The look of the whole email. What nobody chose is not in here. */
export const EmailStyle = z.object({
  ...look,
  /** Behind the blocks. `background` is around the email. */
  contentBackground: Colour.optional(),
  width: z.int().min(emailWidth.least).max(emailWidth.most).optional(),
  headings: z
    .object({
      font: Font.optional(),
      ...{ 1: Heading.optional(), 2: Heading.optional(), 3: Heading.optional() },
      ...{ 4: Heading.optional(), 5: Heading.optional(), 6: Heading.optional() },
    })
    .optional(),
  buttons: z.object({ font: look.font, color: look.color, background: box.background }).optional(),
});
export type EmailStyle = z.infer<typeof EmailStyle>;

/** The size and the line height in pixels of H1 to H6. The editor and the emails use the same ones. */
export const headingSizes = {
  1: [28, 36],
  2: [24, 32],
  3: [20, 28],
  4: [18, 26],
  5: [16, 24],
  6: [14, 22],
} as const;
export type HeadingLevel = keyof typeof headingSizes;

/** Every email program has these. */
export const standardFonts: Record<string, { name: string; stack: string }> = {
  arial: { name: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
  georgia: { name: 'Georgia', stack: 'Georgia, Times, serif' },
  verdana: { name: 'Verdana', stack: 'Verdana, Geneva, sans-serif' },
  tahoma: { name: 'Tahoma', stack: 'Tahoma, Geneva, sans-serif' },
  times: { name: 'Times New Roman', stack: "'Times New Roman', Times, serif" },
  courier: { name: 'Courier New', stack: "'Courier New', Courier, monospace" },
  trebuchet: { name: 'Trebuchet MS', stack: "'Trebuchet MS', Helvetica, sans-serif" },
};

const Name = z.string().trim().min(1).max(100);
const Names = z.record(z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i), Name).optional();
const size = z.number().min(8).max(96);
/** These colours are in every theme, so another theme always has an answer for them. */
export const themeColors = [
  ...['main', 'on-main', 'text', 'muted', 'background', 'content', 'line'],
] as const;

/** What a theme file says in theme.json. What does not fit in here is checked in theme-file.ts. */
export const Theme = z.strictObject({
  format: z.literal(1),
  name: Name,
  names: Names,
  colors: z
    .array(
      z.object({
        ...{ key, name: Name, names: Names },
        value: z
          .string()
          .regex(/^#[0-9a-f]{6}$/i)
          .toLowerCase(),
      }),
    )
    .max(50),
  fonts: z
    .array(
      z.object({
        key,
        name: Name,
        /** Only names of fonts, so it always fits in the style of an element. */
        stack: z
          .string()
          .max(200)
          .regex(
            /^([\p{L}\p{N}_ -]+|'[\p{L}\p{N}_ -]+'|"[\p{L}\p{N}_ -]+")(,([\p{L}\p{N}_ -]+| *'[\p{L}\p{N}_ -]+'| *"[\p{L}\p{N}_ -]+"))*$/u,
          ),
        fallback: z.enum(Object.keys(standardFonts)),
      }),
    )
    .max(20),
  sizes: z.object({ s: size, m: size, l: size, xl: size }),
  style: EmailStyle,
  /** Where a form looks different from an email. */
  forms: z
    .strictObject({
      box: z
        .strictObject({
          ...{ background: box.background, border: box.border, borderRadius: box.borderRadius },
        })
        .optional(),
      fields: z
        .strictObject({
          ...{ background: box.background, color: look.color, borderColor: box.background },
          borderRadius: box.borderRadius,
        })
        .optional(),
      buttons: z
        .strictObject({
          ...{ background: box.background, color: look.color, borderRadius: box.borderRadius },
        })
        .optional(),
    })
    .optional(),
  classes: z
    .array(z.object({ key: ClassName, name: Name, names: Names }))
    .max(50)
    .optional(),
});
export type Theme = z.infer<typeof Theme>;

/** An email without a theme. */
export const ownLook: Theme = {
  format: 1,
  name: 'Vocator',
  colors: [
    { key: 'main', name: 'Main color', names: { nl: 'Hoofdkleur' }, value: '#1f1f1f' },
    { key: 'on-main', name: 'On main color', names: { nl: 'Op hoofdkleur' }, value: '#ffffff' },
    { key: 'text', name: 'Text', names: { nl: 'Tekst' }, value: '#1f1f1f' },
    { key: 'muted', name: 'Muted text', names: { nl: 'Zachte tekst' }, value: '#595959' },
    { key: 'background', name: 'Background', names: { nl: 'Achtergrond' }, value: '#ffffff' },
    { key: 'content', name: 'Content', names: { nl: 'Inhoud' }, value: '#ffffff' },
    { key: 'line', name: 'Line', names: { nl: 'Lijn' }, value: '#d9d9d9' },
  ],
  fonts: [],
  sizes: { s: 14, m: 16, l: 20, xl: 28 },
  style: {
    background: 'background',
    contentBackground: 'content',
    color: 'text',
    font: 'arial',
    fontSize: 'm',
    lineHeight: 25 / 16,
    padding: { top: 20, end: 0, bottom: 20, start: 0 },
    headings: Object.fromEntries(
      Object.entries(headingSizes).map(([level, [size, height]]) => [
        level,
        { fontSize: size, lineHeight: height / size, bold: true },
      ]),
    ),
    buttons: { color: 'on-main', background: 'main' },
  },
};

/** What a kind of block looks like before anyone chooses something. Others are like a text. */
const defaults: Record<string, Style> = {
  text: { padding: { top: 10, end: 25, bottom: 10, start: 25 } },
  button: {
    padding: { top: 10, end: 25, bottom: 10, start: 25 },
    innerPadding: { top: 14, end: 24, bottom: 14, start: 24 },
    borderRadius: 3,
    bold: true,
    fontSize: 'm',
    lineHeight: 1.2,
  },
  pullQuote: {
    padding: { top: 10, end: 25, bottom: 10, start: 25 },
    fontSize: 22,
    lineHeight: 32 / 22,
    align: 'center',
  },
  line: {
    padding: { top: 10, end: 25, bottom: 10, start: 25 },
    border: { width: 1, style: 'solid', color: 'line' },
    align: 'center',
  },
  spacer: { padding: { top: 0, end: 0, bottom: 0, start: 0 } },
  image: { padding: { top: 10, end: 25, bottom: 10, start: 25 }, align: 'center' },
  gallery: { padding: { top: 10, end: 25, bottom: 10, start: 25 }, gap: 10 },
  video: { padding: { top: 10, end: 25, bottom: 10, start: 25 }, align: 'center' },
  // The space is inside the picture, next to that of the blocks. The height is the least that it has.
  cover: {
    padding: { top: 30, end: 0, bottom: 30, start: 0 },
    ...{ background: 'main', color: 'on-main', align: 'center', height: 300 },
  },
  // Of a table, `border` and `innerPadding` are those of every cell.
  table: {
    padding: { top: 10, end: 25, bottom: 10, start: 25 },
    innerPadding: { top: 8, end: 12, bottom: 8, start: 12 },
    border: { width: 1, style: 'solid', color: 'line' },
  },
  preformatted: {
    padding: { top: 10, end: 25, bottom: 10, start: 25 },
    font: 'courier',
    fontSize: 's',
    lineHeight: 1.5,
  },
  // `background` is the circle of an icon.
  social: { padding: { top: 10, end: 25, bottom: 10, start: 25 }, background: 'main' },
  menu: { padding: { top: 10, end: 25, bottom: 10, start: 25 }, bold: true },
  ...{ section: {}, columns: {}, column: {} },
};

type Key = keyof Style;
type Loose = Style & Omit<EmailStyle, 'width'>;
/** What a group gives to everything inside. */
export const passedOn = ['color', 'linkColor', 'font', 'fontSize', 'lineHeight', 'align'] as const;
/** A red text on a coloured button could become unreadable, and a heading keeps its own size. */
const follows: Record<string, readonly (typeof passedOn)[number][]> = {
  heading: ['color', 'linkColor', 'font', 'align'],
  button: ['font', 'align'],
  // Large and in the middle is what makes it a pull quote.
  pullQuote: ['color', 'linkColor', 'font'],
  line: ['align'],
  spacer: [],
  ...{ image: ['align'], video: ['align'], gallery: ['color', 'font'] },
  // It has a background of its own, so a colour from outside could become unreadable.
  cover: ['font', 'fontSize', 'lineHeight', 'align'],
  // The bullets of a list only make sense at the start.
  list: ['color', 'linkColor', 'font', 'fontSize', 'lineHeight'],
  // Another font would not keep the letters under each other.
  preformatted: ['color'],
  social: ['color', 'font', 'fontSize', 'lineHeight', 'align'],
};

export type Origin = 'theme' | 'email' | Group['kind'] | 'block';
/** What a block is in, from the outside to the inside. */
export interface Group {
  kind: 'section' | 'columns' | 'column' | 'cover';
  style?: Style;
  /** Of a cover, which has it next to its style. */
  align?: Style['align'];
  /** Which part of the width of its row a column has, from 0 to 1. */
  share?: number;
}
/** A block, or a group to know how that looks itself. */
export interface Styled {
  type: string;
  level?: HeadingLevel;
  /** Of a quote. */
  look?: 'pull';
  align?: Style['align'];
  style?: Style;
}

type Edges = Required<Record<'top' | 'end' | 'bottom' | 'start', number>>;
export interface FinalBorder {
  width: number;
  style: 'solid' | 'dashed' | 'dotted';
  color: string;
}
/** Colours as `#rrggbb`, sizes in pixels, and the font as `font-family`. */
export interface Final {
  color: string;
  /** Without it, a link has the colour of its text. */
  linkColor?: string;
  font: string;
  fontSize: number;
  lineHeight: number;
  align: 'start' | 'center' | 'end';
  background?: string;
  containerBackground?: string;
  letterSpacing?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  uppercase?: boolean;
  padding?: Edges;
  innerPadding?: Edges;
  border?: FinalBorder;
  borderRadius?: number;
  width?: number | 'full';
  height?: number;
  gap?: number;
  verticalAlign?: 'top' | 'middle' | 'bottom';
  reverse?: boolean;
  inner?: { background?: string; border?: FinalBorder; borderRadius?: number };
}
export interface FinalEmail {
  background: string;
  contentBackground: string;
  width: number;
  padding: Edges;
  border?: FinalBorder;
  borderRadius?: number;
}

/** A colour of the theme, or nothing when the theme does not have it. */
export const colourOf = (theme: Theme, colour?: string) =>
  colour === undefined || hex.test(colour)
    ? colour
    : [...theme.colors, ...ownLook.colors].find(({ key }) => key === colour)?.value;

function fontOf(theme: Theme, name: string) {
  const font = theme.fonts.find(({ key }) => key === name);
  const standard = Object.hasOwn(standardFonts, name) ? sure(standardFonts[name]).stack : undefined;
  if (!font) {
    return standard;
  }
  const fallback = standardFonts[font.fallback]?.stack ?? sure(standardFonts.arial).stack;
  return `${font.stack.replaceAll('"', "'")}, ${fallback}`;
}

const borderOf = (theme: Theme, border?: z.infer<typeof Border>): FinalBorder | undefined =>
  border && {
    ...border,
    color: colourOf(theme, border.color) ?? sure(colourOf(theme, 'line')),
  };

/** The value to put in an email. Nothing for a name that the theme does not know. */
function finish(theme: Theme, key: string, value: unknown): unknown {
  switch (key) {
    case 'color':
    case 'linkColor':
    case 'background':
    case 'contentBackground':
    case 'containerBackground':
      return colourOf(theme, value as string);
    case 'font':
      return fontOf(theme, value as string);
    case 'fontSize':
      return typeof value === 'string' ? theme.sizes[value as 's'] : value;
    case 'border':
      return borderOf(theme, value as FinalBorder);
    case 'inner': {
      const inner = value as NonNullable<Style['inner']>;
      return {
        ...inner,
        background: colourOf(theme, inner.background),
        border: borderOf(theme, inner.border),
      };
    }
    default:
      return value;
  }
}

type Layer = [Origin, Partial<Loose> | undefined];

/** Goes from the furthest choice to the closest one. The last one that means something wins. */
function weigh(theme: Theme, layers: Layer[]) {
  const values: Record<string, unknown> = {};
  const origins: Partial<Record<string, Origin>> = {};
  for (const [origin, style = {}] of layers) {
    for (const [key, chosen] of Object.entries(style)) {
      const value = chosen === undefined ? undefined : finish(theme, key, chosen);
      if (value === undefined) {
        continue;
      }
      if (key === 'padding' || key === 'innerPadding') {
        const sides = Object.entries(value as Partial<Edges>).filter(
          ([, side]) => side !== undefined,
        );
        if (!sides.length) {
          continue;
        }
        values[key] = {
          ...((values[key] as Edges) ?? { top: 0, end: 0, bottom: 0, start: 0 }),
          ...Object.fromEntries(sides),
        };
      } else {
        values[key] = value;
      }
      origins[key] = origin;
    }
  }
  return { values, origins };
}

function pick(style: Partial<Loose> | undefined, keys: readonly string[]): Partial<Loose> {
  return Object.fromEntries(Object.entries(style ?? {}).filter(([key]) => keys.includes(key)));
}

function layersOf(theme: Theme, email: EmailStyle | undefined, groups: Group[], block: Styled) {
  const { level = 1, align, style } = block;
  const type = block.look === 'pull' ? 'pullQuote' : block.type;
  const keys = follows[type] ?? passedOn;
  /** What an email or a theme says about all blocks, and then about this kind. */
  const general = (origin: Origin, from: EmailStyle | undefined, larger = false): Layer[] => {
    const { headings, buttons } = from ?? {};
    // A theme that leaves out a level uses the next larger one.
    const levels = larger ? Array.from({ length: level }, (_, less) => level - less) : [level];
    const heading = levels.map((level) => headings?.[level as HeadingLevel]).find(Boolean);
    const special = type === 'heading' ? [{ font: headings?.font }, heading] : [];
    if (type === 'button') {
      special.push(buttons);
    }
    return [pick(from, keys), ...special].map((style) => [origin, style]);
  };
  return [
    ['theme', defaults[type] ?? defaults.text],
    ...general('theme', ownLook.style),
    ...general('theme', theme.style, true),
    ...general('email', email),
    ...groups.map((group, index): Layer => [
      group.kind,
      group.kind === 'cover'
        ? inCover(theme, email, groups.slice(0, index), group, type, keys)
        : pick(group.style, keys),
    ]),
    ['block', type === 'list' ? { ...style, align: undefined } : style],
    ['block', { align: type === 'list' ? undefined : align }],
  ] satisfies Layer[];
}

/**
 * What a cover gives to a block. It always has a background, so its own colours count and not those
 * from further out. A button has them the other way around, so it is as easy to read.
 */
function inCover(
  theme: Theme,
  email: EmailStyle | undefined,
  around: Group[],
  { style, align }: Group,
  type: string,
  keys: readonly string[],
): Partial<Loose> {
  const final = resolve(theme, email, around, { type: 'cover', style, align });
  const { color, background } = final;
  const given = { linkColor: color, ...style, color, align: final.align };
  if (type === 'button') {
    const border = { width: 0, style: 'solid', color } as const;
    return { ...pick(given, keys), color: background, background: color, border };
  }
  return { ...pick(given, keys), ...(type === 'social' && { background: color }) };
}

/** The background that the groups around a block give it. Without one, it is that of the email. */
export function backgroundIn(
  theme: Theme,
  email: EmailStyle | undefined,
  groups: Group[],
): string | undefined {
  return groups
    .map(({ kind, style, align }, index) =>
      kind === 'cover'
        ? resolve(theme, email, groups.slice(0, index), { type: kind, style, align }).background
        : colourOf(theme, style?.background),
    )
    .findLast(Boolean);
}

/** The final look of a block, or of a group itself. */
export function resolve(
  theme: Theme,
  email: EmailStyle | undefined,
  groups: Group[],
  block: Styled,
): Final {
  const { values } = weigh(theme, layersOf(theme, email, groups, block));
  const { classes, css, ...rest } = { align: 'start', ...values } as Final & Style;
  return rest;
}

/** Where the value of a block comes from, to show it and to know what a reset brings back. */
export const originOf = (
  theme: Theme,
  email: EmailStyle | undefined,
  groups: Group[],
  block: Styled,
  key: Key,
): Origin => weigh(theme, layersOf(theme, email, groups, block)).origins[key] ?? 'theme';

/** The final look of the email around its blocks. */
export function resolveEmail(theme: Theme, email: EmailStyle | undefined): FinalEmail {
  const { values } = weigh(theme, [
    ['theme', { width: emailWidth.standard, ...ownLook.style }],
    ['theme', theme.style],
    ['email', email],
  ]);
  const { background, contentBackground, width, padding, border, borderRadius } =
    values as unknown as FinalEmail;
  return { background, contentBackground, width, padding, border, borderRadius };
}

/** The width of a page in pixels, of what is on it. A theme only knows the width of an email. */
export const pageWidth = { least: 320, most: 1600, standard: 900 };

/** Whether the background of a group on a page goes from one side of the screen to the other. */
const isFull = (block?: { type: string; style?: Style }) =>
  block?.type === 'section' && block.style?.width === 'full';

/** The same for a page. A group across the whole screen starts right at the top, and ends below. */
export function resolvePage(
  theme: Theme,
  { style, blocks }: { style?: EmailStyle; blocks: { type: string; style?: Style }[] },
): FinalEmail {
  const { padding, ...email } = resolveEmail(theme, style);
  return {
    ...email,
    width: style?.width ?? pageWidth.standard,
    padding: {
      ...padding,
      top: isFull(blocks[0]) ? 0 : padding.top,
      bottom: isFull(blocks.at(-1)) ? 0 : padding.bottom,
    },
  };
}

/**
 * What puts a background across the whole width of the screen, while what is in the group stays as
 * wide as the page. It paints outside its element, so nothing gets wider and no scrollbar comes.
 */
export const fullBackground = (color: string) =>
  `conic-gradient(${color} 0 0) fill 0 / 0 / 0 100vw`;

/** The contrast of two colours by the rules of WCAG, from 1 to 21. Both are `#rrggbb`. */
export function contrast(one: string, other: string): number {
  const light = (colour: string) => {
    const [red, green, blue] = [1, 3, 5].map((start) => {
      const part = parseInt(colour.slice(start, start + 2), 16) / 255;
      return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * sure(red) + 0.7152 * sure(green) + 0.0722 * sure(blue);
  };
  const [dark, bright] = [light(one), light(other)].sort((a, b) => a - b);
  return (sure(bright) + 0.05) / (sure(dark) + 0.05);
}

/** A colour with a little of another one in it. */
export const mix = (behind: string, front: string, share: number) =>
  `#${[1, 3, 5]
    .map((at) => {
      const [from, to] = [behind, front].map((colour) => parseInt(colour.slice(at, at + 2), 16));
      return Math.round(sure(from) + (sure(to) - sure(from)) * share)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')}`;
