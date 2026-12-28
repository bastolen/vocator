import { cx, useWords } from '@vocator/ui-kit'
import type { ReactNode, Ref } from 'react'
import {
  isQuestion,
  type FormBlock,
  type FormContent,
} from '../../../server/src/form-content.ts'
import { EmailPicture } from '../emails/media.tsx'
import { isColumns, wordsIn } from './blocks.ts'
import { columnLook, columnStyle } from './form-block.tsx'
import { headingLook, headingSizes, LinesLook, QuestionLook, submitLook } from './question-look.tsx'
import { formWords } from './words.ts'

const rightToLeft = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u

/** A form reads in the direction of the first letter in it, whatever the language of Vocator is. */
export const directionOf = (blocks: FormBlock[]) =>
  rightToLeft.test(wordsIn(blocks).match(/\p{L}/u)?.[0] ?? '') ? 'rtl' : 'ltr'

/** Behind the form, as on a page of its own. */
export const deskColor = '#fbeef2'

/** The paper of the form. It is always light, as it is for visitors. */
export const paperLook =
  '@container/form mx-auto w-full max-w-[640px] rounded-[14px] border border-[#eddfe4] bg-white p-5 text-[#1f1f1f] outline-none [color-scheme:light] max-sm:p-2.5'

export function FormPaper({
  direction,
  children,
  ref,
  ...props
}: {
  direction: 'ltr' | 'rtl'
  children: ReactNode
  ref?: Ref<HTMLDivElement>
} & React.ComponentProps<'div'>) {
  return (
    <div {...props} ref={ref} dir={direction} className={cx('v-email', paperLook)}>
      {children}
    </div>
  )
}

/** The form to look at, for who may not change it and for the published version. */
export function FormLook({ content }: { content: FormContent }) {
  const text = useWords(formWords)
  const { blocks, texts } = content
  return (
    <section
      aria-label={text.form}
      className="rounded-float px-4 py-8 max-sm:-mx-4 max-sm:rounded-none"
      style={{ background: deskColor }}
    >
      <FormPaper direction={directionOf(blocks)}>
        <Blocks blocks={blocks} />
        <div className="p-2.5">
          <div className={submitLook}>{texts.submit}</div>
        </div>
      </FormPaper>
    </section>
  )
}

const Blocks = ({ blocks }: { blocks: FormBlock[] }) =>
  blocks.map((block) => (
    <div key={block.id} className={isColumns(block) ? undefined : 'p-2.5'}>
      <BlockLook block={block} />
    </div>
  ))

function BlockLook({ block }: { block: FormBlock }) {
  if (isColumns(block)) {
    return (
      <div className="flex flex-col sm:flex-row">
        {block.columns.map(({ blocks }, index) => (
          <div key={index} className={columnLook} style={columnStyle(block, index)}>
            <Blocks blocks={blocks} />
          </div>
        ))}
      </div>
    )
  }
  if (isQuestion(block)) {
    const title = <bdi className="min-w-0 wrap-anywhere">{block.title}</bdi>
    return <QuestionLook block={block} title={title} />
  }
  if (block.type === 'heading') {
    return (
      // The headings of the form are not those of this page.
      <p className={cx(headingLook, headingSizes[block.level - 1])}>{block.text}</p>
    )
  }
  if (block.type === 'paragraph') return <LinesLook lines={block.lines} />
  return block.picture ? (
    <EmailPicture id={block.picture} alt={block.alt} style={{ borderRadius: 8 }} />
  ) : null
}
