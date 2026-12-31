import { ImageBrokenIcon, ImageIcon } from '@phosphor-icons/react';
import { useState, type CSSProperties, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';

import { useApi } from '@vocator/plugin-kit/screen';
import { cx, Glyph, NumberField, useWords } from '@vocator/ui-kit';

import type { Image, Video } from '../../../server/src/email-content.ts';
import type { Final } from '../../../server/src/email-style.ts';
import { playPath } from '../../../server/src/media-address.ts';
import { PictureDialog } from '../pictures/picture-dialog.tsx';
import type { LibraryFile } from '../pictures/use-upload.ts';
import { pictureWords } from '../pictures/words.ts';
import { boxCss, classesOf } from './look.ts';
import { mediaWords } from './media-words.ts';

/** What the blocks with pictures share. */

/** A picture as it is in the email. */
export function EmailPicture({
  id,
  alt = '',
  play,
  width,
  style,
}: {
  id: string;
  alt?: string;
  /** With the play button of a video. */
  play?: boolean;
  /** In pixels. Without it, that is the width of the picture itself. */
  width?: number | 'full';
  style?: CSSProperties;
}) {
  const text = useWords(pictureWords);
  const { state, data } = useApi<LibraryFile>(`/files/${id}`);
  if (!data) {
    const failed = state === 'failed';
    return (
      <span
        role="img"
        aria-label={failed ? text.notShown : undefined}
        aria-hidden={!failed || undefined}
        className="grid min-h-24 w-full place-items-center bg-[#f1e7ea] p-2 text-[#6b6b6b]"
      >
        <Glyph icon={failed ? ImageBrokenIcon : ImageIcon} size={28} />
      </span>
    );
  }
  return (
    <img
      src={play ? playPath(data.path) : data.path}
      alt={alt}
      width={data.width ?? undefined}
      height={data.height ?? undefined}
      draggable={false}
      className="block h-auto max-w-full"
      style={{ width: width === 'full' ? '100%' : (width ?? data.width ?? undefined), ...style }}
    />
  );
}

const stop = (event: SyntheticEvent) => event.stopPropagation();

/** Chooses a picture from a block. What happens in the dialog is not for the block behind it. */
export function ChoosePicture({
  onClose,
  onChoose,
}: {
  onClose: () => void;
  onChoose: (picture: LibraryFile) => void;
}) {
  return createPortal(
    <div
      role="presentation"
      onPointerDown={stop}
      onMouseDown={stop}
      onKeyDown={stop}
      onFocus={stop}
    >
      <PictureDialog
        onClose={onClose}
        onChoose={(picture) => {
          onClose();
          onChoose(picture);
        }}
      />
    </div>,
    document.body,
  );
}

/** In the place of a picture that is not there yet. */
export function NoPicture({
  bare,
  onChoose,
}: {
  /** Without a box around it, for on a background. */
  bare?: boolean;
  onChoose: (picture: LibraryFile) => void;
}) {
  const text = useWords(mediaWords);
  const [open, setOpen] = useState(false);
  return (
    <div
      dir={document.documentElement.dir}
      className={cx(
        'grid place-items-center',
        !bare && 'min-h-36 rounded-[4px] border-[1.5px] border-dashed border-[#957886] p-3',
      )}
    >
      <button
        type="button"
        data-choose
        // See `letTab`.
        tabIndex={-1}
        onClick={() => setOpen(true)}
        className="flex min-h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 py-1 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] focus-visible:shadow-[0_0_0_5px_#fff] max-sm:min-h-11"
      >
        <Glyph icon={ImageIcon} size={16} />
        {text.choose}
      </button>
      {open && <ChoosePicture onClose={() => setOpen(false)} onChoose={onChoose} />}
    </div>
  );
}

/** In the place of a picture that someone pasted or dropped, until it is there. */
export function Uploading({ progress }: { progress: number }) {
  const text = useWords(mediaWords);
  return (
    <div
      dir={document.documentElement.dir}
      className="grid min-h-36 place-items-center rounded-[4px] border-[1.5px] border-dashed border-[#957886] p-3 font-sans text-small text-[#4a1530]"
    >
      <span className="flex w-full max-w-60 flex-col gap-2 text-center">
        {text.uploading}
        <span
          role="progressbar"
          aria-label={text.uploading}
          aria-valuenow={Math.round(100 * progress)}
          className="h-2.5 overflow-hidden rounded-[3px] bg-[#f1e7ea] forced-colors:border"
        >
          <span
            className="block h-full bg-mulberry transition-[width] forced-colors:bg-[Highlight]"
            style={{ width: `${100 * progress}%` }}
          />
        </span>
      </span>
    </div>
  );
}

/** Goes from the block to what someone can do in it. */
export const enter = (id: string) =>
  document
    .querySelector<HTMLElement>(`[data-block="${id}"] :is([data-last], [data-choose])`)
    ?.focus();

/** A whole number. What someone types only counts when it fits. */
export function Amount({
  label,
  hint,
  bad,
  unit,
  least,
  most,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  /** What to say when it does not fit. */
  bad: string;
  unit: string;
  least: number;
  most: number;
  value?: number;
  /** Gives nothing when someone makes it empty. */
  onChange: (value?: number) => void;
}) {
  const [typed, setTyped] = useState<string>();
  const fits = (typed: string) =>
    /^\d+$/.test(typed) && Number(typed) >= least && Number(typed) <= most;
  return (
    <div onBlur={() => setTyped(undefined)}>
      <NumberField
        {...{ label, hint, unit }}
        min={least}
        max={most}
        value={typed ?? value ?? ''}
        error={typed && !fits(typed) ? bad : undefined}
        onChange={({ target }) => {
          setTyped(target.value);
          if (!target.value) {
            onChange(undefined);
          } else if (fits(target.value)) {
            onChange(Number(target.value));
          }
        }}
      />
    </div>
  );
}

const sides = { start: 'justify-start', center: 'justify-center', end: 'justify-end' };

/** An image or the still of a video. The values are those of server/src/email-blocks/image.ts. */
export function PictureLook({
  block: { type, id, picture, alt, style },
  final: { align, width, border, borderRadius, background, padding },
  play,
  children,
}: {
  block: Image | Video;
  final: Final;
  play?: boolean;
  /** In the place of a picture that is not there yet. */
  children: ReactNode;
}) {
  return (
    <div className={classesOf(type, id, style)} style={boxCss({ background, padding })}>
      {picture ? (
        <div className={`flex ${sides[align]}`}>
          <EmailPicture
            {...{ id: picture, alt, play, width }}
            style={boxCss({ border, borderRadius })}
          />
        </div>
      ) : (
        children
      )}
    </div>
  );
}
