import { PaletteIcon } from '@phosphor-icons/react';

import type { FormQuestionScreen } from '@vocator/plugin-kit/screen';
import { TextArea, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

const colors: FormQuestionScreen<{ choices: string }> = {
  icon: PaletteIcon,
  start: { choices: '' },
  Show({ settings: { choices } }) {
    const text = useWords(words);
    return (
      <span style={{ display: 'block', whiteSpace: 'pre-line' }}>{choices || text.choices}</span>
    );
  },
  Settings({ settings: { choices }, onChange }) {
    const text = useWords(words);
    return (
      <TextArea
        label={text.choices}
        hint={text.choicesHint}
        value={choices}
        onChange={({ target }) => onChange({ choices: target.value })}
      />
    );
  },
};

export const formQuestions = { colors };
