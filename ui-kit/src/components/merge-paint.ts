/**
 * The colors of the tags in every `MergeTextField`. The browser draws them over the text, see
 * `::highlight` in theme.css. In an old browser the tags have no color.
 */
interface Painted {
  range: Range;
  isKnown: boolean;
}

const all = new Map<Element, Painted[]>();

function draw() {
  if (!('highlights' in CSS)) {
    return;
  }
  const ranges = [...all.values()].flat();
  for (const isKnown of [true, false]) {
    const own = ranges.filter((painted) => painted.isKnown === isKnown);
    CSS.highlights.set(
      isKnown ? 'merge-tag' : 'merge-tag-wrong',
      new Highlight(...own.map(({ range }) => range)),
    );
  }
}

export function paintTags(editor: Element, tags: Painted[]) {
  if (!tags.length && !all.has(editor)) {
    return;
  }
  all.set(editor, tags);
  draw();
}

export function clearPaint(editor: Element) {
  if (all.delete(editor)) {
    draw();
  }
}
