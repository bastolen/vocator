import { Columns, Loading } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Holds the place of something that is on its way. `Content` shows it by itself.
 *
 * - It waits a moment before it shows, so a fast screen never flickers.
 * - Keep the title and the buttons of the screen visible. Only the unknown part waits.
 *
 * **With the keyboard and a screen reader**
 *
 * - A screen reader says "Loading" once.
 */
const meta = preview.meta({
  title: 'Feedback/Loading',
  component: Loading,
});

export const Playground = meta.story({
  args: { lines: 3 },
});

export const Examples = meta.story(function Example() {
  return (
    <Columns>
      <Loading />
      <Loading kind="list" />
      <Loading kind="form" />
    </Columns>
  );
});
