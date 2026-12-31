import type { TextPart } from '@vocator/ui-kit';

import { fieldInText, websiteField, withoutFields } from '../../../server/src/email-content.ts';
import { webAddress } from '../../../server/src/web-address.ts';
import { sure } from '../sure.ts';

/** Finishes an address that someone typed without the start, also a default one. */
export const complete = (link: string) => {
  const typed = link.trim();
  if (/^[^\s@:/]+@[^\s@:/]+\.\w+$/.test(typed)) {
    return `mailto:${typed}`;
  }
  const website = websiteField(typed);
  if (website) {
    const { field, fallback, rest } = website;
    const isShort = webAddress(fallback) && !/^\s*https?:/i.test(fallback);
    return isShort ? `{{${field}|https://${fallback.trim()}}}${rest}` : typed;
  }
  const bare = withoutFields(typed);
  return /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(bare) ? `https://${typed}` : typed;
};

/** An address with its merge tags apart. */
export function partsOfLink(link: string): TextPart[] {
  const parts: TextPart[] = [];
  let end = 0;
  for (const { 0: all, 1: field, 2: fallback = '', index } of link.matchAll(fieldInText)) {
    if (index > end) {
      parts.push({ type: 'text', text: link.slice(end, index) });
    }
    parts.push({ type: 'field', field: sure(field), fallback });
    end = index + all.length;
  }
  if (end < link.length) {
    parts.push({ type: 'text', text: link.slice(end) });
  }
  return parts;
}

export const linkOf = (parts: TextPart[]) =>
  parts
    .map((part) => {
      if (part.type === 'text') {
        return part.text;
      }
      // These would end the field too early.
      const fallback = part.fallback.replace(/[{}]/g, '');
      return `{{${part.field}${fallback && `|${fallback}`}}}`;
    })
    .join('');
