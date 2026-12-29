import { FileField, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Takes a file, dropped on it or chosen.
 *
 * - Say in the hint which files work and how large they may be.
 * - After choosing, it shows the file's name and lets you take it away.
 * - Give it `progress` while the file is on its way. It then takes no other file.
 *
 * **With the keyboard and a screen reader**
 *
 * - Enter or Space opens the files of the device, so nobody has to drag.
 * - After removing a file, the keyboard stays at the field.
 */
const meta = preview.meta({
  title: 'Fields/FileField',
  component: FileField,
});

export const Examples = meta.story(function Example() {
  return (
    <Stack>
      <FileField
        label="Contacts"
        accept=".csv,.xlsx"
        hint="CSV or Excel, up to 50 MB."
        onFile={() => {}}
      />
      <FileField
        label="Contacts"
        fileName="autumn-courses.csv"
        onFile={() => {}}
        onRemove={() => {}}
      />
      <FileField label="Contacts" progress={0.4} onFile={() => {}} />
    </Stack>
  );
});
