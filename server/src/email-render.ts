import { createRequire } from 'node:module';

import {
  px,
  writeBorder,
  writeSides,
  only,
  writeCss,
  goodLink,
  breaks,
} from './email-attributes.ts';
import { drawCover, MjCover } from './email-blocks/cover.ts';
import { drawDetails, plainDetails } from './email-blocks/details.ts';
import { drawGallery, plainGallery } from './email-blocks/gallery.ts';
import { drawImage, plainImage, withHeights } from './email-blocks/image.ts';
import { drawPlugin, plainPlugin } from './email-blocks/plugin.ts';
import { drawPreformatted, plainPreformatted } from './email-blocks/preformatted.ts';
import { boxGroups, withGroup, type Row } from './email-blocks/section.ts';
import { drawSocial, plainSocial } from './email-blocks/social.ts';
import { drawSpacer, hideSpacers } from './email-blocks/spacer.ts';
import { drawTable, plainTable } from './email-blocks/table.ts';
import {
  fieldId,
  fieldInText,
  isOwnLink,
  wholeLink,
  leavesOf,
  stylesOf,
  nest,
  startOf,
  textOf,
  emailWidth,
  utmTags,
  type Content,
  type Cover,
  type EmailStyle,
  type FieldPart,
  type Leaf,
  type List,
  type Branch,
  type Part,
  type Person,
  type PluginBlock,
  type Problem,
  type Section,
  type Utm,
  type Quote,
  type Line,
} from './email-content.ts';
import { scopeCss, type Home, type ScopeOptions } from './email-css.ts';
import {
  backgroundIn,
  colourOf,
  originOf,
  ownLook,
  resolve,
  resolveEmail,
  type Final,
  type Group,
  type Style,
  type Theme,
} from './email-style.ts';
import { nowCalled } from './old-fields.ts';
import { findOwnProblems, pluginBlocksIn, reasonOf, type PluginBlocks } from './plugin-blocks.ts';
import { sure } from './sure.ts';
import { tagLink } from './utm.ts';
import { joinAddress, webAddress } from './web-address.ts';

/** A part of an email in MJML. */
export interface Node {
  tagName: string;
  attributes?: Record<string, string>;
  children?: Node[];
  /** HTML, for the elements with text. */
  content?: string;
}

// These packages have no types, and are made for `require`.
const require = createRequire(import.meta.url);
const mjml: (
  email: Node | string,
  options: object,
) => Promise<{ html: string; errors: { line: number; message: string; tagName: string }[] }> =
  require('mjml-core').default;
const preset: object = require('mjml-preset-core');

/**
 * HTML or plain text in pieces, with the places for what differs for each person in between. So an
 * email is only made once, and not again for everyone who gets it.
 */
export type Pieces = (string | Pick<FieldPart, 'field' | 'fallback'> | WebLink)[];

/**
 * A link to a website. It is a place of its own, so whoever sends the email can put another address
 * there that counts clicks. The same link has the same number in the HTML and in the plain text.
 */
export interface WebLink {
  number: number;
  /** As someone wrote it, without the UTM tags. */
  address: Pieces;
  utm: Utm;
}

/** Says what comes in the place of a field. */
export type FillField = (part: Pick<FieldPart, 'field' | 'fallback'>) => string;

export type Put = (part: Pick<FieldPart, 'field' | 'fallback'>) => string;
/** Gives a link to a website its place. Another link stays as it is. */
export type PutLink = (link: string) => string;

const baseOptions = {
  // A wrapper in a wrapper gives good HTML, but MJML only allows it when that is asked for. It is
  // there for a group in the box around everything.
  presets: [
    preset,
    {
      components: [MjCover],
      dependencies: {
        ...{ 'mj-wrapper': ['mj-wrapper'], 'mj-column': ['mj-cover'] },
        'mj-cover': ['mj-section'],
      },
    },
  ],
  // So a file on the server never ends up in an email.
  ignoreIncludes: true,
  // Without this, MJML can load fonts from another company.
  fonts: {},
};
/** With the components of plugins, which can be in a column. */
function optionsFor(plugins?: PluginBlocks) {
  const components = (plugins?.components() ?? []) as { componentName?: string }[];
  if (!components.length) {
    return baseOptions;
  }
  const names = components.flatMap(({ componentName }) => componentName ?? []);
  const own = { components, dependencies: { 'mj-column': names } };
  return { ...baseOptions, presets: [...baseOptions.presets, own] };
}

/** A theme with what is in its theme.css. */
export type Look = Theme & { css?: string };

/** What is known about the pictures in an email. One that is not in here is left out. */
export interface Media {
  /** The address of this Vocator, for in front of the path of a picture. */
  publicUrl: string;
  pictures: Map<string, { path: string; width: number; height: number }>;
  /** The blocks of plugins. One that is not in here is left out. */
  plugins?: PluginBlocks;
}
const noMedia: Media = { publicUrl: '', pictures: new Map() };

/** Gmail leaves out all CSS at the top of an email when it is more than this, in bytes. */
export const mostHeadCss = 16 * 1024;

export interface Warning {
  problem: 'head-css';
  size: number;
  most: number;
}

/** What is not wrong, but does not work everywhere. */
function findWarnings(html: string): Warning[] {
  // Gmail does not see what is only for Outlook.
  const styles = html
    .replace(/<!--\[if (?!!mso)[^]*?<!\[endif\]-->/g, '')
    .matchAll(/<style\b[^>]*>([^]*?)<\/style/gi);
  const size = [...styles].reduce((sum, [, css]) => sum + Buffer.byteLength(sure(css)), 0);
  return size > mostHeadCss ? [{ problem: 'head-css', size, most: mostHeadCss }] : [];
}

/** Makes the HTML and the plain text. What is unfinished in a draft is left out. */
export async function render(content: Content, theme: Look = ownLook, media = noMedia) {
  // Nobody can write this in an email, because it is different every time.
  const mark = crypto.randomUUID();
  const places: Pieces = [];
  const put: Put = ({ field, fallback }) => `${mark}:${places.push({ field, fallback }) - 1};`;
  /** Cuts the result at the marks. */
  const cut = (made: string): Pieces =>
    made
      .split(new RegExp(`${mark}:(\\d+);`))
      .map((piece, index) => (index % 2 ? sure(places[Number(piece)]) : piece))
      .filter((piece) => piece !== '');
  const utm = Object.fromEntries(
    utmTags.flatMap((tag) => (content.utm?.[tag]?.trim() ? [[tag, content.utm[tag].trim()]] : [])),
  );
  const links: { link: string; place: string }[] = [];
  const putLink: PutLink = (link) => {
    const [, whole] = link.match(wholeLink) ?? [];
    if (whole) {
      return put({ field: whole, fallback: '' });
    }
    // In code, the merge tags are places already.
    const filled = link.replace(fieldInText, (_, field: string, fallback = '') =>
      put({ field, fallback: fallback.trim() }),
    );
    const address = cut(filled);
    if (!isWebLink(link) && !websiteIn(address)) {
      return link;
    }
    const number = links.length + 1;
    const place = `${mark}:${places.push({ number, address, utm }) - 1};`;
    links.push({ link, place });
    return place;
  };

  if (content.mjml !== undefined) {
    const { html: made } = await compile(content.mjml, put, media.plugins);
    const html = placeLinks(hideSpacers(made), putLink);
    const warnings = findWarnings(html);
    return { html: cut(html), plain: cut(toPlain(html)), warnings, leftOut: [] as string[] };
  }
  // One mistake in a block of a plugin would leave no email at all, so such a block is left out.
  const leftOut = new Set(
    (await findPluginProblems(content, media.plugins, 'drawing')).map(({ at }) => at),
  );
  // MJML gets a tree and no text to read, so nothing that someone writes can become a tag of MJML.
  const { html: made } = await mjml(
    withDefaults(toTree(content, theme, put, escape, media, leftOut)),
    {
      ...optionsFor(media.plugins),
      validationLevel: 'strict',
    },
  );
  const html = placeLinks(hideSpacers(withHeights(made, media)), putLink);
  // The links come in the same order as in the HTML.
  const left = [...links];
  const sameLink: PutLink = (link) => {
    const at = left.findIndex((other) => other.link === link);
    return at < 0 ? putLink(link) : sure(left.splice(at, 1)[0]).place;
  };
  const plain = leavesOf(content.blocks)
    .filter(({ id }) => !leftOut.has(id))
    .map((block) => {
      if (block.type === 'line') {
        return '---';
      }
      if (block.type === 'spacer') {
        return '';
      }
      if (block.type === 'text') {
        const lines = block.lines.map(({ text }) => plainRich(text, put, sameLink));
        return lines.filter(Boolean).join('\n\n');
      }
      if (block.type === 'list') {
        return plainList(block, put, sameLink);
      }
      if (block.type === 'quote') {
        return plainQuote(block, put, sameLink);
      }
      if (block.type === 'image' || block.type === 'video') {
        return plainImage(block, sameLink);
      }
      if (block.type === 'gallery') {
        return plainGallery(block, sameLink);
      }
      // What is in it comes after it.
      if (block.type === 'cover') {
        return '';
      }
      const rich = (parts: Part[]) => plainRich(parts, put, sameLink);
      if (block.type === 'table') {
        return plainTable(block, rich);
      }
      if (block.type === 'details') {
        return plainDetails(block, rich);
      }
      if (block.type === 'preformatted') {
        return plainPreformatted(block, put);
      }
      if (block.type === 'social') {
        return plainSocial(block, sameLink);
      }
      // Only pages have one.
      if (block.type === 'menu' || block.type === 'form') {
        return '';
      }
      if (block.type === 'plugin') {
        return plainPlugin(block, sure(media.plugins), rich, sameLink);
      }
      const text = write(block.text, put);
      if (block.type !== 'button') {
        return text;
      }
      return [text, sameLink(goodLink(block) ?? '')].filter(Boolean).join(': ');
    })
    .filter(Boolean)
    .join('\n\n');
  return {
    ...{ html: cut(html), plain: cut(plain), warnings: findWarnings(html) },
    /** The ids of blocks that a plugin could not draw. */
    leftOut: [...leftOut],
  };
}

/**
 * What is wrong with the blocks of plugins. With `drawing`, only what keeps a block out of the email,
 * so not what someone still has to fill in.
 */
export async function findPluginProblems(
  { blocks, mjml: code }: Pick<Content, 'blocks' | 'mjml'>,
  plugins?: PluginBlocks,
  only?: 'drawing',
): Promise<Problem[]> {
  // The blocks behind code are not in the email.
  if (code !== undefined) {
    return [];
  }
  const found = pluginBlocksIn(blocks).map(async (block) => {
    const problems = findOwnProblems(block, plugins);
    const serious = problems.filter(({ problem }) => problem !== 'own');
    if (serious.length) {
      return serious;
    }
    const detail = await tryPlugin(block, sure(plugins));
    if (detail) {
      return [{ at: block.id, problem: 'broken' as const, detail }];
    }
    return only ? [] : problems;
  });
  return (await Promise.all(found)).flat();
}

/** Makes an email of only this block, and says what went wrong. */
async function tryPlugin(block: PluginBlock, plugins: PluginBlocks) {
  const tools: Tools = {
    ...{ put: () => 'x', safe: escape, rightToLeft: false, theme: ownLook },
    ...{ css: collectCss(ownLook, []), media: { ...noMedia, plugins } },
    rows: () => [],
  };
  try {
    const children = [{ tagName: 'mj-column', children: [draw(block, [], tools)].flat() }];
    const body = { tagName: 'mj-body', children: [{ tagName: 'mj-section', children }] };
    const options = { ...optionsFor(plugins), validationLevel: 'strict' };
    await mjml(withDefaults({ tagName: 'mjml', children: [body] }), options);
    plainPlugin(block, plugins, String, (link) => link);
  } catch (error) {
    console.error(`The block ${block.plugin}/${block.block} of a plugin has a mistake.`, error);
    return reasonOf(error);
  }
}

/** The blocks as MJML, for someone who goes on in code. A field is a tag there, as in a link. */
export async function toMjml(content: Content, theme: Look = ownLook, media = noMedia) {
  const problems = await findPluginProblems(content, media.plugins, 'drawing');
  const leftOut = new Set(problems.map(({ at }) => at));
  const put: Put = ({ field, fallback }) =>
    `{{${field}${fallback.trim() && `|${inCode(fallback)}`}}}`;
  const draw = ({ tagName, attributes = {}, children, content }: Node, space: string): string => {
    const start = `${space}<${tagName}${Object.entries(attributes)
      .map(([name, value]) => ` ${name}="${value}"`)
      .join('')}`;
    if (children?.length) {
      return `${start}>\n${children.map((child) => draw(child, `${space}  `)).join('\n')}\n${space}</${tagName}>`;
    }
    return content ? `${start}>${content}</${tagName}>` : `${start} />`;
  };
  const code = draw(toTree(content, theme, put, inCode, media, leftOut), '');
  // `inCode` makes braces safe, but in an address they are a field.
  return `${code.replace(/ href="[^"]*"/g, (link) => link.replace(safeField, '{{$1$2}}').replace(/(\{\{[\w:.-]+)&#124;/g, '$1|'))}\n`;
}

/** `fieldInText` after `inCode`. */
const safeField = new RegExp(
  `&#123;&#123;\\s*(${fieldId})\\s*(&#124;(?:(?!&#12[35];)[^"])*)?&#125;&#125;`,
  'g',
);

/** What is wrong in the MJML that someone wrote. */
export async function findMistake(
  { mjml }: Content,
  plugins?: PluginBlocks,
): Promise<string | undefined> {
  if (!mjml?.trim()) {
    return;
  }
  const { errors } = await compile(mjml, () => 'x', plugins);
  return errors[0];
}

/** Code can be unfinished at any moment, so a mistake is an answer and not an error. */
async function compile(code: string, put: Put, plugins?: PluginBlocks) {
  const marked = code.replace(fieldInText, (_, field: string, fallback = '') =>
    put({ field, fallback: decode(fallback).trim() }),
  );
  try {
    const { html, errors } = await mjml(marked, {
      ...optionsFor(plugins),
      validationLevel: 'soft',
    });
    return { html, errors: errors.map(({ line, message }) => `Line ${line}: ${message}`) };
  } catch (error) {
    return { html: '', errors: [error instanceof Error ? error.message : String(error)] };
  }
}

export const write = (parts: Part[], put: Put, change = (text: string) => text) =>
  parts
    .map((part) => (part.type === 'text' ? change(part.text) : put(part)))
    .join('')
    .replaceAll('\r\n', '\n')
    .trim();

/** Text with its good links. Parts that follow each other with the same link are one link. */
export function byLink(parts: Part[]) {
  const groups: { link?: string; parts: Part[] }[] = [];
  for (const part of parts) {
    const link = part.link === undefined ? undefined : goodLink({ link: part.link });
    const last = groups.at(-1);
    if (last && last.link === link) {
      last.parts.push(part);
    } else {
      groups.push({ link, parts: [part] });
    }
  }
  return groups;
}

/** Text with its formatting and links, as HTML. */
const writeRich = (
  parts: Part[],
  { put, safe, theme }: Pick<Tools, 'put' | 'safe' | 'theme'>,
  linkColor = 'inherit',
) =>
  byLink(parts)
    .map(({ link, parts }) => {
      const html = parts
        .map((part) => {
          const text = part.type === 'text' ? part.text.replaceAll('\r\n', '\n') : '';
          let html = part.type === 'text' ? breaks(safe(text)) : put(part);
          if (part.italic) {
            html = `<em>${html}</em>`;
          }
          if (part.strike) {
            html = `<s>${html}</s>`;
          }
          if (part.underline) {
            html = `<u>${html}</u>`;
          }
          if (part.bold) {
            html = `<strong>${html}</strong>`;
          }
          // Around the rest, so the lines get the colour as well.
          const color = colourOf(theme, part.color);
          return color ? `<span style="color:${color}">${html}</span>` : html;
        })
        .join('');
      return link ? `<a href="${safe(link)}" style="color:${linkColor}">${html}</a>` : html;
    })
    .join('');

/** Text for the plain version, with the address behind every link. */
const plainRich = (parts: Part[], put: Put, putLink: PutLink) =>
  byLink(parts)
    .map(({ link, parts }) => {
      const words = parts.map((part) => (part.type === 'text' ? part.text : put(part))).join('');
      if (!link) {
        return words;
      }
      const place = putLink(link);
      return link === words ? place : `${words} (${place})`;
    })
    .join('')
    .trim();

/** What stands before an item of a list. */
const numberAt = ({ reversed }: List, first: number, index: number) =>
  reversed ? first - index : first + index;

function plainList(list: List, put: Put, putLink: PutLink) {
  const write = (branches: Branch[], space: string, first: number): string[] =>
    branches.flatMap(({ text, items }, index) => {
      const number = space ? index + 1 : numberAt(list, first, index);
      const words = plainRich(text, put, putLink).replaceAll('\n', `\n${space}  `);
      const line = `${space}${list.ordered ? `${number}.` : '-'} ${words}`;
      return [...(words ? [line] : []), ...write(items, `${space}   `, 1)];
    });
  return write(nest(list.items), '', startOf(list)).join('\n');
}

const cell = ' > table > tbody > tr > td';
/** Where MJML puts styles that are not on the element with the class of a block. */
const homes: Home[] = [
  {
    props: /^(color|font|letter-spacing|line-height|text-)/,
    ways: [
      ['text', ' > div'],
      ['list', ' > div'],
      ['quote', ' > div'],
      ['quote', ' > div > table > tr > td'],
      ['quote', ' > div > table > tbody > tr > td'],
      ['heading', ' > div'],
      ['heading', ' > div > *'],
      ['button', `${cell} > *`],
      ['table', ' > table'],
      ['preformatted', ' > div'],
      ['details', ' > div'],
      ['social', ' a'],
      ['plugin', ' > div'],
      ['plugin', ' > table'],
    ],
  },
  {
    props: /^background|radius$/,
    ways: [
      ['email', ' > div'],
      ['columns', ' > table'],
      ['columns', cell],
      ['section', ' > table'],
      ['section', cell],
    ],
  },
  { props: /^(padding|border(?!.*radius))/, ways: [['columns', cell]], moves: true },
  { props: /^(padding|border(?!.*radius))/, ways: [['section', cell]], moves: true },
  // The space between columns is inside the element with the class, so nothing can stay there.
  { props: /^(background|padding|border)/, ways: [['column', cell]], moves: true },
];

/** Each different set of options takes time, and no real email has this many. */
const mostOptions = 100;

/** The classes and the CSS of one email: first of the theme, then the options, then its own. */
function collectCss(look: Look, all: ReturnType<typeof stylesOf>) {
  const theme = scopeCss(look.css ?? '', 'v-email', { homes, fontSize: look.sizes.m });
  const own = all.some((style) => style?.css?.trim());
  const used = Boolean(theme.inline || theme.head || own);
  const parts = { options: [] as string[], custom: [] as string[], head: [theme.head] };
  let count = 0;
  /** Blocks with the same options share their CSS, so a long email stays quick to make. */
  const shared = new Map<string, string>();
  return {
    used,
    /**
     * Gives an element its classes. `options` is what someone chose, for when a theme has CSS. The
     * number is made here and not from the id, so blocks with the same id never share CSS.
     */
    add(
      kind: string,
      { classes = [], css = '' }: Style = {},
      options = '',
      fontSize?: number,
    ): Record<string, string> {
      if (!used) {
        return classes.length ? { 'css-class': classes.join(' ') } : {};
      }
      const name = kind === 'email' ? 'v-email' : `v-${++count}`;
      const more: ScopeOptions = { homes, kind, fontSize };
      // Without CSS of a theme, there is nothing to win from.
      const weight = theme.inline || theme.head ? theme.weight + 1 : 0;
      let option = shared.get(kind + options);
      if (weight && options && !option && shared.size < mostOptions) {
        option = `v-o${shared.size + 1}`;
        const { inline } = scopeCss(options, option, { ...more, weight });
        if (!inline) {
          option = '';
        }
        shared.set(kind + options, option);
        parts.options.push(inline);
      }
      // Without this, a table has no round corners.
      if (/^(column|section)/.test(kind) && (css || classes.length)) {
        parts.options.push(scopeCss('& > table{border-collapse:separate}', name).inline);
      }
      const made = scopeCss(css, name, { ...more, weight: weight + 1 });
      parts.custom.push(made.inline);
      parts.head.push(made.head);
      return {
        'css-class': [...new Set([name, `v-${kind}`, option, ...classes])]
          .filter(Boolean)
          .join(' '),
      };
    },
    styles(): Node[] {
      const inline = [theme.inline, ...parts.options, ...parts.custom].filter(Boolean).join('\n');
      const head = parts.head.filter(Boolean).join('\n');
      return [
        ...(inline
          ? [{ tagName: 'mj-style', attributes: { inline: 'inline' }, content: inline }]
          : []),
        ...(head ? [{ tagName: 'mj-style', content: head }] : []),
      ];
    },
  };
}
type Css = ReturnType<typeof collectCss>;

const writeBox = (
  { background, border, borderRadius, padding }: Partial<Final>,
  rightToLeft: boolean,
) =>
  only({
    'background-color': background,
    border: border && writeBorder(border),
    'border-radius': borderRadius !== undefined && px(borderRadius),
    padding: padding && writeSides(padding, rightToLeft),
  });

function plainQuote({ lines, by }: Quote, put: Put, putLink: PutLink) {
  const words = lines.map(({ text }) => plainRich(text, put, putLink)).filter(Boolean);
  const quote = words.join('\n\n').replace(/^/gm, '> ').replace(/ +$/gm, '');
  return [...(words.length ? [quote] : []), ...(by?.trim() ? [by.trim()] : [])].join('\n');
}

/** The whole email as MJML. `safe` makes text fit to put in HTML. */
function toTree(
  { subject, preview, blocks, style }: Content,
  theme: Look,
  put: Put,
  safe: (text: string) => string,
  media: Media,
  /** The blocks of plugins that do not work. */
  leftOut: ReadonlySet<string> = new Set(),
): Node {
  const leaves = leavesOf(blocks);
  const direction = readsRightToLeft([...subject, ...leaves.flatMap(textOf)]) ? 'rtl' : 'ltr';
  const rightToLeft = direction === 'rtl';
  const css = collectCss(theme, stylesOf(blocks, style));
  // What puts styles into the elements reads braces as code, and would skip what is in between.
  const inlines = css.used || leaves.some(isWide);
  const text = inlines ? inCode : safe;
  const tools: Tools = {
    ...{ put, safe: text, rightToLeft, theme, email: style, css, media },
    rows: (blocks, groups) =>
      rowsOf(
        blocks.map((block) => ({ block })),
        groups,
      ).map(({ children, attributes }) => ({
        tagName: 'mj-section',
        attributes: { direction, padding: '0', ...attributes },
        children,
      })),
  };

  /** The look of a group, and of that only what someone chose. */
  const lookOf = (groups: Group[], kind: 'section' | 'columns' | 'column', own?: Style) => {
    const final = resolve(theme, style, groups, { type: kind, style: own });
    const { inner } = final;
    const box = writeBox(final, rightToLeft);
    const options = `&{${writeCss(box)}}${inner ? `&${cell} > table{${writeCss(writeBox(inner, rightToLeft))}}` : ''}`;
    return { final, box, class: css.add(kind, own, options) };
  };
  const column = (blocks: Leaf[], width?: string, more = {}, groups: Group[] = []): Node => ({
    tagName: 'mj-column',
    attributes: { direction, ...(width && { width }), ...more },
    children: blocks.flatMap((block) => (leftOut.has(block.id) ? [] : draw(block, groups, tools))),
  });

  /** Blocks under each other share a row, and columns have a row of their own. */
  function rowsOf(blocks: ReturnType<typeof withGroup>, outside: Group[] = []) {
    const rows: Row[] = [];
    let last: Section | undefined;
    let open: Node | undefined;
    for (const { block, group } of blocks) {
      // What is in a synced pattern takes its place before this, unless the pattern is gone.
      if (block.type === 'pattern') {
        continue;
      }
      const around: Group[] = group ? [{ kind: 'section', style: group.style }] : outside;
      if (group !== last) {
        open = undefined;
      }
      last = group;
      if (block.type !== 'columns') {
        if (leftOut.has(block.id)) {
          continue;
        }
        if (open) {
          sure(open.children).push(...[draw(block, around, tools)].flat());
        } else {
          rows.push({ group, children: [(open = column([block], undefined, {}, around))] });
        }
        continue;
      }
      open = undefined;
      const { final, box, class: name } = lookOf(around, 'columns', block.style);
      const whole = block.columns.reduce((sum, { width }) => sum + width, 0);
      const equal = block.columns.every(({ width }) => width === sure(block.columns[0]).width);
      const row: Group = { kind: 'columns', style: block.style };
      rows.push({
        group,
        attributes: {
          ...box,
          ...name,
          ...(final.gap && { gutter: px(final.gap) }),
          ...(final.reverse && { direction: rightToLeft ? 'ltr' : 'rtl' }),
        },
        children: block.columns.map(({ width, style: own, blocks }) => {
          const { final: look, box, class: name } = lookOf([...around, row], 'column', own);
          const { inner } = look;
          const more = {
            ...box,
            // MJML only has a second box in a column with padding. CSS counts on that box too.
            ...((inner || name['css-class']) && { padding: box.padding ?? '0px' }),
            ...(inner &&
              Object.fromEntries(
                Object.entries(writeBox(inner, rightToLeft)).map(([name, value]) => [
                  `inner-${name}`,
                  value,
                ]),
              )),
            ...(final.verticalAlign && { 'vertical-align': final.verticalAlign }),
            ...name,
          };
          return column(blocks, equal ? undefined : `${(width / whole) * 100}%`, more, [
            ...around,
            row,
            { kind: 'column', style: own, share: width / whole },
          ]);
        }),
      });
    }
    return rows;
  }

  const email = resolveEmail(theme, style);
  const { background, contentBackground, width, padding, border, borderRadius } = email;
  const body = css.add('email', style, style?.background && `&{background-color:${background}}`);

  const sections = boxGroups(rowsOf(withGroup(blocks)), direction, ({ style }) => {
    const { box, class: name } = lookOf([], 'section', style);
    return { ...box, ...name };
  });
  if (!sections.length) {
    sections.push({ children: [column([])] });
  }

  // One box around everything, for when the space around the blocks is not only above and below.
  const boxed =
    border ||
    borderRadius ||
    padding.start ||
    padding.end ||
    sections.some(({ attributes = {} }) =>
      ['background-color', 'padding', 'border', 'border-radius'].some((name) => name in attributes),
    );
  const behind = contentBackground !== background && { 'background-color': contentBackground };
  const made = sections.map(({ tagName = 'mj-section', children, attributes }, index): Node => {
    const [top, bottom] = [
      index ? 0 : padding.top,
      index < sections.length - 1 ? 0 : padding.bottom,
    ];
    const around = boxed ? '0' : `${px(top)} 0 ${px(bottom)}`;
    return {
      tagName,
      attributes: { direction, ...(!boxed && behind), padding: around, ...attributes },
      children,
    };
  });
  return {
    tagName: 'mjml',
    attributes: { dir: direction },
    children: [
      {
        tagName: 'mj-head',
        children: [
          { tagName: 'mj-title', content: write(subject, put, text) },
          { tagName: 'mj-preview', content: write(preview, put, text) },
          // Without this, only the text of a wide button is a link.
          ...(leaves.some(isWide)
            ? [
                {
                  tagName: 'mj-style',
                  attributes: { inline: 'inline' },
                  content: '.v-full a { display: block !important }\n',
                },
              ]
            : []),
          // Outlook on Windows adds half an inch to each level of a list.
          ...(leaves.some(({ type }) => type === 'list')
            ? [
                {
                  tagName: 'mj-raw',
                  content: `<!--[if mso]><style>.v-items{margin-${rightToLeft ? 'right' : 'left'}:-24px !important}</style><![endif]-->`,
                },
              ]
            : []),
          ...css.styles(),
        ],
      },
      {
        tagName: 'mj-body',
        attributes: {
          'background-color': background,
          ...(width !== emailWidth.standard && { width: px(width) }),
          ...body,
        },
        children: boxed
          ? [
              {
                tagName: 'mj-wrapper',
                attributes: {
                  direction,
                  ...writeBox({ padding, border, borderRadius }, rightToLeft),
                  ...behind,
                },
                children: made,
              },
            ]
          : made,
      },
    ],
  };
}

/** Plain text from the HTML of someone who wrote the email in code. */
const toPlain = (html: string) =>
  decode(
    html
      .replace(/<!--[^]*?-->|<(head|style|script|title)\b[^]*?<\/\1>/gi, '')
      // MJML hides the preview line in here.
      .replace(/<div style="display:none[^]*?<\/div>/i, '')
      .replace(/\s+/g, ' ')
      .replace(
        /<a\b(?:"[^"]*"|'[^']*'|[^<>"'])*?\shref="([^"]*)"(?:"[^"]*"|'[^']*'|[^<>"'])*>(.*?)<\/a>/gi,
        (_, link, words) => (words.replace(/<[^>]*>/g, '').trim() ? `${words} (${link})` : ''),
      )
      .replace(/<br\b[^>]*>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<\/(p|h[1-6]|table|ul|ol|div)>/gi, '\n\n')
      .replace(/<[^>]*>/g, ''),
  )
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** Fills in the places for one person. */
export const fill = (
  pieces: Pieces,
  person: Person | FillField,
  change = (text: string) => text,
  /** Where a link to a website goes. */
  linkTo: (link: WebLink) => string = (link) => addressOf(link, person),
): string =>
  pieces
    .map((piece) => {
      if (typeof piece === 'string') {
        return piece;
      }
      if ('address' in piece) {
        return change(linkTo(piece));
      }
      if (typeof person === 'function') {
        return change(person(piece));
      }
      return change(person[nowCalled(piece.field)]?.trim() || piece.fallback);
    })
    .join('');

/** The merge tag that says to which website an address goes, if it starts with one. */
export function websiteIn([first, second]: Pieces) {
  const isField = typeof first === 'object' && 'field' in first && !isOwnLink(first.field);
  const isGood = second === undefined || (typeof second === 'string' && /^[/?#]/.test(second));
  return isField && isGood ? first : undefined;
}

/**
 * Where a link goes for one person, with the UTM tags. When a merge tag says to which website, what
 * this person has there is checked. Without a good address, the link goes to the default one.
 */
export function addressOf({ address, utm }: WebLink, person: Person | FillField): string {
  const website = websiteIn(address);
  if (!website) {
    return tagLink(fill(address, person, encodeURIComponent), utm);
  }
  const { field, fallback } = website;
  const start = webAddress(fill([{ field, fallback: '' }], person)) ?? webAddress(fallback);
  const rest = fill(address.slice(1), person, encodeURIComponent);
  return start ? tagLink(joinAddress(start, rest), utm) : '';
}

export const fillHtml = (
  pieces: Pieces,
  person: Person | FillField,
  linkTo?: (link: WebLink) => string,
): string => fill(pieces, person, escape, linkTo);

/** Leaves every field as its merge tag, for a preview that is not about anyone. */
export const asTag: FillField = ({ field, fallback }) =>
  `{{${nowCalled(field)}${fallback && `|${fallback}`}}}`;

/** An address that someone wrote, with its merge tags as places. */
export function piecesOf(address: string): Pieces {
  // Every third one is what comes before a tag. The others are its field and its fallback.
  const parts = address.split(fieldInText);
  return parts.flatMap((part, index): Pieces => {
    if (index % 3 === 0) {
      return part ? [part] : [];
    }
    const fallback = (parts[index + 1] ?? '').trim();
    return index % 3 === 1 ? [{ field: part, fallback }] : [];
  });
}

/**
 * The name of a link: its address with the merge tags. It is the same for everyone who got the email,
 * so it never has the value of a field in it.
 */
export const linkName = ({ address }: Pick<WebLink, 'address'>) => fill(address, asTag);

/** All links to websites in it, each number once. */
export const linksIn = ({ html, plain }: { html: Pieces; plain: Pieces }): WebLink[] =>
  [...html, ...plain].filter((piece) => typeof piece === 'object' && 'address' in piece);

/** The ids of all fields in it, also those in links. */
export const fieldsIn = (pieces: Pieces): string[] =>
  pieces.flatMap((piece) => {
    if (typeof piece === 'string') {
      return [];
    }
    return 'address' in piece ? fieldsIn(piece.address) : [nowCalled(piece.field)];
  });

/** The subject for one person, always on one line. */
export const fillSubject = (subject: Part[], person: Person) =>
  fill(
    subject.map((part) => (part.type === 'text' ? part.text : part)),
    person,
  )
    .replace(/\s+/g, ' ')
    .trim();

export const escape = (text: string) =>
  text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const names: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};
/** The opposite of `escape`. */
export const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,6}));/gi, (all, number, hex, name) => {
    if (name) {
      return names[name] ?? all;
    }
    const code = number ? Number(number) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** Braces that someone wrote themselves are not a field. */
const inCode = (text: string) =>
  escape(text).replace(/[{}|]/g, (character) => `&#${character.charCodeAt(0)};`);

const isWebLink = (link: string) => /^https?:/i.test(link);

/** Gives every link in the finished HTML its place, however someone wrote it in code. */
const placeLinks = (html: string, putLink: PutLink) =>
  html.replace(
    /<(a|area)\b((?:"[^"]*"|'[^']*'|[^<>"'])*?)\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+))/gi,
    (_, tag, before, double, single, bare) =>
      `<${tag}${before} href="${escape(putLink(decode(double ?? single ?? bare).trim()))}"`,
  );

/** Whether the first letter is of a language that is written from right to left. */
function readsRightToLeft(parts: Part[]) {
  const text = parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
  const letter = text.match(/\p{L}/u)?.[0] ?? '';
  return /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u.test(letter);
}

const isWide = (block: Leaf) => block.type === 'button' && block.style?.width === 'full';

export interface Tools {
  put: Put;
  safe: (text: string) => string;
  rightToLeft: boolean;
  theme: Look;
  email?: EmailStyle;
  css: Css;
  media: Media;
  /** What is in a cover, as sections of MJML. */
  rows: (blocks: Cover['blocks'], groups: Group[]) => Node[];
}

/** What a block in `email-blocks/` needs to draw itself. */
export interface Drawing extends Tools {
  final: Final;
  /** The typography, as attributes of MJML. */
  words: Record<string, string>;
  /** The space around the block and what is behind it, as attributes of MJML. */
  box: Record<string, string>;
  /** `left`, `right` or `center`. */
  side: Record<NonNullable<Style['align']>, string>;
  /** The colour behind the text. */
  surface: string;
  pixelsHigh: string;
  html: (parts: Part[]) => string;
  /** Text without formatting and links. */
  plain: (parts: Part[]) => string;
  /** The typography and the space that someone chose, as CSS. */
  chosen: string;
  around: string;
}

/**
 * Draws one block as MJML, with its own style and what it gets from the groups around it and the
 * theme.
 */
function draw(block: Leaf, groups: Group[], tools: Tools): Node | Node[] {
  const { put, safe, rightToLeft, theme, email, css } = tools;
  const final = resolve(theme, email, groups, block);
  const { color, linkColor, fontSize, lineHeight, letterSpacing, bold, italic } = final;
  const [start, end] = rightToLeft ? ['right', 'left'] : ['left', 'right'];
  const align = sure({ start, end, center: 'center' }[final.align]);
  /** Their `background` is of what is inside. */
  const isFilled = block.type === 'button' || block.type === 'social';

  /** The options in CSS, but only those that someone chose, so they win from the CSS of a theme. */
  const choose = (properties: Partial<Record<keyof Style, Record<string, string>>>) =>
    Object.entries(properties)
      .filter(([key]) => originOf(theme, email, groups, block, key as keyof Style) !== 'theme')
      .map(([, css]) => writeCss(css))
      .join('');
  const font: Partial<Record<keyof Style, Record<string, string>>> = {
    color: { color },
    font: { 'font-family': final.font },
    fontSize: { 'font-size': px(fontSize) },
    lineHeight: { 'line-height': String(Math.round(lineHeight * 1000) / 1000) },
    letterSpacing: { 'letter-spacing': px(letterSpacing ?? 0) },
    bold: { 'font-weight': bold ? '700' : '400' },
    italic: { 'font-style': italic ? 'italic' : 'normal' },
    underline: { 'text-decoration': final.underline ? 'underline' : 'none' },
    uppercase: { 'text-transform': final.uppercase ? 'uppercase' : 'none' },
  };
  const padding = writeSides(sure(final.padding), rightToLeft);
  const behind = isFilled ? final.containerBackground : final.background;
  const around = choose({
    padding: { padding },
    [isFilled ? 'containerBackground' : 'background']: { background: behind ?? 'none' },
  });
  const box = only({
    // MJML has this one itself.
    padding: padding !== '10px 25px' && padding,
    'container-background-color': behind,
  });
  const words = only({
    'font-family': final.font,
    'font-size': px(fontSize),
    'font-style': italic && 'italic',
    'letter-spacing': letterSpacing !== undefined && px(letterSpacing),
    'text-decoration': final.underline && 'underline',
    'text-transform': final.uppercase && 'uppercase',
  });
  const pixelsHigh = px(Math.round(fontSize * lineHeight));
  const own = (): Drawing => ({
    ...tools,
    ...{ final, words, box, pixelsHigh, around },
    side: { start: sure(start), end: sure(end), center: 'center' },
    surface:
      final.background ??
      backgroundIn(theme, email, groups) ??
      resolveEmail(theme, email).contentBackground,
    html: (parts) => writeRich(parts, tools, linkColor),
    plain: (parts) => breaks(write(parts, put, safe)),
    chosen: choose({ ...font, align: { 'text-align': align } }),
  });

  switch (block.type) {
    case 'image':
    case 'video': {
      const classes = css.add(block.type, block.style, `&{${around}}`);
      return drawImage(block, final, tools, {
        ...{ padding: '10px 25px', align },
        ...box,
        ...classes,
      });
    }
    case 'gallery':
      return drawGallery(block, final, groups, tools, {
        ...box,
        ...css.add('gallery', block.style, `&{${around}}`),
      });
    case 'cover':
      return drawCover(block, final, groups, tools, css.add('cover', block.style));
    case 'table':
      return drawTable(block, own());
    case 'preformatted':
      return drawPreformatted(block, own());
    case 'details':
      return drawDetails(block, own());
    case 'social':
      return drawSocial(block, own());
    case 'menu':
    case 'form':
      return [];
    case 'plugin':
      return tools.media.plugins ? drawPlugin(block, tools.media.plugins, own()) : [];
    case 'heading': {
      const level = block.level ?? 1;
      const chosen = choose({ ...font, align: { 'text-align': align } });
      const weight = bold ? '' : ';font-weight:400';
      return {
        tagName: 'mj-text',
        attributes: {
          ...{ ...words, color, align, 'line-height': pixelsHigh, ...box },
          ...(!bold && { 'font-weight': '400' }),
          ...css.add('heading', block.style, `&{${around}${chosen}}`, fontSize),
        },
        // Outlook on Windows does not know `inherit`, and gives each level a size of its own.
        content: `<h${level} style="margin:0;font-size:${px(fontSize)};line-height:${pixelsHigh}${weight}">${breaks(write(block.text, put, safe))}</h${level}>`,
      };
    }
    case 'text':
    case 'list': {
      const chosen = choose({ ...font, align: { 'text-align': align } });
      const html = (parts: Part[]) => writeRich(parts, tools, linkColor);
      const link = linkColor && choose({ linkColor: { color: linkColor } });
      const isList = block.type === 'list';
      const options = `&{${around}${chosen}}& p,& ul,& ol,& li{${chosen}}& a{${link ?? ''}}`;
      return {
        tagName: 'mj-text',
        attributes: {
          ...{ ...words, color, align, 'line-height': pixelsHigh, ...box },
          ...(bold && { 'font-weight': '700' }),
          ...css.add(block.type, block.style, options, fontSize),
        },
        content: isList ? drawList(block, html, sure(start)) : paragraphs(block.lines, html),
      };
    }
    case 'quote': {
      const chosen = choose({ ...font, align: { 'text-align': align } });
      const link = linkColor && choose({ linkColor: { color: linkColor } });
      const inside = paragraphs(block.lines, (parts) => writeRich(parts, tools, linkColor));
      return {
        tagName: 'mj-text',
        attributes: {
          ...{ ...words, color, align, 'line-height': pixelsHigh, ...box },
          ...(bold && { 'font-weight': '700' }),
          ...css.add(
            'quote',
            block.style,
            `&{${around}${chosen}}& blockquote,& blockquote p{${chosen}}& a{${link ?? ''}}`,
            fontSize,
          ),
        },
        content: drawQuote(block, inside, safe, {
          ...{ start: sure(start), side: align, color },
          words: {
            ...words,
            color,
            'line-height': pixelsHigh,
            ...(bold && { 'font-weight': '700' }),
          },
        }),
      };
    }
    case 'button': {
      const link = goodLink(block);
      const { background, border, borderRadius, height } = final;
      const inside = sure(final.innerPadding);
      const wide = isWide(block);
      // The width of the text is what stays, and that cannot be less than nothing.
      const least = inside.start + inside.end + 2 * (border?.width ?? 0) + 1;
      const width = wide
        ? '100%'
        : typeof final.width === 'number' && px(Math.max(final.width, least));
      const colour = choose({
        background: { background: sure(background) },
        borderRadius: { 'border-radius': px(sure(borderRadius)) },
      });
      const edge = choose({ border: { border: border ? writeBorder(border) : 'none' } });
      const room = choose({ innerPadding: { padding: writeSides(inside, rightToLeft) } });
      const classes = css.add(
        'button',
        block.style,
        `&{${around}}&${cell}{${colour}${edge}}&${cell} > *{${colour}${room}${choose(font)}}`,
        fontSize,
      )['css-class'];
      return {
        tagName: 'mj-button',
        attributes: {
          ...{ ...words, 'font-weight': bold ? '700' : '400', align },
          ...{ color, 'background-color': sure(background), ...box },
          ...{
            'inner-padding': writeSides(inside, rightToLeft),
            'border-radius': px(sure(borderRadius)),
          },
          ...{ 'line-height': `${Math.round(lineHeight * 100)}%` },
          ...only({ width, height: height !== undefined && px(height) }),
          ...(border && { border: writeBorder(border) }),
          ...only({ 'css-class': [wide && 'v-full', classes].filter(Boolean).join(' ') }),
          ...(link && { href: safe(link) }),
        },
        content: write(block.text, put, safe),
      };
    }
    case 'spacer':
      return drawSpacer(block, {
        ...writeBox({ border: final.border }, rightToLeft),
        ...box,
        ...css.add('spacer', block.style, `&{${around}}`),
      });
    case 'line': {
      const { width: thick, style, color } = sure(final.border);
      const width = final.width === 'full' ? '100%' : final.width && px(final.width);
      const options = choose({
        border: { 'border-top': `${px(thick)} ${style} ${color}` },
        width: { width: width || '100%' },
      });
      return {
        tagName: 'mj-divider',
        attributes: {
          ...{ 'border-width': px(thick), 'border-color': color, 'border-style': style, align },
          ...only({ width: width || undefined }),
          ...box,
          ...css.add('line', block.style, `&{${around}}& > p{${options}}`),
        },
      };
    }
  }
}

/**
 * A real list, so a screen reader says how many items there are. Outlook on Windows only takes the
 * space at the side from `margin`. Gmail and Outlook do not know `reversed`, so a list that counts
 * down has the number at every item.
 */
const paragraphs = (lines: Line[], html: (parts: Part[]) => string) =>
  lines
    .map(({ text }, index) => `<p style="margin:${index ? 16 : 0}px 0 0">${html(text)}</p>`)
    .join('');

/**
 * In a table, because Outlook only draws the line and the space around it at a cell. Text in a table
 * does not get its look from around the table there, so the cell has it too.
 */
function drawQuote(
  { look, by }: Quote,
  inside: string,
  safe: (text: string) => string,
  {
    start,
    side,
    color,
    words,
  }: { start: string; side: string; color: string; words: Record<string, string> },
) {
  const line = `3px solid ${color}`;
  // The softer colour is only sure to be readable next to the usual one.
  const soft = color === colourOf(ownLook, sure(ownLook.style).color) ? '#595959' : color;
  const cell =
    look === 'pull'
      ? `border-top:${line};border-bottom:${line};padding:16px 0`
      : `border-${start}:${line};padding-${start}:16px`;
  const name = by?.trim();
  return (
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>` +
    `<td align="${side}" style="${cell};${writeCss(words)}"><blockquote style="margin:0">${inside}</blockquote>${
      name
        ? `<p style="margin:8px 0 0;font-size:14px;line-height:22px;color:${soft}">${safe(name)}</p>`
        : ''
    }</td></tr></table>`
  );
}

function drawList(list: List, html: (parts: Part[]) => string, side: string) {
  const tag = list.ordered ? 'ol' : 'ul';
  const first = startOf(list);
  const write = (branches: Branch[], inside: boolean): string => {
    const start = list.ordered && !inside && !list.reversed && first !== 1;
    const items = branches.map(({ text, items }, index) => {
      const value =
        list.ordered && list.reversed && !inside ? ` value="${numberAt(list, first, index)}"` : '';
      return `<li${value} style="margin:0 0 4px">${html(text)}${items.length ? write(items, true) : ''}</li>`;
    });
    return `<${tag} class="v-items"${start ? ` start="${first}"` : ''} style="margin:${inside ? '4px' : 0} 0 0;margin-${side}:24px;padding:0">${items.join('')}</${tag}>`;
  };
  return write(nest(list.items), false);
}

/** MJML expects every part to be there. */
const withDefaults = ({ attributes = {}, children = [], ...node }: Node): Node => ({
  ...node,
  attributes,
  children: children.map(withDefaults),
});
