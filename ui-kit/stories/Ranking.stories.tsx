import { Ranking } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Compares a few things by length, largest first.
 *
 * - Use it for up to eight things. Put the rest together as "Other".
 * - `highlight` marks the one the screen is about.
 */
const meta = preview.meta({
  title: 'Charts/Ranking',
  component: Ranking,
});

export const Examples = meta.story(function Example() {
  return (
    <Ranking
      label="Bookings per course"
      items={[
        { label: 'Ceramics for beginners', value: 212, highlight: true },
        { label: 'Screen printing', value: 148 },
        { label: 'Bookbinding', value: 71 },
        { label: 'Stone carving', value: 24 },
      ]}
    />
  );
});
