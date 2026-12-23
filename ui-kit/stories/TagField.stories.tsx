import { Stack, TagField } from '@vocator/ui-kit'
import { useState } from 'react'
import { expect } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Takes several short values: tags, addresses or people.
 *
 * - Enter or a comma adds what you typed. Backspace takes away the last one.
 * - Set `people` when the values are people. They turn round.
 *
 * **With the keyboard and a screen reader**
 *
 * - Enter or a comma adds a word. Backspace in an empty field removes the last one.
 * - What was added or removed is read aloud.
 */
const meta = preview.meta({
  title: 'Fields/TagField',
  component: TagField,
})

export const Examples = meta.story(function Example() {
  const [tags, setTags] = useState(['Ceramics', 'Evening course'])
  const [people, setPeople] = useState(['Sanne de Wit', 'Joris Bakker'])
  return (
    <Stack>
      <TagField label="Tags" values={tags} onChange={setTags} hint="Press Enter after each one." />
      <TagField label="Send the test to" values={people} onChange={setPeople} people />
    </Stack>
  )
})

export const SaysWhatChanged = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getAllByRole('textbox')[0]!
    await userEvent.type(field, 'winter{Enter}')
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('winter added')
    await userEvent.click(canvas.getByRole('button', { name: 'Remove winter' }))
    await expect(canvas.getAllByRole('status')[0]).toHaveTextContent('winter removed')
    await expect(field).toHaveFocus()
  },
})
