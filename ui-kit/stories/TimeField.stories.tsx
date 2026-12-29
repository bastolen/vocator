import { TimeField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Picks a time of day.
 *
 * - Put it next to a `DateField` in a `Row`, with the day first.
 * - Say in the hint whose time it is when that matters: "In the time zone of each person."
 */
const meta = preview.meta({
  title: 'Fields/TimeField',
  component: TimeField,
});

export const Examples = meta.story(function Example() {
  return <TimeField label="Send at" defaultValue="09:00" />;
});
