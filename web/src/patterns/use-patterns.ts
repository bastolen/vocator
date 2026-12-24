import { api, useUser } from '@vocator/plugin-kit/screen'
import { useEffect, useMemo, useRef, useState } from 'react'
import { expand, patternsIn, type Block } from '../../../server/src/email-content.ts'

/** A pattern in the list of all of them. */
export interface PatternRow {
  id: string
  name: string
  /** Empty for one without a category. */
  category: string
  synced: boolean
  /** Whether it was ever published. Until then, nobody can insert it. */
  published: boolean
  /** Whether it has a draft that is not published. */
  changed: boolean
  /** Whether there is a synced one in it. */
  hasSynced: boolean
  /** The blocks that someone inserts, without what is in them. Nothing before it is published. */
  types: Block['type'][] | null
  /** How many emails have it. Nobody knows that of a normal one, because they get a copy. */
  emails: number
  changedAt: string
  /** Empty when that person is deleted. */
  changedBy: string | null
}

/** What an email gets of a pattern. */
export interface Inside {
  id: string
  name: string
  synced: boolean
  blocks: Block[]
}

export type Patterns = ReturnType<typeof usePatterns>

/** The patterns to choose from, and what is in the synced ones that are in these blocks. */
export function usePatterns(blocks: Block[], inPattern?: 'synced' | 'normal') {
  const { may } = useUser()
  const mayView = may('patterns.view')
  const [list, setList] = useState<PatternRow[]>([])
  const [round, setRound] = useState(0)
  /** Without anything for one that is gone. */
  const [known, setKnown] = useState<ReadonlyMap<string, Inside | undefined>>(new Map())
  const asked = useRef(new Set<string>())
  const add = (id: string, pattern?: Inside) =>
    setKnown((before) => new Map(before).set(id, pattern))

  useEffect(() => {
    let current = true
    // Without them, someone can still write. The next save says it when there is no connection.
    if (mayView)
      api<PatternRow[]>('/patterns').then(
        (list) => current && setList(list),
        () => {},
      )
    return () => void (current = false)
  }, [mayView, round])

  const wanted = patternsIn(blocks).join()
  useEffect(() => {
    for (const id of wanted ? wanted.split(',') : []) {
      if (asked.current.has(id)) continue
      asked.current.add(id)
      load(id).then(
        (pattern) => add(id, pattern),
        () => add(id),
      )
    }
  }, [wanted])

  /** The blocks as people get them, for what counts over the whole email. */
  const all = useMemo(
    () =>
      expand(blocks, new Map([...known].flatMap(([id, one]) => (one ? [[id, one.blocks]] : [])))),
    [blocks, known],
  )
  return {
    /** Those with a live version, and without the synced ones where none can be. */
    list: list.filter(
      (one) => one.published && (inPattern !== 'synced' || (!one.synced && !one.hasSynced)),
    ),
    known,
    all,
    load,
    reload: () => setRound((round) => round + 1),
    /** For one that is here already, so nobody waits for it. */
    keep(pattern: Inside) {
      asked.current.add(pattern.id)
      add(pattern.id, pattern)
    },
  }
}

const load = (id: string) => api<Inside>(`/patterns/${id}/blocks`)
