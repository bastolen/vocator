import { DesktopIcon, DeviceMobileIcon } from '@phosphor-icons/react'
import { cx, Segmented, Stack, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { directionOf, questionsIn, type FormContent } from '../../../server/src/form-content.ts'
import { Which, type Version } from '../editor/versions.tsx'
import { emailWords } from '../emails/words.ts'
import { usePhone } from '../use-phone.ts'
import { FormLook } from './form-look.tsx'
import { formWords } from './words.ts'

/** The form on an example of a landing page, on a computer or a phone. Nobody can fill it in here. */
export function FormPreview({
  content,
  published,
  which,
  onWhich,
  children,
}: {
  content: FormContent
  /** Whether there is a published version to choose. */
  published: boolean
  which: Version
  onWhich: (which: Version) => void
  /** What this version means for visitors. */
  children: string
}) {
  const text = useWords(formWords)
  const { width: widthLabel, computer, phone } = useWords(emailWords)
  const onPhone = usePhone()
  const [width, setWidth] = useState<'computer' | 'phone'>(onPhone ? 'phone' : 'computer')
  const hidden = questionsIn(content.blocks).filter(({ type }) => type === 'hidden')
  return (
    <Stack>
      <Which
        {...{ text, published, which, onWhich }}
        more={
          <div className="ms-auto max-sm:ms-0">
            <Segmented
              label={widthLabel}
              value={width}
              onChange={setWidth}
              options={[
                { value: 'computer', label: computer, icon: DesktopIcon },
                { value: 'phone', label: phone, icon: DeviceMobileIcon },
              ]}
            />
          </div>
        }
      >
        {children}
      </Which>
      {hidden.length > 0 && (
        <p className="text-text-muted">
          {text.previewHidden(hidden.map(({ title }) => `\u2068${title}\u2069`).join(', '))}
        </p>
      )}
      {/* On a small window the page of a computer scrolls, also with the keyboard. */}
      <div
        role="region"
        aria-label={text.preview}
        tabIndex={0}
        className="overflow-x-auto rounded-card bg-surface-strong p-3 max-sm:-mx-4 max-sm:rounded-none"
      >
        <div
          className="mx-auto overflow-hidden rounded-control"
          style={width === 'phone' ? { width: 375, maxWidth: '100%' } : { minWidth: 960 }}
        >
          <LandingPage content={content} />
        </div>
      </div>
    </Stack>
  )
}

/** A line of text that is only there to show its place. */
const Line = ({ className }: { className: string }) => (
  <span className={cx('block h-3 rounded-full bg-[#e4e4e4]', className)} />
)

/**
 * An example in gray, so it is clear what is the form and what is the page. It looks at its own width
 * and not at that of the window, because the example of a phone is also on a computer.
 */
function LandingPage({ content }: { content: FormContent }) {
  const text = useWords(formWords)
  return (
    <div
      dir={directionOf(content.blocks)}
      className="@container/page bg-white text-[#1f1f1f] [color-scheme:light]"
    >
      <div
        aria-hidden
        className="flex items-center gap-6 border-b border-[#ececec] px-10 py-5 @max-3xl/page:px-4"
      >
        <span className="size-8 rounded-full bg-[#cfcfcf]" />
        <Line className="w-28" />
        <span className="ms-auto flex gap-6 @max-3xl/page:hidden">
          <Line className="w-16" />
          <Line className="w-16" />
          <Line className="w-16" />
        </span>
      </div>
      <div className="grid grid-cols-2 items-start gap-14 bg-[#f6f6f6] px-10 py-16 @max-3xl/page:grid-cols-1 @max-3xl/page:gap-8 @max-3xl/page:px-4 @max-3xl/page:py-8">
        <div className="flex flex-col gap-5">
          {/* Not a heading of this page, and in the language of Vocator. */}
          <p
            dir="auto"
            className="text-[40px] leading-[48px] font-semibold @max-3xl/page:text-[28px] @max-3xl/page:leading-[36px]"
          >
            {text.exampleTitle}
          </p>
          <p dir="auto" className="text-[17px] leading-[27px] text-[#5c5c5c]">
            {text.exampleText}
          </p>
          <div aria-hidden className="flex flex-col gap-3 pt-2">
            <Line className="w-full" />
            <Line className="w-11/12" />
            <Line className="w-2/3" />
          </div>
        </div>
        <FormLook content={content} />
      </div>
      <div
        aria-hidden
        className="grid grid-cols-3 gap-8 px-10 py-12 @max-3xl/page:grid-cols-1 @max-3xl/page:px-4 @max-3xl/page:py-8"
      >
        {[0, 1, 2].map((part) => (
          <div key={part} className="flex flex-col gap-3">
            <span className="h-28 rounded-[8px] bg-[#ececec]" />
            <Line className="w-1/2" />
            <Line className="w-5/6" />
          </div>
        ))}
      </div>
    </div>
  )
}
