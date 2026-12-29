import { Bars } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const bookings = [12, 18, 9, 22, 31, 14, 8, 16, 24, 28, 19, 33, 41, 38];

/**
 * A number per hour, day or week.
 *
 * - `label` says what the chart shows, in one sentence, and is read aloud.
 * - One bar stands out: the last one, or the one in `highlight`.
 * - `limit` draws a dotted line, such as how many emails may go out that day. Explain it in words next to the chart.
 * - Bars start at zero, always.
 *
 * **With the keyboard and a screen reader**
 *
 * - "Show the numbers" opens the same numbers as a table, for everyone who cannot see or read the bars.
 */
const meta = preview.meta({
  title: 'Charts/Bars',
  component: Bars,
});

export const Playground = meta.story({
  args: {
    label: 'Emails sent per day this week',
    bars: [
      { label: 'Mon', value: 420 },
      { label: 'Tue', value: 610 },
      { label: 'Wed', value: 380 },
      { label: 'Thu', value: 890 },
    ],
  },
});

export const Examples = meta.story(function Example() {
  return (
    <Bars
      label="Bookings per day in the first half of January"
      bars={bookings.map((value, index) => ({ label: `${index + 1} January`, value }))}
      height={170}
    />
  );
});
