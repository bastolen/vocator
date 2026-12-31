/** Merge tags as people see and write them: {{contact:first_name|there}}. */

export interface MergeFieldName {
  /** Where the data comes from and the field, such as `contact:first_name`. */
  id: string;
  label: string;
  /** The heading above the fields of the same source, such as "Contact". */
  group?: string;
  /**
   * A part of the group that people choose first, such as a form. The same field can be in more of them,
   * each time with its own label.
   */
  place?: string;
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const letters = (text: string) => plain(text).replace(/[\s_-]/g, '');

/** The fields with these letters in their name, or else those of a source with these letters. */
export function searchFields(fields: MergeFieldName[], words: string) {
  const wanted = letters(words);
  const found = fields.filter(
    ({ id, label }) => letters(label).includes(wanted) || letters(nameOf(id)).startsWith(wanted),
  );
  return found.length ? found : fields.filter(({ id }) => letters(id).startsWith(wanted));
}

/** Without the source. */
const nameOf = (id: string) => id.slice(id.indexOf(':') + 1);

/**
 * The field with this id. Someone can leave out the source, or write what the field is called, as in
 * {{first name}}, as long as it can only be one.
 */
export function findField(fields: MergeFieldName[], words: string) {
  const wanted = letters(words);
  const ways = [
    ({ id }: MergeFieldName) => id,
    ({ id }: MergeFieldName) => nameOf(id),
    ({ label }: MergeFieldName) => label,
  ];
  // A form that asks for a first name does not change what {{first_name}} is.
  for (const some of [fields.filter(({ place }) => !place), fields]) {
    for (const way of ways) {
      const same = new Set(
        some.filter((field) => letters(way(field)) === wanted).map(({ id }) => id),
      );
      if (same.size) {
        return same.size === 1 ? [...same][0] : undefined;
      }
    }
  }
}

/** Something that is written as a field, also when nobody knows it now. */
const isWhole = (name: string) =>
  /^(event:[\w.-]+|contact:vocatorId|[a-z][a-z0-9-]*:[a-z][a-z0-9_]*(\.value)?)$/.test(name);

/** The longest text for when a field is empty. */
const most = 200;

export function tagOf(field: string, fallback = '') {
  // These would end the tag too early.
  const rest = fallback.replace(/[{}]/g, '').replace(/\s+/g, ' ');
  return `{{${field}${rest && `|${rest}`}}}`;
}

/** A new tag, always with its |, and the place after that. Someone goes on typing there. */
export function openTag(field: string, fallback = '') {
  const start = tagOf(field).slice(0, -2);
  const rest = fallback.trim() ? tagOf(field, fallback.trim()).slice(start.length + 1, -2) : '';
  const from = start.length + 1;
  return { tag: `${start}|${rest}}}`, from, to: from + rest.length };
}

export interface MergeTag {
  start: number;
  end: number;
  text: string;
  /** Without it, this is no field, or the tag has no end. */
  field?: string;
  /**
   * False for a field of a contact or of the email itself that is not there. Any other one can come
   * with a campaign or from a plugin. Without fields to choose from, there is no place for tags at all.
   */
  isKnown: boolean;
  fallback: string;
  /** Where the text for when it is empty starts and ends. */
  from: number;
  to: number;
  isClosed: boolean;
}

/** Every tag in a text, also those that are wrong. */
export function readTags(text: string, fields: MergeFieldName[]): MergeTag[] {
  return [...text.matchAll(/\{\{([^{}|\n]*)(\|[^{}\n]*)?\}\}|\{\{[^\s{}]*/g)].map((found) => {
    const [all, name, rest = ''] = found;
    const start = found.index;
    const end = start + all.length;
    const isClosed = name !== undefined;
    const fallback = rest.slice(1).trim();
    const known = isClosed && fallback.length <= most ? findField(fields, name) : undefined;
    const whole = isClosed && fallback.length <= most && isWhole(name.trim());
    const field = known ?? (whole ? name.trim() : undefined);
    const isOther = whole && fields.length > 0 && !/^(contact|email):/.test(name.trim());
    const from = isClosed ? start + 2 + name.length + (rest ? 1 : 0) : end;
    const to = isClosed ? end - 2 : end;
    return {
      start,
      end,
      text: all,
      field,
      isKnown: Boolean(known) || isOther,
      fallback,
      isClosed,
      from,
      to,
    };
  });
}

/** The tag that the cursor is in. Right before and right after it do not count. */
export const tagAt = (tags: MergeTag[], at: number) =>
  tags.find(({ start, end, isClosed }) => isClosed && at >= start + 2 && at <= end - 1);

/**
 * The text in an element, whatever the browser made of it, and where each letter is. The numbers of
 * `at` and `indexOf` count the letters of `text`.
 */
export function readText(element: Element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  const pieces: { node: Text; from: number }[] = [];
  let text = '';
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text) {
      pieces.push({ node, from: text.length });
      text += node.data;
    } else if (node.nodeName === 'BR') {
      text += '\n';
    }
  }
  return {
    text,
    at(index: number): [Node, number] {
      const piece = pieces.findLast(({ from }) => from <= index) ?? pieces[0];
      return piece
        ? [piece.node, Math.max(0, Math.min(index - piece.from, piece.node.length))]
        : [element, 0];
    },
    indexOf(node: Node, offset: number) {
      const piece = pieces.find((piece) => piece.node === node);
      if (piece) {
        return piece.from + offset;
      }
      // Between other elements: after everything that comes before it.
      const place = document.createRange();
      place.setStart(element, 0);
      place.setEnd(node, offset);
      const before = place.cloneContents();
      return (before.textContent?.length ?? 0) + before.querySelectorAll('br').length;
    },
  };
}

export function rangeOf({ at }: ReturnType<typeof readText>, start: number, end: number) {
  const range = document.createRange();
  range.setStart(...at(start));
  range.setEnd(...at(end));
  return range;
}
