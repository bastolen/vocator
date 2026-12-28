import { useLanguage, useWords } from '@vocator/ui-kit'
import type { Group } from '../settings/roles-page.tsx'
import { appWords } from './words.ts'

export interface App {
  id: string
  name: string
  permissions: string[]
  /** The roles that it can give to users. */
  roles: { id: string; name: string }[]
  perMinute: number
  /** As in `2027-01-14`. After this day it stops. */
  lastDay: string | null
  expired: boolean
  /** Nobody used it for a long time. */
  unused: boolean
  createdAt: string
  lastUsedAt: string | null
  /** The name of who made it, also when that person is gone. */
  maker: string
  makerGone: boolean
  /** The start and the end of the key, such as `voc_abc…wxyz`. */
  shortKey: string | null
  oldKeyStopsAt: string | null
  /** Whether this person may change it. Not when it can do more than they can. */
  mayManage: boolean
  /** Only for administrators. Empty is any address. */
  addresses?: string[]
}

/** A role that an app can have, when this person may do everything that the role may. */
export interface AppRole {
  id: string
  name: string
  description: string
  mayGive: boolean
}

/** Only then it matters which roles an app has. */
export const managesUsers = (permissions: string[]) =>
  permissions.includes('users.edit') || permissions.includes('users.delete')

/** Writes a day such as `2027-01-14`, which is the same day everywhere. */
export function useDay() {
  const { date } = useLanguage()
  return (day: string) => date(day, { dateStyle: 'long', timeZone: 'UTC' })
}

/** What an app may do, in a few words: "Contacts: View, Edit". */
export function useSummary(groups: Group[]) {
  const text = useWords(appWords)
  const { language, locale } = useLanguage()
  const list = new Intl.ListFormat(locale, { type: 'unit' })
  return (permissions: string[]) => {
    const parts = groups.flatMap((group) => {
      const given = group.permissions.filter(({ key }) => permissions.includes(key))
      if (!given.length) return []
      const names = given.map(({ title, titles }) => titles[language] ?? title)
      return `${group.titles[language] ?? group.title}: ${list.format(names)}`
    })
    return parts.length ? parts : [text.nothing]
  }
}
