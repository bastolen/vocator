import { Tabs } from '@vocator/ui-kit'
import { useState } from 'react'
import { expect } from 'storybook/test'
import preview from '../.storybook/preview.tsx'

/**
 * Parts of one thing, such as a contact's activity, details and emails.
 *
 * - The first tab is what most people come for.
 * - Use nouns of one or two words. Add a `count` only when it helps to choose.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the chosen tab and then to what belongs to it. The arrow keys, Home and End go to another tab.
 */
const meta = preview.meta({
  title: 'Navigation/Tabs',
  component: Tabs,
})

export const Examples = meta.story(function Example() {
  const [tab, setTab] = useState('activity')
  return (
    <Tabs
      label="About Sanne"
      value={tab}
      onChange={setTab}
      tabs={[
        { id: 'activity', title: 'Activity' },
        { id: 'campaigns', title: 'Campaigns', count: 3 },
        { id: 'details', title: 'Details' },
      ]}
    >
      What belongs to “{tab}” goes here.
    </Tabs>
  )
})

export const ArrowKeys = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const forward = document.dir === 'rtl' ? '{ArrowLeft}' : '{ArrowRight}'
    const tabs = canvas.getAllByRole('tab')
    await userEvent.click(tabs[0]!)
    await userEvent.keyboard(forward)
    await expect(tabs[1]).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(tabs.at(-1)!)
    await userEvent.keyboard(forward)
    await expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
  },
})
