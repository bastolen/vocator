import { UsersIcon } from '@phosphor-icons/react'
import { Button, Dialog, Field } from '@vocator/ui-kit'
import { useState } from 'react'
import { expect, screen, waitFor } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Stops you for a decision that cannot wait, or for a task of up to three fields.
 *
 * - The title is the question or the task. The main button answers it in the same words.
 * - Put the main button last and a `quiet` way out before it.
 * - For more than three fields, make a screen.
 * - Escape, the close button and a click outside all do the same as "Cancel".
 * - Never open a dialog from a dialog.
 * - On a phone it comes up from the bottom.
 *
 * **With the keyboard and a screen reader**
 *
 * - The keyboard stays inside until it closes, and then goes back to where it was.
 * - The title and the `intro` are read when it opens.
 */
const meta = preview.meta({
  title: 'Overlays/Dialog',
  component: Dialog,
})

export const Examples = meta.story(function Example() {
  const [open, setOpen] = useState(true)
  const close = () => setOpen(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>New segment</Button>
      <Dialog
        open={open}
        onClose={close}
        onSubmit={close}
        icon={UsersIcon}
        title="Save as a segment"
        intro="318 people match now. New people join by themselves."
        actions={
          <>
            <Button type="button" kind="quiet" onClick={close}>
              Cancel
            </Button>
            <Button>Save segment</Button>
          </>
        }
      >
        <Field label="Name" defaultValue="Utrecht, seen this month" />
      </Dialog>
    </>
  )
})

export const WithTheKeyboard = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const cancel = () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await cancel()
    const button = canvas.getByRole('button', { name: 'New segment' })
    await userEvent.click(button)
    const dialog = await screen.findByRole('dialog', { name: 'Save as a segment' })
    await expect(dialog).toHaveAccessibleDescription(/318 people match now/)
    await expect(dialog).toContainElement(document.activeElement as HTMLElement)
    await cancel()
    await waitFor(() => expect(button).toHaveFocus())
  },
})
