import { GearSixIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import { Avatar, IconButton, TopMenu } from '@vocator/ui-kit'
import preview from '../.storybook/preview.tsx'

/**
 * The bar at the top of every screen.
 *
 * - Vocator shows it. A plugin gets one item in it, after the line, named by `title` in its `package.json`.
 * - Keep that name to one or two words, and a noun: "Courses".
 * - Search, settings and your account sit on the right.
 *
 * **With the keyboard and a screen reader**
 *
 * - Put a `SkipLink` before it. It is the first thing the Tab key reaches, and goes past the menu.
 */
const meta = preview.meta({
  title: 'Navigation/TopMenu',
  component: TopMenu,
  parameters: { wide: true },
})

export const Examples = meta.story(function Example() {
  return (
    <TopMenu
      logo={<strong>Vocator</strong>}
      items={[
        { to: '/', title: 'Today' },
        { to: '/contacts', title: 'Contacts' },
        { to: '/campaigns', title: 'Campaigns' },
        { to: '/emails', title: 'Emails' },
      ]}
      pluginItems={[{ to: '/plugins/courses', title: 'Courses' }]}
    >
      <IconButton icon={MagnifyingGlassIcon} label="Find anything" />
      <IconButton icon={GearSixIcon} label="Settings" />
      <Avatar name="Noor Visser" size={32} />
    </TopMenu>
  )
})
