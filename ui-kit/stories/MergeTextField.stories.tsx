import { MergeTextField, Stack, type TextPart } from '@vocator/ui-kit'
import { useState } from 'react'
import { expect, waitFor } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

const fields = [
  { id: 'firstName', label: 'First name' },
  { id: 'city', label: 'City' },
]

/**
 * Text with places that are filled in for each person, such as a first name.
 *
 * - The value is a list of texts and fields, so a field is never a code inside the text.
 * - Each field gets a line under the text, for people of whom you do not know it.
 *
 * **With the keyboard and a screen reader**
 *
 * - The button above the text adds a field where you were typing. After that you type on.
 * - Backspace removes a field in one go.
 * - A field that you add is read aloud.
 */
const meta = preview.meta({
  title: 'Fields/MergeTextField',
  component: MergeTextField,
})

export const Examples = meta.story(function Example() {
  const [subject, setSubject] = useState<TextPart[]>([{ type: 'text', text: 'Clay evenings' }])
  const [text, setText] = useState<TextPart[]>([
    { type: 'text', text: 'Hi ' },
    { type: 'field', field: 'firstName', fallback: 'there' },
    { type: 'text', text: ',\n\nWe start again in March.' },
  ])
  return (
    <Stack className="max-w-lg">
      <MergeTextField
        label="Subject"
        hint="Up to 50 letters fit on a phone."
        fields={fields}
        value={subject}
        onChange={setSubject}
      />
      <MergeTextField multiline label="Text" fields={fields} value={text} onChange={setText} />
      <MergeTextField
        label="Button"
        error="Write what the button says."
        fields={fields}
        value={[]}
        onChange={() => {}}
      />
    </Stack>
  )
})

export const AddsAField = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const subject = canvas.getByRole('textbox', { name: 'Subject' })
    await userEvent.click(canvas.getByRole('button', { name: 'Add a personal field: Subject' }))
    await userEvent.click(canvas.getAllByRole('menuitem', { name: 'City' })[0]!)
    await expect(subject).toHaveTextContent('Clay eveningsCity')
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('City added')
    await waitFor(() => expect(subject).toHaveFocus())
    await userEvent.type(canvas.getByRole('textbox', { name: 'When “City” is empty' }), 'town')
    await expect(canvas.getByRole('textbox', { name: 'When “City” is empty' })).toHaveValue('town')
  },
})

/** A part of a longer form is often a group. The menu has to work there as well. */
export const InAGroup = meta.story({
  tags: ['!autodocs'],
  render: function InAGroup() {
    const [value, setValue] = useState<TextPart[]>([])
    return (
      <div role="group" aria-label="Heading">
        <MergeTextField label="Text" fields={fields} value={value} onChange={setValue} />
      </div>
    )
  },
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole('button', { name: 'Add a personal field: Text' }).focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(canvas.getByRole('menuitem', { name: 'First name' })).toHaveFocus())
    await userEvent.keyboard('{ArrowDown}{Enter}')
    await expect(canvas.getByRole('textbox', { name: 'Text' })).toHaveTextContent('City')
  },
})
