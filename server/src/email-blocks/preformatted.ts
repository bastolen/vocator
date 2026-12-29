import type { Leaf } from '../email-content.ts';
import type { Drawing, Node, Put } from '../email-render.ts';

type Preformatted = Extract<Leaf, { type: 'preformatted' }>;

/** Everything as someone typed it, but without empty lines around it. */
export const typed = ({ text: parts }: Preformatted, put: Put, change = (text: string) => text) =>
  parts
    .map((part, index) => {
      if (part.type !== 'text') {
        return put(part);
      }
      let text = part.text.replaceAll('\r\n', '\n');
      if (index === 0) {
        text = text.replace(/^(?:[^\S\n]*\n)+/, '');
      }
      if (index === parts.length - 1) {
        text = text.trimEnd();
      }
      return change(text);
    })
    .join('');

/**
 * Not every email program knows `white-space`, and with only `<pre>` a long line makes the email
 * wider than a phone. So the spaces are ones that stay, and a line can break at the last of a row.
 */
export function drawPreformatted(block: Preformatted, drawing: Drawing): Node {
  const { put, safe, final, words, box, side, pixelsHigh, css } = drawing;
  const html = typed(block, put, (text) =>
    safe(text.replaceAll('\t', '    ').replace(/^ | (?= )/gm, '\u00a0'))
      .replaceAll('\u00a0', '&#160;')
      .replaceAll('\n', '<br>'),
  );
  return {
    tagName: 'mj-text',
    attributes: {
      ...{ ...words, color: final.color, align: side[final.align], 'line-height': pixelsHigh },
      ...{ ...box, ...(final.bold && { 'font-weight': '700' }) },
      ...css.add(
        'preformatted',
        block.style,
        `&{${drawing.around}}& > div{${drawing.chosen}}`,
        final.fontSize,
      ),
    },
    content: html,
  };
}

export const plainPreformatted = (block: Preformatted, put: Put) => typed(block, put);
