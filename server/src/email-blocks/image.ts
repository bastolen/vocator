import { goodLink, only, px, writeBorder } from '../email-attributes.ts';
import type { Image, Video } from '../email-content.ts';
import type { Media, Node, PutLink } from '../email-render.ts';
import type { Final } from '../email-style.ts';
import { playPath, withoutPlay } from '../media-address.ts';

/** For a block that has nothing to show yet. */
export const nothing: Node = { tagName: 'mj-raw' };

/**
 * A picture. That of a video has a play button drawn in it, so every email program that shows
 * pictures shows the button too.
 */
export function drawImage(
  block: Image | Video,
  { width, borderRadius, border }: Final,
  { media, safe }: { media: Media; safe: (text: string) => string },
  attributes: Record<string, string>,
): Node {
  const found = media.pictures.get(block.picture ?? '');
  if (!found) {
    return nothing;
  }
  const link = goodLink({ link: block.link ?? '' });
  const path = block.type === 'video' ? playPath(found.path) : found.path;
  return {
    tagName: 'mj-image',
    attributes: {
      ...attributes,
      src: safe(media.publicUrl + path),
      alt: safe(block.alt?.trim() ?? ''),
      ...only({
        href: link && safe(link),
        // MJML makes it smaller when there is less room.
        width: width !== 'full' && px(width ?? found.width),
        'border-radius': borderRadius !== undefined && px(borderRadius),
        border: border && writeBorder(border),
      }),
    },
  };
}

/** What someone reads in place of a picture, with the address behind it. */
export const plainImage = ({ alt, link }: { alt?: string; link?: string }, putLink: PutLink) =>
  [alt?.trim(), putLink(goodLink({ link: link ?? '' }) ?? '')].filter(Boolean).join(': ');

/**
 * MJML only writes a height that a phone would keep when the picture gets smaller. This writes it
 * where it only says how much room to keep free. It also keeps a border inside the width.
 */
export function withHeights(html: string, { pictures }: Media) {
  const byPath = new Map([...pictures.values()].map((picture) => [picture.path, picture]));
  return html.replace(/<img\b[^>]*>/g, (img) => {
    const found = byPath.get(withoutPlay(img.match(/\/media\/[\w.-]+/)?.[0] ?? ''));
    const width = Number(img.match(/\swidth="(\d+)"/)?.[1]);
    if (!found || !width) {
      return img;
    }
    return (
      img
        .replace('height="auto"', `height="${heightOf(found, width)}"`)
        // Otherwise the border sticks out at the side.
        .replace(/style="(?=[^"]*border:[1-9])/, 'style="box-sizing:border-box;')
    );
  });
}

export const heightOf = (picture: { width: number; height: number }, width: number) =>
  Math.max(1, Math.round((width * picture.height) / picture.width));
