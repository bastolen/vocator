import {
  DotsThreeIcon,
  GearSixIcon,
  PencilSimpleIcon,
  TextBIcon,
  TrashIcon,
} from '@phosphor-icons/react';

import { IconButton, Row } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A button without a word, for actions everyone knows by their picture: close, search, edit, more.
 *
 * - `label` is required. It shows when you point at the button and is read aloud.
 * - Use `outlined` when the button stands alone. Leave it out in a table row or a toolbar.
 * - With `to`, it is a link to another screen. It looks pressed on that screen.
 * - `keys` shows the keys that do the same. Give them in `aria-keyshortcuts` as well.
 * - When you doubt whether the picture is clear, use a `Button` with a word.
 *
 * **With the keyboard and a screen reader**
 *
 * - `label` is its name for a screen reader, and shows when the keyboard reaches it.
 */
const meta = preview.meta({
  title: 'Actions/IconButton',
  component: IconButton,
});

export const Playground = meta.story({
  args: { icon: PencilSimpleIcon, label: 'Edit' },
});

export const Examples = meta.story(function Example() {
  return (
    <Row>
      <IconButton icon={PencilSimpleIcon} label="Edit" />
      <IconButton icon={TrashIcon} label="Delete" />
      <IconButton icon={DotsThreeIcon} label="More" outlined />
      <IconButton icon={PencilSimpleIcon} label="Edit" outlined disabled />
      <IconButton icon={GearSixIcon} label="Settings" to="/" />
      <IconButton icon={TextBIcon} label="Bold" keys="⌘B" aria-keyshortcuts="Meta+B" />
    </Row>
  );
});
