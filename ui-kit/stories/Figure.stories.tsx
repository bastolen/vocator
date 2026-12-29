import { Columns, Figure, Status } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * One number that matters, with the word that says what it is.
 *
 * - Show at most four next to each other. A wall of numbers says nothing.
 * - Say what it compares with: "12 more than last week".
 * - When a number has a story over time, use `Bars`.
 */
const meta = preview.meta({
  title: 'Data/Figure',
  component: Figure,
});

export const Playground = meta.story({
  args: { value: '1,204', label: 'people in this campaign', detail: '96 are waiting now' },
});

export const Examples = meta.story(function Example() {
  return (
    <Columns min={180}>
      <Figure value="1,204" label="people in this campaign" detail="96 are waiting now" />
      <Figure
        value="58%"
        label="opened the invitation"
        detail={<Status tone="good">6% more than last time</Status>}
      />
      <Figure value="212" label="booked a course" to="/courses" />
    </Columns>
  );
});
