import { useRef } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { ColorField, cx, useLanguage, useWords } from '@vocator/ui-kit';

import { standardOverlay, type Cover } from '../../../server/src/email-content.ts';
import { contrast } from '../../../server/src/email-style.ts';
import { PictureField } from '../pictures/picture-field.tsx';
import type { LibraryFile } from '../pictures/use-upload.ts';
import { sure } from '../sure.ts';
import { finalOf, Frame, type BlockComponent, type Tools } from './block-parts.tsx';
import { boxCss, classesOf, mergeStyle } from './look.ts';
import { mediaWords } from './media-words.ts';
import { Amount, NoPicture } from './media.tsx';
import { useThemeColors } from './style-panel.tsx';
import { emailWords } from './words.ts';

/** Blocks on a picture, with a colour in between so they are easy to read. */
export function CoverBlock({
  Any,
  block,
  label,
  tools,
}: {
  Any: BlockComponent;
  block: Cover;
  label: string;
  tools: Tools;
}) {
  const text = useWords(mediaWords);
  const own = useWords(emailWords);
  const { number } = useLanguage();
  const colors = useThemeColors(tools.look);
  const list = useRef<HTMLOListElement>(null);
  const { picture, overlay = standardOverlay, blocks } = block;
  const { color, height, border, borderRadius, padding, ...look } = finalOf(block, tools);
  const background = sure(look.background);
  const choose = (picture?: string) => tools.change({ ...block, picture }, '');
  const clear = contrast(color, background);

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="inside"
      onEnter={() => list.current?.querySelector<HTMLElement>('[data-block], button')?.focus()}
      settings={
        <>
          <PictureField
            background
            label={text.background}
            value={picture ? { picture } : undefined}
            onChange={(next) => choose(next?.picture)}
          />
          <ColorField
            label={text.overlayColor}
            hint={text.overlayHint}
            colors={colors}
            value={block.style?.background}
            inherited="main"
            warning={
              clear < 4.5
                ? text.hardToRead(
                    // Not rounded up, or 4.46 would look like enough.
                    number(Math.floor(clear * 10) / 10, { maximumFractionDigits: 1 }),
                  )
                : undefined
            }
            onChange={(background) =>
              tools.change({ ...block, style: mergeStyle(block.style, { background }) })
            }
          />
          <Amount
            label={text.overlay}
            hint={text.overlayText}
            bad={text.badOverlay}
            unit="%"
            least={0}
            most={100}
            value={overlay}
            onChange={(overlay) => tools.change({ ...block, overlay })}
          />
        </>
      }
    >
      {/* The same as in server/src/email-blocks/cover.ts. The bars of the blocks can stick out. */}
      <div
        className={cx('relative', classesOf('cover', block.id, block.style))}
        style={boxCss({ background, border, borderRadius })}
      >
        {picture && <Backdrop id={picture} radius={borderRadius} />}
        {picture && (
          <span
            aria-hidden
            className="absolute inset-0"
            style={{ background, borderRadius, opacity: overlay / 100 }}
          />
        )}
        <div
          className="relative flex flex-col justify-center"
          style={{ minHeight: height, ...boxCss({ padding }) }}
        >
          {!picture && (
            <div className="v-tools py-2">
              <NoPicture bare onChoose={({ id }) => choose(id)} />
            </div>
          )}
          <ol
            ref={list}
            data-row={block.id}
            aria-label={own.kinds.cover}
            // The grey of an empty block is hard to read on a picture.
            className="min-h-10 [--hint:currentColor]"
          >
            {blocks.map((inside) => (
              <li key={inside.id}>
                <Any block={inside} tools={tools} />
              </li>
            ))}
            {!blocks.length && <li className="v-tools px-1.5 py-3">{tools.adder(block.id)}</li>}
          </ol>
        </div>
      </div>
    </Frame>
  );
}

function Backdrop({ id, radius }: { id: string; radius?: number }) {
  const { data } = useApi<LibraryFile>(`/files/${id}`);
  return (
    <span
      aria-hidden
      className="absolute inset-0 bg-cover bg-center"
      style={{ borderRadius: radius, ...(data && { backgroundImage: `url(${data.path})` }) }}
    />
  );
}
