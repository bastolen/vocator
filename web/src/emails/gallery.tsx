import { ArrowLeftIcon, ArrowRightIcon, PlusIcon } from '@phosphor-icons/react';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';

import { Button, cx, IconButton, Segmented, useLanguage, useWords } from '@vocator/ui-kit';

import { perRow as counts, type Gallery } from '../../../server/src/email-content.ts';
import { PictureField } from '../pictures/picture-field.tsx';
import type { LibraryFile } from '../pictures/use-upload.ts';
import { Buttons, finalOf, Frame, type Tools } from './block-parts.tsx';
import { movePicture } from './blocks.ts';
import { LinkField } from './link-field.tsx';
import { boxCss, classesOf } from './look.ts';
import { mediaWords } from './media-words.ts';
import { ChoosePicture, EmailPicture, enter, NoPicture } from './media.tsx';
import { emailWords } from './words.ts';

const most = 50;

/** Pictures next to each other. The one that has the focus is the one in the settings. */
export function GalleryBlock({
  block,
  label,
  tools,
}: {
  block: Gallery;
  label: string;
  tools: Tools;
}) {
  const text = useWords(mediaWords);
  const own = useWords(emailWords);
  const { number } = useLanguage();
  const { pictures, perRow } = block;
  const { gap, borderRadius, background, padding, font, color } = finalOf(block, tools);
  const grid = useRef<HTMLUListElement>(null);
  const [last, setLast] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const [news, setNews] = useState('');
  /** The picture that someone drags, and the place where it is now. */
  const [drag, setDrag] = useState<{ from: number; to: number }>();
  const start = useRef<{ x: number; y: number }>(undefined);
  const count = pictures.length;
  const at = Math.min(last, count - 1);
  const chosen = pictures[at];
  const inside = tools.selected?.id === block.id;
  const set = (pictures: Gallery['pictures'], step = true) =>
    tools.change({ ...block, pictures }, step ? '' : undefined);
  const tile = (index: number) => grid.current?.querySelectorAll<HTMLElement>('button')[index];

  function add({ id, alt }: LibraryFile) {
    set([...pictures, { picture: id, alt: alt || undefined }]);
    setLast(count);
  }

  function move(from: number, to: number) {
    if (to < 0 || to >= count || to === from) {
      return false;
    }
    flushSync(() => {
      tools.change(movePicture(block, from, to), '');
      setLast(to);
      setNews(text.moved(number(to + 1), number(count)));
    });
    return true;
  }

  function remove(index: number) {
    const panel = document.activeElement?.closest('dialog, aside');
    flushSync(() => {
      set(pictures.toSpliced(index, 1));
      setLast(Math.max(0, Math.min(index, count - 2)));
      setNews(text.removed);
    });
    // The button that someone used can be gone.
    if (panel) {
      panel.querySelector<HTMLElement>('[data-add]')?.focus();
    } else if (count > 1) {
      tile(Math.min(index, count - 2))?.focus();
    } else {
      enter(block.id);
    }
  }

  /** The keys on a picture: the arrows go to another one, or move it together with Alt. */
  function keys(event: KeyboardEvent<HTMLElement>, index: number) {
    if (event.metaKey || event.ctrlKey) {
      return;
    }
    const next = getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1;
    const by = { ArrowRight: next, ArrowLeft: -next, ArrowDown: perRow, ArrowUp: -perRow }[
      event.key
    ];
    if (by !== undefined) {
      if (!event.altKey) {
        tile(index + by)?.focus();
      } else if (move(index, index + by)) {
        tile(index + by)?.focus();
      }
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      remove(index);
    } else if (event.key === 'Escape') {
      if (drag) {
        setDrag(undefined);
      } else {
        event.currentTarget.closest<HTMLElement>('[data-block]')?.focus();
      }
      start.current = undefined;
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  /** A finger scrolls the page, and has the buttons in the settings. */
  function press(event: PointerEvent<HTMLElement>) {
    if (event.pointerType !== 'mouse' || event.button) {
      return;
    }
    start.current = { x: event.clientX, y: event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pull({ clientX: x, clientY: y }: PointerEvent, from: number) {
    if (!start.current) {
      return;
    }
    if (!drag && Math.hypot(x - start.current.x, y - start.current.y) < 6) {
      return;
    }
    const over = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tile]');
    const to =
      over && grid.current?.contains(over) ? Number(over.dataset.tile) : (drag?.to ?? from);
    setDrag({ from, to });
  }
  function drop() {
    start.current = undefined;
    if (!drag) {
      return;
    }
    setDrag(undefined);
    if (move(drag.from, drag.to)) {
      tile(drag.to)?.focus();
    }
  }

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo={count ? 'inside' : 'picture'}
      onEnter={() => enter(block.id)}
      extra={
        <IconButton
          icon={PlusIcon}
          label={text.add}
          disabled={count >= most}
          onClick={() => setChoosing(true)}
        />
      }
      settings={
        <>
          <Buttons label={text.perRow}>
            <Segmented
              label={text.perRow}
              value={String(perRow)}
              onChange={(count) =>
                tools.change({ ...block, perRow: Number(count) as Gallery['perRow'] }, '')
              }
              options={counts.map((count) => ({ value: String(count), label: number(count) }))}
            />
          </Buttons>
          <p className="text-small text-text-muted">{text.perRowHint}</p>
          <Button
            type="button"
            kind="second"
            size="small"
            data-add
            icon={PlusIcon}
            className="self-start max-sm:h-11"
            disabled={count >= most}
            onClick={() => setChoosing(true)}
          >
            {text.add}
          </Button>
          {count >= most && <p className="text-small text-text-muted">{text.tooMany}</p>}
          {chosen && (
            <>
              {count > 1 && (
                <>
                  <p id={`${block.id}-order`} className="text-small text-text-muted">
                    {text.order}
                  </p>
                  <div className="flex gap-2">
                    {(['earlier', 'later'] as const).map((way) => {
                      const to = way === 'later' ? at + 1 : at - 1;
                      return (
                        <IconButton
                          key={way}
                          mirror
                          icon={way === 'later' ? ArrowRightIcon : ArrowLeftIcon}
                          label={text[way]}
                          disabled={to < 0 || to >= count}
                          onClick={({ currentTarget }) => {
                            move(at, to);
                            // At the end, this button does nothing any more.
                            const { previousElementSibling, nextElementSibling } = currentTarget;
                            const other = previousElementSibling ?? nextElementSibling;
                            if (currentTarget.disabled) {
                              (other as HTMLElement | null)?.focus();
                            }
                          }}
                        />
                      );
                    })}
                  </div>
                </>
              )}
              <PictureField
                key={at}
                label={text.pictureAt(number(at + 1), number(count))}
                value={chosen}
                linked={Boolean(chosen.link?.trim())}
                onChange={(next) => {
                  if (!next) {
                    return remove(at);
                  }
                  const { picture, alt } = next;
                  set(pictures.with(at, { ...chosen, picture, alt }), picture !== chosen.picture);
                }}
              />
              <LinkField
                label={own.link}
                hint={text.linkHint}
                value={chosen.link}
                onChange={(link) =>
                  set(pictures.with(at, { ...chosen, link: link || undefined }), false)
                }
              />
            </>
          )}
        </>
      }
    >
      <p role="status" className="sr-only">
        {news}
      </p>
      <div
        className={classesOf('gallery', block.id, block.style)}
        // For an alt text that shows in the place of its picture.
        style={{ ...boxCss({ background, padding }), color, fontFamily: font }}
      >
        {count ? (
          <ul
            ref={grid}
            aria-label={label}
            className="grid items-start"
            style={{ gap, gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}
          >
            {pictures.map(({ picture, alt }, index) => (
              // eslint-disable-next-line react/no-array-index-key -- Its place is what makes it this one.
              <li key={`${index} ${picture}`} className="min-w-0">
                <button
                  type="button"
                  data-tile={index}
                  data-last={index === at || undefined}
                  // Enter goes to it, and Tab goes on to the next block.
                  tabIndex={-1}
                  aria-label={text.pictureAt(number(index + 1), number(count), alt)}
                  aria-current={(inside && index === at) || undefined}
                  aria-describedby={inside && count > 1 ? `${block.id}-order` : undefined}
                  onFocus={() => setLast(index)}
                  onClick={(event) => event.currentTarget.focus()}
                  onKeyDown={(event) => keys(event, index)}
                  onPointerDown={press}
                  onPointerMove={(event) => pull(event, index)}
                  onPointerUp={drop}
                  onPointerCancel={() => {
                    start.current = undefined;
                    setDrag(undefined);
                  }}
                  className={cx(
                    'block min-h-6 w-full rounded-[2px] outline-offset-2',
                    inside && index === at && 'shadow-[0_0_0_2px_#fff,0_0_0_4px_#7a1f45]',
                    drag?.from === index && 'opacity-40',
                    drag && drag.to === index && 'shadow-[0_0_0_4px_#7a1f45]!',
                  )}
                >
                  <EmailPicture id={picture} width="full" style={{ borderRadius }} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <NoPicture onChoose={add} />
        )}
      </div>
      {choosing && <ChoosePicture onClose={() => setChoosing(false)} onChoose={add} />}
    </Frame>
  );
}
