import { Line } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * How a number changes over time, such as how many people are in a segment.
 *
 * - `label` says what the chart shows, in one sentence, and is read aloud.
 * - `lines` has one to three lines. The first is the thick one to look at. The others explain it, such
 *   as who joined and who left.
 * - Every line has a color and a pattern, so nobody has to tell the colors apart.
 * - All lines have the same scale, which starts at zero. Much smaller numbers run near the bottom, so
 *   the exact ones show when someone points at the chart.
 * - `marks` say what explains a change, such as something that was sent. `area` fills what is under the first
 *   line, and `ticks` names more periods. With `hideNames`, show a `LineSample` next to what each line is.
 * - To compare a few hours or days, use `Bars`.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the chart. The arrow keys go to an earlier or later period, Home and End to the
 *   first and last one, and Escape hides the numbers. A screen reader says the numbers of a period.
 * - "Show the numbers" opens the same numbers as a table.
 */
const meta = preview.meta({
  title: 'Charts/Line',
  component: Line,
});

const args = {
  label: 'How many people were in this segment in January',
  periods: ['4 Jan 2027', '11 Jan 2027', '18 Jan 2027', '25 Jan 2027', '1 Feb 2027'],
  lines: [
    { title: 'People', values: [118, 142, 134, 200, 228] },
    { title: 'Joined', values: [0, 31, 0, 70, 40] },
    { title: 'Left', values: [0, 7, 8, 4, 12] },
  ],
};

export const Playground = meta.story({ args });

export const Examples = meta.story(function Example() {
  return (
    <div className="flex flex-col gap-8">
      <Line
        label="People in Ceramics in January"
        periods={args.periods}
        lines={args.lines.slice(0, 1)}
      />
      <Line
        label="People in a segment that was updated once"
        periods={['4 Jan 2027']}
        lines={[
          { title: 'People', values: [118] },
          { title: 'Joined', values: [0] },
        ]}
      />
      <Line
        area
        ticks
        label="How many people opened an email"
        periods={Array.from({ length: 14 }, (_, day) => `${day + 1} Jan`)}
        lines={[
          { title: 'Opened', values: [88, 40, 21, 13, 9, 6, 52, 26, 14, 8, 5, 4, 2, 1] },
          { title: 'Clicked', values: [27, 10, 6, 4, 2, 1, 17, 7, 4, 2, 1, 1, 0, 0] },
        ]}
        marks={[
          { at: 0, title: 'Ceramics', detail: '412 sent' },
          { at: 6, title: 'Former students', detail: '296 sent' },
        ]}
      />
    </div>
  );
});
