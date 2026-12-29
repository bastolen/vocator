import type { Block, Section } from '../email-content.ts';
import type { Node } from '../email-render.ts';
import { sure } from '../sure.ts';

export interface Row {
  children: Node[];
  attributes?: Record<string, string>;
  group?: Section;
}

/** Every block with the group that it is in. */
export const withGroup = (blocks: Block[]) =>
  blocks.flatMap((block): { block: Exclude<Block, Section>; group?: Section }[] =>
    block.type === 'section'
      ? block.blocks.map((inside) => ({ block: inside, group: block }))
      : [{ block }],
  );

/** Puts the rows of a group in one box. They have no space of their own, only the box has. */
export function boxGroups(
  rows: Row[],
  direction: string,
  look: (group: Section) => Record<string, string>,
) {
  const made: (Row & { tagName?: string })[] = [];
  rows.forEach((row, index) => {
    const { group, children, attributes } = row;
    if (!group) {
      return made.push(row);
    }
    if (group !== rows[index - 1]?.group) {
      const box = { padding: '0', ...look(group) };
      made.push({ tagName: 'mj-wrapper', attributes: box, children: [] });
    }
    sure(made.at(-1)).children.push({
      tagName: 'mj-section',
      attributes: { direction, padding: '0', ...attributes },
      children,
    });
  });
  return made;
}
