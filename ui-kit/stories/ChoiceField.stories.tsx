import { ChoiceField } from '@vocator/ui-kit'
import { useState } from 'react'
import { expect, screen, waitFor } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Picks one thing from a list that is worth searching or grouping.
 *
 * - Use it from about five choices. For two to four, `Radios` or `Segmented` show them all at once.
 * - `group` puts a heading above choices that belong together.
 * - `SelectField` is the browser's own list. Use it for long, well-known lists such as countries.
 *
 * **With the keyboard and a screen reader**
 *
 * - The button is read with its label and what was chosen.
 * - It opens on the search. The arrow keys move through the choices, Enter picks one and Escape leaves it as it was.
 * - How many choices were found is read aloud.
 */
const meta = preview.meta({
  title: 'Fields/ChoiceField',
  component: ChoiceField,
})

export const Examples = meta.story({
  render: function Example() {
    const [event, setEvent] = useState('course')
    return (
      <ChoiceField
        label="Starts when someone"
        value={event}
        onChange={setEvent}
        options={[
          { value: 'form', label: 'Fills in a form', group: 'Website' },
          { value: 'page', label: 'Visits a page', group: 'Website' },
          { value: 'course', label: 'Books a course', group: 'Course calendar' },
          { value: 'cancel', label: 'Cancels a course', group: 'Course calendar' },
        ]}
      />
    )
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: /Starts when someone/ }))
    await expect(await screen.findByText('Visits a page')).toBeVisible()
  },
})

export const WithTheKeyboard = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole('button', { name: 'Starts when someone Books a course' })
    button.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveFocus())
    await userEvent.keyboard('page{Enter}')
    await expect(button).toHaveAccessibleName('Starts when someone Visits a page')
    await waitFor(() => expect(button).toHaveFocus())
  },
})
