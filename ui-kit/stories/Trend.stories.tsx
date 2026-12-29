import { List, ListItem, Trend } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A very small line for in a list, such as how a segment grew.
 *
 * - It only shows the direction. Each line has its own scale, so do not compare two of them.
 * - Put the numbers next to it in words. A screen reader skips the line.
 * - For a line that people read numbers from, use `Line`.
 */
const meta = preview.meta({
  title: 'Charts/Trend',
  component: Trend,
});

export const Playground = meta.story({ args: { values: [40, 40, 42, 45, 60, 63, 64] } });

export const Examples = meta.story(function Example() {
  return (
    <List>
      <ListItem
        title="Newsletter"
        detail="64 people"
        after={<Trend values={[40, 40, 42, 45, 60, 63, 64]} />}
      />
      <ListItem
        title="Took a course before"
        detail="12 people"
        after={<Trend values={[20, 20, 18, 14, 12]} />}
      />
      <ListItem title="Teachers" detail="8 people" after={<Trend values={[8, 8, 8]} />} />
    </List>
  );
});
