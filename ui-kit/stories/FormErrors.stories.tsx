import { FormErrors } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Shows above a form what still has to change, after someone tried to save it.
 *
 * - Use it together with the error at each field, so people see it in both places.
 * - Each line says what to do, and brings you to the field. `field` is the `name` of that field.
 * - For a form of one or two fields, the errors at the fields are enough.
 * - Never empty the form, and never turn off the save button to say that something is wrong.
 *
 * **With the keyboard and a screen reader**
 *
 * - It moves the keyboard to itself when it shows up. Each line goes to its field.
 */
const meta = preview.meta({
  title: 'Forms/FormErrors',
  component: FormErrors,
});

export const Examples = meta.story(function Example() {
  return (
    <FormErrors
      errors={[
        { field: 'name', text: 'Give the campaign a name' },
        { field: 'reply', text: 'Finish the reply address' },
      ]}
    />
  );
});
