import { Columns, Field, TextArea } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Every field looks the same in every state, so people learn it once.
 *
 * - **Empty:** a border you can find. An example inside only when the format is not obvious.
 * - **In use:** a ring in `color-action`. It is there with the keyboard and on a click.
 * - **Wrong:** a thicker border in `color-danger`, with an icon and a sentence that says how to fix it.
 * - **Off:** cannot be changed now. Say why in the hint.
 * - **Read only:** can be selected and copied, but not changed. Set `readOnly`.
 * - **Fixed text:** `before` and `after` hold the part that is always the same.
 */
const meta = preview.meta({
  title: 'Fields/FieldStates',
  component: Field,
});

export const Examples = meta.story(function Example() {
  return (
    <Columns min={200}>
      <Field label="Empty" placeholder="Such as Spring programme" />
      <Field label="Filled in" defaultValue="Spring programme" />
      <Field
        label="In use"
        defaultValue="Spring programme"
        style={{ outline: '2px solid var(--color-action)', outlineOffset: 2 }}
      />
      <Field label="Wrong" defaultValue="noor@" error="Add the part after the @." />
      <Field
        label="Off"
        defaultValue="Europe/Amsterdam"
        disabled
        hint="Set by your administrator."
      />
      <Field label="Read only" defaultValue="K7Q2-88XA" readOnly hint="Your customer number." />
      <Field label="Fixed text in front" before="https://" defaultValue="ateliernoord.nl" />
      <Field label="Fixed text behind" after="@ateliernoord.nl" defaultValue="hello" />
      <TextArea
        label="Limited room"
        rows={2}
        maxLength={120}
        defaultValue="Join us for an evening of clay."
        hint="Shown in the inbox."
      />
    </Columns>
  );
});
