import { MergeTextField, useWords } from '@vocator/ui-kit'
import { useRef } from 'react'
import { complete, linkOf, partsOfLink } from './link-parts.ts'
import { emailWords } from './words.ts'

/** The address of a link, which can have personal fields after the domain. */
export function LinkField({
  value = '',
  onChange,
  ...props
}: {
  label: string
  hint?: string
  error?: string
  value?: string
  onChange: (link: string) => void
  onEnter?: () => void
}) {
  const text = useWords(emailWords)
  /** The same parts as long as nobody else changes the address, so the cursor stays. */
  const last = useRef({ link: value, parts: partsOfLink(value) })
  if (last.current.link !== value) last.current = { link: value, parts: partsOfLink(value) }
  return (
    <MergeTextField
      {...props}
      compact
      fields={Object.entries(text.fields).map(([id, label]) => ({ id, label }))}
      value={last.current.parts}
      onChange={(parts) => {
        const link = linkOf(parts).slice(0, 2000)
        last.current = { link, parts }
        onChange(link)
      }}
      onBlur={() => {
        const link = complete(value)
        if (link !== value) onChange(link)
      }}
    />
  )
}
