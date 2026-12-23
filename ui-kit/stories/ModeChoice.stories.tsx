import { ModeChoice } from '@vocator/ui-kit'
import { expect } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Lets someone choose between light, dark and what their device does.
 *
 * - It belongs in Settings, under Your account. Use it once.
 * - Vocator follows the device until someone chooses. The browser remembers the choice.
 * - A plugin does not need to do anything for dark mode, as long as it uses the components and values from this guide.
 */
const meta = preview.meta({
  title: 'Navigation/ModeChoice',
  component: ModeChoice,
})

export const Examples = meta.story(function Example() {
  return <ModeChoice />
})

export const RemembersTheChoice = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText('Dark'))
    await expect(document.documentElement.dataset.mode).toBe('dark')
    await expect(localStorage.getItem('vocator-mode')).toBe('dark')
    await userEvent.click(canvas.getByText('Like my device'))
    await expect(document.documentElement.dataset.mode).toBeUndefined()
  },
})
