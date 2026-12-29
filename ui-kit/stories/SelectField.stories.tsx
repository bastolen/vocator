import { useState } from 'react';
import { expect, fn, screen, waitFor } from 'storybook/test';

import { Button, Columns, Flag, SelectField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Picks one thing from a short list.
 *
 * - Use it from about five choices, or when there is little room. For two to four, `Radios` or `Segmented` show them all at once. With more than seven, `ChoiceField` has a search.
 * - A choice can have a small picture in front (`before`) and a line that explains it (`detail`). `group` puts a heading above choices that belong together.
 * - The picture is not read aloud, so the label must say it all.
 * - Give a label in another language its `lang`, so a screen reader says it well.
 * - In a form that reads its fields by name, give it a `name`.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is read as a field with its label and what was chosen.
 * - Enter, the space bar and the arrow keys open the list. The arrow keys, Home and End move through it.
 * - Typing goes to the choice that starts with those letters.
 * - Enter or the space bar picks one. Escape and Tab leave it as it was.
 * - The focus stays on the field. The active choice has a ring, also in high contrast.
 */
const meta = preview.meta({
  title: 'Fields/SelectField',
  component: SelectField,
});

const roles = [
  { value: 'admin', label: 'Administrator', detail: 'Can do everything.' },
  { value: 'marketer', label: 'Marketer', detail: 'Makes and sends campaigns.' },
  { value: 'editor', label: 'Editor', detail: 'Writes, but sends nothing.' },
];

const languages = [
  { value: 'en', label: 'English', lang: 'en', before: <Flag language="en" /> },
  { value: 'nl', label: 'Nederlands', lang: 'nl', before: <Flag language="nl" /> },
];

const moments = [
  { value: 'now', label: 'Right away' },
  { value: 'hour', label: 'After an hour', group: 'Later' },
  { value: 'day', label: 'After a day', group: 'Later' },
  { value: 'week', label: 'After a week', group: 'Later' },
];

export const Examples = meta.story(function Example() {
  const [language, setLanguage] = useState('nl');
  return (
    <Columns min={220}>
      <SelectField label="Language" value={language} onChange={setLanguage} options={languages} />
      <SelectField label="Role" defaultValue="marketer" options={roles} />
      <SelectField label="Send it" options={moments} hint="People read it in their own time." />
      <SelectField label="Nothing chosen" placeholder="Choose a moment" options={moments} />
      <SelectField
        label="Wrong"
        placeholder="Choose a moment"
        options={moments}
        error="Choose when to send it."
      />
      <SelectField label="Off" disabled options={moments} />
    </Columns>
  );
});

export const Open = meta.story({
  render: () => <SelectField label="Role" defaultValue="marketer" options={roles} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('combobox', { name: 'Role' }));
    await expect(await screen.findByRole('option', { name: /^Marketer/ })).toBeVisible();
  },
});

export const OpenInGroups = meta.story({
  render: () => <SelectField label="Send it" options={moments} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('combobox', { name: 'Send it' }));
    await expect(await screen.findByRole('group', { name: 'Later' })).toBeVisible();
  },
});

const changed = fn();

export const WithTheKeyboard = meta.story({
  tags: ['!autodocs'],
  render: () => (
    <>
      <SelectField label="Send it" name="moment" options={moments} onChange={changed} />
      <Button>Next</Button>
    </>
  ),
  play: async ({ canvas, canvasElement, userEvent }) => {
    changed.mockClear();
    const field = canvas.getByRole('combobox', { name: 'Send it' });
    const opened = (yes: boolean) =>
      waitFor(() => expect(field).toHaveAttribute('aria-expanded', String(yes)));
    const active = (label: string) =>
      waitFor(() =>
        expect(
          document.getElementById(sure(field.getAttribute('aria-activedescendant'))),
        ).toHaveTextContent(label),
      );
    await userEvent.tab();
    await expect(field).toHaveFocus();

    // Looking around changes nothing, and Escape leaves it as it was.
    await userEvent.keyboard('{ArrowDown}');
    await opened(true);
    await active('Right away');
    await userEvent.keyboard('{ArrowUp}{ArrowDown}{ArrowDown}');
    await active('After a day');
    await userEvent.keyboard('{Escape}');
    await opened(false);
    await expect(field).toHaveFocus();
    await expect(field).toHaveTextContent('Right away');
    await expect(changed).not.toHaveBeenCalled();

    await userEvent.keyboard('{End}');
    await opened(true);
    await active('After a week');
    await userEvent.keyboard('{Home}');
    await active('Right away');
    await userEvent.keyboard('{ArrowDown}{Enter}');
    await opened(false);
    await expect(field).toHaveTextContent('After an hour');
    await expect(field).toHaveFocus();
    await expect(changed).toHaveBeenLastCalledWith('hour');

    // Letters with a space in between.
    await userEvent.keyboard('after a d');
    await opened(true);
    await active('After a day');
    await userEvent.keyboard('{Enter}');
    await opened(false);
    await expect(canvasElement.querySelector('[name=moment]')).toHaveValue('day');

    // The space bar opens and picks, once.
    await new Promise((done) => setTimeout(done, 750));
    await userEvent.keyboard(' ');
    await opened(true);
    await userEvent.keyboard('{ArrowDown} ');
    await opened(false);
    await expect(field).toHaveTextContent('After a week');

    // Tab goes on without a change.
    await userEvent.keyboard('{Enter}');
    await opened(true);
    await userEvent.keyboard('{Home}');
    await userEvent.tab();
    await opened(false);
    await expect(canvas.getByRole('button', { name: 'Next' })).toHaveFocus();
    await expect(changed).toHaveBeenCalledTimes(3);
  },
});
