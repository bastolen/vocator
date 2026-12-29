import { useState } from 'react';
import { expect, screen, waitFor } from 'storybook/test';

import { QuickChoice, Row } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * One out of a few, that you change right in a table.
 *
 * - It has no border, so a table full of them stays quiet. In a form, use a `ChoiceField` or `Radios`.
 * - `label` says what it is about, also for whom: "Role of Lotte Smit".
 * - It changes at once, so tell that it worked with a `toast()`, or collect changes in a `SaveBar`.
 * - Use `quiet` for a value that means "nothing" or "no".
 *
 * **With the keyboard and a screen reader**
 *
 * - It is read as "Role of Lotte Smit: Marketer".
 * - Enter opens it on the choice of now. The arrow keys move and Enter picks one.
 */
const meta = preview.meta({
  title: 'Fields/QuickChoice',
  component: QuickChoice,
});

export const Examples = meta.story(function Example() {
  const [role, setRole] = useState('marketer');
  const [may, setMay] = useState('no');
  return (
    <Row gap="large">
      <QuickChoice
        label="Role of Lotte Smit"
        value={role}
        onChange={setRole}
        options={[
          { value: 'marketer', label: 'Marketer' },
          { value: 'editor', label: 'Editor' },
          { value: 'reader', label: 'Reader' },
        ]}
      />
      <QuickChoice
        label="Contacts, delete"
        caret="down"
        quiet={may === 'no'}
        value={may}
        onChange={setMay}
        options={[
          { value: 'yes', label: 'Yes' },
          { value: 'no', label: 'No' },
        ]}
      />
    </Row>
  );
});

export const WithTheKeyboard = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Role of Lotte Smit: Marketer' });
    button.focus();
    await userEvent.keyboard('{Enter}');
    const chosen = await screen.findByRole('menuitemradio', { name: 'Marketer', checked: true });
    await waitFor(() => expect(chosen).toHaveFocus());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await expect(button).toHaveAccessibleName('Role of Lotte Smit: Editor');
    await waitFor(() => expect(button).toHaveFocus());
  },
});
