import { useRef, useState, type KeyboardEvent } from 'react';

import { cx, NumberField, useWords } from '@vocator/ui-kit';

import { spacerHeight, type Leaf } from '../../../server/src/email-content.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { boxCss, classesOf } from './look.ts';
import { emailWords } from './words.ts';

const { least, most } = spacerHeight;
const within = (height: number) => Math.min(most, Math.max(least, Math.round(height)));

/** Empty space between blocks. */
export function SpacerBlock({
  block,
  label,
  tools,
}: {
  block: Extract<Leaf, { type: 'spacer' }>;
  label: string;
  tools: Tools;
}) {
  const text = useWords(emailWords);
  const [typed, setTyped] = useState<string>();
  /** Where the edge is while someone drags it. The email only changes at the end, as one step. */
  const [dragged, setDragged] = useState<number>();
  const start = useRef({ y: 0, height: 0 });
  const edge = useRef<HTMLSpanElement>(null);
  const height = dragged ?? block.height;
  const isWrong = (typed: string) =>
    !/^\d+$/.test(typed) || within(Number(typed)) !== Number(typed);
  const isChosen = tools.selected?.id === block.id;

  function keys(event: KeyboardEvent) {
    const by = event.shiftKey ? 10 : 1;
    const next = {
      ArrowDown: height + by,
      ArrowUp: height - by,
      Home: least,
      End: most,
    }[event.key];
    if (event.key === 'Escape') {
      event.stopPropagation();
      return tools.focus();
    }
    if (next === undefined || event.altKey || event.metaKey || event.ctrlKey) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    tools.change({ ...block, height: within(next) });
  }

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="height"
      onEnter={() => edge.current?.focus()}
      settings={
        <div onBlur={() => setTyped(undefined)}>
          <NumberField
            label={text.height}
            unit="px"
            min={least}
            max={most}
            value={typed ?? height}
            error={typed !== undefined && isWrong(typed) ? text.badHeight : undefined}
            onChange={({ target }) => {
              setTyped(target.value);
              if (!isWrong(target.value)) {
                tools.change({ ...block, height: Number(target.value) });
              }
            }}
          />
        </div>
      }
    >
      <div
        className={cx('relative box-content', classesOf('spacer', block.id, block.style))}
        style={{ ...boxCss(finalOf(block, tools)), height }}
      >
        {/* A low one is still easy to point at. The blocks around it have space there. */}
        {height < 24 && (
          <span className="absolute inset-x-0" style={{ insetBlock: (height - 24) / 2 }} />
        )}
        {isChosen && (
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Someone can move this one, with the pointer and the arrow keys.
          <span
            ref={edge}
            data-edge
            role="separator"
            tabIndex={-1}
            aria-orientation="horizontal"
            aria-label={text.height}
            aria-valuemin={least}
            aria-valuemax={most}
            aria-valuenow={height}
            aria-valuetext={`${height} px`}
            onFocus={(event) => event.stopPropagation()}
            onKeyDown={keys}
            onPointerDown={(event) => {
              if (event.button) {
                return;
              }
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              start.current = { y: event.clientY, height: block.height };
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
                return;
              }
              const { y, height } = start.current;
              setDragged(within(height + event.clientY - y));
            }}
            onPointerUp={() => {
              // `swap` makes it a step of its own for Undo.
              if (dragged !== undefined && dragged !== block.height) {
                tools.swap(block.id, [{ ...block, height: dragged }], block.id);
              }
            }}
            onLostPointerCapture={() => setDragged(undefined)}
            className="v-tools absolute inset-x-0 -bottom-3 z-3 mx-auto grid h-6 w-16 cursor-row-resize touch-none place-items-center rounded-control max-sm:-bottom-5.5 max-sm:h-11"
          >
            <span className="h-1.5 w-10 rounded-full bg-[#7a1f45]" />
          </span>
        )}
      </div>
    </Frame>
  );
}
