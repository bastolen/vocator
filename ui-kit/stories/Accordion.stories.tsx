import { Accordion, Checkbox, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Parts of a screen under each other, which you open one by one.
 *
 * - Use it for a list of parts with the same kind of choices in each. For one thing that few people need, use `More`.
 * - Give each part a `summary` of what is chosen in it, so nobody has to open it to know.
 * - Set `heading` to one level below the heading above it.
 */
const meta = preview.meta({
  title: 'Navigation/Accordion',
  component: Accordion,
});

const choices = (
  <Stack gap="small">
    <Checkbox label="View" hint="See everyone who can sign in." defaultChecked />
    <Checkbox label="Edit" hint="Change people, and invite new ones." />
  </Stack>
);

export const Examples = meta.story(function Example() {
  return (
    <Accordion
      heading="h2"
      items={[
        { id: 'users', title: 'Users', summary: 'View', children: choices },
        { id: 'contacts', title: 'Contacts', summary: 'No access', children: choices },
        { id: 'plugins', title: 'Plugins', children: 'Without a summary.' },
      ]}
    />
  );
});

/** With a part open. */
export const Open = Examples.extend({
  play: async ({ canvasElement, userEvent }) => {
    const part = sure(canvasElement.querySelector('summary'));
    await userEvent.click(part);
    if (!sure(part.parentElement).hasAttribute('open')) {
      throw new Error('It did not open.');
    }
  },
});
