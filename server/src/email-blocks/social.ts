import { goodLink, only, px, writeCss, writeSides } from '../email-attributes.ts';
import type { Network, Social } from '../email-content.ts';
import type { Drawing, Node } from '../email-render.ts';
import { sure } from '../sure.ts';
import { iconPath, sizesOf } from './social-icon.ts';

/** The icons come from this Vocator. MJML would take them from its own website. */
export function drawSocial(block: Social, drawing: Drawing): Node {
  const { final, words, box, side, pixelsHigh, safe, rightToLeft, media, css } = drawing;
  const { named } = block;
  const { size, gap, toName } = sizesOf(block);
  const half = gap / 2;
  const { start, end, ...padding } = sure(final.padding);
  const { 'letter-spacing': spacing, 'text-transform': transform, ...allowed } = words;
  const extra = writeCss(only({ 'letter-spacing': spacing, 'text-transform': transform }));
  const src = (network: Network) =>
    safe(media.publicUrl + iconPath(network, sure(final.background)));
  return {
    tagName: 'mj-social',
    attributes: {
      ...{ ...allowed, color: final.color, align: side[final.align], 'line-height': pixelsHigh },
      ...{ ...box, ...(final.bold && { 'font-weight': '700' }) },
      // Every icon has half of the space at both sides, so the first one starts where a text does.
      padding: writeSides(
        { ...padding, start: Math.max(0, start - half), end: Math.max(0, end - half) },
        rightToLeft,
      ),
      ...{ 'icon-size': px(size), 'inner-padding': `4px ${px(half)}`, 'border-radius': '0px' },
      'text-padding': writeSides(
        { top: 0, end: half, bottom: 0, start: toName - half },
        rightToLeft,
      ),
      ...css.add(
        'social',
        block.style,
        `&{${drawing.around}}& a{${drawing.chosen}}`,
        final.fontSize,
      ),
    },
    children: block.links.map((one) => {
      const link = goodLink(one);
      const name = safe(one.name.trim());
      return {
        tagName: 'mj-social-element',
        attributes: { src: src(one.network), alt: name, ...(link && { href: safe(link) }) },
        ...(named && name && { content: extra ? `<span style="${extra}">${name}</span>` : name }),
      };
    }),
  };
}

export const plainSocial = ({ links }: Social, tag: (link: string) => string) =>
  links
    .flatMap((one) => {
      const link = goodLink(one);
      return link ? [[one.name.trim(), tag(link)].filter(Boolean).join(': ')] : [];
    })
    .join('\n');
