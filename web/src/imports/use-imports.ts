import { useApi } from '@vocator/plugin-kit/screen'
import { useWords } from '@vocator/ui-kit'
import { useEffect } from 'react'
import type { ImportCounts, ImportSettings, ImportStatus } from '../../../server/src/imports.ts'
import { contactWords } from '../contacts/words.ts'
import type { ContactField } from '../fields/use-fields.ts'
import { words } from '../words.ts'
import { importWords } from './words.ts'

export interface ImportInList {
  id: string
  name: string
  userName: string
  status: ImportStatus
  result: ImportCounts | null
  problem: string | null
  /** The rows in the file, without the one with the titles. */
  lines: number
  total: number
  done: number
  /** The command that does it on the server does not run now. */
  waiting: boolean
  createdAt: string
  finishedAt: string | null
}

export interface OneImport extends ImportInList {
  source: string | null
  /** Too many rows to do right away. */
  isLarge: boolean
  columns: number
  settings: ImportSettings | null
  /** The segment that everyone joins, when this person may see it. */
  segment: { id: string; name: string } | null
  startedAt: string | null
  /** Without the time that it was stopped. */
  workedMs: number
  checked: ImportCounts | null
  /** Whether this person can go on with it, or stop it. */
  mayChange: boolean
  /** Empty for someone else. */
  sample: string[][]
  daysToSee: number
  hoursToFinish: number
}

export const isWorking = ({ status, problem }: { status: ImportStatus; problem: string | null }) =>
  status === 'checking' || status === 'running' || (status === 'uploading' && !problem)

/** One import. While Vocator works on it, this looks every second how far it is. */
export function useImport(id: string) {
  const answer = useApi<OneImport>(`/imports/${id}`)
  const { data, reload } = answer
  useEffect(() => {
    if (!data || !isWorking(data)) return
    const timer = setTimeout(reload, 1000)
    return () => clearTimeout(timer)
  }, [data, reload])
  return answer
}

/** The titles of the main fields, in the order of the form. */
export function useMainFields() {
  const text = useWords(contactWords)
  const own = useWords(words)
  return [
    { value: 'email', title: own.email },
    { value: 'firstName', title: text.firstName },
    { value: 'lastName', title: text.lastName },
    { value: 'phone', title: text.phone },
    { value: 'externalId', title: text.externalId },
  ]
}

/** Says why a row is skipped. */
export function useReason(fields: ContactField[] = []) {
  const text = useWords(importWords)
  const own = useWords(words)
  const main = useMainFields()
  return ({ problem, field }: { problem: string; field: string | null }) => {
    const reason = text.reasons[problem] ?? own.errors[problem] ?? problem
    const title =
      main.find(({ value }) => value === field)?.title ??
      fields.find(({ name }) => name === field)?.title
    if (problem === 'check-input' && field === 'email') return text.badEmail
    // The sentence already says which field it is.
    if (field === 'vocatorId') return reason
    if (!title || problem === 'contact-email-taken') return reason
    return text.aboutField(`\u2068${title}\u2069`, reason)
  }
}
