import { LanguageChoice, LanguageProvider } from '@vocator/ui-kit'
import { expect } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Lets someone choose the language of Vocator.
 *
 * - It belongs in Settings, next to `ModeChoice`. Use it once.
 * - Vocator follows the device until someone chooses. The browser remembers the choice.
 * - Every language is written in that language, so people can always find their own.
 */
const meta = preview.meta({
  title: 'Navigation/LanguageChoice',
  component: LanguageChoice,
})

export const Examples = meta.story(function Example() {
  return (
    <LanguageProvider>
      <LanguageChoice />
    </LanguageProvider>
  )
})

export const RemembersTheChoice = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const field = canvas.getByRole('combobox')
    await userEvent.selectOptions(field, 'nl')
    await expect(field).toHaveAccessibleName('Taal')
    await expect(document.documentElement.lang).toBe('nl')
    await expect(localStorage.getItem('vocator-language')).toBe('nl')
    await userEvent.selectOptions(field, 'device')
  },
})
