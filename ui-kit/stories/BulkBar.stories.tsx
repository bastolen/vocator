import { TagIcon, UsersIcon } from '@phosphor-icons/react';

import { BulkBar, Button } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Appears when rows are selected, and holds what you can do with all of them.
 *
 * - Say how many are selected, and of what: "3 people selected".
 * - Show at most three buttons. Put the rest in a `Menu`.
 * - It sits above the table and takes the place of the search and filters.
 *
 * **With the keyboard and a screen reader**
 *
 * - How many are selected is read aloud every time it changes.
 */
const meta = preview.meta({
  title: 'Actions/BulkBar',
  component: BulkBar,
});

export const Examples = meta.story(function Example() {
  return (
    <BulkBar label="3 people selected" onClose={() => {}}>
      <Button kind="second" size="small" icon={TagIcon}>
        Add a tag
      </Button>
      <Button kind="second" size="small" icon={UsersIcon}>
        Add to a segment
      </Button>
    </BulkBar>
  );
});
