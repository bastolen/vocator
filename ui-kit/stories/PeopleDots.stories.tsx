import { PeopleDots, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A dot for each person, or for each group of people. The Vocator way to show a share.
 *
 * - Round is for people, so never use it for emails, money or percentages.
 * - Say in words what a dot stands for, such as "One dot is 10 people".
 * - `called` makes one dot coral. Do that once per screen, for the person to look at now.
 */
const meta = preview.meta({
  title: 'Charts/PeopleDots',
  component: PeopleDots,
});

export const Playground = meta.story({
  args: {
    label: '58 of 100 people opened the invitation',
    filled: 58,
    open: 42,
    called: 57,
    perRow: 25,
  },
});

export const Examples = meta.story(function Example() {
  return (
    <Stack gap="small">
      <PeopleDots
        label="58 of 100 people opened the invitation"
        filled={58}
        open={42}
        called={57}
        perRow={25}
      />
      <p>58 of 100 people opened the invitation.</p>
    </Stack>
  );
});
