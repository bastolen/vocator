/**
 * A cover had one heading, one text and one button. Now it has blocks. This makes those blocks, so it
 * looks the same as before. Theme files that people have can still have the old kind.
 */
export interface OldCover {
  id: string;
  align?: string;
  style?: Record<string, unknown>;
  level?: number;
  heading?: unknown[];
  text?: unknown[];
  button?: unknown[];
  link?: string;
}

type Edges = Partial<Record<'top' | 'end' | 'bottom' | 'start', number>>;

/** The space that a block in a cover has by itself. The rest is that of the cover. */
const own = { top: 10, end: 25, bottom: 10, start: 25 };
const sides = ['top', 'end', 'bottom', 'start'] as const;
/** Between two parts of an old cover. */
const between = 16;

/** What the text of an old cover took from the cover, and a block in it does not. */
const ofText = ['bold', 'italic', 'underline', 'uppercase', 'letterSpacing'] as const;

/** Makes the blocks of an old cover, and moves its space to them so nothing shifts. */
export function openCover<Any extends OldCover>(cover: Any) {
  const { heading = [], text = [], button = [], link = '', level = 1, ...rest } = cover;
  const { padding, ...look } = (rest.style ?? {}) as { padding?: Edges } & Record<string, unknown>;
  const typed = Object.fromEntries(
    ofText.flatMap((key) => (key in look ? [[key, look[key]]] : [])),
  );
  const kept = Object.fromEntries(Object.entries(look).filter(([key]) => !(key in typed)));

  // Old covers had 40 above and below, and 25 at the sides.
  const whole = { top: 40, end: 25, bottom: 40, start: 25, ...padding };
  const outside: Edges = {};
  const less: Edges = {};
  for (const side of sides) {
    if (padding?.[side] !== undefined) {
      outside[side] = Math.max(0, whole[side] - own[side]);
    }
    if (whole[side] < own[side]) {
      less[side] = whole[side];
    }
  }

  const parts = [
    ...(heading.length ? [{ type: 'heading', level, text: heading }] : []),
    ...(text.length ? [{ type: 'text', lines: [{ text }] }] : []),
    ...(button.length || link.trim() ? [{ type: 'button', text: button, link }] : []),
  ];
  const blocks = parts.map((part, index) => {
    const isLast = index === parts.length - 1;
    const { top, bottom, ...atSides } = less;
    const space: Edges = {
      ...atSides,
      ...(index ? { top: between - own.bottom } : top !== undefined && { top }),
      ...(isLast && bottom !== undefined && { bottom }),
    };
    const style = {
      ...(part.type === 'text' && typed),
      ...(Object.keys(space).length && { padding: space }),
    };
    return {
      id: `${cover.id.slice(0, 36)}-${index + 1}`,
      ...part,
      ...(Object.keys(style).length && { style }),
    };
  });
  const style = { ...kept, ...(Object.keys(outside).length && { padding: outside }) };
  const { style: _, ...others } = rest;
  return { ...others, ...(Object.keys(style).length && { style }), blocks };
}

/** The same for everything that is in this, such as a whole email. */
export function openCovers<Any>(value: Any): Any {
  if (Array.isArray(value)) {
    return value.map(openCovers) as Any;
  }
  if (typeof value !== 'object' || !value) {
    return value;
  }
  if ('type' in value && value.type === 'cover' && !('blocks' in value)) {
    return openCover(value as unknown as OldCover) as Any;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inside]) => [key, openCovers(inside)]),
  ) as Any;
}
