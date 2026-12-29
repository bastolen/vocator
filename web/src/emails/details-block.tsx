import { CaretDownIcon } from '@phosphor-icons/react';
import { useRef } from 'react';

import { Switch } from '@vocator/ui-kit';

import type { Details } from '../../../server/src/email-content.ts';
import { useNewest } from '../use-newest.ts';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { useEditorWords } from './in-page.ts';
import { boxCss, classesOf, textCss } from './look.ts';
import { typeAtEnd } from './rich-text.tsx';
import { TextPart, useTextButtons } from './text-part.tsx';
import { emailWords } from './words.ts';

/** Always open here, so someone can write in it. */
export function DetailsBlock({
  block,
  label,
  tools,
}: {
  block: Details;
  label: string;
  tools: Tools;
}) {
  const text = useEditorWords(emailWords);
  const inside = useRef<HTMLDivElement>(null);
  const { onActive, buttons } = useTextButtons(block, tools);
  // Tiptap can call this after a change from elsewhere, so it needs the newest block.
  const now = useNewest(block);
  const final = finalOf(block, tools);
  const go = (index: number) =>
    typeAtEnd(inside.current?.querySelectorAll<HTMLElement>('[role=textbox]')[index]);
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      extra={buttons}
      settings={
        <>
          <Switch
            label={text.openAtStart}
            on={!!block.open}
            onChange={(on) => {
              const { open: _, ...rest } = block;
              tools.change({ ...rest, ...(on && { open: true }) }, '');
            }}
          />
          {text.detailsLimit && <p className="text-small text-text-muted">{text.detailsLimit}</p>}
        </>
      }
      onEnter={() => go(0)}
    >
      <div
        ref={inside}
        className={classesOf('details', block.id, block.style)}
        style={{ ...boxCss(final), ...textCss(final) }}
      >
        <div
          role="presentation"
          className="flex gap-1.5"
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) {
              return;
            }
            event.preventDefault();
            go(1);
          }}
        >
          <CaretDownIcon aria-hidden weight="fill" size={12} className="mt-[7px] shrink-0" />
          <div className="min-w-0 grow">
            <TextPart
              kind="button"
              lines={[{ text: block.summary }]}
              label={`${label}, ${text.summary.toLowerCase()}`}
              empty={text.writeHere.summary}
              className="font-bold"
              onLines={([line]) => tools.change({ ...now.current, summary: line?.text ?? [] })}
              onActive={onActive}
            />
          </div>
        </div>
        <div className="pt-2">
          <TextPart
            kind="paragraphs"
            lines={block.lines}
            label={`${label}, ${text.detailsText.toLowerCase()}`}
            empty={text.writeHere.details}
            className="[&_.tiptap>*+*]:mt-4 [&_a]:text-(--link) [&_a]:underline"
            onLines={(lines) => tools.change({ ...now.current, lines })}
            onActive={onActive}
          />
        </div>
      </div>
    </Frame>
  );
}
