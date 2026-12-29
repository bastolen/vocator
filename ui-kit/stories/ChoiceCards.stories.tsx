import { CalendarBlankIcon, NotePencilIcon, UsersIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { ChoiceCards } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Two to six choices that each deserve a picture and a sentence, such as the kind of campaign.
 *
 * - Use it at the start of something, when the choice decides what comes next.
 * - The title is the choice, the detail says when to pick it.
 * - For short choices without explanation, use `Radios` or `Segmented`.
 * - A choice that is not possible yet stays visible and says why.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the chosen card and the arrow keys choose another.
 */
const meta = preview.meta({
  title: 'Fields/ChoiceCards',
  component: ChoiceCards,
});

export const Examples = meta.story(function Example() {
  const [start, setStart] = useState('form');
  return (
    <ChoiceCards
      label="How do people get in?"
      value={start}
      onChange={setStart}
      options={[
        {
          value: 'form',
          title: 'They do something',
          detail: 'Such as filling in a form.',
          icon: NotePencilIcon,
        },
        {
          value: 'segment',
          title: 'They join a segment',
          detail: 'As soon as the rules match.',
          icon: UsersIcon,
        },
        {
          value: 'date',
          title: 'On a date',
          detail: 'Add a date field to your contacts first.',
          icon: CalendarBlankIcon,
          disabled: true,
        },
      ]}
    />
  );
});
