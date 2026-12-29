import { Checkbox, CodeField, More } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Hides what few people need, behind a line you can press.
 *
 * - The title says what is inside, not "Advanced". Only the settings of a block have an "Advanced", always at the bottom.
 * - Never hide something that is wrong or required. Set `open` when there is.
 * - Use `flush` in a narrow panel, so what is inside keeps the whole width.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is a button that opens and closes with Enter or Space.
 */
const meta = preview.meta({
  title: 'Navigation/More',
  component: More,
});

export const Playground = meta.story({
  args: { title: 'More settings', children: 'What most people can leave as it is.' },
});

export const Examples = meta.story(function Example() {
  return (
    <>
      <More title="Quiet hours and holidays" open>
        <Checkbox label="Do not send between 21:00 and 08:00" defaultChecked />
      </More>
      <More title="Who can change this campaign">Everyone with the role Marketer.</More>
    </>
  );
});

/** At the bottom of a `SidePanel`. */
export const InAPanel = meta.story(() => (
  <div className="w-[208px]">
    <More flush title="Advanced">
      <CodeField label="Custom CSS" />
    </More>
  </div>
));
