import { HandWavingIcon } from '@phosphor-icons/react';

import type { CampaignStepScreen } from '@vocator/plugin-kit/screen';
import { Field, useWords } from '@vocator/ui-kit';

const texts = {
  en: { words: 'What to say' },
  nl: { words: 'Wat je wilt zeggen' },
};

/** How the step looks in a campaign, and its settings next to the canvas. */
const greet: CampaignStepScreen<{ words: string }> = {
  icon: HandWavingIcon,
  start: { words: '' },
  title: ({ words }) => words,

  Settings({ settings: { words }, onChange }) {
    const text = useWords(texts);
    return (
      <Field
        label={text.words}
        maxLength={100}
        value={words}
        onChange={({ target }) => onChange({ words: target.value })}
      />
    );
  },
};

export const campaignSteps = { greet };
