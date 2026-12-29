import { useState } from 'react';
import { expect, screen } from 'storybook/test';

import { ChoicesField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Picks several things from a list, such as the segments an email goes to.
 *
 * - The list stays open while someone chooses. The field shows what was chosen.
 * - For up to five choices, show them all as a `Checkbox` each.
 * - When people type their own words, use a `TagField`.
 *
 * **With the keyboard and a screen reader**
 *
 * - It opens on the search. Tab goes to the choices and Space ticks one.
 * - Escape closes it. How many choices were found is read aloud.
 */
const meta = preview.meta({
  title: 'Fields/ChoicesField',
  component: ChoicesField,
});

export const Examples = meta.story({
  render: function Example() {
    const [segments, setSegments] = useState(['1', '3']);
    return (
      <ChoicesField
        label="Send to"
        values={segments}
        onChange={setSegments}
        options={[
          { value: '1', label: 'Newsletter readers', detail: '4,210 people' },
          { value: '2', label: 'Took a course before', detail: '1,204 people' },
          { value: '3', label: 'People near Utrecht', detail: '318 people' },
        ]}
      />
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Send to/ }));
    await expect(await screen.findByText('318 people')).toBeVisible();
  },
});
