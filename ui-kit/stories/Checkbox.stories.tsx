import { useState } from 'react';

import { Checkbox, Columns, Radios, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A yes or no that is saved with the rest of a form.
 *
 * - Write the label so that a tick means yes. Never "Do not send".
 * - Use `Radios` when someone must choose exactly one of a few, and each choice deserves a line of explanation.
 * - For something that works at once, without saving, use a `Switch`.
 */
const meta = preview.meta({
  title: 'Fields/Checkbox',
  component: Checkbox,
});

export const Examples = meta.story(function Example() {
  const [again, setAgain] = useState('always');
  return (
    <Columns>
      <Stack gap="small">
        <Checkbox label="Send me a copy" defaultChecked />
        <Checkbox label="Count opens and clicks" hint="Adds a small picture to the email." />
        <Checkbox label="Use the sending domain" disabled />
      </Stack>
      <Radios
        label="Can someone join twice?"
        value={again}
        onChange={setAgain}
        options={[
          { value: 'always', label: 'Yes, every time', detail: 'Each booking starts its own run.' },
          { value: 'once', label: 'No, only once' },
        ]}
      />
    </Columns>
  );
});
