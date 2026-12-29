import { Progress } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Shows how far something is that takes longer than a few seconds.
 *
 * - Count real things: "1,480 of 2,310", not a percentage.
 * - Say when it is done, if you know: "About a minute left".
 * - When you cannot count, use a `busy` button or toast.
 */
const meta = preview.meta({
  title: 'Feedback/Progress',
  component: Progress,
});

export const Playground = meta.story({
  args: { label: 'Adding contacts', value: 1480, max: 2310, detail: 'About a minute left' },
});

export const Examples = meta.story(function Example() {
  return <Progress label="Adding contacts" value={1480} max={2310} detail="About a minute left" />;
});
