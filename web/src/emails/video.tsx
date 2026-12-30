import type { Video } from '../../../server/src/email-content.ts';
import { PictureField } from '../pictures/picture-field.tsx';
import { finalOf, Frame, type Tools } from './block-parts.tsx';
import { useEditorWords } from './in-page.ts';
import { LinkField } from './link-field.tsx';
import { mediaWords } from './media-words.ts';
import { PictureLook, enter, NoPicture } from './media.tsx';

/** A picture with a play button that opens the video. Nothing comes from the website of the video. */
export function VideoBlock({ block, label, tools }: { block: Video; label: string; tools: Tools }) {
  const text = useEditorWords(mediaWords);
  const { picture, alt } = block;
  /** Another thumbnail keeps the text that someone wrote, also when they made it empty. */
  const choose = (id: string, title?: string) =>
    tools.change(
      { ...block, picture: id, alt: alt ?? (title ? text.watchThis(title) : text.watch) },
      '',
    );
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      enterTo="picture"
      onEnter={picture ? undefined : () => enter(block.id)}
      settings={
        <>
          <p className="text-small text-text-muted">{text.videoText}</p>
          <LinkField
            noPages
            label={text.videoLink}
            hint={text.videoLinkHint}
            value={block.link}
            onChange={(link) => tools.change({ ...block, link })}
          />
          <PictureField
            linked
            label={text.thumbnail}
            value={picture ? { picture, alt } : undefined}
            onChange={(next) => {
              if (next && next.picture !== picture) {
                choose(next.picture, next.alt);
              } else if (next) {
                tools.change({ ...block, alt: next.alt });
              } else {
                tools.change({ ...block, picture: undefined }, '');
              }
            }}
          />
        </>
      }
    >
      <PictureLook play block={block} final={finalOf(block, tools)}>
        {!picture && <NoPicture onChoose={({ id, alt }) => choose(id, alt)} />}
      </PictureLook>
    </Frame>
  );
}
