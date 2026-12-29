import type { BlockLook, MjmlNode, WriteText } from '@vocator/plugin-kit/server';

import { breaks, only, px, writeSides } from '../email-attributes.ts';
import { isGoodLink, Parts, type Part, type PluginBlock } from '../email-content.ts';
import type { Drawing, Node, PutLink } from '../email-render.ts';
import type { PluginBlocks } from '../plugin-blocks.ts';
import { sure } from '../sure.ts';

/** The elements of MJML that can have space around them and something behind them. */
const boxed = [
  ...['mj-accordion', 'mj-button', 'mj-divider', 'mj-image', 'mj-social', 'mj-spacer'],
  ...['mj-table', 'mj-text'],
];

/**
 * What the plugin makes of its block. Vocator adds the space, the background and the text style that
 * someone chose. Of more elements under each other, only the first and the last have the space above
 * and below.
 */
export function drawPlugin(block: PluginBlock, plugins: PluginBlocks, own: Drawing): Node[] {
  const { final, safe, side, rightToLeft, css } = own;
  const known = plugins.find(block);
  if (!known) {
    return [];
  }
  const { color, linkColor, font, fontSize, lineHeight, align } = final;
  const made = known.draw(known.settings.parse(block.settings), {
    text: writerOf((text) => breaks(safe(text)), own.html),
    link: (link) => (isGoodLink(link.trim()) ? safe(link.trim()) : undefined),
    look: {
      ...{ color, linkColor: linkColor ?? color, font, fontSize },
      ...{
        lineHeight: Math.round(fontSize * lineHeight),
        align: side[align] as BlockLook['align'],
        rightToLeft,
      },
      background: own.surface,
    },
  });
  const nodes = [made].flat().map((node) => tidy(node, safe));
  const classes = css.add('plugin', block.style, `&{${own.around}${own.chosen}}`, fontSize);
  const { top, end, bottom, start } = sure(final.padding);
  return nodes.map((node, index) => {
    const name = [classes['css-class'], node.attributes?.['css-class']].filter(Boolean).join(' ');
    if (!boxed.includes(node.tagName)) {
      return node;
    }
    const padding = {
      top: index ? 0 : top,
      end,
      bottom: index < nodes.length - 1 ? 0 : bottom,
      start,
    };
    const isText = node.tagName === 'mj-text' || node.tagName === 'mj-table';
    const { color: _, ...words } = own.words;
    return {
      ...node,
      attributes: {
        ...(node.tagName !== 'mj-spacer' && { align: side[align] }),
        ...(isText && { ...words, color, 'line-height': own.pixelsHigh }),
        ...(node.tagName === 'mj-text' && final.bold && { 'font-weight': '700' }),
        ...(node.tagName === 'mj-button' && { 'font-family': font, 'font-size': px(fontSize) }),
        padding: writeSides(padding, rightToLeft),
        ...only({ 'container-background-color': final.background }),
        ...node.attributes,
        ...only({ 'css-class': name }),
      },
    };
  });
}

/** The same for people who only see text. */
export function plainPlugin(
  block: PluginBlock,
  plugins: PluginBlocks,
  rich: (parts: Part[]) => string,
  putLink: PutLink,
) {
  const known = plugins.find(block);
  if (!known) {
    return '';
  }
  const link = (link: string) => (isGoodLink(link.trim()) ? putLink(link.trim()) : undefined);
  const text = writerOf((text) => text, rich);
  return known.plain(known.settings.parse(block.settings), { text, link }).trim();
}

/** Writes a text, or parts with merge tags. Parts that are not right are left out. */
const writerOf =
  (write: (text: string) => string, writeParts: (parts: Part[]) => string): WriteText =>
  (text) => {
    if (typeof text === 'string') {
      return write(text);
    }
    const { data } = Parts.safeParse(text);
    return data ? writeParts(data) : '';
  };

/** Makes every attribute safe, so a plugin cannot forget it. */
const tidy = (
  { tagName, attributes = {}, children, content }: MjmlNode,
  safe: (text: string) => string,
): Node => ({
  tagName,
  attributes: Object.fromEntries(
    Object.entries(attributes).flatMap(([name, value]) => {
      if (value === undefined) {
        return [];
      }
      if (name === 'href' && !isGoodLink(String(value).trim())) {
        return [];
      }
      return [[name, safe(String(value).trim())]];
    }),
  ),
  ...(children && { children: children.map((child) => tidy(child, safe)) }),
  ...(content !== undefined && { content }),
});
