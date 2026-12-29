import { useState } from 'react';

import { Field, FieldGroup, Stack, Switch } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Puts fields that belong together under a title, for a form of more than about five fields.
 *
 * - On a wide screen the title stands next to the fields. On a phone it goes above them.
 * - Name a group after what it is about: "Sender", not "General".
 * - Two fields go next to each other only when people read them as one, such as a day and a time.
 */
const meta = preview.meta({
  title: 'Forms/FieldGroup',
  component: FieldGroup,
});

export const Examples = meta.story(function Example() {
  const [open, setOpen] = useState(true);
  return (
    <Stack gap="large">
      <FieldGroup title="Sender" intro="Who the email comes from.">
        <Field label="Name" defaultValue="Atelier Noord" />
        <Field label="Address" after="@ateliernoord.nl" defaultValue="hello" />
      </FieldGroup>
      <FieldGroup title="What we count">
        <Switch label="Opens and clicks" on={open} onChange={setOpen} />
      </FieldGroup>
    </Stack>
  );
});
