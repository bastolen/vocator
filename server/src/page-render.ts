import { createHash } from 'node:crypto';

import { breaks, goodLink, only, px, writeBorder, writeCss } from './email-attributes.ts';
import { typed } from './email-blocks/preformatted.ts';
import { iconPath, sizesOf } from './email-blocks/social-icon.ts';
import {
  fieldInText,
  isGoodLink,
  leavesOf,
  nest,
  standardMenu,
  standardOverlay,
  startOf,
  Parts,
  type Block,
  type Branch,
  type Columns,
  type Leaf,
  type Line,
  type Part,
  type Section,
} from './email-content.ts';
import { scopeCss, type Home } from './email-css.ts';
import { byLink, escape, write, type Look, type Pieces, type Put } from './email-render.ts';
import {
  backgroundIn,
  colourOf,
  fullBackground,
  mix,
  ownLook,
  resolve,
  resolvePage,
  type Final,
  type Group,
  type Style,
} from './email-style.ts';
import { directionOf, type PageContent } from './page-content.ts';
import { formScript, formsPath } from './page-forms.ts';
import { drawPageBlock, pluginPath } from './page-plugins.ts';
import { playPath } from './picture-limits.ts';
import { nameOf, type PluginBlocks } from './plugin-blocks.ts';
import { sure } from './sure.ts';

/**
 * Makes the HTML of a landing page. Emails go through MJML, because email programs only understand
 * old HTML. A browser does not need that, so a page has headings, lists and a layout of its own.
 *
 * All styles are in one `<style>` and never on an element. So the security policy can allow exactly
 * those styles by their hash, and nothing else that would ever end up in a page.
 */

export type PagePictures = Map<string, { path: string; width: number; height: number }>;

export interface MadePage {
  /** With places for what someone only knows during a visit, see `fillPage`. */
  html: Pieces;
  /** The hash of the styles, for the security policy. */
  styles: string;
  /** The blocks of plugins in it, such as `hello/countdown`. They say what else it may load. */
  plugins?: string[];
  /** Whether there is a form of Vocator in it, which has a script. */
  forms?: true;
}

/** Below this width, columns are under each other. */
const phone = '@media (max-width:599.98px)';

const base = [
  '*,*::before,*::after{box-sizing:border-box}',
  'html{color-scheme:light;-webkit-text-size-adjust:100%;text-size-adjust:100%}',
  'body{margin:0}',
  'main{margin:0 auto;overflow-wrap:break-word}',
  'h1,h2,h3,h4,h5,h6,p,ul,ol,figure,blockquote,pre,table{margin:0;padding:0;font:inherit;letter-spacing:inherit}',
  'a{color:inherit}',
  'img{display:block;max-width:100%;height:auto;border:0}',
  'a:focus-visible,summary:focus-visible,[tabindex]:focus-visible{outline:2px solid;outline-offset:2px}',
].join('');

/** The same as on the canvas of the editor, where a button has its text one element further in. */
const homes: Home[] = [
  { props: /^(color|font|letter-spacing|line-height|text-)/, ways: [['button', ' > *']] },
];

/** Elements with the same styles share a class. */
function createSheet({ css: ofTheme = '' }: Look) {
  const classes = new Map<string, string>();
  const custom: string[] = [];
  let count = 0;
  const add = (css: string | undefined, name: string, kind: string, weight = 3) => {
    if (!css?.trim()) {
      return;
    }
    const { inline, head } = scopeCss(css, name, { homes, weight, kind });
    custom.push(inline, head);
  };
  add(ofTheme, 'v-email', 'email', 1);
  return {
    /** Gives the class for these styles. `narrow` is what changes on a phone. */
    use(css: Record<string, string>, narrow: Record<string, string> = {}, more = '') {
      const [wide, small] = [writeCss(css), writeCss(narrow)];
      if (!wide && !small && !more) {
        return '';
      }
      const key = `${wide}|${small}|${more}`;
      const name = classes.get(key) ?? `v-s${classes.size + 1}`;
      classes.set(key, name);
      return name;
    },
    /** The names that the CSS of a theme and of a block can use. */
    named(kind: string, style: Style = {}) {
      const own = style.css?.trim() ? `v-${++count}` : '';
      add(style.css, own, kind);
      return [own, `v-${kind}`, ...(style.classes ?? [])];
    },
    /** The CSS of a plugin that is installed. It stays as it is, but cannot end the `<style>`. */
    addPlain: (css = '') => void custom.push(css.replaceAll('</', '<\\/')),
    addPage: (css?: string) => add(css, 'v-email', 'email', 2),
    write() {
      const rules = [...classes].map(([key, name]) => {
        const [wide, small, more] = key.split('|');
        return [
          wide && `.${name}{${wide}}`,
          small && `${phone}{.${name}{${small}}}`,
          more && `.${name}${more}`,
        ]
          .filter(Boolean)
          .join('');
      });
      return [base, ...rules, ...custom.filter(Boolean)].join('\n');
    },
  };
}

/** The blocks of plugins, and the ids of those that do not work. */
interface OwnBlocks {
  plugins: PluginBlocks;
  leftOut: ReadonlySet<string>;
}

interface Tools {
  sheet: ReturnType<typeof createSheet>;
  look: Look;
  page: PageContent;
  pictures: PagePictures;
  put: Put;
  /** An address, with places for the merge tags in it. */
  address: (link: string) => string;
  /** Browsers wait with pictures that nobody sees yet, but not with the first one. */
  loading: () => string;
  own?: OwnBlocks;
  /** The names of the blocks of plugins that are in the page. */
  used: Set<string>;
}

const classed = (...names: string[]) => {
  const all = [...new Set(names.filter(Boolean))].join(' ');
  return all && ` class="${all}"`;
};

/** The start and the end change sides by themselves in a language from right to left. */
const sides = (name: 'padding', space?: Final['padding']) =>
  space
    ? {
        [`${name}-block`]: `${px(space.top)} ${px(space.bottom)}`,
        [`${name}-inline`]: `${px(space.start)} ${px(space.end)}`,
      }
    : {};

const boxOf = ({
  background,
  border,
  borderRadius,
  padding,
}: Partial<Pick<Final, 'background' | 'border' | 'borderRadius' | 'padding'>>) => ({
  ...only({
    'background-color': background,
    border: border?.width ? writeBorder(border) : undefined,
    'border-radius': borderRadius ? px(borderRadius) : undefined,
  }),
  ...sides('padding', padding),
});

const typeOf = (final: Final) =>
  only({
    color: final.color,
    'font-family': final.font,
    'font-size': px(final.fontSize),
    'line-height': px(Math.round(final.fontSize * final.lineHeight)),
    'letter-spacing': final.letterSpacing !== undefined && px(final.letterSpacing),
    'font-weight': final.bold ? '700' : '400',
    'font-style': final.italic && 'italic',
    'text-decoration': final.underline && 'underline',
    'text-transform': final.uppercase && 'uppercase',
    'text-align': final.align,
  });

/** Text with its formatting and links. */
function rich(parts: Part[], { sheet, look, put, address }: Tools, linkColor?: string) {
  return byLink(parts)
    .map(({ link, parts }) => {
      const html = parts
        .map((part) => {
          let html =
            part.type === 'text' ? breaks(escape(part.text.replaceAll('\r\n', '\n'))) : put(part);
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
          const color = colourOf(look, part.color);
          return color ? `<span${classed(sheet.use({ color }))}>${html}</span>` : html;
        })
        .join('');
      const color = only({ color: linkColor });
      return link ? `<a href="${address(link)}"${classed(sheet.use(color))}>${html}</a>` : html;
    })
    .join('');
}

const paragraphs = (lines: Line[], tools: Tools, linkColor?: string) =>
  lines
    .map(({ text }, index) => {
      const space = tools.sheet.use(index ? { 'margin-top': '16px' } : {});
      return `<p${classed(space)}>${rich(text, tools, linkColor)}</p>`;
    })
    .join('');

/** Text without formatting. */
const plain = (parts: Part[], { put }: Tools) => breaks(write(parts, put, escape));

/** A picture, or nothing when someone deleted it. */
function drawPicture(
  { picture, alt = '', link = '' }: { picture?: string; alt?: string; link?: string },
  tools: Tools,
  look: Record<string, string>,
  { play, center }: { play?: boolean; center?: boolean } = {},
) {
  const found = tools.pictures.get(picture ?? '');
  if (!found) {
    return '';
  }
  const path = play ? playPath(found.path) : found.path;
  const img = `<img src="${escape(path)}" alt="${escape(alt.trim())}" width="${found.width}" height="${found.height}"${tools.loading()}${classed(tools.sheet.use(look))}>`;
  const good = goodLink({ link });
  if (!good) {
    return img;
  }
  const around = tools.sheet.use({
    ...{ display: 'inline-block', 'max-width': '100%', 'vertical-align': 'top' },
    ...(!center && { display: 'block' }),
  });
  return `<a href="${tools.address(good)}"${classed(around)}>${img}</a>`;
}

/** Draws one block of a page as HTML, and adds the CSS that it needs to the sheet. */
function drawLeaf(block: Leaf, groups: Group[], tools: Tools): string {
  const { sheet, look, page, pictures } = tools;
  const final = resolve(look, page.style, groups, block);
  const { color, linkColor, fontSize, border, borderRadius } = final;
  const inside = { ...boxOf(final), ...typeOf(final) };
  /** The element around it, with the space and the names for CSS. */
  const around = (html: string, css: Record<string, string> = inside) =>
    html && `<div${classed(...sheet.named(block.type, block.style), sheet.use(css))}>${html}</div>`;
  const space = { ...sides('padding', final.padding), 'text-align': final.align };

  switch (block.type) {
    case 'heading': {
      const words = plain(block.text, tools);
      const tag = `h${block.level ?? 1}`;
      return around(words && `<${tag}>${words}</${tag}>`);
    }
    case 'text':
      return around(paragraphs(block.lines, tools, linkColor));
    case 'list': {
      const tag = block.ordered ? 'ol' : 'ul';
      const first = startOf(block);
      const write = (branches: Branch[], deeper: boolean): string => {
        const start = block.ordered && !deeper && (first !== 1 || block.reversed);
        const item = classed(sheet.use({ 'margin-bottom': '4px' }));
        const items = branches.map(
          ({ text, items }) =>
            `<li${item}>${rich(text, tools, linkColor)}${items.length ? write(items, true) : ''}</li>`,
        );
        const look = sheet.use({
          'margin-inline-start': '24px',
          ...(deeper && { 'margin-top': '4px' }),
        });
        return `<${tag}${start ? ` start="${first}"${block.reversed ? ' reversed' : ''}` : ''}${classed(look)}>${items.join('')}</${tag}>`;
      };
      return around(write(nest(block.items), false));
    }
    case 'quote': {
      const line = `3px solid ${color}`;
      const edge = sheet.use(
        block.look === 'pull'
          ? { 'border-block': line, 'padding-block': '16px' }
          : { 'border-inline-start': line, 'padding-inline-start': '16px' },
      );
      // The softer colour is only sure to be readable next to the usual one.
      const soft = color === colourOf(ownLook, ownLook.style.color) ? '#595959' : color;
      const small = sheet.use({
        ...{ 'margin-top': '8px', 'font-size': '14px', 'line-height': '22px', color: soft },
      });
      const by = block.by?.trim();
      return around(
        `<figure${classed(edge)}><blockquote>${paragraphs(block.lines, tools, linkColor)}</blockquote>` +
          `${by ? `<figcaption${classed(small)}>${escape(by)}</figcaption>` : ''}</figure>`,
      );
    }
    case 'button':
      return around(drawButton(plain(block.text, tools), block.link, final, tools), {
        ...space,
        ...only({ 'background-color': final.containerBackground }),
      });
    case 'line': {
      const { width: thick, style, color } = sure(border);
      const { width } = final;
      const margins = { start: '0 auto', center: 'auto', end: 'auto 0' }[final.align];
      const rule = sheet.use({
        ...{ border: '0', 'border-top': `${px(thick)} ${style} ${color}`, margin: '0' },
        ...{ width: typeof width === 'number' ? px(width) : '100%', 'max-width': '100%' },
        'margin-inline': margins,
      });
      return around(`<hr${classed(rule)}>`, {
        ...sides('padding', final.padding),
        ...only({ 'background-color': final.background }),
      });
    }
    case 'spacer': {
      const css = { ...boxOf(final), height: px(block.height), 'box-sizing': 'content-box' };
      return `<div${classed(...sheet.named('spacer', block.style), sheet.use(css))}></div>`;
    }
    case 'image':
    case 'video': {
      const { width } = final;
      const img = drawPicture(
        block,
        tools,
        {
          display: 'inline-block',
          'vertical-align': 'top',
          ...only({
            width: width === 'full' ? '100%' : width !== undefined && px(width),
            border: border?.width ? writeBorder(border) : undefined,
            'border-radius': borderRadius ? px(borderRadius) : undefined,
          }),
        },
        { play: block.type === 'video', center: width !== 'full' },
      );
      return around(img, { ...space, ...only({ 'background-color': final.background }) });
    }
    case 'gallery': {
      const shown = block.pictures
        .map((picture) =>
          drawPicture(picture, tools, {
            width: '100%',
            ...only({ 'border-radius': borderRadius ? px(borderRadius) : undefined }),
          }),
        )
        .filter(Boolean);
      if (!shown.length) {
        return '';
      }
      const grid = sheet.use(
        {
          ...{ display: 'grid', gap: px(final.gap ?? 0), 'list-style': 'none' },
          'grid-template-columns': `repeat(${block.perRow},minmax(0,1fr))`,
        },
        block.perRow > 2 ? { 'grid-template-columns': 'repeat(2,minmax(0,1fr))' } : {},
      );
      // Without the role, Safari does not say that it is a list.
      return around(
        `<ul role="list"${classed(grid)}>${shown.map((one) => `<li>${one}</li>`).join('')}</ul>`,
      );
    }
    case 'cover': {
      const { background, height } = final;
      const { picture, overlay = standardOverlay } = block;
      const behind = pictures.get(picture ?? '');
      const [red, green, blue] = [1, 3, 5].map((at) =>
        parseInt(sure(background).slice(at, at + 2), 16),
      );
      const over = `rgba(${red},${green},${blue},${overlay / 100})`;
      const { style, align } = block;
      const html = drawAll(block.blocks, [...groups, { kind: 'cover', style, align }], tools);
      return around(`<div>${html}</div>`, {
        ...inside,
        ...{ display: 'grid', 'align-content': 'center', 'min-height': px(height ?? 0) },
        // Without it, a table or a long word makes the cover wider than the screen.
        'grid-template-columns': 'minmax(0,1fr)',
        ...(behind && {
          'background-image': `linear-gradient(${over},${over}),url(${behind.path})`,
          ...{ 'background-position': 'center', 'background-size': 'cover' },
        }),
      });
    }
    case 'table': {
      const surface =
        final.background ??
        backgroundIn(look, page.style, groups) ??
        resolvePage(look, page).contentBackground;
      const stripe = mix(surface, color, 0.06);
      const line = border?.width ? border : undefined;
      const { rows, aligns, headerRow, headerColumn, striped, caption } = block;
      const lines = rows.map((cells, row) => {
        const isHeader = Boolean(headerRow) && row === 0;
        const hasStripe = striped && !isHeader && (row - (headerRow ? 1 : 0)) % 2 === 1;
        const made = cells.map((parts, column) => {
          const empty = parts.every((part) => part.type === 'text' && !part.text.trim());
          // A header without a text says nothing, such as the one in the corner.
          const scope = empty
            ? undefined
            : isHeader
              ? 'col'
              : headerColumn && column === 0
                ? 'row'
                : undefined;
          const css = sheet.use({
            ...sides('padding', final.innerPadding),
            ...only({
              border: line && writeBorder(line),
              'border-bottom': isHeader && line && writeBorder({ ...line, width: line.width + 1 }),
              'background-color': hasStripe && stripe,
              'font-weight': scope || final.bold ? '700' : '400',
            }),
            'text-align': aligns?.[column] ?? final.align,
            'vertical-align': 'top',
          });
          const tag = scope ? 'th' : 'td';
          return `<${tag}${scope ? ` scope="${scope}"` : ''}${classed(css)}>${rich(parts, tools, linkColor)}</${tag}>`;
        });
        return `<tr>${made.join('')}</tr>`;
      });
      const head = headerRow ? lines.splice(0, 1) : [];
      const title = caption && plain(caption, tools);
      const above = sheet.use({ 'padding-bottom': '8px', 'text-align': 'start' });
      // On a phone only the table scrolls and not the page, also with the keyboard.
      return around(
        `<div tabindex="0"${classed(sheet.use({ 'overflow-x': 'auto' }))}>` +
          `<table${classed(sheet.use({ width: '100%', 'border-collapse': 'collapse', 'overflow-wrap': 'normal' }))}>${
            title ? `<caption${classed(above)}>${title}</caption>` : ''
          }${
            head.length ? `<thead>${head[0]}</thead>` : ''
          }${lines.length ? `<tbody>${lines.join('')}</tbody>` : ''}</table></div>`,
        // Its border is that of every cell.
        { ...boxOf({ ...final, border: undefined }), ...typeOf(final) },
      );
    }
    case 'preformatted': {
      const words = typed(block, tools.put, escape);
      return around(
        words && `<pre${classed(sheet.use({ 'white-space': 'pre-wrap' }))}>${words}</pre>`,
      );
    }
    case 'details': {
      const summary = plain(block.summary, tools);
      const text = paragraphs(block.lines, tools, linkColor);
      // Without a summary, a browser makes up a word of its own.
      if (!summary) {
        return around(text);
      }
      const title = sheet.use({ cursor: 'pointer', 'font-weight': '700' });
      return around(
        `<details${block.open ? ' open' : ''}><summary${classed(title)}>${summary}</summary>` +
          `<div${classed(sheet.use({ 'padding-top': '8px' }))}>${text}</div></details>`,
      );
    }
    case 'social': {
      const { size, gap, toName } = sizesOf(block);
      const links = block.links.map((one) => {
        const link = goodLink(one);
        const name = escape(one.name.trim());
        const icon = sheet.use({ width: px(size), height: px(size) });
        const inner = `<img src="${iconPath(one.network, sure(final.background))}" alt="${block.named ? '' : name}" width="${size}" height="${size}"${classed(icon)}>${
          block.named && name ? `<span>${name}</span>` : ''
        }`;
        const row = classed(
          sheet.use({
            ...{ display: 'inline-flex', 'align-items': 'center', gap: px(toName) },
            'text-decoration': 'none',
          }),
        );
        return `<li>${link ? `<a href="${tools.address(link)}"${row}>${inner}</a>` : `<span${row}>${inner}</span>`}</li>`;
      });
      if (!links.length) {
        return '';
      }
      const row = sheet.use({
        ...{ display: 'flex', 'flex-wrap': 'wrap', gap: `8px ${px(gap)}`, 'list-style': 'none' },
        'justify-content': final.align,
      });
      // Its `background` is that of the icons.
      const { 'background-color': _, ...rest } = inside;
      return around(`<ul role="list"${classed(row)}>${links.join('')}</ul>`, {
        ...rest,
        ...only({ 'background-color': final.containerBackground }),
        'font-size': px(fontSize),
      });
    }
    case 'menu': {
      const items = block.links.flatMap((one) => {
        const link = goodLink(one);
        const words = escape(one.text.trim());
        return link && words ? [{ link, words }] : [];
      });
      if (!items.length) {
        return '';
      }
      const title = escape(block.title?.trim() || standardMenu);
      const list = (row: Record<string, string>, anchor: Record<string, string>, narrow = {}) => {
        const css = classed(sheet.use({ 'text-decoration': 'none', ...anchor }));
        const lines = items.map(
          ({ link, words }) => `<li><a href="${tools.address(link)}"${css}>${words}</a></li>`,
        );
        const all = sheet.use({ 'list-style': 'none', ...row }, narrow);
        return `<ul role="list"${classed(all)}>${lines.join('')}</ul>`;
      };
      const inLink = {
        ...only({ color: linkColor }),
        // Large enough for a finger.
        ...{ display: 'inline-block', 'padding-block': '4px' },
      };
      const under = { display: 'flex', 'flex-direction': 'column', gap: '4px' };
      const wide = block.stacked
        ? under
        : {
            ...{ display: 'flex', 'flex-wrap': 'wrap', gap: '4px 24px' },
            'justify-content': final.align,
          };
      if (!block.folds) {
        return around(`<nav aria-label="${title}">${list(wide, inLink)}</nav>`);
      }
      // Both are in the page, and only one shows. A list that folds by itself needs no script.
      const button = sheet.use({ cursor: 'pointer', 'padding-block': '10px' });
      const folded = sheet.use({ display: 'none' }, { display: 'block' });
      return around(
        `<nav aria-label="${title}">${list(wide, inLink, { display: 'none' })}` +
          `<details${classed(folded)}><summary${classed(button)}>${title}</summary>` +
          `${list(under, { ...inLink, display: 'block', 'padding-block': '10px' })}</details></nav>`,
      );
    }
    case 'form': {
      if (!block.form) {
        return '';
      }
      const id = escape(block.form);
      const title = page.language === 'nl' ? 'Formulier' : 'Form';
      const css = sheet.use({ display: 'block', width: '100%', height: '800px', border: '0' });
      // The script puts the form right after itself, as on any website. Without scripts, the page of
      // the form is in a frame. That one cannot say how high it is, so it scrolls.
      return around(
        `<script defer src="${formScript}" data-vocator-form="${id}"></script>` +
          `<noscript><iframe src="${formsPath}${id}" title="${title}"${classed(css)}></iframe></noscript>`,
      );
    }
    case 'plugin': {
      const known = tools.own?.plugins.findPage(block);
      if (!known || sure(tools.own).leftOut.has(block.id)) {
        return '';
      }
      const rightToLeft = directionOf(page.language) === 'rtl';
      const [start, end] = rightToLeft
        ? (['right', 'left'] as const)
        : (['left', 'right'] as const);
      const html = drawPageBlock(block, known, {
        text: (text) => {
          const parts = Parts.safeParse(typeof text === 'string' ? [{ type: 'text', text }] : text);
          return parts.success ? plain(parts.data, tools) : '';
        },
        link: (link) => (isGoodLink(link.trim()) ? tools.address(link.trim()) : undefined),
        look: {
          ...{ color, linkColor: linkColor ?? color, font: final.font, fontSize, rightToLeft },
          lineHeight: Math.round(fontSize * final.lineHeight),
          align: { start, end, center: 'center' as const }[final.align],
          background:
            final.background ??
            backgroundIn(look, page.style, groups) ??
            resolvePage(look, page).contentBackground,
        },
      });
      if (!html.trim()) {
        return '';
      }
      const name = nameOf(block);
      if (!tools.used.has(name)) {
        sheet.addPlain(known.block.css);
      }
      tools.used.add(name);
      // The script of the plugin finds its blocks by this name.
      return around(`<div data-block="${escape(name)}">${html}</div>`);
    }
  }
}

function drawButton(words: string, to: string, final: Final, { sheet, address }: Tools) {
  if (!words) {
    return '';
  }
  const { width, height, background, border, borderRadius } = final;
  const css = sheet.use({
    ...typeOf(final),
    ...boxOf({ background, border, borderRadius, padding: final.innerPadding }),
    ...{ display: width === 'full' ? 'flex' : 'inline-flex', 'max-width': '100%' },
    ...{ 'align-items': 'center', 'justify-content': 'center', 'text-align': 'center' },
    ...only({
      'text-decoration': final.underline ? 'underline' : 'none',
      width: typeof width === 'number' && px(width),
      'min-height': height !== undefined && px(height),
    }),
  });
  const link = goodLink({ link: to });
  const inner = `<span>${words}</span>`;
  return link
    ? `<a href="${address(link)}"${classed(css)}>${inner}</a>`
    : `<span${classed(css)}>${inner}</span>`;
}

function drawColumns(block: Columns, groups: Group[], tools: Tools) {
  const { sheet, look, page } = tools;
  const final = resolve(look, page.style, groups, block);
  const { gap = 0, reverse, verticalAlign } = final;
  const row: Group = { kind: 'columns', style: block.style };
  const whole = block.columns.reduce((sum, { width }) => sum + width, 0);
  const columns = block.columns.map(({ width, style, blocks }) => {
    const own = resolve(look, page.style, [...groups, row], { type: 'column', style });
    const share = width / whole;
    const inGroups: Group[] = [...groups, row, { kind: 'column', style, share }];
    const inside = drawAll(blocks, inGroups, tools);
    const all = gap * (block.columns.length - 1);
    // A box is as high as what is in it, the same as in an email.
    const alone = !verticalAlign && (own.background || own.border?.width);
    const css = sheet.use(
      {
        ...boxOf(own),
        ...{ width: `calc((100% - ${px(all)})*${Math.round(share * 10_000) / 10_000})` },
        ...{ flex: 'none', 'min-width': '0' },
        ...(alone && { 'align-self': 'flex-start' }),
      },
      { width: '100%', ...(alone && { 'align-self': 'auto' }) },
    );
    const inner = own.inner
      ? `<div${classed(sheet.use(boxOf(own.inner)))}>${inside}</div>`
      : inside;
    return `<div${classed(...sheet.named('column', style), css)}>${inner}</div>`;
  });
  const css = sheet.use(
    {
      ...boxOf(final),
      ...{ display: 'flex', 'column-gap': px(gap) },
      ...(reverse && { 'flex-direction': 'row-reverse' }),
      ...(verticalAlign && {
        'align-items': { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[verticalAlign],
      }),
    },
    { 'flex-direction': 'column', ...(verticalAlign && { 'align-items': 'stretch' }) },
  );
  return `<div${classed(...sheet.named('columns', block.style), css)}>${columns.join('')}</div>`;
}

function drawSection(block: Section, tools: Tools) {
  const { sheet, look, page } = tools;
  const final = resolve(look, page.style, [], block);
  const around: Group[] = [{ kind: 'section', style: block.style }];
  const inside = drawAll(block.blocks, around, tools);
  const isFull = final.width === 'full';
  const css = isFull
    ? {
        ...boxOf({ padding: final.padding }),
        ...only({ 'border-image': final.background && fullBackground(final.background) }),
      }
    : boxOf(final);
  return `<div${classed(...sheet.named('section', block.style), sheet.use(css))}>${inside}</div>`;
}

/** What is in the page itself, a group, a column or a cover. */
const drawAll = (blocks: Block[], groups: Group[], tools: Tools): string =>
  blocks
    .map((block) =>
      block.type === 'section'
        ? drawSection(block, tools)
        : block.type === 'columns'
          ? drawColumns(block, groups, tools)
          : block.type === 'pattern'
            ? ''
            : drawLeaf(block, groups, tools),
    )
    .join('');

/** Makes the HTML. What is unfinished in a draft is left out. */
export function renderPage(
  page: PageContent,
  look: Look = ownLook,
  pictures: PagePictures = new Map(),
  own?: OwnBlocks,
): MadePage {
  // Nobody can write this in a page, because it is different every time.
  const mark = crypto.randomUUID();
  const places: Pieces = [];
  const put: Put = ({ field, fallback }) => `${mark}:${places.push({ field, fallback }) - 1};`;
  const cut = (made: string): Pieces =>
    made
      .split(new RegExp(`${mark}:(\\d+);`))
      .map((piece, index) => (index % 2 ? sure(places[Number(piece)]) : piece))
      .filter((piece) => piece !== '');
  const address = (link: string) => {
    const filled = link.replace(fieldInText, (_, field: string, fallback = '') =>
      put({ field, fallback: fallback.trim() }),
    );
    if (filled === link) {
      return escape(link);
    }
    return `${mark}:${places.push({ number: 0, address: cut(filled), utm: {} }) - 1};`;
  };
  let seen = 0;
  const sheet = createSheet(look);
  const used = new Set<string>();
  const tools: Tools = {
    ...{ sheet, look, page, pictures, put, address, own, used },
    loading: () => (seen++ ? ' loading="lazy" decoding="async"' : ''),
  };

  const { style, language } = page;
  sheet.addPage(style?.css);
  const whole = resolvePage(look, page);
  const { background, contentBackground, width, padding, border, borderRadius } = whole;
  const onBody = sheet.use({ 'background-color': background });
  const onMain = sheet.use({
    ...boxOf({ background: contentBackground, border, borderRadius, padding }),
    'max-width': px(width),
  });
  const inside = drawAll(page.blocks, [], tools);

  const title = escape(page.title.replace(/\s+/g, ' ').trim());
  const description = escape(page.description.replace(/\s+/g, ' ').trim());
  const shared = pictures.get(page.picture ?? '');
  const known = (field: string) => put({ field, fallback: '' });
  const meta = (kind: 'name' | 'property', name: string, value: string) =>
    value && `<meta ${kind}="${name}" content="${value}">`;
  const styles = sheet.write();
  const html = `<!doctype html>
<html lang="${language}" dir="${directionOf(language)}">
<head>
${[
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  `<title>${title}</title>`,
  meta('name', 'description', description),
  page.hidden && '<meta name="robots" content="noindex">',
  `<link rel="canonical" href="${known('page:url')}">`,
  meta('property', 'og:type', 'website'),
  meta('property', 'og:url', known('page:url')),
  meta('property', 'og:title', title),
  meta('property', 'og:description', description),
  ...(shared
    ? [
        meta('property', 'og:image', `${known('page:site')}${escape(shared.path)}`),
        meta('property', 'og:image:width', String(shared.width)),
        meta('property', 'og:image:height', String(shared.height)),
        meta('name', 'twitter:card', 'summary_large_image'),
      ]
    : []),
  `<style>${styles}</style>`,
  // One for every plugin, however many blocks it has. It waits until the page is there.
  ...new Set(
    [...used].flatMap((name) => {
      const { script, plugin } = sure(sure(own).plugins.findPage(name));
      return script ? `<script type="module" src="${pluginPath(plugin)}index.js"></script>` : [];
    }),
  ),
]
  .filter(Boolean)
  .join('\n')}
</head>
<body${classed(onBody)}>
<main${classed('v-email', onMain)}>
${inside}
</main>
</body>
</html>
`;
  return {
    html: cut(html),
    styles: `sha256-${createHash('sha256').update(styles).digest('base64')}`,
    ...(used.size && { plugins: [...used] }),
    ...(leavesOf(page.blocks).some((leaf) => leaf.type === 'form' && leaf.form) && {
      forms: true as const,
    }),
  };
}
