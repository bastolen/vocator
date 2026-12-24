import { HandWavingIcon } from '@phosphor-icons/react'
import type { EmailBlockScreen } from '@vocator/plugin-kit/screen'
import { MergeTextField, Switch, useWords, type TextPart } from '@vocator/ui-kit'

const words = {
  en: { text: 'Greeting', emoji: 'Waving hand', firstName: 'First name', empty: 'Hello there' },
  nl: { text: 'Begroeting', emoji: 'Zwaaiende hand', firstName: 'Voornaam', empty: 'Hallo daar' },
}

interface Settings {
  text: TextPart[]
  emoji: boolean
}

/** How the block looks in the editor, and its settings next to the email. */
const greeting: EmailBlockScreen<Settings> = {
  icon: HandWavingIcon,
  start: { text: [], emoji: true },

  Look({ settings: { text, emoji } }) {
    const { empty, firstName } = useWords(words)
    return (
      <>
        {emoji && '👋 '}
        <strong>
          {text.map((part) => (part.type === 'text' ? part.text : `{${firstName}}`)).join('') ||
            empty}
        </strong>
      </>
    )
  },

  Settings({ settings: { text, emoji }, onChange }) {
    const own = useWords(words)
    return (
      <>
        <MergeTextField
          label={own.text}
          value={text}
          onChange={(text) => onChange({ text })}
          fields={[{ id: 'firstName', label: own.firstName }]}
        />
        <Switch label={own.emoji} on={emoji} onChange={(emoji) => onChange({ emoji })} />
      </>
    )
  },
}

export const emailBlocks = { greeting }
