import { expect } from 'storybook/test';

import { Columns, Field, NumberField, PasswordField, TextArea } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * One line of text, with a label above it and help or an error below it.
 *
 * - Every field has a visible label. A placeholder is not a label, and is only for an example.
 * - `hint` helps before someone types. `error` says what is wrong and how to fix it, and replaces the hint.
 * - Check a field when someone leaves it, not while they type.
 * - Most fields are required, so mark the ones that are not: "Phone number, if you have it".
 * - `TextArea` is for more lines, `PasswordField` lets people see what they type, `NumberField` takes a `unit`.
 * - `height={44}` or `48` is for a form with only a few fields, such as signing in.
 * - All of them take the usual input props, such as `value`, `onChange`, `type` and `autoComplete`.
 *
 * **With the keyboard and a screen reader**
 *
 * - The hint or the mistake is read with the field. A new mistake is also read when it shows up.
 */
const meta = preview.meta({
  title: 'Fields/Field',
  component: Field,
});

export const Playground = meta.story({
  args: { label: 'Campaign name', hint: 'Only you and your colleagues see this.' },
});

export const Examples = meta.story(function Example() {
  return (
    <Columns min={240}>
      <Field
        label="Campaign name"
        defaultValue="Autumn open evening"
        hint="Only you and your colleagues see this."
      />
      <Field
        label="Reply address"
        defaultValue="hello@atelier"
        error="Add the part after the dot, such as .nl."
      />
      <PasswordField label="Password" defaultValue="ceramics" />
      <NumberField label="Wait" defaultValue={3} unit="days" />
      <TextArea label="Note" rows={2} />
      <Field label="Sender" defaultValue="Atelier Noord" disabled />
    </Columns>
  );
});

export const ReadsTheMistakeAloud = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas }) => {
    const field = canvas.getByRole('textbox', { name: 'Reply address' });
    await expect(field).toBeInvalid();
    await expect(field).toHaveAccessibleDescription('Add the part after the dot, such as .nl.');
  },
});
