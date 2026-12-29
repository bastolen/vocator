import { useWords } from '@vocator/ui-kit';

import type { Image } from '../../../server/src/email-content.ts';
import { PictureField } from '../pictures/picture-field.tsx';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { LinkField } from './link-field.tsx';
import { mediaWords } from './media-words.ts';
import { PictureLook, enter, NoPicture, Uploading } from './media.tsx';
import { emailWords } from './words.ts';

export function ImageBlock({ block, label, tools }: { block: Image; label: string; tools: Tools }) {
  const text = useWords(mediaWords);
  const own = useWords(emailWords);
  const { picture, alt, link } = block;
  const progress = picture ? undefined : tools.uploads.get(block.id);
  const isUploading = progress !== undefined;
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="picture"
      onEnter={picture || isUploading ? undefined : () => enter(block.id)}
      settings={
        <>
          {!isUploading && (
            <PictureField
              label={text.image}
              value={picture ? { picture, alt } : undefined}
              linked={Boolean(link?.trim())}
              onChange={(next) =>
                tools.change(
                  { ...block, picture: next?.picture, alt: next?.alt },
                  next?.picture === picture ? undefined : '',
                )
              }
            />
          )}
          <LinkField
            label={own.link}
            hint={text.linkHint}
            value={link}
            onChange={(link) => tools.change({ ...block, link: link || undefined })}
          />
        </>
      }
    >
      <PictureLook block={block} final={finalOf(block, tools)}>
        {isUploading ? (
          <Uploading progress={progress} />
        ) : (
          <NoPicture
            onChoose={({ id, alt }) =>
              tools.change({ ...block, picture: id, alt: alt || undefined }, '')
            }
          />
        )}
      </PictureLook>
    </Frame>
  );
}
