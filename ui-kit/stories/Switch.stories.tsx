import { useState } from 'react';
import { expect } from 'storybook/test';

import { Stack, Switch } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Turns something on or off at once.
 *
 * - The label names the thing, not the action: "Website tracking", not "Turn on tracking".
 * - Do not put it in a form with a save button. Use a `Checkbox` there.
 *
 * **With the keyboard and a screen reader**
 *
 * - Space or Enter turns it on or off. A screen reader says "on" or "off", and the hint.
 */
const meta = preview.meta({
  title: 'Fields/Switch',
  component: Switch,
});

export const Examples = meta.story(function Example() {
  const [tracking, setTracking] = useState(true);
  const [digest, setDigest] = useState(false);
  return (
    <Stack>
      <Switch
        label="Website tracking"
        hint="Sees which pages your contacts visit."
        on={tracking}
        onChange={setTracking}
      />
      <Switch
        label="Weekly summary"
        hint="By email, on Monday morning."
        on={digest}
        onChange={setDigest}
      />
    </Stack>
  );
});

export const WithTheKeyboard = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const first = sure(canvas.getAllByRole('switch')[0]);
    const before =
      first.getAttribute('aria-checked') ?? String((first as HTMLInputElement).checked);
    first.focus();
    await userEvent.keyboard(' ');
    const after = first.getAttribute('aria-checked') ?? String((first as HTMLInputElement).checked);
    await expect(after).not.toBe(before);
  },
});
