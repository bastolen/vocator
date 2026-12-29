import { GaugeIcon } from '@phosphor-icons/react';

import type { FormQuestionScreen } from '@vocator/plugin-kit/screen';
import { Field, useWords } from '@vocator/ui-kit';

const words = {
  en: { low: 'What 1 means', high: 'What 5 means' },
  nl: { low: 'Wat 1 betekent', high: 'Wat 5 betekent' },
};

interface Settings {
  low: string;
  high: string;
}

/** A form is always light, so these colors do not follow the theme of Vocator. */
const box = {
  flexGrow: 1,
  padding: '10px 0',
  border: '1px solid #957886',
  borderRadius: 8,
  textAlign: 'center',
} as const;

/** How the question looks in the form builder, and its settings next to the form. */
const scale: FormQuestionScreen<Settings> = {
  icon: GaugeIcon,
  start: { low: '', high: '' },

  Show({ settings: { low, high } }) {
    const text = useWords(words);
    return (
      <span style={{ display: 'grid', gap: 6 }}>
        <span style={{ display: 'flex', gap: 8 }}>
          {[1, 2, 3, 4, 5].map((step) => (
            <span key={step} style={box}>
              {step}
            </span>
          ))}
        </span>
        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 16, fontSize: 14 }}>
          <bdi>{low || text.low}</bdi>
          <bdi>{high || text.high}</bdi>
        </span>
      </span>
    );
  },

  Settings({ settings: { low, high }, onChange }) {
    const text = useWords(words);
    return (
      <>
        <Field
          label={text.low}
          maxLength={100}
          value={low}
          onChange={({ target }) => onChange({ low: target.value })}
        />
        <Field
          label={text.high}
          maxLength={100}
          value={high}
          onChange={({ target }) => onChange({ high: target.value })}
        />
      </>
    );
  },
};

export const formQuestions = { scale };
