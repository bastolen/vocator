import { useState } from 'react';
import { expect } from 'storybook/test';

import { SizeField, Stack, type Size } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Picks a font size: S, M, L or XL out of the theme, or a number of your own.
 *
 * - A size of the theme is stored as `m`, so it follows when the theme changes. A number stays the same.
 * - While nothing is chosen, the number field shows the `inherited` size, and the `hint` says where it comes from.
 * - A number that is too low or too high becomes the nearest one that is possible, when someone leaves the field.
 *
 * **With the keyboard and a screen reader**
 *
 * - Every size is a button that says how many pixels it is. Pressing the chosen one again takes the choice back.
 * - In the number field, up and down change it by one.
 */
const meta = preview.meta({
  title: 'Styling/SizeField',
  component: SizeField,
});

const sizes = { s: 13, m: 16, l: 20, xl: 28 };

export const Examples = meta.story(function Example() {
  const [text, setText] = useState<Size | undefined>('m');
  const [heading, setHeading] = useState<Size | undefined>(34);
  const [own, setOwn] = useState<Size>();
  return (
    <Stack className="w-[208px]">
      <SizeField label="Font size" sizes={sizes} value={text} onChange={setText} />
      <SizeField label="Size of heading 1" sizes={sizes} value={heading} onChange={setHeading} />
      <SizeField
        label="Size of the button"
        sizes={sizes}
        value={own}
        inherited="l"
        hint={own ? undefined : 'From email'}
        onChange={setOwn}
      />
    </Stack>
  );
});

export const OwnNumber = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const [first, , last] = canvas.getAllByRole('spinbutton', { name: 'Custom size px' });
    await userEvent.type(sure(first), '18');
    await expect(first).toHaveValue(18);
    await expect(canvas.getAllByRole('button', { name: 'M, 16 px' })[0]).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await userEvent.clear(sure(first));
    await userEvent.type(sure(first), '300');
    await userEvent.tab();
    await expect(first).toHaveValue(96);
    await userEvent.type(sure(last), '{ArrowUp}');
    await expect(last).toHaveValue(21);
  },
});
