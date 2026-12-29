import { useState } from 'react';
import { expect } from 'storybook/test';

import { SidesField, Stack, type Sides } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * The space on four sides, such as the padding of a block.
 *
 * - The sides change together while they are the same. The button next to the label unlinks them, and makes them the same again.
 * - It stores `start` and `end`, and people see Left and Right. Set `direction` to how the email reads, when that may differ from the screen.
 * - A side that nobody chose is left out, and shows the `inherited` number.
 *
 * **With the keyboard and a screen reader**
 *
 * - Every side is a number field with a name of its own. Up and down change it by one.
 * - The button says whether the sides are the same.
 */
const meta = preview.meta({
  title: 'Styling/SidesField',
  component: SidesField,
});

export const Examples = meta.story(function Example() {
  const [padding, setPadding] = useState<Sides | undefined>({
    top: 16,
    end: 16,
    bottom: 16,
    start: 16,
  });
  const [inner, setInner] = useState<Sides | undefined>({ top: 12, bottom: 12, start: 24 });
  return (
    <Stack className="w-[208px]">
      <SidesField label="Padding" value={padding} onChange={setPadding} />
      <SidesField
        label="Padding inside the button"
        value={inner}
        inherited={{ top: 8, end: 20, bottom: 8, start: 20 }}
        onChange={setInner}
      />
    </Stack>
  );
});

export const LinkedAndNot = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const top = sure(canvas.getAllByRole('spinbutton', { name: 'Top px' })[0]);
    const bottom = sure(canvas.getAllByRole('spinbutton', { name: 'Bottom px' })[0]);
    await userEvent.clear(top);
    await userEvent.type(top, '20');
    await expect(bottom).toHaveValue(20);
    const link = sure(canvas.getAllByRole('button', { name: 'Same on all sides' })[0]);
    await userEvent.click(link);
    await userEvent.clear(top);
    await userEvent.type(top, '21');
    await expect(top).toHaveValue(21);
    await expect(bottom).toHaveValue(20);
    await userEvent.click(link);
    await expect(bottom).toHaveValue(21);
  },
});

/** An email from right to left: `start` is on the right. */
export const OtherDirection = meta.story({
  args: {
    label: 'Padding',
    direction: 'rtl',
    value: { top: 0, end: 10, bottom: 0, start: 30 },
    onChange: () => {},
  },
  play: async ({ canvas }) => {
    const left = canvas.getByRole('spinbutton', { name: 'Left px' });
    const right = canvas.getByRole('spinbutton', { name: 'Right px' });
    await expect(left).toHaveValue(10);
    await expect(right).toHaveValue(30);
    await expect(left.getBoundingClientRect().left).toBeLessThan(
      right.getBoundingClientRect().left,
    );
  },
});
