import { NumberField, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { emailWidth, type EmailStyle } from '../../../server/src/email-content.ts'
import { resolveEmail } from '../../../server/src/email-style.ts'
import type { Look } from './look.ts'
import { EmailStylePanel } from './style-panel.tsx'
import { emailWords } from './words.ts'

/** The settings of the whole email. What nobody chose is not in its style. */
export function EmailSettings({
  style,
  look,
  direction,
  onChange,
}: {
  style?: EmailStyle
  look: Look
  direction: 'ltr' | 'rtl'
  onChange: (change: EmailStyle) => void
}) {
  return (
    <EmailStylePanel
      {...{ look, style, direction, onChange }}
      width={
        <Width
          value={style?.width}
          now={resolveEmail(look, style).width}
          onChange={(width) => onChange({ width })}
        />
      }
    />
  )
}

function Width({
  value,
  now,
  onChange,
}: {
  value?: number
  /** What applies while it is empty. */
  now: number
  onChange: (value?: number) => void
}) {
  const text = useWords(emailWords)
  const { least, most } = emailWidth
  const [typed, setTyped] = useState<string>()
  const fits = (typed: string) => {
    const width = Number(typed)
    return Number.isInteger(width) && width >= least && width <= most
  }
  return (
    <div onBlur={() => setTyped(undefined)}>
      <NumberField
        label={text.width}
        hint={text.widthHint}
        unit="px"
        min={least}
        max={most}
        placeholder={String(now)}
        value={typed ?? value ?? ''}
        error={typed && !fits(typed) ? text.badWidth : undefined}
        onChange={({ target }) => {
          setTyped(target.value)
          if (!target.value && !target.validity.badInput) onChange(undefined)
          else if (fits(target.value)) onChange(Number(target.value))
        }}
      />
    </div>
  )
}
