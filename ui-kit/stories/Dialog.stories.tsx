import { UsersIcon } from '@phosphor-icons/react'
import { Button, Dialog, Field, Radios } from '@vocator/ui-kit'
import { useState } from 'react'
import { expect, screen, waitFor } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Stops you for a decision that cannot wait, or for a task of up to three fields.
 *
 * - The title is the question or the task. The main button answers it in the same words.
 * - Put the main button last and a `quiet` way out before it.
 * - For more than three fields, make a screen.
 * - Use `large` for a task instead of a question. It has more room, and "Cancel" instead of a cross.
 * - Escape, the close button and a click outside all do the same as "Cancel".
 * - Never open a dialog from a dialog. Only Vocator does that, when it asks for a password again.
 * - On a phone it comes up from the bottom, as a sheet over the screen. A long one scrolls. The menu of Vocator on a phone uses it too, see `TabBar`.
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

export const Large = meta.story(function Example() {
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState('editor')
  const close = () => setOpen(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>Invite someone</Button>
      <Dialog
        large
        width={540}
        open={open}
        onClose={close}
        onSubmit={close}
        title="Invite someone"
        actions={
          <>
            <Button type="button" kind="second" onClick={close}>
              Cancel
            </Button>
            <Button>Send invitation</Button>
          </>
        }
      >
        <Field label="Email" type="email" height={44} required />
        <Radios
          detailBeside
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { value: 'marketer', label: 'Marketer', detail: 'Builds campaigns and sends them' },
            { value: 'editor', label: 'Editor', detail: 'Writes, but does not send' },
          ]}
        />
      </Dialog>
    </>
  )
})

/** A screen can also take the dialog away instead of closing it. */
export const GivesTheFocusBack = meta.story({
  tags: ['!autodocs'],
  render: function Example() {
    const [open, setOpen] = useState(false)
    const close = () => setOpen(false)
    return (
      <>
        <Button onClick={() => setOpen(true)}>New role</Button>
        {open && (
          <Dialog
            open
            onClose={close}
            title="Make a role"
            actions={<Button onClick={close}>Make role</Button>}
          />
        )}
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'New role' })
    await userEvent.click(button)
    await userEvent.click(await screen.findByRole('button', { name: 'Make role' }))
    await waitFor(() => expect(button).toHaveFocus())
  },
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
