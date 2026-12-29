import { HandWavingIcon } from '@phosphor-icons/react';

import { useMergeFields, type EmailBlockScreen } from '@vocator/plugin-kit/screen';
import { MergeTextField, Switch, useWords, type TextPart } from '@vocator/ui-kit';

import { countdown } from './countdown-look.tsx';

const words = {
  en: { text: 'Greeting', emoji: 'Waving hand', empty: 'Hello there' },
  nl: { text: 'Begroeting', emoji: 'Zwaaiende hand', empty: 'Hallo daar' },
};

interface Settings {
  text: TextPart[];
  emoji: boolean;
}

/** How the block looks in the editor, and its settings next to the email. */
const greeting: EmailBlockScreen<Settings> = {
  icon: HandWavingIcon,
  start: { text: [], emoji: true },

  Look({ settings: { text, emoji } }) {
    const { empty } = useWords(words);
    return (
      <>
        {emoji && '👋 '}
        <strong>
          {text.map((part) => (part.type === 'text' ? part.text : `{{${part.field}}}`)).join('') ||
            empty}
        </strong>
      </>
    );
  },

  Settings({ settings: { text, emoji }, onChange }) {
    const own = useWords(words);
    // Everything that an email can fill in, also from other plugins.
    const fields = useMergeFields();
    return (
      <>
        <MergeTextField
          label={own.text}
          value={text}
          onChange={(text) => onChange({ text })}
          fields={fields}
        />
        <Switch label={own.emoji} on={emoji} onChange={(emoji) => onChange({ emoji })} />
      </>
    );
  },
};

export const emailBlocks = { greeting, countdown };
