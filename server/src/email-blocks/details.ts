import type { Details, Part } from '../email-content.ts';
import type { Drawing, Node } from '../email-render.ts';

/**
 * Gmail, Outlook and Yahoo take the tags `<details>` and `<summary>` away and leave what is in them,
 * so there everyone sees all of it. The bold and the boxes inside are for how it looks then.
 */
export function drawDetails(block: Details, drawing: Drawing): Node {
  const { final, words, box, side, pixelsHigh, html, plain, css } = drawing;
  const text = block.lines
    .map(({ text }, index) => `<p style="margin:${index ? 16 : 0}px 0 0">${html(text)}</p>`)
    .join('');
  const summary = plain(block.summary);
  return {
    tagName: 'mj-text',
    attributes: {
      ...{ ...words, color: final.color, align: side[final.align], 'line-height': pixelsHigh },
      ...{ ...box, ...(final.bold && { 'font-weight': '700' }) },
      ...css.add(
        'details',
        block.style,
        `&{${drawing.around}}& > div,& p{${drawing.chosen}}`,
        final.fontSize,
      ),
    },
    // Without a summary, a browser makes up a word of its own.
    content: summary
      ? `<details${block.open ? ' open="open"' : ''}><summary style="cursor:pointer"><strong>${summary}</strong></summary><div style="padding:8px 0 0">${text}</div></details>`
      : text,
  };
}

export const plainDetails = ({ summary, lines }: Details, write: (parts: Part[]) => string) =>
  [summary, ...lines.map(({ text }) => text)].map(write).filter(Boolean).join('\n\n');
