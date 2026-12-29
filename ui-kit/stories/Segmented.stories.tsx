import {
  ListIcon,
  SquaresFourIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import { Row, Segmented } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Switches between two to four views of the same thing.
 *
 * - The change shows at once, without a save button.
 * - For more than four choices, use a `ChoiceField`. For parts with their own content, use `Tabs`.
 * - Use `iconsOnly` only for icons that everyone knows, such as those to align text.
 *
 * **With the keyboard and a screen reader**
 *
 * - Every choice is a button. Tab goes to the next one, and Enter or Space chooses it.
 */
const meta = preview.meta({
  title: 'Actions/Segmented',
  component: Segmented,
});

export const Examples = meta.story(function Example() {
  const [period, setPeriod] = useState('week');
  const [view, setView] = useState('list');
  return (
    <Row gap="large">
      <Segmented
        label="Period"
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'day', label: 'Day' },
          { value: 'week', label: 'Week' },
          { value: 'month', label: 'Month' },
        ]}
      />
      <Segmented
        label="View"
        value={view}
        onChange={setView}
        options={[
          { value: 'list', label: 'List', icon: ListIcon },
          { value: 'cards', label: 'Cards', icon: SquaresFourIcon },
        ]}
      />
    </Row>
  );
});

export const IconsOnly = meta.story(function Example() {
  const [align, setAlign] = useState('left');
  return (
    <Segmented
      iconsOnly
      label="Text align"
      value={align}
      onChange={setAlign}
      options={[
        { value: 'left', label: 'Align left', icon: TextAlignLeftIcon },
        { value: 'center', label: 'Align center', icon: TextAlignCenterIcon },
        { value: 'right', label: 'Align right', icon: TextAlignRightIcon },
      ]}
    />
  );
});
