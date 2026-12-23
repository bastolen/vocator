import { useState } from 'react'
import { Segmented } from './actions.tsx'
import { SelectField } from './fields.tsx'
import { useLanguage, useText } from './language.tsx'
import { languages } from './words.ts'

export type Mode = 'device' | 'light' | 'dark'

const key = 'vocator-mode'
const page = document.documentElement

function show(mode: string | null) {
  if (mode === 'light' || mode === 'dark') page.dataset.mode = mode
  else delete page.dataset.mode
}

// Before the first screen is drawn, so it never starts in the wrong colours.
try {
  show(localStorage.getItem(key))
} catch {
  // Without storage, Vocator follows the device.
}

/** Lets someone choose between light, dark and what their device does. This browser remembers it. */
export function ModeChoice() {
  const [mode, setMode] = useState<Mode>((page.dataset.mode as Mode) ?? 'device')
  const text = useText()
  return (
    <Segmented
      label={text.lightOrDark}
      value={mode}
      onChange={(next) => {
        setMode(next)
        show(next)
        localStorage.setItem(key, next)
      }}
      options={[
        { value: 'device', label: text.likeDevice },
        { value: 'light', label: text.light },
        { value: 'dark', label: text.dark },
      ]}
    />
  )
}

/** Lets someone choose the language of Vocator. This browser remembers it. */
export function LanguageChoice() {
  const text = useText()
  const { choice, choose } = useLanguage()
  return (
    <SelectField
      label={text.language}
      value={choice}
      onChange={(event) => choose(event.target.value)}
      options={[
        { value: 'device', label: text.likeDevice },
        ...languages.map(({ id, name }) => ({ value: id, label: name })),
      ]}
    />
  )
}
