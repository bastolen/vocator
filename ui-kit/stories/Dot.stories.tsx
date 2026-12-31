import { Dot } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Dot is the dot of the logo as a small character with an invitation, and makes a start or a problem a
 * bit friendlier.
 *
 * - Use Dot where something starts or breaks, never while someone works.
 * - Use Dot at most once on a screen.
 * - Never use Dot on what visitors and contacts see, such as a landing page, a form or an email.
 * - In a list, use `dot` of `Empty`. People can turn Dot off, and `Empty` then shows the icon.
 * - Leave Dot out where someone may have lost work. Say first what happened to it.
 *
 * The colours follow light, dark and wine by themselves. Where people read from right to left, the
 * drawing turns around.
 *
 * **With a screen reader**
 *
 * - It is only a drawing, so it is skipped. Say next to it what is going on.
 */
const meta = preview.meta({
  title: 'Feedback/Dot',
  component: Dot,
});

export const Playground = meta.story({ args: { pose: 'puzzled', className: 'w-[232px]' } });

const poses = [
  { pose: 'puzzled', use: 'Something broke' },
  { pose: 'look', use: 'Something is not here' },
  { pose: 'call', use: 'A start' },
  { pose: 'done', use: 'It is ready' },
] as const;

export const Poses = meta.story(() => (
  <ul className="flex flex-wrap gap-8">
    {poses.map(({ pose, use }) => (
      <li key={pose} className="text-center">
        <Dot pose={pose} className="w-[170px]" />
        {use}
      </li>
    ))}
  </ul>
));
