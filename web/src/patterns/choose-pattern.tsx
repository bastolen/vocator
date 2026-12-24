import { DotsSixVerticalIcon, SquaresFourIcon } from '@phosphor-icons/react'
import { Button, Dialog, cx, Glyph, SearchField, useWords } from '@vocator/ui-kit'
import { useState, type PointerEvent } from 'react'
import { words } from '../words.ts'
import type { PatternRow } from './use-patterns.ts'
import { patternWords } from './words.ts'

/** The patterns with their name. From a few of them on, someone can search. */
export function PatternList({
  patterns,
  onChoose,
  onGrab,
}: {
  patterns: PatternRow[]
  onChoose: (pattern: PatternRow) => void
  /** For where someone can drag them into the email. */
  onGrab?: (event: PointerEvent, pattern: PatternRow) => void
}) {
  const text = useWords(patternWords)
  const [typed, setTyped] = useState('')
  const wanted = typed.trim().toLowerCase()
  const found = patterns.filter(({ name }) => name.toLowerCase().includes(wanted))
  return (
    <div className="flex flex-col gap-3">
      {patterns.length > 5 && (
        <SearchField
          label={text.search}
          className="w-full"
          maxLength={200}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
        />
      )}
      <ul aria-label={text.patterns} className="-mx-2 flex flex-col gap-0.5">
        {found.map((pattern) => (
          <li key={pattern.id}>
            <button
              type="button"
              onClick={() => onChoose(pattern)}
              onPointerDown={(event) => onGrab?.(event, pattern)}
              className={cx(
                'group flex min-h-11 w-full items-center gap-3 rounded-control px-2 py-1.5 text-start font-medium select-none hover:bg-quiet-hover active:bg-quiet-pressed',
                onGrab && 'cursor-grab',
              )}
            >
              <Glyph icon={SquaresFourIcon} size={18} className="shrink-0 text-link" />
              <span className="min-w-0 grow">
                <bdi className="block wrap-anywhere">{pattern.name}</bdi>
                {pattern.synced && (
                  <span className="block text-small text-text-muted">{text.synced}</span>
                )}
              </span>
              {onGrab && (
                <Glyph
                  icon={DotsSixVerticalIcon}
                  size={16}
                  className="shrink-0 text-text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              )}
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="text-text-muted empty:hidden">
        {found.length ? '' : text.notFound}
      </p>
    </div>
  )
}

/** For where there is no room for the list next to the email. */
export function ChoosePattern({
  patterns,
  onClose,
  onChoose,
}: {
  patterns: PatternRow[]
  onClose: () => void
  onChoose: (pattern: PatternRow) => void
}) {
  const text = useWords(patternWords)
  const own = useWords(words)
  return (
    <Dialog
      open
      onClose={onClose}
      title={text.insert}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.cancel}
        </Button>
      }
    >
      <PatternList patterns={patterns} onChoose={onChoose} />
    </Dialog>
  )
}
