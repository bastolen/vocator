import { TimerIcon } from '@phosphor-icons/react';

import type { EmailBlockScreen } from '@vocator/plugin-kit/screen';
import { Field, useWords } from '@vocator/ui-kit';

const words = {
  en: { day: 'Day', label: 'Text above it', empty: 'Choose a day' },
  nl: { day: 'Dag', label: 'Tekst erboven', empty: 'Kies een dag' },
};

interface Settings {
  day: string;
  label: string;
}

/** How the block for landing pages looks in the editor, and its settings. */
export const countdown: EmailBlockScreen<Settings> = {
  icon: TimerIcon,
  start: { day: '', label: '' },

  Look({ settings: { day, label } }) {
    const { empty } = useWords(words);
    return (
      <>
        {label.trim() && <p>{label}</p>}
        <p style={{ fontSize: '2em', lineHeight: 1.3, fontWeight: 700 }}>{day || empty}</p>
      </>
    );
  },

  Settings({ settings: { day, label }, onChange }) {
    const own = useWords(words);
    return (
      <>
        <Field
          type="date"
          label={own.day}
          value={day}
          onChange={({ target }) => onChange({ day: target.value })}
        />
        <Field
          label={own.label}
          value={label}
          onChange={({ target }) => onChange({ label: target.value })}
        />
      </>
    );
  },
};
