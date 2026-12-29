import { expect, fn } from 'storybook/test';

import { SettingRow, SettingRows } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Settings under each other, so people see what is set without reading a form.
 *
 * - Write the value in words, such as “At most 2 emails in 7 days”.
 * - `onEdit` opens a `Dialog` with the fields and the whole explanation. Change one setting at a time.
 * - What is set in `.env` always wins. Give its name there as `env`, and the row is read-only.
 * - For things that people add themselves, such as senders, use a `List`.
 */
const meta = preview.meta({
  title: 'Layout/SettingRows',
  component: SettingRows,
});

const edit = fn();

export const Examples = meta.story(function Example() {
  return (
    <SettingRows>
      <SettingRow
        name="Time zone"
        note="Decides when a day starts"
        value="Europe/Amsterdam"
        onEdit={edit}
      />
      <SettingRow
        name="Default country for phone numbers"
        note="For a number without a country code"
        value="Netherlands"
        env="DEFAULT_COUNTRY"
        onEdit={edit}
      />
      <SettingRow name="Only to look at" value="Off" />
    </SettingRows>
  );
});

export const Edit = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const buttons = canvas.getAllByRole('button');
    await expect(buttons).toHaveLength(1);
    await expect(buttons[0]).toHaveAccessibleName(/Time zone/);
    await userEvent.click(canvas.getByRole('button'));
    await expect(edit).toHaveBeenCalled();
  },
});
