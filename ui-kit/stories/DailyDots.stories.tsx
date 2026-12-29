import { DailyDots, peoplePerDot, Stack, Surface } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * How many people came each day. The dashboard starts with it.
 *
 * - Round is for people, so never use it for emails, money or percentages.
 * - `peoplePerDot` gives a round number for each dot, so the busiest day still fits. Say it in words
 *   near the chart, such as "One dot is 10 contacts".
 * - A day with a few people always has a dot, so a quiet day never looks like an empty one.
 * - `marks` say what happened on a day that is not in the dots, such as an import. When two are close
 *   together, only the last one has words. All of them are in the table.
 * - `called` makes the last dot coral. Do that once per screen.
 *
 * **With the keyboard and a screen reader**
 *
 * - A screen reader says `label`. "Show the numbers" opens the same numbers as a table.
 */
const meta = preview.meta({
  title: 'Charts/DailyDots',
  component: DailyDots,
});

const people = [
  5, 8, 3, 0, 9, 12, 15, 6, 8, 2, 10, 14, 22, 11, 7, 4, 3, 12, 18, 16, 9, 8, 5, 13, 21, 17, 4, 2, 0,
  6,
];
const days = people.map((people, day) => ({
  people,
  label: day === 29 ? 'Today' : day < 2 ? `${29 + day} Nov` : `${day - 1} Dec`,
}));
const args = {
  label: 'New contacts for each of the last 30 days',
  title: 'New contacts',
  days,
  perDot: 1,
  ticks: [0, 7, 14, 21],
  marks: [{ day: 16, title: 'Import', detail: '12,400 contacts' }],
  called: true,
};

export const Playground = meta.story({ args });

export const Examples = meta.story(function Example() {
  const many = days.map(({ label, people }) => ({ label, people: people * 37 }));
  return (
    <Stack gap="large">
      <Surface on="wine">
        <DailyDots {...args} />
      </Surface>
      <Stack gap="small">
        <p>One dot is {peoplePerDot(many.map(({ people }) => people))} contacts.</p>
        <DailyDots
          {...args}
          days={many}
          perDot={peoplePerDot(many.map(({ people }) => people))}
          marks={[
            { day: 9, title: 'Import', detail: '800 contacts' },
            { day: 11, title: 'Import', detail: '3,100 contacts' },
            { day: 27, title: 'Import', detail: '12,400 contacts' },
          ]}
        />
      </Stack>
    </Stack>
  );
});
