import { useState } from 'react';

import { SliderField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Picks a number where about right is good enough, such as how to share people over two versions.
 *
 * - The number is always visible next to it. `format` turns it into words.
 * - For an exact number, use a `NumberField`.
 *
 * **With the keyboard and a screen reader**
 *
 * - The arrow keys change it by one `step`. The amount is read the way `format` writes it.
 */
const meta = preview.meta({
  title: 'Fields/SliderField',
  component: SliderField,
});

export const Examples = meta.story(function Example() {
  const [share, setShare] = useState(30);
  return (
    <SliderField
      label="People who get the new version"
      value={share}
      onChange={setShare}
      step={5}
      format={(value) => `${value}%`}
      hint="The others get the version you have now."
    />
  );
});
