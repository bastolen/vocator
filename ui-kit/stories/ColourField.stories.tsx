import { useState } from 'react';

import { ColourField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Picks a colour for something your customers see, such as a button in an email.
 *
 * - It is for the user's own brand. Vocator's screens always keep Vocator's colours.
 * - When there is a theme to choose from, use `ColorField`.
 */
const meta = preview.meta({
  title: 'Fields/ColourField',
  component: ColourField,
});

export const Examples = meta.story(function Example() {
  const [colour, setColour] = useState('#1d6a5c');
  return <ColourField label="Button colour" value={colour} onChange={setColour} />;
});
