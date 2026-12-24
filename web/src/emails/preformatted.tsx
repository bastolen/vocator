import { useWords } from '@vocator/ui-kit'
import { useRef } from 'react'
import type { Leaf } from '../../../server/src/email-content.ts'
import { finalOf, Frame, type Tools } from './block.tsx'
import { boxCss, classesOf, textCss } from './look.ts'
import { Fallbacks, TextPart, useTextButtons } from './text-part.tsx'
import { emailWords } from './words.ts'

type Preformatted = Extract<Leaf, { type: 'preformatted' }>

export function PreformattedBlock({
  block,
  label,
  tools,
}: {
  block: Preformatted
  label: string
  tools: Tools
}) {
  const text = useWords(emailWords)
  const inside = useRef<HTMLDivElement>(null)
  const { onActive, buttons } = useTextButtons()
  const final = finalOf(block, tools)
  const hasFields = block.text.some(({ type }) => type === 'field')
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      extra={buttons}
      settings={hasFields && <Fallbacks block={block} onChange={tools.change} />}
      onEnter={() => inside.current?.querySelector<HTMLElement>('[role=textbox]')?.focus()}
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
        />
      </div>
    </Frame>
  )
}
