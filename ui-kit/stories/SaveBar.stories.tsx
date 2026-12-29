import { useState } from 'react';

import { SaveBar, toast } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Stays at the bottom of a long form while there is something to save.
 *
 * - It appears as soon as something is different, and goes away after saving or undoing.
 * - Show a `toast` when it is saved.
 * - A short form, or one in a dialog, has a normal button at the end instead.
 *
 * **With the keyboard and a screen reader**
 *
 * - It is read aloud when it shows up. The page scrolls so that it never covers the field you are in.
 */
const meta = preview.meta({
  title: 'Forms/SaveBar',
  component: SaveBar,
});

export const Examples = meta.story(function Example() {
  const [changed, setChanged] = useState(true);
  function save() {
    setChanged(false);
    toast({ title: 'Settings saved', action: { label: 'Undo', onClick: () => setChanged(true) } });
  }
  return <SaveBar changed={changed} onSave={save} onUndo={() => setChanged(false)} />;
});
