import { PlusCircleIcon, ScalesIcon } from '@phosphor-icons/react';

import type { CampaignStepScreen } from '@vocator/plugin-kit/screen';
import { ChoiceField, Field, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

/** `title` and `paths` are no components, so they get the language from their tools. */
const inLanguage = (language: string) => (language === 'nl' ? words.nl : words.en);

const points: CampaignStepScreen<{ points: number; reason: string }> = {
  icon: PlusCircleIcon,
  start: { points: 1, reason: '' },
  title: ({ points }, { language }) => inLanguage(language).points(points),
  Settings({ settings: { points, reason }, onChange }) {
    const text = useWords(words);
    return (
      <>
        <Field
          type="number"
          min={1}
          max={100}
          label={text.howMany}
          value={points}
          onChange={({ target }) => onChange({ points: Number(target.value) || 1 })}
        />
        <Field
          label={text.reason}
          value={reason}
          maxLength={100}
          onChange={({ target }) => onChange({ reason: target.value })}
        />
      </>
    );
  },
};

const enough: CampaignStepScreen<{ least: number; field: string }> = {
  icon: ScalesIcon,
  look: 'tile',
  start: { least: 1, field: '' },
  paths(_settings, { language }) {
    const { yes, no } = inLanguage(language);
    return [
      { id: 'yes', title: yes },
      { id: 'no', title: no },
    ];
  },
  title: ({ least }, { language }) => inLanguage(language).points(least),
  Settings({ settings: { least, field }, onChange, tools: { fields } }) {
    const text = useWords(words);
    return (
      <>
        <Field
          type="number"
          min={0}
          max={1000}
          label={text.least}
          value={least}
          onChange={({ target }) => onChange({ least: Number(target.value) || 0 })}
        />
        <ChoiceField
          label={text.field}
          value={field}
          onChange={(field) => onChange({ field })}
          options={[
            { value: '', label: text.noField },
            ...fields.map(({ id, title }) => ({ value: id, label: title })),
          ]}
        />
      </>
    );
  },
};

export const campaignSteps = { points, enough };
