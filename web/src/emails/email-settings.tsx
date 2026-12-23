import { Button, ColourField, NumberField, Stack, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { emailWidth, type EmailStyle } from '../../../server/src/email-content.ts'
import { emailWords } from './words.ts'

/** The settings of the whole email. What nobody chose is not in `style`. */
export function EmailSettings({
  style = {},
  onChange,
}: {
  style?: EmailStyle
  onChange: (change: EmailStyle) => void
}) {
  const text = useWords(emailWords)
  return (
    <Stack>
      <Colour
        label={text.background}
        value={style.background}
        standard="#ffffff"
        onChange={(background) => onChange({ background })}
      />
      <Colour
        label={text.contentBackground}
        value={style.contentBackground}
        standard="#ffffff"
        onChange={(contentBackground) => onChange({ contentBackground })}
      />
      <Width value={style.width} onChange={(width) => onChange({ width })} />
    </Stack>
  )
}

function Colour({
  label,
  value,
  standard,
  onChange,
}: {
  label: string
  value?: string
  standard: string
  onChange: (value?: string) => void
}) {
  const text = useWords(emailWords)
  // What someone types is only a color once it is complete.
  const [typed, setTyped] = useState<string>()
  return (
    <div onBlur={() => setTyped(undefined)}>
      <ColourField
        label={label}
        value={typed ?? value ?? standard}
        error={typed && typed.length > 6 && !isColour(typed) ? text.badColour : undefined}
        onChange={(next) => {
          setTyped(next)
          if (isColour(next)) onChange(next.toLowerCase())
        }}
      />
      {value !== undefined && <Reset label={label} onReset={() => onChange(undefined)} />}
    </div>
  )
}

/** Goes back to the look of before. The field stays, so the keyboard goes on there. */
function Reset({ label, onReset }: { label: string; onReset: () => void }) {
  const text = useWords(emailWords)
  return (
    <Button
      type="button"
      kind="quiet"
      size="small"
      aria-label={text.resetOf(label)}
      className="-ms-2 mt-1"
      onClick={({ currentTarget }) => {
        const field = currentTarget.parentElement?.querySelector<HTMLElement>('input:last-of-type')
        onReset()
        field?.focus()
      }}
    >
      {text.reset}
    </Button>
  )
}

const isColour = (typed: string) => /^#[0-9a-f]{6}$/i.test(typed)

function Width({ value, onChange }: { value?: number; onChange: (value?: number) => void }) {
  const text = useWords(emailWords)
  const { least, most, standard } = emailWidth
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
        value={typed ?? value ?? standard}
        error={typed !== undefined && !fits(typed) ? text.badWidth : undefined}
        onChange={({ target }) => {
          setTyped(target.value)
          if (fits(target.value)) onChange(Number(target.value))
        }}
      />
      {value !== undefined && <Reset label={text.width} onReset={() => onChange(undefined)} />}
    </div>
  )
}
