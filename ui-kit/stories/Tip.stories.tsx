import { Button, Tip } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Says why a button is off, when you point at it or reach it with the keyboard.
 *
 * - Name what is missing and where to add it.
 * - Never hide something here that people need. On a phone they cannot point.
 *
 * **With the keyboard and a screen reader**
 *
 * - It also shows when the keyboard reaches it. Escape hides it.
 * - What it says is read after the name of what it belongs to.
 */
const meta = preview.meta({
  title: 'Overlays/Tip',
  component: Tip,
});

export const Examples = meta.story(function Example() {
  return (
    <Tip text="Add a reply address first, under Settings.">
      <Button disabled>Go live</Button>
    </Tip>
  );
});
