import { useState } from 'react';
import { expect } from 'storybook/test';

import { BorderField, type Border } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { themeColors } from './theme-colors.ts';

/**
 * The width, the style and the colour of a border, stored together.
 *
 * - Picking a style or a colour without a width gives a border of 1 px, so the choice shows.
 * - A width of 0 is no border, also when the theme has one. To follow the theme again, reset it in the `OptionGroup`.
 * - Set `hideLabel` in an `OptionGroup` that already has the title "Border".
 * - The colour works as in a `ColorField`.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is a group with the name of the label, with three fields in it.
 */
const meta = preview.meta({
  title: 'Styling/BorderField',
  component: BorderField,
});

export const Examples = meta.story(function Example() {
  const [border, setBorder] = useState<Border>();
  return (
    <div className="w-[208px]">
      <BorderField label="Border" colors={themeColors} value={border} onChange={setBorder} />
    </div>
  );
});

export const PicksAStyle = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('combobox', { name: /Style/ }));
    await userEvent.click(canvas.getByRole('option', { name: 'Dotted' }));
    const width = canvas.getByRole('spinbutton', { name: 'Width px' });
    await expect(width).toHaveValue(1);
    await userEvent.clear(width);
    await userEvent.type(width, '3');
    await expect(width).toHaveValue(3);
    await expect(canvas.getByRole('combobox', { name: /Style/ })).toHaveTextContent('Dotted');
  },
});
