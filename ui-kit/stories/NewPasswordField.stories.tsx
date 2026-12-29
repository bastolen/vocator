import { useState } from 'react';
import { expect } from 'storybook/test';

import { NewPasswordField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * For choosing a password. It shows how far someone is.
 *
 * - Only the length counts. A short sentence is stronger and easier to remember than odd characters.
 * - `minLength` has to be the same as on the server.
 * - For a password that someone already has, use `PasswordField`.
 *
 * **With the keyboard and a screen reader**
 *
 * - How long it has to be is read with the field.
 */
const meta = preview.meta({
  title: 'Fields/NewPasswordField',
  component: NewPasswordField,
});

export const Examples = meta.story(function Example() {
  const [password, setPassword] = useState('courtyard');
  return (
    <NewPasswordField
      label="Password"
      minLength={12}
      value={password}
      onChange={(event) => setPassword(event.target.value)}
    />
  );
});

export const LongEnough = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByLabelText('Password');
    await expect(field).toHaveAccessibleDescription(/9 of at least 12 characters/);
    await userEvent.type(field, ' at noon');
    await expect(field).toHaveAccessibleDescription(/17 characters. That is long enough/);
  },
});
