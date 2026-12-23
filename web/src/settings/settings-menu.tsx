import {
  ClockCounterClockwiseIcon,
  KeyIcon,
  PuzzlePieceIcon,
  UsersIcon,
} from '@phosphor-icons/react'
import { useUser } from '@vocator/plugin-kit/screen'
import { Avatar, SideMenu, useWords } from '@vocator/ui-kit'
import { words } from '../words.ts'

/** The screens of the settings that this person may open. */
export function useSettings() {
  const text = useWords(words)
  if (!useUser().admin) return []
  return [
    {
      title: text.people,
      items: [
        { to: '/settings/users', title: text.users, icon: UsersIcon },
        { to: '/settings/roles', title: text.roles, icon: KeyIcon, withBelow: true },
      ],
    },
    {
      title: text.thisVocator,
      items: [
        { to: '/settings/plugins', title: text.plugins, icon: PuzzlePieceIcon },
        { to: '/settings/activity', title: text.activity, icon: ClockCounterClockwiseIcon },
      ],
    },
  ]
}

export function SettingsMenu() {
  const text = useWords(words)
  const user = useUser()
  const account = {
    to: '/settings/account',
    title: text.yourAccount,
    before: <Avatar name={user.name} size={22} />,
  }
  return <SideMenu label={text.settings} groups={[{ items: [account] }, ...useSettings()]} />
}
