import { useRef } from 'react';

import { useWords } from '@vocator/ui-kit';

import type { Leaf } from '../../../server/src/email-content.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { boxCss, classesOf, textCss } from './look.ts';
import { typeAtEnd } from './rich-text.tsx';
import { TextPart, useTextButtons } from './text-part.tsx';
import { emailWords } from './words.ts';

type Preformatted = Extract<Leaf, { type: 'preformatted' }>;

export function PreformattedBlock({
  block,
  label,
  tools,
}: {
  block: Preformatted;
  label: string;
  tools: Tools;
}) {
  const text = useWords(emailWords);
  const inside = useRef<HTMLDivElement>(null);
  const { onActive, buttons } = useTextButtons(block, tools);
  const final = finalOf(block, tools);
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      extra={buttons}
      onEnter={() => typeAtEnd(inside.current?.querySelector<HTMLElement>('[role=textbox]'))}
    >
      <div
        ref={inside}
        className={classesOf('preformatted', block.id, block.style)}
        style={{ ...boxCss(final), ...textCss(final) }}
      >
        <TextPart
          kind="preformatted"
          lines={[{ text: block.text }]}
          label={label}
          empty={text.writeHere.preformatted}
          className="wrap-anywhere"
          onLines={([line]) => tools.change({ ...block, text: line?.text ?? [] })}
          onActive={onActive}
          onEmpty={(go) => tools.removeEmpty(block.id, go)}
        />
      </div>
    </Frame>
  );
}
