import { useState } from 'react';
import { expect, fn, screen } from 'storybook/test';

import { Button, DeleteDialog } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

/**
 * Asks once before something is gone for good.
 *
 * - Say what goes away and what stays.
 * - The red button repeats the action: "Delete segment". The other one says "Keep it".
 * - Use `typeToConfirm` only when a lot goes at once, such as all contacts.
 * - When you can undo it, do not ask. Do it and show a `toast` with "Undo".
 *
 * **With the keyboard and a screen reader**
 *
 * - The same as a `Dialog`. The button that deletes is never where the keyboard starts.
 */
const meta = preview.meta({
  title: 'Overlays/DeleteDialog',
  component: DeleteDialog,
});

export const Examples = meta.story(function Example() {
  const [open, setOpen] = useState(true);
  const close = () => setOpen(false);
  return (
    <>
      <Button kind="second" onClick={() => setOpen(true)}>
        Delete segment
      </Button>
      <DeleteDialog
        open={open}
        onClose={close}
        onDelete={close}
        title="Delete “Test list 2”?"
        deleteLabel="Delete segment"
      >
        The 14 people in it stay in your contacts. You cannot undo this.
      </DeleteDialog>
    </>
  );
});

export const TypeToConfirm = meta.story({
  args: {
    open: true,
    onClose: fn(),
    onDelete: fn(),
    title: 'Delete all contacts?',
    deleteLabel: 'Delete contacts',
    typeToConfirm: 'everyone',
    children: 'They are gone for good.',
  },
});

export const DeletesAfterTyping = TypeToConfirm.extend({
  tags: ['!autodocs'],
  play: async ({ args, userEvent }) => {
    const button = screen.getByRole('button', { name: 'Delete contacts' });
    await expect(button).toBeDisabled();
    await userEvent.type(screen.getByRole('textbox'), 'everyone');
    await userEvent.click(button);
    await expect(args.onDelete).toHaveBeenCalledOnce();
  },
});
