import { useApi } from '@vocator/plugin-kit/screen'
import { ColorField, cx, Field, Segmented, useLanguage, useWords } from '@vocator/ui-kit'
import { useRef, useState, type CSSProperties } from 'react'
import {
  standardOverlay,
  type Cover,
  type HeadingLevel,
  type Item,
} from '../../../server/src/email-content.ts'
import { contrast, resolve, type Group } from '../../../server/src/email-style.ts'
import { PictureField } from '../pictures/picture-field.tsx'
import type { Picture } from '../pictures/use-upload.ts'
import { Buttons, finalOf, Frame, headingIcons, TextButtons, type Tools } from './block.tsx'
import { partsOf, setFallback } from './blocks.ts'
import { boxCss, classesOf, groupsOf, mergeStyle, textCss } from './look.ts'
import { mediaWords } from './media-words.ts'
import { Amount, LinkField, NoPicture } from './media.tsx'
import { EditText, useTextEditor } from './rich-text.tsx'
import { useThemeColors } from './style-panel.tsx'
import { emailWords } from './words.ts'

type Part = 'heading' | 'text' | 'button'
const nothing = () => {}

/** Someone types in a part of the cover as in a heading or a button. */
function usePart(part: Part, block: Cover, label: string, tools: Tools) {
  const { fields } = useWords(emailWords)
  const now = useRef(block)
  now.current = block
  return useTextEditor({
    kind: part === 'button' ? 'button' : 'heading',
    written: { lines: [{ text: block[part] }] },
    label,
    fields,
    onLines: (lines: Item[]) => tools.change({ ...now.current, [part]: lines[0]?.text ?? [] }),
    ...{ onPieces: nothing, onStart: nothing, onLeave: nothing },
  })
}

/** A heading, a text and a button on a picture. */
export function CoverBlock({ block, label, tools }: { block: Cover; label: string; tools: Tools }) {
  const text = useWords(mediaWords)
  const own = useWords(emailWords)
  const { number } = useLanguage()
  const colors = useThemeColors(tools.look)
  const { picture, overlay = standardOverlay, level, link } = block
  const look = finalOf(block, tools)
  const { color, align, height, border, borderRadius } = look
  const background = look.background!
  const padding = look.padding!
  const [part, setPart] = useState<Part>('heading')
  const nameOf = (part: Part) => `${label}, ${text.parts[part]}`
  const editors = {
    heading: usePart('heading', block, nameOf('heading'), tools),
    text: usePart('text', block, nameOf('text'), tools),
    button: usePart('button', block, nameOf('button'), tools),
  }
  const used = new Map(
    partsOf(block).flatMap((part) => (part.type === 'field' ? [[part.field, part.fallback]] : [])),
  )
  /** An empty part is not in the email, so it only shows for whoever works on this block. */
  const working = tools.selected?.id === block.id || !partsOf(block).length
  const show = (part: Part) => working || block[part].length > 0
  const choose = (picture?: string) => tools.change({ ...block, picture }, '')
  const clear = contrast(color, background)

  // What is in it follows the cover, as in a column.
  const inside: Group[] = [
    ...groupsOf(tools.blocks, { id: block.id }),
    { kind: 'column', style: { color, align } },
  ]
  const lookOf = (type: string, level?: HeadingLevel) =>
    resolve(tools.look, tools.email, inside, { type, level })
  const looks = { heading: lookOf('heading', level), text: look, button: lookOf('button') }
  const typed = (part: Part): CSSProperties => ({
    ...textCss(looks[part]),
    ...{ color: 'inherit', textAlign: 'inherit' },
  })
  const { innerPadding: room, borderRadius: corners } = looks.button

  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      onEnter={() => editors.heading.commands.focus('end')}
      extra={<TextButtons key={part} editor={editors[part]} rich={false} list={false} />}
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
          <Buttons label={own.headingLevel}>
            <Segmented
              iconsOnly
              label={own.headingLevel}
              value={`${level}`}
              onChange={(level) =>
                tools.change({ ...block, level: Number(level) as HeadingLevel }, '')
              }
              options={headingIcons.map((icon, index) => ({
                ...{ value: `${index + 1}`, icon },
                label: own.heading(index + 1),
              }))}
            />
          </Buttons>
          <LinkField
            label={text.buttonLink}
            hint={own.linkHint}
            value={link}
            onChange={(link) => tools.change({ ...block, link })}
          />
          {[...used].map(([field, fallback]) => (
            <Field
              key={field}
              label={own.whenEmpty(own.fields[field]!)}
              autoComplete="off"
              maxLength={200}
              value={fallback}
              onChange={({ target }) => tools.change(setFallback(block, field, target.value))}
            />
          ))}
        </>
      }
    >
      {/* The same as in server/src/email-blocks/cover.ts. */}
      <div
        className={cx('relative overflow-hidden', classesOf('cover', block.id, block.style))}
        style={{ ...boxCss({ background, border, borderRadius }), color }}
        onFocus={({ target }) => {
          const part = target.closest<HTMLElement>('[data-part]')?.dataset.part
          if (part) setPart(part as Part)
        }}
      >
        {picture && <Backdrop id={picture} />}
        {picture && (
          <span
            aria-hidden
            className="absolute inset-0"
            style={{ background, opacity: overlay / 100 }}
          />
        )}
        <div
          className={cx(
            'relative flex flex-col justify-center gap-4',
            { start: 'text-start', center: 'text-center', end: 'text-end' }[align],
          )}
          style={{
            minHeight: height,
            paddingBlock: `${padding.top}px ${padding.bottom}px`,
            paddingInline: `${padding.start}px ${padding.end}px`,
          }}
        >
          {!picture && <NoPicture bare onChoose={({ id }) => choose(id)} />}
          {(['heading', 'text'] as const).map((part) => (
            <div key={part} data-part={part} className={show(part) ? undefined : 'hidden'}>
              <EditText
                editor={editors[part]}
                empty={block[part].length ? undefined : text.writeHere[part]}
                emptyClassName="text-current!"
                style={typed(part)}
              />
            </div>
          ))}
          <div data-part="button" className={show('button') ? undefined : 'hidden'}>
            <div
              className={cx(
                'inline-block max-w-full text-center',
                !block.button.length && 'min-w-[min(8rem,100%)]',
              )}
              style={{
                ...{ background: color, color: background, borderRadius: corners },
                paddingBlock: room!.top,
                paddingInline: room!.start,
              }}
            >
              <EditText
                editor={editors.button}
                empty={block.button.length ? undefined : text.writeHere.button}
                emptyClassName="text-current!"
                style={typed('button')}
              />
            </div>
          </div>
        </div>
      </div>
    </Frame>
  )
}

function Backdrop({ id }: { id: string }) {
  const { data } = useApi<Picture>(`/pictures/${id}`)
  return (
    <span
      aria-hidden
      className="absolute inset-0 bg-cover bg-center"
      style={data && { backgroundImage: `url(${data.path})` }}
    />
  )
}
