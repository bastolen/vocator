import { useState } from 'react';

import { Radios, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Exactly one of two to five choices, all in sight.
 *
 * - Give a choice a `detail` when its label does not say enough.
 * - Use `detailBeside` when all details are short.
 * - Use `beside` to compare two values, such as when two contacts are merged. On a phone they are below each other, so say in the `detail` which is which.
 * - For five or more, use a `SelectField`.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the chosen one and the arrow keys choose another.
 * - The label is read before the choice, and the detail after it.
 */
const meta = preview.meta({
  title: 'Fields/Radios',
  component: Radios,
});

export const Examples = meta.story(function Example() {
  const [again, setAgain] = useState('always');
  const [phone, setPhone] = useState('first');
  return (
    <Stack>
      <Radios
        label="Can someone join twice?"
        value={again}
        onChange={setAgain}
        options={[
          { value: 'always', label: 'Yes, every time', detail: 'Each booking starts its own run.' },
          { value: 'once', label: 'No, only once' },
        ]}
      />
      <Radios
        beside
        label="Phone"
        value={phone}
        onChange={setPhone}
        options={[
          { value: 'first', label: '+31 6 5550 1007', detail: 'Joris Bakker' },
          { value: 'second', label: '+31 6 5550 1008', detail: 'J. Bakker' },
        ]}
      />
    </Stack>
  );
});
