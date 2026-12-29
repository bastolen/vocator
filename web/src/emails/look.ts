import { useEffect, useState, type CSSProperties } from 'react';

import { api } from '@vocator/plugin-kit/screen';

import {
  leavesOf,
  type Block,
  type Content,
  type Leaf,
  type Part,
} from '../../../server/src/email-content.ts';
import { scopeCss, type Home } from '../../../server/src/email-css.ts';
import {
  Colour,
  ownLook,
  type Final,
  type FinalBorder,
  type Group,
  type Style,
  type Theme,
} from '../../../server/src/email-style.ts';
import { sure } from '../sure.ts';
import { find, inOrder, isColumns, isGroup, partsOf, pathTo, type Step } from './blocks.ts';

/** How the editor shows an email. The values are the same as in email-render.ts. */

/** A theme with what is in its theme.css. */
export type Look = Theme & { css?: string };

/** The look of the theme that an email has. Until it is here, that of Vocator itself. */
export function useLook(id?: string) {
  const [found, setFound] = useState<{ id: string; look: Look; deleted: boolean }>();
  useEffect(() => {
    if (!id) {
      return;
    }
    let current = true;
    api<{ theme: Theme; css: string; deleted: boolean }>(`/themes/${id}`).then(
      ({ theme, css, deleted }) => current && setFound({ id, look: { ...theme, css }, deleted }),
      // The next save says it when there is no connection.
      () => {},
    );
    return () => void (current = false);
  }, [id]);
  const now = found && found.id === id ? found : undefined;
  return { look: now?.look ?? (ownLook as Look), deleted: Boolean(now?.deleted) };
}

/** The groups around a block or a column, from the outside to the inside. */
export const groupsOf = (blocks: Block[], step: Step): Group[] =>
  pathTo(blocks, step)
    .slice(0, -1)
    .map(({ id, column }) => {
      const { block } = sure(find(blocks, id));
      if (block.type === 'cover') {
        return { kind: 'cover', style: block.style, align: block.align };
      }
      const kind = isGroup(block) ? 'section' : column === undefined ? 'columns' : 'column';
      const style =
        column !== undefined && isColumns(block) ? block.columns[column]?.style : block.style;
      return { kind, style };
    });

/** Changes a style. What nobody chose is not kept. */
export function mergeStyle<Any extends object>(
  style: Any | undefined,
  change: Partial<Any>,
): Any | undefined {
  const all = Object.entries({ ...style, ...change }).filter(([, value]) => value !== undefined);
  return all.length ? (Object.fromEntries(all) as Any) : undefined;
}

const line = (border?: FinalBorder) =>
  border?.width ? `${border.width}px ${border.style} ${border.color}` : undefined;

const space = (sides?: Final['padding']): CSSProperties | undefined =>
  sides && {
    paddingBlock: `${sides.top}px ${sides.bottom}px`,
    paddingInline: `${sides.start}px ${sides.end}px`,
  };

/** The box around something. */
export const boxCss = ({
  background,
  border,
  borderRadius,
  padding,
}: Partial<Pick<Final, 'background' | 'border' | 'borderRadius' | 'padding'>>): CSSProperties => ({
  background,
  border: line(border),
  borderRadius,
  ...space(padding),
});

/** The text in a block. Its links take `--link`. */
export const textCss = (final: Final) =>
  ({
    '--link': final.linkColor ?? 'inherit',
    color: final.color,
    fontFamily: final.font,
    fontSize: final.fontSize,
    lineHeight: `${Math.round(final.fontSize * final.lineHeight)}px`,
    letterSpacing: final.letterSpacing,
    fontWeight: final.bold ? 700 : 400,
    fontStyle: final.italic ? 'italic' : undefined,
    textDecoration: final.underline ? 'underline' : undefined,
    textTransform: final.uppercase ? 'uppercase' : undefined,
    textAlign: final.align,
  }) as CSSProperties;

const homes: Home[] = [
  { props: /^(color|font|letter-spacing|line-height|text-)/, ways: [['button', ' > *']] },
];

/** The class of a block, a column or the email on the canvas. */
const nameOf = (id: string, column?: number) =>
  `v-c-${id}${column === undefined ? '' : `-${column}`}`;

export const classesOf = (kind: string, id: string, style?: Style, column?: number) =>
  [nameOf(id, column), `v-${kind}`, ...(style?.classes ?? [])].join(' ');

/** `position` could put something over the screens of Vocator, outside the email. */
const stay = (css: string) => css.replace(/(?<=[{;] )(position|z-index): [^;]*;/g, '');

/**
 * The CSS of the theme, the email and its blocks. It reaches what is in the email, and nothing that
 * belongs to the editor. What has a mistake in it is left out, as in the email itself.
 */
export function canvasCss({ blocks, style }: Pick<Content, 'blocks' | 'style'>, look: Look) {
  const own = { weight: 3, homes };
  const parts: string[] = [];
  const add = (css: string | undefined, name: string, kind: string, weight = own.weight) => {
    if (!css?.trim()) {
      return;
    }
    const { inline, head } = scopeCss(css, name, { ...own, weight, kind });
    parts.push(inline, head);
  };
  add(look.css, 'v-email', 'email', 1);
  add(style?.css, 'v-email', 'email', 2);
  for (const block of inOrder(blocks)) {
    add(block.style?.css, nameOf(block.id), block.type);
    if (!isColumns(block)) {
      continue;
    }
    block.columns.forEach(({ style }, index) => add(style?.css, nameOf(block.id, index), 'column'));
  }
  // In a scope, the email itself has another name.
  const css = stay(parts.filter(Boolean).join('\n')).replace(/\.v-email(?![\w-])/g, ':scope');
  return css && `@scope (.v-email) to (.v-tools) {\n${css}\n}`;
}

/** The colours of a theme for the canvas, so words can have one by its name. */
export const colorNames = ({ colors }: Look) =>
  Object.fromEntries(
    [...ownLook.colors, ...colors].map(({ key, value }) => [`--v-color-${key}`, value]),
  ) as CSSProperties;

/** A name that the theme does not have gives no colour, as in the email itself. */
export const cssColor = (color: string) =>
  color.startsWith('#') ? color : `var(--v-color-${color})`;

export const isColor = (color?: string) => Colour.safeParse(color).success;

/** Colours that someone picked, and not from a theme. They stay when the theme changes. */
export function customColors({ blocks, style }: Pick<Content, 'blocks' | 'style'>) {
  const found = new Set<string>();
  const look = (value: unknown): void => {
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)) {
      found.add(value);
    } else if (typeof value === 'object' && value) {
      Object.values(value).forEach(look);
    }
  };
  for (const all of [style, ...allStyles(blocks)]) {
    look({ ...all, css: undefined });
  }
  for (const { color } of leavesOf(blocks).flatMap(partsOf)) {
    look(color);
  }
  return [...found];
}

const allStyles = (blocks: Block[]) =>
  inOrder(blocks).flatMap((block) => [
    block.style,
    ...(isColumns(block) ? block.columns.map(({ style }) => style) : []),
  ]);

/** Puts colours of a theme in the place of colours that someone picked. */
export function replaceColors<Any extends Pick<Content, 'blocks' | 'style'>>(
  content: Any,
  by: Record<string, string>,
): Any {
  const swap = <Any>(value: Any): Any => {
    if (typeof value === 'string') {
      return ((by[value] as Any) ?? value) as Any;
    }
    if (Array.isArray(value) || typeof value !== 'object' || !value) {
      return value;
    }
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, key === 'css' ? one : swap(one)]),
    ) as Any;
  };
  const inParts = (parts: Part[]) =>
    parts.map((part) => (part.color ? { ...part, color: by[part.color] ?? part.color } : part));
  const inLines = <Line extends { text: Part[] }>(lines: Line[]) =>
    lines.map((line) => ({ ...line, text: inParts(line.text) }));
  const inText = (block: Leaf): Leaf => {
    if (block.type === 'list') {
      return { ...block, items: inLines(block.items) };
    }
    if (block.type === 'table') {
      return { ...block, rows: block.rows.map((row) => row.map(inParts)) };
    }
    return 'lines' in block ? { ...block, lines: inLines(block.lines) } : block;
  };
  const inBlock = <Any extends Block>(block: Any): Any => {
    const next = { ...block, ...(block.style && { style: swap(block.style) }) };
    if (isGroup(next)) {
      return { ...next, blocks: next.blocks.map(inBlock) };
    }
    if (next.type === 'cover') {
      return { ...next, blocks: next.blocks.map(inBlock) };
    }
    if (next.type === 'pattern') {
      return next;
    }
    if (!isColumns(next)) {
      return inText(next as Leaf) as typeof next;
    }
    const columns = next.columns.map((column) => ({
      ...column,
      ...(column.style && { style: swap(column.style) }),
      blocks: column.blocks.map(inBlock),
    }));
    return { ...next, columns };
  };
  return {
    ...content,
    ...(content.style && { style: swap(content.style) }),
    blocks: content.blocks.map(inBlock),
  };
}
