import { useState } from 'react';
import { expect, userEvent, waitFor } from 'storybook/test';

import { Columns, RowsField } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * A list of short texts, with a row for each.
 *
 * - Use it for a setting with several of the same, such as websites, IP addresses or hosts. When each one also has a name or a setting of its own, use a `List` with a dialog.
 * - Say what one row is with `rowLabel`, and what is wrong with it with `rowErrors`. `error` is for the whole list.
 * - Leave out empty rows when you save.
 * - Someone who pastes a list in an empty row gets a row for each part.
 *
 * **With the keyboard and a screen reader**
 *
 * - The rows are a group with the label and the hint, and each field says which row it is.
 * - A new row gets the focus. After removing a row, the focus goes to the next one, or to the button.
 */
const meta = preview.meta({
  title: 'Fields/RowsField',
  component: RowsField,
});

const words = { rowLabel: (number: string) => `Website ${number}`, addLabel: 'Add a website' };

export const Examples = meta.story(function Example() {
  const [rows, setRows] = useState(['example.com', 'example.org']);
  const [none, setNone] = useState<string[]>([]);
  const [wrong, setWrong] = useState(['example.com', 'not a website']);
  return (
    <Columns min={280}>
      <RowsField
        {...words}
        label="Websites"
        hint="Such as example.com."
        rows={rows}
        onChange={setRows}
      />
      <RowsField {...words} label="Without rows" rows={none} onChange={setNone} />
      <RowsField
        {...words}
        label="With a mistake"
        rows={wrong}
        rowErrors={{ 1: 'Fill in a website, such as example.com.' }}
        onChange={setWrong}
      />
    </Columns>
  );
});

export const Keyboard = meta.story({
  render: function Example() {
    const [rows, setRows] = useState(['example.com']);
    return <RowsField {...words} label="Websites" rows={rows} onChange={setRows} />;
  },
  async play({ canvas }) {
    await userEvent.click(canvas.getByRole('button', { name: 'Add a website' }));
    await waitFor(() => expect(canvas.getByLabelText('Website 2')).toHaveFocus());
    await userEvent.paste('example.org\nexample.net');
    await waitFor(() => expect(canvas.getByLabelText('Website 3')).toHaveFocus());
    await expect(canvas.getByLabelText('Website 2')).toHaveValue('example.org');
    await userEvent.click(canvas.getByRole('button', { name: /Remove .*example\.com/ }));
    await waitFor(() => expect(canvas.getByLabelText('Website 1')).toHaveFocus());
    await expect(canvas.getByLabelText('Website 1')).toHaveValue('example.org');
  },
});
