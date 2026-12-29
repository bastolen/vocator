import { Activity } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Shows how active someone was in the past weeks, small enough for a table.
 *
 * - Give one number per week, oldest first.
 * - Use it to compare people in a list. On someone's own page, use a `Timeline`.
 */
const meta = preview.meta({
  title: 'People/Activity',
  component: Activity,
});

export const Playground = meta.story({
  args: { weeks: [0, 1, 0, 2, 4, 3, 1, 0, 2, 5, 3, 4] },
});

export const Examples = meta.story(function Example() {
  return <Activity weeks={[0, 1, 0, 2, 4, 3, 1, 0, 2, 5, 3, 4]} />;
});
