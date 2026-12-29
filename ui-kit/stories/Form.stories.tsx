import { Button, Field, Form, toast } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Puts fields under each other at a width that reads well.
 *
 * - Ask only what you need now. One column, in the order people think.
 * - The button at the end says what happens: "Save address", not "Submit".
 * - `action` gets called when someone submits, as in React's own `<form>`.
 */
const meta = preview.meta({
  title: 'Layout/Form',
  component: Form,
});

export const Examples = meta.story(function Example() {
  return (
    <Form action={() => void toast({ title: 'Address saved' })}>
      <Field
        label="Calendar address"
        type="url"
        required
        defaultValue="https://calendar.example.com"
      />
      <Field label="Key" hint="You find it in your calendar, under Settings." />
      <Button>Save address</Button>
    </Form>
  );
});
