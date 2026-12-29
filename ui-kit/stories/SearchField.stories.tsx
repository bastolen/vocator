import { SearchField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Searches the list below it while you type.
 *
 * - The label is not visible, but it is read aloud: "Search contacts".
 * - To search through everything, use `FindAnything`.
 */
const meta = preview.meta({
  title: 'Fields/SearchField',
  component: SearchField,
});

export const Examples = meta.story(function Example() {
  return <SearchField label="Search contacts" placeholder="Name, email or city" />;
});
