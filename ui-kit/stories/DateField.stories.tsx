import { useState } from 'react';
import { expect, screen, waitFor } from 'storybook/test';

import { DateField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Picks a day.
 *
 * - `min` is the first day someone may choose. Say why in the hint.
 * - Put a time in its own field next to it.
 *
 * **With the keyboard and a screen reader**
 *
 * - The arrow keys go to the next day or week, Page Up and Page Down to another month. Enter picks the day.
 * - Every day is read with its weekday. The week starts on the day that is usual in the country.
 */
const meta = preview.meta({
  title: 'Fields/DateField',
  component: DateField,
});

export const Examples = meta.story({
  render: function Example() {
    const [day, setDay] = useState('2027-01-14');
    return (
      <DateField
        label="Send on"
        value={day}
        onChange={setDay}
        min="2027-01-12"
        today="2027-01-12"
        hint="From tomorrow on."
      />
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Send on/ }));
    await expect(await screen.findByText('January 2027')).toBeVisible();
  },
});

export const WithTheKeyboard = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: /Send on/ });
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Thursday 14 January' })).toHaveFocus(),
    );
    await userEvent.keyboard('{ArrowDown}{PageDown}');
    await expect(screen.getByRole('button', { name: 'Sunday 21 February' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(button).toHaveAccessibleName(/21 February/);
  },
});

/** `anyYear` is for a day long ago. `canClear` is for a field that may stay empty. */
export const LongAgo = meta.story({
  render: function LongAgo() {
    const [day, setDay] = useState('2027-01-31');
    return (
      <DateField
        anyYear
        canClear
        label="Birthdate"
        value={day}
        onChange={setDay}
        today="2027-01-12"
      />
    );
  },
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: /Birthdate/ });
    await userEvent.click(button);
    const year = await screen.findByRole('textbox', { name: 'Year' });
    await userEvent.clear(year);
    await userEvent.type(year, '1988');
    // From 31 January to the last day of February.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Month' }), 'February');
    await userEvent.click(screen.getByRole('button', { name: 'Monday 29 February' }));
    await expect(button).toHaveAccessibleName(/29 February 1988/);
    await userEvent.click(button);
    await userEvent.click(await screen.findByRole('button', { name: 'Clear' }));
    await expect(button).toHaveAccessibleName(/Choose a day/);
  },
});
