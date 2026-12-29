import { goodLink, px, writeCss } from '../email-attributes.ts';
import type { Gallery } from '../email-content.ts';
import type { Node, PutLink, Tools } from '../email-render.ts';
import { resolve, resolveEmail, type Final, type Group } from '../email-style.ts';
import { heightOf, nothing, plainImage } from './image.ts';

/** How wide a block can be, in pixels. Outlook on Windows only listens to a width in pixels. */
function roomOf(groups: Group[], { theme, email }: Tools) {
  const inside = (room: number, { padding, border }: Pick<Final, 'padding' | 'border'>) =>
    room - (padding?.start ?? 0) - (padding?.end ?? 0) - 2 * (border?.width ?? 0);
  const whole = resolveEmail(theme, email);
  let room = inside(whole.width, whole);
  let gap = 0;
  groups.forEach(({ kind, style, share = 1 }, index) => {
    const look = resolve(theme, email, groups.slice(0, index), { type: kind, style });
    room = inside(room * share - gap, look) - 2 * (look.inner?.border?.width ?? 0);
    gap = look.gap ?? 0;
  });
  return room;
}

/**
 * Pictures in a table. It has as many next to each other on a phone, only smaller. For something
 * else, an email needs CSS that not every program reads.
 */
export function drawGallery(
  { pictures, perRow }: Gallery,
  final: Final,
  groups: Group[],
  tools: Tools,
  attributes: Record<string, string>,
): Node {
  const { media, safe, rightToLeft } = tools;
  const { gap = 0, borderRadius, padding } = final;
  const there = pictures.flatMap((picture) => {
    const found = media.pictures.get(picture.picture);
    return found ? [{ ...picture, found }] : [];
  });
  if (!there.length) {
    return nothing;
  }
  const room = roomOf(groups, tools) - (padding?.start ?? 0) - (padding?.end ?? 0);
  const width = Math.max(1, Math.floor((room - gap * (perRow - 1)) / perRow));
  const look = writeCss({
    ...{ display: 'block', width: '100%', height: 'auto', border: '0', outline: 'none' },
    ...{ 'text-decoration': 'none', 'font-size': '13px' },
    ...(borderRadius && { 'border-radius': px(borderRadius) }),
  });

  const cells = there.map(({ found, alt = '', link = '' }) => {
    const src = safe(media.publicUrl + found.path);
    const img = `<img src="${src}" alt="${safe(alt.trim())}" width="${width}" height="${heightOf(found, width)}" style="${look}">`;
    const good = goodLink({ link });
    return good ? `<a href="${safe(good)}" target="_blank">${img}</a>` : img;
  });
  const between = gap ? `<td width="${gap}" style="width:${px(gap)};font-size:0"></td>` : '';
  const rows = Array.from({ length: Math.ceil(cells.length / perRow) }, (_, row) => {
    const top = row && gap ? `padding-top:${px(gap)};` : '';
    const inRow = Array.from({ length: perRow }, (_, index) => cells[row * perRow + index] ?? '');
    return `<tr>${inRow
      .map((cell) => `<td valign="top" style="${top}vertical-align:top">${cell}</td>`)
      .join(between)}</tr>`;
  });
  const direction = rightToLeft ? ' dir="rtl"' : '';
  return {
    tagName: 'mj-text',
    // For an alt text that shows in the place of its picture.
    attributes: { color: final.color, 'font-family': final.font, ...attributes },
    content: `<table role="presentation"${direction} width="100%" border="0" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse">${rows.join('')}</table>`,
  };
}

export const plainGallery = ({ pictures }: Gallery, putLink: PutLink) =>
  pictures
    .map((picture) => plainImage(picture, putLink))
    .filter(Boolean)
    .join('\n');
