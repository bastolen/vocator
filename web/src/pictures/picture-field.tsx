import { ArrowsClockwiseIcon, ImagesIcon, TrashIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { Button, Field, FileField, Loading, Notice, Switch, useWords } from '@vocator/ui-kit';

import { PictureDialog } from './picture-dialog.tsx';
import { accept, useUpload, type Picture } from './use-upload.ts';
import { pictureWords } from './words.ts';

/** How a block refers to a picture. */
export interface ChosenPicture {
  picture: string;
  /** For people who do not see it. Empty when it is only decoration, and not there until someone says. */
  alt?: string;
}

export interface PictureFieldProps {
  label: string;
  value: ChosenPicture | undefined;
  /** Gives nothing when someone takes the picture away. */
  onChange: (value: ChosenPicture | undefined) => void;
  /** What is wrong, such as that there is no picture yet. */
  error?: string;
  /** It is a link, so it always needs an alt text. */
  linked?: boolean;
  /** It is behind text and says nothing by itself, so it has no alt text. */
  background?: boolean;
}

/**
 * Chooses a picture for an email: a new one, or one that is there already. Do not put it inside a
 * `<form>`, because its dialogs have forms of their own.
 */
export function PictureField({
  label,
  value,
  onChange,
  error,
  linked,
  background,
}: PictureFieldProps) {
  const text = useWords(pictureWords);
  const [choosing, setChoosing] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const id = value?.picture;
  const use = ({ id, alt }: Picture) => onChange({ picture: id, alt: alt || undefined });
  const { progress, upload, problem } = useUpload(use);

  const before = useRef(id);
  useEffect(() => {
    // The button you used can be gone, so the keyboard goes on from here.
    if (before.current !== id && document.activeElement === document.body) {
      frame.current?.focus();
    }
    before.current = id;
  }, [id]);

  return (
    <div
      ref={frame}
      role="group"
      aria-label={label}
      tabIndex={-1}
      className="flex w-full min-w-0 flex-col gap-3 rounded-control outline-offset-4"
    >
      {value ? (
        <>
          <Shown key={value.picture} {...value} label={label} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              kind="second"
              size="small"
              className="max-sm:h-11"
              icon={ArrowsClockwiseIcon}
              onClick={() => setChoosing(true)}
            >
              {text.replace}
            </Button>
            <Button
              type="button"
              kind="quiet"
              size="small"
              className="max-sm:h-11"
              icon={TrashIcon}
              onClick={() => onChange(undefined)}
            >
              {text.remove}
            </Button>
          </div>
          {!background && !linked && (
            <Switch
              label={text.decorative}
              hint={text.decorativeHint}
              on={value.alt === ''}
              onChange={(on) => onChange({ ...value, alt: on ? '' : undefined })}
            />
          )}
          {!background && (linked || value.alt !== '') && (
            <Field
              label={text.alt}
              hint={linked ? text.linkedAltHint : text.altHint}
              autoComplete="off"
              maxLength={500}
              value={value.alt ?? ''}
              onChange={({ target }) => onChange({ ...value, alt: target.value || undefined })}
            />
          )}
        </>
      ) : (
        <>
          <FileField
            label={label}
            hint={text.hint}
            error={problem ?? error}
            accept={accept}
            progress={progress}
            onFile={upload}
          />
          <Button
            type="button"
            kind="second"
            size="small"
            icon={ImagesIcon}
            className="self-start max-sm:h-11"
            onClick={() => setChoosing(true)}
          >
            {text.fromList}
          </Button>
        </>
      )}
      {choosing && (
        <PictureDialog
          onClose={() => setChoosing(false)}
          onChoose={(picture) => {
            setChoosing(false);
            // The same one again keeps the alt text that someone wrote here.
            if (picture.id !== id) {
              use(picture);
            }
          }}
        />
      )}
    </div>
  );
}

/** The picture as it is now. */
function Shown({ picture, alt, label }: ChosenPicture & { label: string }) {
  const text = useWords(pictureWords);
  const { state, data, onRetry } = useApi<Picture>(`/pictures/${picture}`);
  if (state === 'failed') {
    return (
      <Notice
        stacked
        tone="bad"
        title={text.notShown}
        action={
          <Button
            type="button"
            kind="second"
            size="small"
            className="max-sm:h-11"
            onClick={onRetry}
          >
            {text.tryAgain}
          </Button>
        }
      >
        {text.notShownText}
      </Notice>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13.5px] leading-[18px] font-semibold">{label}</span>
      {data ? (
        <>
          <span className="grid h-40 place-items-center overflow-hidden rounded-card bg-surface-strong p-2">
            <img src={data.path} alt={alt ?? ''} className="max-h-36 max-w-full object-contain" />
          </span>
          <span className="truncate text-small text-text-muted">
            <bdi>{data.name}</bdi>
          </span>
        </>
      ) : (
        <span className="grid h-[185px] items-center">
          <Loading lines={2} />
        </span>
      )}
    </div>
  );
}
