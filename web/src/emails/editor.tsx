import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  CaretRightIcon,
  CodeIcon,
  EnvelopeSimpleIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from '@phosphor-icons/react'
import { useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  cx,
  Dialog,
  Glyph,
  IconButton,
  Menu,
  SidePanel,
  toast,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import {
  duplicate,
  leavesOf,
  textOf,
  type Block,
  type Content,
  type EmailStyle,
} from '../../../server/src/email-content.ts'
import { CreatePattern } from '../patterns/create-pattern.tsx'
import { ChoosePattern } from '../patterns/choose-pattern.tsx'
import { usePatterns, type Choice } from '../patterns/use-patterns.ts'
import { patternWords } from '../patterns/words.ts'
import { words } from '../words.ts'
import { useExplain, useQuickTask } from '../use-task.ts'
import { problemOf } from '../pictures/use-upload.ts'
import { usePhone } from '../use-phone.ts'
import { useRoom } from '../use-room.ts'
import { AnyBlock, blockIcons, type Tools, type Way } from './block.tsx'
import {
  aroundLine,
  beside,
  closestPlace,
  find,
  fits,
  inOrder,
  insert,
  insertAll,
  insertBeside,
  isColumns,
  isGroup,
  kindOf,
  moveTo,
  newBlock,
  pathTo,
  putBeside,
  putInGroup,
  rangeOf,
  remove,
  replace,
  replaceAll,
  step,
  swap,
  ungroup,
  typeOf,
  type Added,
  type Kind,
  type NewKind,
  type Place,
  type Step,
} from './blocks.ts'
import { AddPanel, kindGroups, kinds } from './add-panel.tsx'
import type { Around } from './bar-place.ts'
import { newId, type Problem } from './draft.ts'
import { EmailSettings } from './email-settings.tsx'
import type { Choice as SlashChoice } from './slash-list.tsx'
import { typeAtEnd } from './rich-text.tsx'
import { useNameOfKind, usePluginBlocks } from './plugin-blocks.tsx'
import { boxCss, canvasCss, colorNames, mergeStyle, useEmailLook, useLook } from './look.ts'
import { look as lookFor, useDrag, type Dragged, type Drop, type Target } from './use-drag.ts'
import { useFiles } from './use-files.ts'
import { usePictures, type Upload } from './use-pictures.ts'
import { mediaWords } from './media-words.ts'
import { emailWords } from './words.ts'

/** What Undo can change. */
type Made = Pick<Content, 'blocks' | 'style' | 'theme'>

/** The steps that Undo goes back. Typing in one block is one step, until someone waits a moment. */
function useHistory({ blocks, style, theme }: Made, onChange: (made: Made) => void) {
  const steps = useRef({ past: [] as Made[], future: [] as Made[], typing: '', at: 0 })
  const now = useRef(blocks)
  now.current = blocks
  const look = useRef({ style, theme })
  look.current = { style, theme }
  const made = (): Made => ({ blocks: now.current, ...look.current })
  function put(next: Made) {
    now.current = next.blocks
    look.current = { style: next.style, theme: next.theme }
    onChange(next)
  }
  function save(change: Partial<Made>, typing: string) {
    const { current } = steps
    if (!typing || typing !== current.typing || Date.now() - current.at > 1000) {
      current.past = [...current.past, made()].slice(-100)
    }
    Object.assign(current, { future: [], typing, at: Date.now() })
    put({ ...made(), ...change })
  }
  function go(from: 'past' | 'future', to: 'past' | 'future') {
    const { current } = steps
    const next = current[from].pop()
    if (!next) return false
    current[to].push(made())
    current.typing = ''
    put(next)
    return true
  }
  return {
    /** The newest blocks, also between two draws. */
    now,
    set(next: Block[], typing = '') {
      if (next !== now.current) save({ blocks: next }, typing)
    },
    setStyle(change: EmailStyle) {
      save({ style: mergeStyle(look.current.style, change) }, `style ${Object.keys(change)}`)
    },
    /** Another theme, and the colours that someone replaced because of it, in one step. */
    setAll: (next: Made) => save(next, ''),
    /** For what belongs to an earlier step, such as a picture that is there now. No step itself. */
    amend(change: (blocks: Block[]) => Block[]) {
      const { current } = steps
      const inAll = (all: Made[]) => all.map((one) => ({ ...one, blocks: change(one.blocks) }))
      put({ ...made(), blocks: change(now.current) })
      Object.assign(current, { past: inAll(current.past), future: inAll(current.future) })
      // Without what it was about, the last step can be nothing.
      const last = current.past.at(-1)
      if (last && JSON.stringify(last) === JSON.stringify(made())) current.past.pop()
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

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
const isolate = (name: string) => `\u2068${name}\u2069`

/** Where a file lands: between the blocks, or in a block that waits for a picture. */
type Landing = Pick<Drop, 'line'> & { to: Target | { into: string } }

const rightToLeft = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u

/** The email itself, where someone writes, adds and moves blocks. */
export function Editor({
  content,
  onChange,
  problems,
  say,
  onCode,
  inPattern,
}: {
  content: Content
  onChange: (made: Made) => void
  /** What to show at the blocks. */
  problems: Problem[]
  say: (problem: Problem) => string
  onCode?: () => void
  /** For the content of a pattern, which has the look of the email that it is in. */
  inPattern?: 'synced' | 'normal'
}) {
  const text = useWords(emailWords)
  const own = useWords(words)
  const ofPattern = useWords(patternWords)
  const ofMedia = useWords(mediaWords)
  const explain = useExplain()
  const quickly = useQuickTask()
  const { may } = useUser()
  const { number } = useLanguage()
  const { blocks, style } = content
  const { look, deleted } = useLook(content.theme)
  const around = useEmailLook(look, style)
  const patterns = usePatterns(blocks, content.theme, inPattern)
  const css = useMemo(
    () => canvasCss({ blocks: patterns.all, style }, look),
    [patterns.all, style, look],
  )
  useEffect(() => {
    if (!css) return
    // The security policy of Vocator refuses a <style>.
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    document.adoptedStyleSheets.push(sheet)
    return () => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
    }
  }, [css])
  const canvas = useRef<HTMLOListElement>(null)
  const paper = useRef<HTMLDivElement>(null)
  /** Nothing is the whole email. */
  const [selected, setSelected] = useState<Step>()
  /** Where a selection of several blocks started. It goes on until `selected`. */
  const [start, setStart] = useState<string>()
  const starting = useRef<string>(undefined)
  /** Whether someone chose the whole email. Nobody did when it just opened. */
  const [whole, setWhole] = useState(false)
  /** The block that the switch in the panel goes back to. */
  const [last, setLast] = useState<Step>()
  const [sheet, setSheet] = useState(false)
  const [news, setNews] = useState('')
  /** Where the pattern comes that someone chooses now. */
  const [choosing, setChoosing] = useState<{ place: Place }>()
  /** The blocks that someone makes a pattern of now. */
  const [creating, setCreating] = useState<Block[]>()
  const [side, setSide] = useState<HTMLElement | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const middle = useRef<HTMLDivElement>(null)
  const free = useRef<HTMLSpanElement>(null)
  // The space below it is that of `Page`.
  const { element: desk, room } = useRoom({ least: 200 })
  const history = useHistory(content, onChange)
  const rootName = inPattern ? ofPattern.pattern : text.email
  const rootIcon = inPattern ? blockIcons.pattern : EnvelopeSimpleIcon
  const { now } = history
  const nameOfKind = useNameOfKind()
  const pluginBlocks = usePluginBlocks()
  const all = inOrder(blocks)
  const path = pathTo(blocks, selected)
  const chosen = path.length ? all.find(({ id }) => id === path.at(-1)!.id) : undefined
  const column = path.at(-1)?.column
  const range = start && selected ? rangeOf(blocks, start, selected.id) : undefined
  const several = range && range.blocks.length > 1 ? range.blocks : undefined
  const nameOf = (block: Block) => text.blockAt(nameOfKind(block), number(all.indexOf(block) + 1))

  function barRoom(): Around {
    const box = free.current!.getBoundingClientRect()
    const { left, right, top, bottom } = scroller.current!.getBoundingClientRect()
    // Without a scrollbar of its own, the email is as far in view as the window goes.
    const view = room
      ? { left, right, top, bottom }
      : { left, right, top: Math.max(top, 0), bottom: Math.min(bottom, innerHeight) }
    return { view, middle: middle.current!.getBoundingClientRect(), row: box }
  }

  function select(next?: Step) {
    if (selected) setLast(selected)
    setWhole(!next)
    setSelected(next)
    setStart(starting.current)
  }

  /** Selects everything from where someone started until this block. */
  function selectTo(id: string) {
    const from = start ?? selected?.id
    const next = from && rangeOf(now.current, from, id)
    if (!next) return focus(id)
    const isMore = next.blocks.length > 1
    // The focus selects the block, and that would be the start of something new.
    starting.current = isMore ? next.start : undefined
    flushSync(() => {
      focus(next.end)
      setSelected({ id: next.end })
      setStart(starting.current)
      setNews(isMore ? ofPattern.several(number(next.blocks.length)) : nameOf(next.blocks[0]!))
    })
    starting.current = undefined
  }

  /** With Shift, a click selects until there. In the text of the same block it selects text. */
  function pressWithShift(event: MouseEvent | PointerEvent) {
    const target = event.target as HTMLElement
    // What is in a dialog or a menu is somewhere else on the page.
    if (event.button || !canvas.current?.contains(target)) return
    if (target.closest('[role=toolbar], [popover], dialog')) return
    if (!event.shiftKey) return setStart(undefined)
    const id = target.closest<HTMLElement>('[data-block]')?.dataset.block
    const from = selected && find(now.current, selected.id)?.block
    if (!id || !from || (!start && inOrder([from]).some((one) => one.id === id))) return
    event.stopPropagation()
    if (event.type !== 'mousedown') return
    event.preventDefault()
    selectTo(id)
  }

  function focus(id?: string, column?: number) {
    if (id === undefined) return paper.current?.focus({ preventScroll: true })
    const element = canvas.current?.querySelector<HTMLElement>(
      column === undefined ? `[data-block="${id}"]` : `[data-row="${id}"][data-column="${column}"]`,
    )
    element?.focus()
    // The browser does not scroll to something that had the focus already.
    element?.scrollIntoView({ block: 'nearest' })
  }

  /** The email itself is everywhere where no block is. */
  function press(event: MouseEvent) {
    const target = event.target as HTMLElement
    // The settings of a block are somewhere else on the page, but their clicks come here too.
    if (!middle.current?.contains(target)) return
    if (event.button || target.closest('[data-block], button, input, [popover], nav')) return
    const { offsetX } = event.nativeEvent
    // The scrollbar.
    if (target === scroller.current && (offsetX < 0 || offsetX >= target.clientWidth)) return
    event.preventDefault()
    focus()
  }

  /** Says where a block is now, for someone who does not see it. */
  function tell(id: string) {
    const found = find(now.current, id)
    if (!found) return
    const { place, block, count } = found
    const where = text.movedTo(nameOfKind(block), number(place.index + 1), number(count))
    setNews(
      place.row === undefined
        ? where
        : `${where}, ${place.column === undefined ? text.inGroup : text.inColumn(number(place.column + 1))}`,
    )
  }

  function show(next: Block[], id: string) {
    if (next === now.current) return
    flushSync(() => {
      history.set(next)
      setSelected({ id })
      setStart(undefined)
    })
    focus(id)
    flushSync(() => tell(id))
  }

  /** After the block that is selected. Without one, at the end. */
  function placeAfter(): Place {
    const found = selected && find(now.current, selected.id)
    if (!found) return { index: now.current.length }
    const inside = isColumns(found.block) && found.block.columns[selected.column ?? -1]
    if (inside) return { row: selected.id, column: selected.column, index: inside.blocks.length }
    return { ...found.place, index: found.place.index + 1 }
  }

  function add(type: Added, place = placeAfter()) {
    const block = newBlock(type, newId(), now.current)
    showNew(insert(now.current, block, closestPlace(now.current, typeOf(type), place)), block.id)
  }

  /** Shows a new block, and goes to where someone types in it. */
  function showNew(next: Block[], id: string) {
    show(next, id)
    // Someone who adds text wants to type. The menu gives the focus back to its button first.
    requestAnimationFrame(() => {
      const element = canvas.current?.querySelector<HTMLElement>(`[data-block="${id}"]`)
      ;(element?.querySelector<HTMLElement>('.tiptap') ?? element)?.focus()
    })
  }

  /** A normal pattern gives blocks of its own. A synced one stays the same everywhere. */
  const addPattern = (
    { id, name }: Pick<Choice, 'id' | 'name'>,
    to: Target | ((added: Block[]) => Block[]) = placeAfter(),
  ) =>
    quickly(async () => {
      const pattern = await patterns.load(id)
      const added: Block[] = pattern.synced
        ? [{ id: newId(), type: 'pattern', pattern: id }]
        : pattern.blocks.map((block) => duplicate(block, newId))
      if (!added.length) return void toast({ kind: 'info', title: ofPattern.empty })
      if (pattern.synced) patterns.keep(pattern)
      const next =
        typeof to === 'function'
          ? to(added)
          : 'beside' in to
          ? insertBeside(now.current, added, to, newId())
          : insertAll(now.current, added, to)
      // The email can be another one by now, or the pattern.
      if (next === now.current) return
      show(next, added[0]!.id)
      setNews(ofPattern.inserted(name))
    })

  function drop(what: Dragged, to: Target) {
    if ('pattern' in what) {
      const pattern = patterns.list.find(({ id }) => id === what.pattern)
      return pattern && void addPattern(pattern, to)
    }
    const { current } = now
    const block =
      'id' in what ? find(current, what.id)?.block : newBlock(what.type, newId(), current)
    if (!block) return
    const next =
      'beside' in to
        ? putBeside(current, block, to, newId())
        : 'id' in what
          ? moveTo(current, block.id, to)
          : insert(current, block, to)
    show(next, block.id)
  }

  /** Goes on typing in a block. Says whether that has a text. */
  function write(id: string, caret?: 'end') {
    const element = canvas.current?.querySelector<HTMLElement>(`[data-block="${id}"] .tiptap`)
    if (!element) return false
    if (caret) typeAtEnd(element)
    else element.focus()
    element.scrollIntoView({ block: 'nearest' })
    return true
  }

  /** Opens the patterns from a menu, for when there are any. */
  const patternAt = (place?: Place) =>
    patterns.list.length ? () => setChoosing({ place: place ?? placeAfter() }) : undefined

  const { grab, shown } = useDrag({ canvas, scroller, blocks, onDrop: drop })

  /** Whether a picture can come in this block, in the place of another one. */
  const isEmptyImage = (block?: Block) =>
    block?.type === 'image' && !block.picture && !pictures.uploads.has(block.id)

  const pictures = usePictures({
    onDone({ id, file, isNew }, picture) {
      const fill = (blocks: Block[]) => {
        const block = find(blocks, id)?.block
        // Someone can have deleted it by now, or chosen another picture.
        if (block?.type !== 'image' || block.picture) return blocks
        return replace(blocks, { ...block, picture: picture.id, alt: picture.alt || undefined })
      }
      if (isNew) history.amend(fill)
      else history.set(fill(now.current))
      setNews(ofMedia.uploaded(isolate(file.name)))
    },
    onFailed(upload, error) {
      takeOut(upload)
      toast({
        kind: 'failed',
        title: ofMedia.notAdded(isolate(upload.file.name)),
        detail: explain(error),
      })
    },
    onStop(left) {
      history.amend(without(left))
      toast({ kind: 'wait', title: ofMedia.stopped, detail: ofMedia.stoppedText })
    },
  })

  /** Takes blocks away that were only there for a picture that did not come. */
  const without = (uploads: Upload[]) => (blocks: Block[]) =>
    uploads.reduce((left, { id, isNew }) => {
      const block = isNew && find(left, id)?.block
      return block && block.type === 'image' && !block.picture ? remove(left, id) : left
    }, blocks)
  function takeOut(upload: Upload) {
    if (!upload.isNew) return
    const before = document.activeElement?.closest<HTMLElement>('[data-block]')?.dataset.block
    flushSync(() => history.amend(without([upload])))
    // The browser forgot where someone was.
    if (before && !find(now.current, before)) focus()
  }

  /** Every picture gets a block. The first one can go in a block that waits for a picture. */
  function addPictures(
    files: File[],
    to: Target | { into: string } | ((added: Block[]) => Block[]),
  ) {
    if (!may('emails.edit')) return void toast({ kind: 'failed', title: ofMedia.mayNotAdd })
    const bad = files.filter(problemOf)
    if (bad.length) {
      const codes = [...new Set(bad.map((file) => problemOf(file)!))]
      const namesOf = (code: string) =>
        bad
          .filter((file) => problemOf(file) === code)
          .map(({ name }) => isolate(name))
          .join(', ')
      toast({
        kind: 'failed',
        title:
          bad.length > 1
            ? ofMedia.severalNotAdded(number(bad.length))
            : ofMedia.notAdded(isolate(bad[0]!.name)),
        detail: codes
          .map((code) => (bad.length > 1 ? `${namesOf(code)}: ` : '') + own.errors[code])
          .join(' '),
      })
    }
    const good = files.filter((file) => !problemOf(file))
    if (!good.length) return
    const { current } = now
    const into = typeof to !== 'function' && 'into' in to ? find(current, to.into) : undefined
    const added = good.slice(into ? 1 : 0).map(() => newBlock('image', newId()))
    const next =
      typeof to === 'function'
        ? to(added)
        : 'beside' in to
          ? insertBeside(current, added, to, newId())
          : 'into' in to
            ? insertAll(current, added, { ...into!.place, index: into!.place.index + 1 })
            : insertAll(current, added, to)
    if (added.length && next === current) return
    const ids = [...(into ? [into.block.id] : []), ...added.map(({ id }) => id)]
    if (added.length) show(next, ids[0]!)
    else focus(ids[0])
    setNews(ofMedia.uploadingAll(number(ids.length), ids.length === 1))
    void pictures.start(
      ids.map((id, index) => ({ id, file: good[index]!, isNew: id !== into?.block.id })),
    )
  }

  /** Where files land that someone drags from the computer. */
  const [landing, setLanding] = useState<Landing>()
  function landingAt(x: number, y: number): Landing | undefined {
    const under = document.elementFromPoint(x, y)
    if (!under || !scroller.current?.contains(under)) return
    const box = under.closest<HTMLElement>('[data-block]')
    if (box && isEmptyImage(find(now.current, box.dataset.block!)?.block)) {
      const { left, top, width, height } = box.getBoundingClientRect()
      return { to: { into: box.dataset.block! }, line: { left, top, width, height } }
    }
    return lookFor(canvas.current!, now.current, { what: { type: 'image' }, x }, x, y)
  }
  useFiles({
    onOver(x, y) {
      const landing = landingAt(x, y)
      setLanding(landing)
      return Boolean(landing)
    },
    onLeave: () => setLanding(undefined),
    onDrop(files, x, y) {
      const landing = landingAt(x, y)
      if (landing) addPictures(files, landing.to)
    },
    onPaste(files, target) {
      const isHere = target === document.body || scroller.current?.contains(target)
      if (!isHere || target.closest('input, textarea, [popover]')) return false
      const block = selected && find(now.current, selected.id)?.block
      if (block && isEmptyImage(block)) addPictures(files, { into: block.id })
      else addPictures(files, emptyLineAt(target) ?? placeAfter())
      return true
    },
  })

  /** In an empty paragraph, the pictures come in its place. */
  function emptyLineAt(target: HTMLElement) {
    const id = target.closest<HTMLElement>('[data-block]')?.dataset.block
    const block = id && find(now.current, id)?.block
    const { anchorNode: at } = getSelection() ?? {}
    const line = (at instanceof Element ? at : at?.parentElement)?.closest('.tiptap > p')
    if (!block || (block.type !== 'text' && block.type !== 'heading')) return
    if (!line || line.textContent || !target.contains(line)) return
    const index = [...line.parentElement!.children].indexOf(line)
    const { before, after } = aroundLine(block, index, newId)
    return (added: Block[]) =>
      replaceAll(now.current, [block.id], [...before, ...added, ...after])
  }

  const written = [...content.subject, ...leavesOf(patterns.all).flatMap(textOf)].map((part) =>
    part.type === 'text' ? part.text : '',
  )
  const direction = rightToLeft.test(written.join('').match(/\p{L}/u)?.[0] ?? '') ? 'rtl' : 'ltr'

  const tools: Tools = {
    blocks,
    selected: path.at(-1),
    side,
    around: barRoom,
    direction,
    look,
    email: style,
    dragged: shown && 'id' in shown.drag.what ? shown.drag.what.id : undefined,
    select,
    focus: () => focus(selected?.id, selected?.column),
    errorOf: (id) =>
      problems.filter(({ at }) => at === id || at === `${id}-link`).map((problem) => say(problem)),
    change: (block, what = block.id) => history.set(replace(now.current, block), what),
    swap(id, next, at, caret) {
      flushSync(() => {
        history.set(swap(now.current, id, next))
        setSelected({ id: at })
      })
      write(at, caret)
    },
    move(id: string, way: Way) {
      const to = step(now.current, id, way)
      // The menu gives the focus back to its button first.
      if (to) requestAnimationFrame(() => show(moveTo(now.current, id, to), id))
    },
    group(id) {
      const group = newId()
      requestAnimationFrame(() => show(putInGroup(now.current, id, group), group))
    },
    ungroup(id) {
      const block = find(now.current, id)?.block
      const first = block && isGroup(block) && block.blocks[0]
      if (first) requestAnimationFrame(() => show(ungroup(now.current, id), first.id))
    },
    patterns: patterns.known,
    detach(id) {
      const block = find(now.current, id)?.block
      const pattern = block?.type === 'pattern' && patterns.known.get(block.pattern)
      if (!pattern) return
      const blocks = pattern.blocks.map((block) => duplicate(block, newId))
      show(replaceAll(now.current, [id], blocks), blocks[0]!.id)
      setNews(ofPattern.detached(pattern.name))
    },
    copy(id) {
      const found = find(now.current, id)
      if (!found) return
      const block = duplicate(found.block, newId)
      const place = { ...found.place, index: found.place.index + 1 }
      show(insert(now.current, block, place), block.id)
    },
    several: new Set(several?.map(({ id }) => id)),
    // The menu gives the focus back to its button first.
    createPattern: may('patterns.edit')
      ? () => requestAnimationFrame(() => setCreating(several ?? (chosen && [chosen])))
      : undefined,
    remove(id) {
      const gone = several ?? [find(now.current, id)?.block].filter((block) => !!block)
      const found = gone[0] && find(now.current, gone[0].id)
      if (!found) return
      const all = inOrder(now.current).map(({ id }) => id)
      const next = gone.reduce((left, { id }) => remove(left, id), now.current)
      const left = new Set(inOrder(next).map(({ id }) => id))
      const at = all.indexOf(found.block.id)
      const near =
        all.slice(at).find((id) => left.has(id)) ?? all.slice(0, at).findLast((id) => left.has(id))
      flushSync(() => {
        history.set(next)
        setSelected(near ? { id: near } : undefined)
        setStart(undefined)
      })
      if (near) focus(near)
      else adder.current?.querySelector('button')?.focus()
      toast({
        title:
          gone.length > 1
            ? text.blocksRemoved(number(gone.length))
            : text.blockRemoved(nameOfKind(found.block)),
        action: { label: text.undo, onClick: () => putBack.current(gone, found.place) },
      })
    },
    removeEmpty(id, go) {
      const found = find(now.current, id)
      const all = inOrder(now.current)
      // Without any text, there is nothing to go on in.
      if (!found || all.length === 1) return
      const at = all.findIndex((block) => block.id === id)
      const { row, column } = found.place
      const isText = (block: Block) => !isColumns(block) && !isGroup(block)
      const before = all.slice(0, at).findLast(isText)
      const after = all.slice(at + 1).find(isText)
      const near = go === 'before' ? (before ?? after) : (after ?? before)
      const alone = row !== undefined && found.count === 1
      flushSync(() => {
        history.set(remove(now.current, id))
        setSelected(alone ? { id: row, column } : near && { id: near.id })
        setStart(undefined)
        setNews(text.blockRemoved(nameOfKind(found.block)))
      })
      if (alone) return focus(row, column)
      const types = ['heading', 'text', 'list', 'quote', 'button', 'preformatted']
      if (near && types.includes(near.type)) write(near.id, near === before ? 'end' : undefined)
      else focus(near?.id)
    },
    choices(id) {
      const { row, column } = find(now.current, id)!.place
      const here = (type: Kind) => fits(type, { row, column })
      const icon = (Icon: Icon) => <Glyph icon={Icon} size={18} className="text-link" />
      return [
        ...kindGroups.flatMap(({ group, kinds }) =>
          kinds.filter(here).map((type) => ({
            ...{ value: type, label: text.kinds[type], group: text.kindGroups[group] },
            before: icon(blockIcons[type]),
          })),
        ),
        ...pluginBlocks.kinds.map((kind) => ({
          ...{ value: `plugin ${kind.plugin}/${kind.block}`, label: kind.name },
          ...{ group: kind.pluginName, before: icon(pluginBlocks.iconOf(kind)) },
        })),
        ...patterns.list
          .filter(({ synced, types }) => (synced ? here('pattern') : (types ?? []).every(here)))
          .map(({ id, name, category }) => ({
            ...{ value: `pattern ${id}`, label: name, also: category, group: ofPattern.patterns },
            before: icon(blockIcons.pattern),
          })),
      ]
    },
    putAt(id, index, value) {
      const put = (added: Block[]) => {
        const block = find(now.current, id)?.block
        if (block?.type !== 'text' && block?.type !== 'heading') return now.current
        const { before, after } = aroundLine(block, index, newId)
        return replaceAll(now.current, [id], [...before, ...added, ...after])
      }
      const pattern = patterns.list.find(({ id }) => value === `pattern ${id}`)
      if (pattern) return void addPattern(pattern, put)
      const type =
        kinds.find((type) => type === value) ??
        pluginBlocks.kinds.find(({ plugin, block }) => value === `plugin ${plugin}/${block}`)
      if (!type) return
      const block = newBlock(type, newId(), remove(now.current, id))
      showNew(put([block]), block.id)
    },
    uploads: pictures.uploads,
    grab: (event, id) => {
      const block = find(now.current, id)?.block
      if (block) grab(event, { id }, nameOfKind(block))
    },
    adder: (row, column) => (
      <Adder
        place="inside"
        onAdd={(type) => add(type, { row, column, index: 0 })}
        onPattern={patternAt({ row, column, index: 0 })}
        choices={kinds.filter((type) => fits(type, { row, column }))}
      />
    ),
  }

  // The toast stays while someone goes on writing, so it needs what is there by then.
  const putBack = useRef((_blocks: Block[], _place: Place) => {})
  putBack.current = (gone, place) => {
    if (gone.some(({ id }) => find(now.current, id))) return
    const row = place.row !== undefined && find(now.current, place.row)
    show(
      insertAll(now.current, gone, row ? place : { index: Math.min(place.index, blocks.length) }),
      gone[0]!.id,
    )
  }
  const adder = useRef<HTMLDivElement>(null)

  function takeStep(way: 'undo' | 'redo') {
    const last = selected?.id
    const before = document.activeElement
    const typing = document.activeElement?.matches('.tiptap')
    let done = false
    flushSync(() => {
      done = history[way]()
      if (done) setNews(way === 'undo' ? text.undone : text.redone)
    })
    // The block went to another place or away, and the browser forgot where someone was.
    if (!done || !last || before === document.body || document.activeElement !== document.body)
      return
    const next = find(now.current, last) ? last : now.current[0]?.id
    if (next && !(typing && write(next, 'end'))) focus(next)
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

  // From anywhere, also when nothing in the email has the focus.
  useEffect(() => {
    function press(event: globalThis.KeyboardEvent) {
      if (event.key !== '/' || !(event.metaKey || event.ctrlKey) || event.altKey) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      const search = desk.current?.querySelector<HTMLInputElement>('[data-search]')
      if (search?.checkVisibility()) {
        search.focus()
        return search.select()
      }
      // Without room for the panel, the same blocks are in a menu.
      middle.current?.querySelector<HTMLElement>('[data-add] button')?.click()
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
    const { block: id, row, column } = target.dataset
    const whole = target === paper.current
    if (!(id || row || whole) || event.altKey) return
    if (event.key === 'Escape' && several) {
      event.preventDefault()
      setStart(undefined)
      return setNews(nameOf(chosen!))
    }
    if (event.key === 'Escape' && !whole) {
      event.preventDefault()
      const up = path.at(-2)
      return focus(up?.id, up?.column)
    }
    if (event.key === 'Enter' && !id) {
      event.preventDefault()
      return target.querySelector<HTMLElement>('[data-block], button')?.focus()
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (event.shiftKey && id) {
      const next = beside(blocks, id, event.key === 'ArrowDown' ? 1 : -1)
      return next && selectTo(next)
    }
    const all = inOrder(blocks)
    // From a column, the arrows go to the blocks around the start of its row.
    const at = all.findIndex((block) => block.id === (id ?? row))
    const next = event.key === 'ArrowDown' ? all[at + 1] : all[at - (column ? 0 : 1)]
    if (next) focus(next.id)
    else if (event.key === 'ArrowUp' && !whole) focus()
  }

  const emailSettings = inPattern ? (
    <p className="text-text-muted">{ofPattern.look}</p>
  ) : (
    <EmailSettings
      {...{ content, look, deleted, direction }}
      onChange={history.setStyle}
      onTheme={history.setAll}
    />
  )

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
          '@container/desk flex gap-4 rounded-float bg-surface-strong p-4 sm:low:p-2.5 max-sm:-mx-4 max-sm:rounded-none max-sm:p-3',
          !room && 'items-start',
        )}
      >
        <AddPanel
          patterns={patterns.list}
          pluginKinds={pluginBlocks.kinds}
          onAdd={(type) => add(type)}
          onPattern={(pattern) => addPattern(pattern)}
          onGrab={grab}
          onLeave={() => focus(selected?.id, selected?.column)}
          isLow={!!room && room < 400}
          className={cx('hidden @3xl/desk:flex', room ? 'shrink-0' : stickyAdder)}
        />
        <div
          ref={middle}
          onMouseDown={press}
          className="@container/email relative flex min-w-0 grow flex-col self-stretch"
        >
          <div className="flex h-11 shrink-0 items-center gap-1">
            <span data-add className="@3xl/desk:hidden">
              <Adder onAdd={(type) => add(type)} onPattern={patternAt()} />
            </span>
            {/* The bar of the first block can be here. */}
            <span ref={free} className="grow" />
            <IconButton
              icon={SlidersHorizontalIcon}
              label={text.emailSettings}
              onClick={() => setSheet(true)}
              className="@4xl/desk:hidden"
            />
            {onCode && <IconButton icon={CodeIcon} label={text.toCode} onClick={onCode} />}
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
              '-mx-1 mt-3 rounded-tag px-1 pt-5 sm:low:mt-1 @max-lg/email:mt-10',
              // The room at the sides is for the frame around the chosen block.
              !!room && 'min-h-0 grow scroll-py-6 overflow-y-auto',
              // Around all of it, so it is in view wherever someone scrolled to.
              whole && !chosen && 'outline-2 outline-offset-2 outline-action',
              // Custom CSS cannot put anything over the rest of Vocator.
              !room && 'overflow-clip',
            )}
            style={{ background: around.background }}
          >
            <div
              ref={paper}
              data-canvas
              role="group"
              tabIndex={0}
              aria-label={rootName}
              onFocus={(event) => event.target === event.currentTarget && select()}
              dir={direction}
              className="v-email mx-auto font-[Arial,Helvetica,sans-serif] text-[#1f1f1f] outline-none [color-scheme:light]"
              style={{
                ...colorNames(look),
                ...boxCss({ ...around, background: around.contentBackground }),
                maxWidth: around.width,
              }}
            >
              <ol
                ref={canvas}
                aria-label={text.blocks}
                onPointerDownCapture={pressWithShift}
                onMouseDownCapture={pressWithShift}
                className="min-h-10"
              >
                {blocks.map((block) => (
                  <li key={block.id}>
                    <AnyBlock block={block} tools={tools} />
                  </li>
                ))}
              </ol>
              {!blocks.length && (
                <p className="v-tools p-6 text-center text-[#6b6b6b]">
                  {inPattern ? ofPattern.empty : text.blocksEmpty}
                </p>
              )}
            </div>
            {/* Follows the last block, but is not on the paper: it is a part of the editor. */}
            <div
              ref={adder}
              data-end
              // While someone drags, only the line matters.
              className={cx('mx-auto py-3', (shown || landing) && '[&_button]:invisible')}
              style={{ maxWidth: around.width }}
            >
              <Adder
                place="end"
                onAdd={(type) => add(type, { index: blocks.length })}
                onPattern={patternAt({ index: blocks.length })}
              />
            </div>
          </div>
          <Path
            root={rootName}
            path={path}
            blocks={blocks}
            onSelect={(step) => focus(step?.id, step?.column)}
          />
        </div>
        <SidePanel
          label={text.settings}
          title={rootName}
          icon={rootIcon}
          tabs={
            blocks.length
              ? {
                  label: text.settingsFor,
                  tabs: [
                    { id: 'email', title: rootName, icon: rootIcon },
                    {
                      id: 'block',
                      title: several
                        ? ofPattern.several(number(several.length))
                        : !chosen
                          ? text.block
                          : column === undefined
                            ? nameOfKind(chosen)
                            : text.columnAt(number(column + 1)),
                      icon:
                        chosen && !several
                          ? chosen.type === 'plugin'
                            ? pluginBlocks.iconOf(chosen)
                            : blockIcons[kindOf(chosen)]
                          : undefined,
                    },
                  ],
                  value: chosen ? 'block' : 'email',
                  onChange: (tab) =>
                    select(
                      tab === 'email'
                        ? undefined
                        : (selected ?? pathTo(blocks, last).at(-1) ?? { id: blocks[0]!.id }),
                    ),
                }
              : undefined
          }
          width={248}
          className={cx('hidden @4xl/desk:flex', room ? filled : sticky)}
        >
          <div ref={setSide} className="empty:hidden" />
          {!chosen && (
            <div onKeyDown={(event) => event.key === 'Escape' && focus()}>{emailSettings}</div>
          )}
        </SidePanel>
      </div>
      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title={text.emailSettings}
        actions={
          <Button type="button" onClick={() => setSheet(false)}>
            {own.done}
          </Button>
        }
      >
        {sheet && emailSettings}
      </Dialog>
      {creating && (
        <CreatePattern
          blocks={creating}
          inBlock={find(blocks, creating[0]!.id)?.place.row !== undefined}
          inSynced={inPattern === 'synced'}
          onClose={() => setCreating(undefined)}
          onMade={(pattern) => {
            setCreating(undefined)
            patterns.reload()
            toast({ title: ofPattern.made(pattern.name) })
            if (!pattern.synced) return
            patterns.keep({ ...pattern, blocks: creating })
            const block: Block = { id: newId(), type: 'pattern', pattern: pattern.id }
            const ids = creating.map(({ id }) => id)
            // The dialog gives the focus back first.
            requestAnimationFrame(() => show(replaceAll(now.current, ids, [block]), block.id))
          }}
        />
      )}
      {choosing && (
        <ChoosePattern
          patterns={patterns.list}
          onClose={() => setChoosing(undefined)}
          onChoose={(pattern) => {
            setChoosing(undefined)
            void addPattern(pattern, choosing.place)
          }}
        />
      )}
      {landing && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-50">
          <span
            className={cx(
              'absolute',
              'into' in landing.to
                ? 'rounded-tag border-4 border-[#7a1f45]'
                : 'rounded-full bg-[#7a1f45]',
            )}
            style={landing.line}
          />
        </div>
      )}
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
            {shown.drop && 'beside' in shown.drop.to && `: ${text.newColumn}`}
          </span>
        </div>
      )}
    </section>
  )
}

/** Shows where someone is in the email. Every step selects what is around it. */
function Path({
  root,
  path,
  blocks,
  onSelect,
}: {
  /** What everything is in: the email or a pattern. */
  root: string
  path: Step[]
  blocks: Block[]
  onSelect: (step?: Step) => void
}) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  const nameOfKind = useNameOfKind()
  const steps = [undefined, ...path]
  const nameOf = (step?: Step) => {
    if (!step) return root
    if (step.column !== undefined) return text.columnAt(number(step.column + 1))
    return nameOfKind(find(blocks, step.id)!.block)
  }
  return (
    <nav aria-label={text.path} className="shrink-0 pt-2 sm:low:pt-1">
      <ol className="flex flex-wrap items-center text-small">
        {steps.map((step, index) => (
          <li key={index} className="flex items-center">
            {index > 0 && (
              <Glyph icon={CaretRightIcon} size={12} mirror className="text-text-muted" />
            )}
            <button
              type="button"
              aria-current={index === steps.length - 1 || undefined}
              onClick={() => onSelect(step)}
              className="h-7 rounded-tag px-2 text-text-muted hover:bg-quiet-hover hover:text-text aria-current:font-semibold aria-current:text-text max-sm:h-11"
            >
              {nameOf(step)}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * A panel is as high as the editor. When the whole page scrolls, it stays in view. Without `relative`,
 * the hidden texts for screen readers in it do not scroll along, and make the page longer.
 */
const filled = 'relative shrink-0 overflow-y-auto'
/** This one scrolls inside. */
const stickyAdder = 'sticky top-20 h-[calc(100dvh-6rem)] shrink-0'
const sticky = 'sticky top-20 max-h-[calc(100dvh-6rem)] shrink-0 overflow-y-auto'

function Adder({
  onAdd,
  onPattern,
  place,
  choices: types = kinds,
}: {
  onAdd: (type: Added) => void
  onPattern?: () => void
  /** Where the block comes: at the end of the email, or in an empty column or group. */
  place?: 'end' | 'inside'
  choices?: readonly NewKind[]
}) {
  const text = useWords(emailWords)
  const phone = usePhone()
  const [open, setOpen] = useState(false)
  const { insert } = useWords(patternWords)
  const pluginBlocks = usePluginBlocks()
  const choices = [
    ...types.map((type) => ({
      ...{ key: type as string, label: text.kinds[type], icon: blockIcons[type] as Icon },
      onSelect: () => onAdd(type),
    })),
    // They fit everywhere.
    ...pluginBlocks.kinds.map((kind) => ({
      ...{ key: `${kind.plugin}/${kind.block}`, label: kind.name, icon: pluginBlocks.iconOf(kind) },
      onSelect: () => onAdd(kind),
    })),
  ]
  // First, because the list of kinds is long. The menu gives the focus back before the dialog.
  if (onPattern) {
    const onSelect = () => requestAnimationFrame(onPattern)
    choices.unshift({ key: 'pattern', label: insert, icon: blockIcons.pattern, onSelect })
  }
  const line = <span aria-hidden className="grow border-t-[1.5px] border-dashed border-rose/50" />
  const button = (props: object) =>
    place ? (
      <div dir={document.documentElement.dir} className="flex items-center gap-2">
        {line}
        <button
          {...props}
          type="button"
          // The list of what is missing goes here.
          data-name={place === 'end' ? 'blocks' : undefined}
          className="flex h-8 items-center gap-1.5 rounded-control border border-rose/50 bg-[#fae1ea] px-2.5 font-sans text-small font-semibold text-mulberry outline-mulberry hover:bg-[#f5cddb] focus-visible:shadow-[0_0_0_5px_#fff] max-sm:h-11"
        >
          <Glyph icon={PlusIcon} size={14} />
          {place === 'end' ? text.addBlock : text.addHere}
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
              {choices.map(({ key, label, icon, onSelect }) => (
                <li key={key}>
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
