import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  DotsSixVerticalIcon,
  PlusIcon,
} from '@phosphor-icons/react'
import {
  Button,
  cx,
  Dialog,
  Glyph,
  IconButton,
  IconTile,
  Menu,
  SidePanel,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { textOf, type Block, type Content } from '../../../server/src/email-content.ts'
import { usePhone } from '../use-phone.ts'
import { useRoom } from '../use-room.ts'
import { AnyBlock, blockIcons, type Tools, type Way } from './block.tsx'
import { duplicate, find, insert, moveTo, newBlock, remove, replace, step } from './blocks.ts'
import type { Around } from './bar-place.ts'
import { newId, type Problem } from './draft.ts'
import { useDrag, type Dragged } from './use-drag.ts'
import { emailWords } from './words.ts'

const kinds = ['heading', 'text', 'button', 'line'] as const

/** The steps that Undo goes back. Typing in one block is one step, until someone waits a moment. */
function useHistory(blocks: Block[], onChange: (blocks: Block[]) => void) {
  const steps = useRef({ past: [] as Block[][], future: [] as Block[][], typing: '', at: 0 })
  const now = useRef(blocks)
  now.current = blocks
  function put(next: Block[]) {
    now.current = next
    onChange(next)
  }
  function go(from: 'past' | 'future', to: 'past' | 'future') {
    const { current } = steps
    const next = current[from].pop()
    if (!next) return false
    current[to].push(now.current)
    current.typing = ''
    put(next)
    return true
  }
  return {
    /** The newest blocks, also between two draws. */
    now,
    set(next: Block[], typing = '') {
      if (next === now.current) return
      const { current } = steps
      if (!typing || typing !== current.typing || Date.now() - current.at > 1000) {
        current.past = [...current.past, now.current].slice(-100)
      }
      Object.assign(current, { future: [], typing, at: Date.now() })
      put(next)
    },
    undo: () => go('past', 'future'),
    redo: () => go('future', 'past'),
    canUndo: steps.current.past.length > 0,
    canRedo: steps.current.future.length > 0,
  }
}

/** Whether someone presses the keys of Undo or Redo. */
function stepOf(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'shiftKey'>) {
  const key = event.key.toLowerCase()
  if (!(event.metaKey || event.ctrlKey) || (key !== 'z' && key !== 'y')) return
  return key === 'y' || event.shiftKey ? 'redo' : 'undo'
}

const rightToLeft = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u

/** The email itself, where someone writes, adds and moves blocks. */
export function Editor({
  content,
  onChange,
  problems,
  say,
}: {
  content: Content
  onChange: (blocks: Block[]) => void
  /** What to show at the blocks. */
  problems: Problem[]
  say: (problem: Problem) => string
}) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  const { blocks } = content
  const canvas = useRef<HTMLOListElement>(null)
  const [selected, setSelected] = useState<string>()
  const [news, setNews] = useState('')
  const [side, setSide] = useState<HTMLElement | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const middle = useRef<HTMLDivElement>(null)
  const free = useRef<HTMLSpanElement>(null)
  // The space below it is that of `Page`.
  const { element: desk, room } = useRoom({ least: 380, below: 28 })
  const history = useHistory(blocks, onChange)
  const { now } = history
  const kindOf = (block: Block) => text.kinds[block.type]
  const chosen = blocks.find(({ id }) => id === selected)

  function around(): Around {
    const box = free.current!.getBoundingClientRect()
    const { left, right, top, bottom } = scroller.current!.getBoundingClientRect()
    // Without a scrollbar of its own, the email is as far in view as the window goes.
    const view = room
      ? { left, right, top, bottom }
      : { left, right, top: Math.max(top, 0), bottom: Math.min(bottom, innerHeight) }
    return { view, middle: middle.current!.getBoundingClientRect(), row: box }
  }

  function focus(id: string) {
    const element = canvas.current?.querySelector<HTMLElement>(`[data-block="${id}"]`)
    element?.focus()
    // The browser does not scroll to something that had the focus already.
    element?.scrollIntoView({ block: 'nearest' })
  }

  /** Says where a block is now, for someone who does not see it. */
  function tell(id: string) {
    const found = find(now.current, id)
    if (!found) return
    const { block, index } = found
    setNews(text.movedTo(kindOf(block), number(index + 1), number(now.current.length)))
  }

  function show(next: Block[], id: string) {
    if (next === now.current) return
    flushSync(() => {
      history.set(next)
      setSelected(id)
    })
    focus(id)
    flushSync(() => tell(id))
  }

  /** After the block that is selected. Without one, at the end. */
  function placeAfter() {
    const found = selected && find(now.current, selected)
    return found ? found.index + 1 : now.current.length
  }

  function add(type: Block['type'], index = placeAfter()) {
    const block = newBlock(type, newId(), now.current)
    show(insert(now.current, block, index), block.id)
    // Someone who adds text wants to type. The menu gives the focus back to its button first.
    requestAnimationFrame(() => {
      const element = canvas.current?.querySelector<HTMLElement>(`[data-block="${block.id}"]`)
      ;(element?.querySelector<HTMLElement>('[role=textbox]') ?? element)?.focus()
    })
  }

  function drop(what: Dragged, index: number) {
    const { current } = now
    if ('id' in what) return show(moveTo(current, what.id, index), what.id)
    const block = newBlock(what.type, newId(), current)
    show(insert(current, block, index), block.id)
  }

  /** Goes on typing in a block. Says whether that has a text. */
  function write(id: string) {
    const element = canvas.current?.querySelector<HTMLElement>(
      `[data-block="${id}"] [role=textbox]`,
    )
    if (!element) return false
    element.focus()
    element.scrollIntoView({ block: 'nearest' })
    getSelection()?.selectAllChildren(element)
    getSelection()?.collapseToEnd()
    return true
  }

  const { grab, shown } = useDrag({ canvas, scroller, blocks, onDrop: drop })

  const written = [...content.subject, ...blocks.flatMap(textOf)].map((part) =>
    part.type === 'text' ? part.text : '',
  )
  const direction = rightToLeft.test(written.join('').match(/\p{L}/u)?.[0] ?? '') ? 'rtl' : 'ltr'

  const tools: Tools = {
    blocks,
    selected: chosen?.id,
    side,
    around,
    direction,
    dragged: shown && 'id' in shown.drag.what ? shown.drag.what.id : undefined,
    select: setSelected,
    focus: () => selected && focus(selected),
    errorOf: (id) =>
      problems.filter(({ at }) => at === id || at === `${id}-link`).map((problem) => say(problem)),
    change: (block) => history.set(replace(now.current, block), block.id),
    move(id: string, way: Way) {
      const to = step(now.current, id, way)
      // The menu gives the focus back to its button first.
      if (to !== undefined) requestAnimationFrame(() => show(moveTo(now.current, id, to), id))
    },
    copy(id) {
      const found = find(now.current, id)
      if (!found) return
      const block = duplicate(found.block, newId)
      show(insert(now.current, block, found.index + 1), block.id)
    },
    remove(id) {
      const found = find(now.current, id)
      if (!found) return
      const next = remove(now.current, id)
      const near = (next[found.index] ?? next.at(-1))?.id
      flushSync(() => {
        history.set(next)
        setSelected(near)
      })
      if (near) focus(near)
      else adder.current?.querySelector('button')?.focus()
      toast({
        kind: 'info',
        title: text.blockRemoved(kindOf(found.block)),
        action: { label: text.undo, onClick: () => putBack.current(found.block, found.index) },
      })
    },
    grab: (event, id) => {
      const block = find(now.current, id)?.block
      if (block) grab(event, { id }, kindOf(block))
    },
  }

  // The toast stays while someone goes on writing, so it needs what is there by then.
  const putBack = useRef((_block: Block, _index: number) => {})
  putBack.current = (block, index) => {
    if (find(now.current, block.id)) return
    show(insert(now.current, block, Math.min(index, now.current.length)), block.id)
  }
  const adder = useRef<HTMLDivElement>(null)

  function takeStep(way: 'undo' | 'redo') {
    const last = selected
    const before = document.activeElement
    const typing = document.activeElement?.matches('[role=textbox]')
    let done = false
    flushSync(() => {
      done = history[way]()
      if (done) setNews(way === 'undo' ? text.undone : text.redone)
    })
    // The block went to another place or away, and the browser forgot where someone was.
    if (!done || !last || before === document.body || document.activeElement !== document.body)
      return
    const next = find(now.current, last) ? last : now.current[0]?.id
    if (next && !(typing && write(next))) focus(next)
  }

  // Without this, the browser would undo in the text of the email, and Tiptap does not know that.
  const stepFromNowhere = useRef(takeStep)
  stepFromNowhere.current = takeStep
  useEffect(() => {
    function press(event: globalThis.KeyboardEvent) {
      const way = event.target === document.body && stepOf(event)
      if (!way) return
      event.preventDefault()
      stepFromNowhere.current(way)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [])

  function keys(event: KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement
    const way = stepOf(event)
    if (way) {
      // Also in a field: the Undo of the browser goes on in the text of the email, without Tiptap.
      event.preventDefault()
      // What someone types there is only in the email after they save it.
      if (target.closest('[popover]')) return
      return takeStep(way)
    }
    const { block: id } = target.dataset
    if (!id || event.altKey) return
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const at = blocks.findIndex((block) => block.id === id)
    const next = blocks[event.key === 'ArrowDown' ? at + 1 : at - 1]
    if (next) focus(next.id)
  }

  return (
    <section aria-label={text.blocks} onKeyDown={keys} className="flex flex-col gap-4">
      <p role="status" className="sr-only">
        {news}
      </p>
      {/* One background, with the panels and the email on it. */}
      <div
        ref={desk}
        style={{ height: room }}
        className={cx(
          '@container/desk flex gap-4 rounded-float bg-surface-strong p-4 max-sm:-mx-4 max-sm:rounded-none max-sm:p-3',
          !room && 'items-start',
        )}
      >
        <SidePanel
          title={text.addBlock}
          width={196}
          className={cx('hidden @2xl/desk:flex', room ? filled : beside)}
        >
          <div role="group" aria-label={text.addBlock} className="-mx-2 flex flex-col gap-0.5">
            {kinds.map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => add(type)}
                onPointerDown={(event) =>
                  event.pointerType === 'mouse' && grab(event, { type }, text.kinds[type])
                }
                className="group flex h-11 cursor-grab items-center gap-3 rounded-control px-2 font-medium select-none hover:bg-quiet-hover active:bg-quiet-pressed"
              >
                <IconTile icon={blockIcons[type]} size={30} />
                <span className="grow text-start">{text.kinds[type]}</span>
                <Glyph
                  icon={DotsSixVerticalIcon}
                  size={16}
                  className="text-text-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                />
              </button>
            ))}
          </div>
          <p className="mt-auto border-t border-line pt-4 text-small text-text-muted">
            {text.howToMove}
          </p>
        </SidePanel>
        <div
          ref={middle}
          className="@container/email relative flex min-w-0 grow flex-col self-stretch"
        >
          <div className="flex h-11 shrink-0 items-center gap-1">
            <span className="@2xl/desk:hidden">
              <Adder onAdd={(type) => add(type)} />
            </span>
            {/* The bar of the first block can be here. */}
            <span ref={free} className="grow" />
            <IconButton
              icon={ArrowCounterClockwiseIcon}
              mirror
              label={text.undo}
              disabled={!history.canUndo}
              onClick={() => takeStep('undo')}
            />
            <IconButton
              icon={ArrowClockwiseIcon}
              mirror
              label={text.redo}
              disabled={!history.canRedo}
              onClick={() => takeStep('redo')}
            />
          </div>
          <div
            ref={scroller}
            className={cx(
              '-mx-1 mt-3 rounded-tag bg-white px-1 pt-5 @max-lg/email:mt-10',
              // The room at the sides is for the frame around the chosen block.
              !!room && 'min-h-0 grow scroll-py-6 overflow-y-auto',
            )}
          >
            <div
              data-canvas
              dir={direction}
              className="mx-auto max-w-[600px] rounded-tag py-5 font-[Arial,Helvetica,sans-serif] text-[#1f1f1f] [color-scheme:light]"
            >
              <ol ref={canvas} aria-label={text.blocks} className="min-h-10">
                {blocks.map((block) => (
                  <li key={block.id}>
                    <AnyBlock block={block} tools={tools} />
                  </li>
                ))}
              </ol>
              {!blocks.length && (
                <p className="p-6 text-center text-[#6b6b6b]">{text.blocksEmpty}</p>
              )}
            </div>
            {/* Follows the last block, but is not on the paper: it is a part of the editor. */}
            <div
              ref={adder}
              data-end
              // While someone drags, only the line matters.
              className={cx('mx-auto max-w-[600px] py-3', shown && '[&_button]:invisible')}
            >
              <Adder end onAdd={(type) => add(type, blocks.length)} />
            </div>
          </div>
        </div>
        <SidePanel
          label={text.settings}
          title={
            chosen
              ? text.blockAt(kindOf(chosen), number(blocks.indexOf(chosen) + 1))
              : text.settings
          }
          icon={chosen && blockIcons[chosen.type]}
          width={248}
          className={cx('hidden @4xl/desk:flex', room ? filled : beside)}
        >
          <div ref={setSide} className="empty:hidden" />
          {!chosen && <p className="text-text-muted">{text.chooseBlock}</p>}
        </SidePanel>
      </div>
      {shown && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-50 cursor-grabbing">
          {shown.drop && (
            <span className="absolute rounded-full bg-[#7a1f45]" style={shown.drop.line} />
          )}
          <span
            className="absolute rounded-control bg-toast px-2.5 py-1.5 text-small font-medium text-white"
            style={{ left: shown.x + 14, top: shown.y + 10 }}
          >
            {shown.drag.label}
          </span>
        </div>
      )}
    </section>
  )
}

/** A panel is as high as the editor. When the whole page scrolls, it stays in view. */
const filled = 'shrink-0 overflow-y-auto'
const beside = 'sticky top-20 max-h-[calc(100dvh-6rem)] shrink-0 overflow-y-auto'

function Adder({
  onAdd,
  end,
}: {
  onAdd: (type: Block['type']) => void
  /** Whether it is the one below the last block. */
  end?: boolean
}) {
  const text = useWords(emailWords)
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const choices = kinds.map((type) => ({
    label: text.kinds[type],
    icon: blockIcons[type],
    onSelect: () => onAdd(type),
  }))
  const line = <span aria-hidden className="grow border-t-[1.5px] border-dashed border-rose/50" />
  const button = (props: object) =>
    end ? (
      <div dir={document.documentElement.dir} className="flex items-center gap-2">
        {line}
        <button
          {...props}
          type="button"
          // The list of what is missing goes here.
          data-name="blocks"
          className="flex h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] focus-visible:shadow-[0_0_0_5px_#fff] max-sm:h-11"
        >
          <Glyph icon={PlusIcon} size={14} />
          {text.addBlock}
        </button>
        {line}
      </div>
    ) : (
      <Button {...props} type="button" kind="second" icon={PlusIcon}>
        {text.addBlock}
      </Button>
    )
  if (!phone) return <Menu items={choices} trigger={button} />
  return (
    <>
      {button({ onClick: () => setOpen(true), 'aria-haspopup': 'dialog' })}
      {/* Outside the email, which can have another direction. */}
      {createPortal(
        <Dialog open={open} onClose={() => setOpen(false)} title={text.addBlock}>
          {open && (
            <ul className="divide-y divide-line">
              {choices.map(({ label, icon, onSelect }) => (
                <li key={label}>
                  <button
                    type="button"
                    onClick={() => {
                      setOpen(false)
                      onSelect()
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3 rounded-control text-start text-base font-semibold"
                  >
                    <Glyph icon={icon} size={20} className="text-link" />
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dialog>,
        document.body,
      )}
    </>
  )
}
