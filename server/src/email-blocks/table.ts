import { only, px, writeBorder, writeCss, writeSides } from '../email-attributes.ts';
import type { Part, Table } from '../email-content.ts';
import type { Drawing, Node } from '../email-render.ts';
import { mix } from '../email-style.ts';
import { sure } from '../sure.ts';

const isEmpty = (parts: Part[]) => parts.every((part) => part.type === 'text' && !part.text.trim());

/**
 * A real table for data, so a screen reader says the header with each cell. On a phone it stays a
 * table: words go to the next line but never break, and nothing is hidden behind a scrollbar that
 * some email programs do not have.
 */
export function drawTable(table: Table, drawing: Drawing): Node {
  const { final, words, box, side, surface, pixelsHigh, html, plain, rightToLeft, css } = drawing;
  const { rows, aligns, headerRow, headerColumn, striped, caption } = table;
  const border = final.border?.width ? final.border : undefined;
  const stripe = mix(surface, final.color, 0.06);
  const { 'font-family': family, 'font-size': size, ...rest } = words;

  const draw = (cells: Part[][], row: number) => {
    const isHeader = headerRow && row === 0;
    // The first row under the header has no stripe.
    const hasStripe = striped && !isHeader && (row - (headerRow ? 1 : 0)) % 2 === 1;
    const made = cells.map((parts, column) => {
      // A header without a text says nothing, such as the one in the corner.
      const scope = isEmpty(parts)
        ? undefined
        : isHeader
          ? 'col'
          : headerColumn && column === 0
            ? 'row'
            : undefined;
      const tag = scope ? 'th' : 'td';
      const look = only({
        padding: writeSides(sure(final.innerPadding), rightToLeft),
        border: border && writeBorder(border),
        'border-bottom': isHeader && border && writeBorder({ ...border, width: border.width + 1 }),
        'background-color': hasStripe && stripe,
        'text-align': side[aligns?.[column] ?? final.align],
        'vertical-align': 'top',
        'word-break': 'normal',
        'font-weight': scope || final.bold ? '700' : '400',
        ...rest,
      });
      return `<${tag}${scope ? ` scope="${scope}"` : ''}${hasStripe ? ` bgcolor="${stripe}"` : ''} style="${writeCss(look)}">${html(parts)}</${tag}>`;
    });
    return `<tr>${made.join('')}</tr>`;
  };
  const lines = rows.map(draw);
  const head = headerRow ? lines.splice(0, 1) : [];
  const title = caption && plain(caption);
  return {
    tagName: 'mj-table',
    attributes: {
      ...{ 'font-family': sure(family), 'font-size': sure(size), color: final.color },
      ...{ 'line-height': pixelsHigh, ...box },
      ...css.add(
        'table',
        table.style,
        `&{${drawing.around}}& > table{${drawing.chosen}}`,
        final.fontSize,
      ),
    },
    content: [
      title && drawCaption(title, sure(rows[0]).length, sure(side.start)),
      head.length && `<thead>${head[0]}</thead>`,
      lines.length && `<tbody>${lines.join('')}</tbody>`,
    ]
      .filter(Boolean)
      .join(''),
  };
}

/** Outlook on Windows puts a caption at the top of the whole email, so there it is a row. */
function drawCaption(title: string, columns: number, side: string) {
  const look = writeCss({ padding: `0 0 ${px(8)}`, 'text-align': side });
  return (
    `<!--[if mso]><tr><td colspan="${columns}" style="${look}">${title}</td></tr><![endif]-->` +
    `<!--[if !mso]><!--><caption style="${look}">${title}</caption><!--<![endif]-->`
  );
}

export function plainTable({ rows, headerRow, caption }: Table, write: (parts: Part[]) => string) {
  const lines = rows.map((cells) => cells.map((parts) => write(parts).replace(/\s*\n\s*/g, ' ')));
  const drawn = lines.map((cells) => (cells.some(Boolean) ? cells.join(' | ').trim() : ''));
  if (headerRow && drawn[0]) {
    drawn[0] += `\n${sure(lines[0])
      .map(() => '---')
      .join(' | ')}`;
  }
  return [caption && write(caption), ...drawn].filter(Boolean).join('\n');
}
