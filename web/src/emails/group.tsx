import { useRef } from 'react';

import { cx, useWords } from '@vocator/ui-kit';

import type { Section } from '../../../server/src/email-content.ts';
import { fullBackground } from '../../../server/src/email-style.ts';
import { finalOf, Frame, type BlockComponent, type Tools } from './block-parts.tsx';
import { useInPage } from './in-page.ts';
import { boxCss, classesOf } from './look.ts';
import { emailWords } from './words.ts';

/** A box around blocks. What is in it can be a row with columns too. */
export function GroupBlock({
  Any,
  block,
  label,
  tools,
}: {
  Any: BlockComponent;
  block: Section;
  label: string;
  tools: Tools;
}) {
  const text = useWords(emailWords);
  const list = useRef<HTMLOListElement>(null);
  const { blocks, style } = block;
  const { background, border, borderRadius, padding, width } = finalOf(block, tools);
  const isFull = useInPage() && width === 'full';
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="inside"
      onEnter={() => list.current?.querySelector<HTMLElement>('[data-block], button')?.focus()}
    >
      <div
        className={classesOf('section', block.id, style)}
        style={
          isFull
            ? { ...boxCss({ padding }), borderImage: background && fullBackground(background) }
            : boxCss({ background, border, borderRadius, padding })
        }
      >
        <ol
          ref={list}
          data-row={block.id}
          aria-label={text.kinds.section}
          className={cx(
            'min-h-10',
            // Someone who took away its whole look still sees where it is.
            !background && (isFull || !border?.width) && 'shadow-[inset_0_0_0_1px_#e6dade]',
          )}
        >
          {blocks.map((inside) => (
            <li key={inside.id}>
              <Any block={inside} tools={tools} />
            </li>
          ))}
          {!blocks.length && <li className="v-tools px-1.5 py-3">{tools.adder(block.id)}</li>}
        </ol>
      </div>
    </Frame>
  );
}
