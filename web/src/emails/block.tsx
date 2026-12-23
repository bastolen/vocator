import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowLineDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ColumnsIcon,
  CopyIcon,
  CursorClickIcon,
  DotsSixVerticalIcon,
  LinkIcon,
  MinusIcon,
  SlidersHorizontalIcon,
  TextAaIcon,
  TextAlignCenterIcon,
  TextAlignLeftIcon,
  TextAlignRightIcon,
  TextBIcon,
  TextHFiveIcon,
  TextHFourIcon,
  TextHOneIcon,
  TextHSixIcon,
  TextHThreeIcon,
  TextHTwoIcon,
  TextItalicIcon,
  TextTIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  Button,
  cx,
  Dialog,
  Field,
  IconButton,
  Menu,
  Popover,
  Segmented,
  SelectField,
  Stack,
  Switch,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit'
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  headingSizes,
  isGoodLink,
  layouts,
  type Block,
  type Columns,
  type HeadingLevel,
  type Leaf,
} from '../../../server/src/email-content.ts'
import { createPortal } from 'react-dom'
import { words } from '../words.ts'
import { placeBar, type Around } from './bar-place.ts'
import { closest, inOrder, partsOf, setWidths, step, widthsOf, type Step } from './blocks.ts'
import { EditText, useTextEditor } from './rich-text.tsx'
import { emailWords } from './words.ts'

export const blockIcons = {
  heading: TextAaIcon,
  text: TextTIcon,
  button: CursorClickIcon,
  columns: ColumnsIcon,
  line: MinusIcon,
}

export type Way = Parameters<typeof step>[2]

/** What every block can do, from the editor around it. */
export interface Tools {
  blocks: Block[]
  selected?: Step
  /** The block that someone drags now. */
  dragged?: string
  errorOf: (id: string) => string[]
  select: (step: Step) => void
  /** Puts the keyboard at what is selected. */
  focus: () => void
  change: (block: Block) => void
  move: (id: string, way: Way) => void
  copy: (id: string) => void
  remove: (id: string) => void
  grab: (event: PointerEvent, id: string) => void
  /** The side of the editor that shows the settings of the selected block. */
  side: HTMLElement | null
  /** What the bar of a block has to stay in. */
  around: () => Around
  /** How the email reads. */
  direction: 'ltr' | 'rtl'
  /** The button that adds a block to an empty column. */
  adder: (row: string, column: number) => ReactNode
}

/** Finishes an address that someone typed without the start. */
export const complete = (link: string) => {
  const typed = link.trim()
  if (/^[^\s@:/]+@[^\s@:/]+\.\w+$/.test(typed)) return `mailto:${typed}`
  return /^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(typed) ? `https://${typed}` : typed
}

/** Keeps the selection in the text while someone presses a button. */
const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault()

/** Everything around a block: its frame, its toolbar and the keys. */
function Frame({
  block,
  label,
  tools,
  extra,
  settings,
  children,
  onEnter,
}: {
  block: Block
  label: string
  tools: Tools
  /** Buttons for text. */
  extra?: ReactNode
  settings?: ReactNode
  children: ReactNode
  /** Goes into the block from the keyboard. */
  onEnter?: () => void
}) {
  const text = useWords(emailWords)
  const bar = useRef<HTMLDivElement>(null)
  const inside = tools.selected?.id === block.id
  const selected = inside && tools.selected?.column === undefined
  const errors = tools.errorOf(block.id)
  const { id } = block
  const errorId = `${id}-error`
  const own = useWords(words)
  /** Where there is no room for a side, the settings are in a dialog. */
  const [sheet, setSheet] = useState(false)
  function openSettings() {
    if (!tools.side?.checkVisibility()) return setSheet(true)
    tools.side.querySelector<HTMLElement>('input, button')?.focus()
  }

  const ways: [Way, string, typeof ArrowUpIcon][] = [
    ['up', text.up, ArrowUpIcon],
    ['down', text.down, ArrowDownIcon],
    ['before', text.columnBefore, ArrowLeftIcon],
    ['after', text.columnAfter, ArrowRightIcon],
    ['out', text.outOfColumns, ArrowLineDownIcon],
  ]
  const moves = ways.map(([way, label, icon]): MenuItem => ({
    label,
    icon,
    disabled: !step(tools.blocks, id, way),
    onSelect: () => tools.move(id, way),
  }))

  function keys(event: KeyboardEvent<HTMLElement>) {
    const here = event.target === event.currentTarget
    const inText = (event.target as HTMLElement).isContentEditable
    if (!here && !inText) return
    if (event.altKey && !event.metaKey && !event.ctrlKey) {
      const rtl = getComputedStyle(event.currentTarget).direction === 'rtl'
      const way = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        // In text these go to another word.
        ...(here && { ArrowLeft: rtl ? 'after' : 'before', ArrowRight: rtl ? 'before' : 'after' }),
      }[event.key] as Way | undefined
      if (!way) return
      event.preventDefault()
      event.stopPropagation()
      return tools.move(id, way)
    }
    if (inText && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      return event.currentTarget.focus()
    }
    if (!here) return
    if (event.key === 'Enter' && onEnter) {
      event.preventDefault()
      event.stopPropagation()
      onEnter()
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      event.stopPropagation()
      tools.remove(id)
    }
  }

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={label}
      aria-describedby={errors.length ? errorId : undefined}
      data-block={id}
      data-name={id}
      onFocus={(event) => {
        event.stopPropagation()
        if (!selected) tools.select({ id })
      }}
      onKeyDown={keys}
      onPointerDown={(event) => {
        // With a mouse, anywhere that is not text. A finger scrolls the page there.
        const inside = (event.target as HTMLElement).closest(
          '[contenteditable], button, input, [popover], [data-edge]',
        )
        if (event.pointerType === 'mouse' && !inside) tools.grab(event, id)
      }}
      className={cx(
        'scroll-my-2 rounded-[4px] outline-offset-0 hover:shadow-[0_0_0_1px_#b9a3ad]',
        selected && 'shadow-[0_0_0_2px_#7a1f45]!',
        errors.length > 0 && 'shadow-[0_0_0_2px_#b3310f]',
        tools.dragged === id && 'opacity-40',
      )}
    >
      {selected && (
        <Toolbar
          bar={bar}
          label={text.toolsOf(label)}
          around={tools.around}
          hidden={tools.dragged === id}
        >
          <Menu
            items={moves}
            trigger={(open) => (
              <IconButton
                {...open}
                icon={DotsSixVerticalIcon}
                label={text.move}
                className="cursor-grab touch-none"
                onPointerDown={(event) => tools.grab(event, id)}
              />
            )}
          />
          {extra}
          {settings && (
            <IconButton
              icon={SlidersHorizontalIcon}
              label={text.settings}
              onClick={openSettings}
              // Next to the settings themselves, this is only a shortcut for the keyboard.
              className="@4xl/desk:not-focus:sr-only"
            />
          )}
          <IconButton icon={CopyIcon} label={text.copyBlock} onClick={() => tools.copy(id)} />
          <IconButton icon={TrashIcon} label={text.remove} onClick={() => tools.remove(id)} />
        </Toolbar>
      )}
      {inside &&
        tools.side &&
        createPortal(
          <div
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              // The first Escape closes a list that is open.
              if (event.key !== 'Escape' || tools.side?.querySelector(':popover-open')) return
              tools.focus()
            }}
          >
            {settings ? (
              <Stack>{settings}</Stack>
            ) : (
              <p className="text-text-muted">{text.noSettings}</p>
            )}
          </div>,
          tools.side,
        )}
      {sheet &&
        createPortal(
          <Dialog
            open
            onClose={() => setSheet(false)}
            title={label}
            actions={
              <Button type="button" onClick={() => setSheet(false)}>
                {own.done}
              </Button>
            }
          >
            {settings}
          </Dialog>,
          document.body,
        )}
      {children}
      {errors.length > 0 && (
        <p
          id={errorId}
          dir={document.documentElement.dir}
          className="px-6 pb-2 text-[13.5px] font-medium text-[#b3310f]"
        >
          {errors.join(' ')}
        </p>
      )}
    </div>
  )
}

/** One stop for Tab, and the arrow keys go through the buttons. */
function Toolbar({
  bar,
  label,
  around,
  hidden,
  children,
}: {
  bar: { current: HTMLDivElement | null }
  label: string
  around: () => Around
  hidden: boolean
  children: ReactNode
}) {
  const at = useRef(0)
  const buttons = () => [...bar.current!.querySelectorAll<HTMLElement>(':scope > button')]
  useLayoutEffect(() => {
    buttons().forEach((button, index, { length }) => {
      button.tabIndex = index === Math.min(at.current, length - 1) ? 0 : -1
    })
  })

  const place = useRef(() => {})
  place.current = () => {
    const { current: element } = bar
    const block = element?.closest('[data-block]')
    if (!element || !block) return
    const room = around()
    const { offsetWidth: width, offsetHeight: height, style } = element
    const to = placeBar(block.getBoundingClientRect(), { width, height }, room)
    // Someone with the keyboard in the bar keeps it.
    style.visibility = to || element.contains(document.activeElement) ? '' : 'hidden'
    style.left = `${to ? to.left - room.middle.left : 0}px`
    style.top = `${to ? to.top - room.middle.top : 0}px`
  }
  // Every change of the email draws this again.
  useLayoutEffect(() => place.current())
  useEffect(() => {
    const again = () => place.current()
    const sizes = new ResizeObserver(again)
    for (const element of [bar.current!, bar.current!.closest('[data-canvas]')!]) {
      sizes.observe(element)
    }
    addEventListener('scroll', again, { capture: true, passive: true })
    addEventListener('resize', again)
    return () => {
      sizes.disconnect()
      removeEventListener('scroll', again, { capture: true })
      removeEventListener('resize', again)
    }
  }, [bar])

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label={label}
      dir={document.documentElement.dir}
      data-surface="white"
      onFocus={(event) => {
        const index = buttons().indexOf(event.target)
        if (index < 0) return
        at.current = index
        buttons().forEach((button, other) => (button.tabIndex = other === index ? 0 : -1))
      }}
      onKeyDown={(event) => {
        const all = buttons()
        const index = all.indexOf(event.target as HTMLElement)
        if (index < 0) return
        const forward = getComputedStyle(bar.current!).direction === 'rtl' ? -1 : 1
        const next = {
          ArrowRight: index + forward,
          ArrowLeft: index - forward,
          Home: 0,
          End: all.length - 1,
        }[event.key]
        if (event.key === 'Escape') {
          event.stopPropagation()
          return bar.current!.closest<HTMLElement>('[data-block]')?.focus()
        }
        if (next === undefined) return
        event.preventDefault()
        event.stopPropagation()
        all.at(next % all.length)?.focus()
      }}
      // A finger that holds the button to move with needs the bar to stay.
      className={cx(
        'absolute z-4 flex w-max max-w-full flex-wrap rounded-control border border-control-border bg-float p-0.5 text-start font-sans text-body text-text shadow-panel',
        hidden && 'opacity-0',
      )}
    >
      {children}
    </div>
  )
}

/** Bold, italic and links. */
function TextButtons({ editor }: { editor: Editor }) {
  const text = useWords(emailWords)
  const on = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      link: editor.getAttributes('link').href as string | undefined,
      empty: editor.state.selection.empty,
    }),
  })
  const chain = () => editor.chain().focus()
  const button = (label: string, icon: typeof TextBIcon, active: boolean, press: () => void) => (
    <IconButton
      icon={icon}
      label={label}
      aria-pressed={active}
      onMouseDown={keepFocus}
      onClick={press}
      className={active ? 'bg-surface-strong text-link' : undefined}
    />
  )
  return (
    <>
      {button(text.bold, TextBIcon, on.bold, () => chain().toggleBold().run())}
      {button(text.italic, TextItalicIcon, on.italic, () => chain().toggleItalic().run())}
      <Popover
        label={text.linkInText}
        trigger={(open) => (
          <IconButton
            {...open}
            icon={LinkIcon}
            label={text.linkInText}
            aria-pressed={on.link !== undefined}
            className={on.link !== undefined ? 'bg-surface-strong text-link' : undefined}
          />
        )}
      >
        <LinkForm key={`${on.link}`} editor={editor} link={on.link} empty={on.empty} />
      </Popover>
    </>
  )
}

function LinkForm({ editor, link, empty }: { editor: Editor; link?: string; empty: boolean }) {
  const text = useWords(emailWords)
  const [typed, setTyped] = useState(link ?? '')
  const [wrong, setWrong] = useState(false)
  const field = useRef<HTMLDivElement>(null)
  const close = () => field.current?.closest<HTMLElement>('[popover]')?.hidePopover()
  function save() {
    const href = complete(typed)
    if (!isGoodLink(href)) return setWrong(true)
    close()
    const chain = editor.chain().focus().extendMarkRange('link')
    // Without a selection, the address itself becomes the text.
    if (empty && link === undefined) {
      const marks = [{ type: 'link', attrs: { href } }]
      chain.insertContent({ type: 'text', text: href.replace(/^(mailto|tel):/, ''), marks }).run()
    } else chain.setLink({ href }).run()
  }
  return (
    <div ref={field}>
      <Stack>
        <Field
          type="url"
          label={text.linkTo}
          hint={text.linkHint}
          error={wrong ? text.badLink : undefined}
          autoComplete="off"
          maxLength={2000}
          value={typed}
          onChange={({ target }) => setTyped(target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            save()
          }}
        />
        <div className="flex gap-2">
          <Button type="button" size="small" onClick={save}>
            {text.saveLink}
          </Button>
          {link !== undefined && (
            <Button
              type="button"
              size="small"
              kind="second"
              onClick={() => {
                close()
                editor.chain().focus().extendMarkRange('link').unsetLink().run()
              }}
            >
              {text.removeLink}
            </Button>
          )}
        </div>
      </Stack>
    </div>
  )
}

type Written = Extract<Leaf, { type: 'heading' | 'text' | 'button' }>

type Side = NonNullable<Extract<Leaf, { type: 'text' }>['align']>

/** Left and right are what people see. An email keeps the start and the end, for any language. */
function Align({
  label,
  direction,
  value,
  onChange,
}: {
  label: string
  direction: Tools['direction']
  value: Side
  onChange: (value: Side) => void
}) {
  const { aligns } = useWords(emailWords)
  const [left, right]: Side[] = direction === 'rtl' ? ['end', 'start'] : ['start', 'end']
  return (
    <Buttons label={label}>
      <Segmented
        iconsOnly
        label={label}
        value={value}
        onChange={onChange}
        options={[
          { value: left!, label: aligns.left, icon: TextAlignLeftIcon },
          { value: 'center', label: aligns.center, icon: TextAlignCenterIcon },
          { value: right!, label: aligns.right, icon: TextAlignRightIcon },
        ]}
      />
    </Buttons>
  )
}

const headingIcons = [
  TextHOneIcon,
  TextHTwoIcon,
  TextHThreeIcon,
  TextHFourIcon,
  TextHFiveIcon,
  TextHSixIcon,
]

/** A setting with a row of buttons. Left stays left, also when Vocator reads from right to left. */
function Buttons({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {label}
      </span>
      <div dir="ltr" className="rtl:text-end">
        {children}
      </div>
    </div>
  )
}

function WrittenBlock({ block, label, tools }: { block: Written; label: string; tools: Tools }) {
  const text = useWords(emailWords)
  const { type } = block
  // Tiptap can call this after a change from elsewhere, so it needs the newest block.
  const now = useRef(block)
  now.current = block
  const editor = useTextEditor({
    kind: type,
    lines: block.type === 'text' ? block.lines : [{ text: block.text }],
    label,
    onLines(lines) {
      const block = now.current
      if (block.type === 'text') tools.change({ ...block, lines })
      else tools.change({ ...block, text: lines[0]?.text ?? [] })
    },
  })
  const align = block.align ?? 'start'
  const [size, height] = headingSizes[(type === 'heading' && block.level) || 1]
  const parts = partsOf(block)
  const wide = block.type === 'button' && block.style?.width === 'full'
  const settings = (
    <>
      {type === 'button' && (
        <Field
          type="url"
          label={text.link}
          hint={text.linkHint}
          autoComplete="off"
          maxLength={2000}
          value={block.link}
          onChange={({ target }) => tools.change({ ...block, link: target.value })}
          onBlur={() => {
            const link = complete(block.link)
            if (link !== block.link) tools.change({ ...block, link })
          }}
        />
      )}
      {type === 'heading' && (
        <Buttons label={text.headingLevel}>
          <Segmented
            iconsOnly
            label={text.headingLevel}
            value={`${block.level ?? 1}`}
            onChange={(level) => tools.change({ ...block, level: Number(level) as HeadingLevel })}
            options={headingIcons.map((icon, index) => ({
              value: `${index + 1}`,
              label: text.heading(index + 1),
              icon,
            }))}
          />
        </Buttons>
      )}
      {block.type === 'button' && (
        <Switch
          label={text.fullWidth}
          on={wide}
          onChange={(on) => tools.change({ ...block, style: on ? { width: 'full' } : undefined })}
        />
      )}
      {!wide && (
        <Align
          label={type === 'button' ? text.alignButton : text.align}
          direction={tools.direction}
          value={align}
          onChange={(align) => tools.change({ ...block, align })}
        />
      )}
    </>
  )
  const empty = parts.length ? undefined : text.writeHere[type]
  const side = { start: 'text-start', center: 'text-center', end: 'text-end' }[align]
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      extra={type === 'text' && <TextButtons editor={editor} />}
      settings={settings}
      onEnter={() => editor.commands.focus('end')}
    >
      {/* The sizes are those of server/src/email-render.ts. */}
      <div className={cx('px-[25px] py-2.5', side)}>
        {type === 'button' ? (
          <EditText
            editor={editor}
            empty={empty}
            className={cx(
              wide ? 'block' : 'inline-block max-w-full min-w-[min(8rem,100%)]',
              'rounded-[3px] bg-[#1f1f1f] px-6 py-3.5 text-center text-[16px] leading-[19px] font-bold text-white [&>span]:top-3.5! [&>span]:text-[#d0d0d0]!',
            )}
          />
        ) : (
          <EditText
            editor={editor}
            empty={empty}
            className={cx(
              type === 'heading' && 'font-bold',
              type !== 'heading' && 'text-[16px] leading-[25px] [&_a]:underline',
              type === 'text' && '[&_.tiptap>*+*]:mt-4',
            )}
            style={type === 'heading' ? { fontSize: size, lineHeight: `${height}px` } : undefined}
          />
        )}
      </div>
    </Frame>
  )
}

function ColumnsBlock({ block, label, tools }: { block: Columns; label: string; tools: Tools }) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  const row = useRef<HTMLDivElement>(null)
  const { columns } = block
  const widths = widthsOf(block)
  const parts = { 1: '¼', 2: '½', 3: '¾' } as Record<number, string>
  const nameOf = (widths: number[]) =>
    new Set(widths).size === 1 ? text.equal : widths.map((width) => parts[width]).join(' ')
  const choices = layouts[columns.length]!
  const same = (one: number[]) => one.join() === widths.join()
  const isChosen = tools.selected?.id === block.id
  const chosen = isChosen ? tools.selected?.column : undefined
  return (
    <Frame
      block={block}
      label={label}
      tools={tools}
      onEnter={() => row.current?.querySelector<HTMLElement>('[data-block], button')?.focus()}
      settings={
        <>
          <SelectField
            label={text.howMany}
            options={[2, 3, 4].map((count) => ({ value: String(count), label: number(count) }))}
            value={String(columns.length)}
            onChange={(count) => tools.change(setWidths(block, layouts[Number(count)]![0]!))}
          />
          {choices.length > 1 && (
            <SelectField
              label={text.widths}
              options={choices.map((widths, index) => ({
                value: String(index),
                label: nameOf(widths),
              }))}
              value={String(choices.findIndex(same))}
              onChange={(index) => tools.change(setWidths(block, choices[Number(index)]!))}
            />
          )}
        </>
      }
    >
      <div ref={row} className="flex flex-col py-2 sm:flex-row">
        {columns.map(({ width, blocks }, index) => (
          <Fragment key={index}>
            <ol
              data-row={block.id}
              data-column={index}
              aria-label={text.column(number(index + 1), number(columns.length))}
              tabIndex={-1}
              onFocus={(event) => {
                if (event.target !== event.currentTarget) return
                event.stopPropagation()
                tools.select({ id: block.id, column: index })
              }}
              className={cx(
                'min-h-14 min-w-0 scroll-my-2 rounded-[4px] outline-offset-0',
                chosen === index
                  ? 'shadow-[inset_0_0_0_2px_#7a1f45]'
                  : 'shadow-[inset_0_0_0_1px_#e6dade]',
              )}
              style={{ flex: `${width} 1 0` }}
            >
              {blocks.map((leaf) => (
                <li key={leaf.id}>
                  <AnyBlock block={leaf} tools={tools} />
                </li>
              ))}
              {!blocks.length && <li className="px-1.5 py-3">{tools.adder(block.id, index)}</li>}
            </ol>
            {index < columns.length - 1 &&
              choices.length > 1 &&
              isChosen &&
              chosen === undefined && (
                <Edge
                  row={row}
                  onMove={(share) => {
                    const next = closest(columns.length, index, share, widths)
                    if (!same(next)) tools.change(setWidths(block, next))
                  }}
                />
              )}
          </Fragment>
        ))}
      </div>
    </Frame>
  )
}

/** The edge between two columns. The list of widths does the same for the keyboard. */
function Edge({
  row,
  onMove,
}: {
  row: { current: HTMLElement | null }
  onMove: (share: number) => void
}) {
  return (
    <span
      data-edge
      aria-hidden
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
        const { left, width } = row.current!.getBoundingClientRect()
        const share = (event.clientX - left) / width
        onMove(getComputedStyle(row.current!).direction === 'rtl' ? 1 - share : share)
      }}
      className="relative z-3 -mx-3 hidden w-6 shrink-0 cursor-col-resize touch-none place-items-center sm:grid"
    >
      <span className="h-10 w-1.5 rounded-full bg-[#7a1f45]" />
    </span>
  )
}

export function AnyBlock({ block, tools }: { block: Block; tools: Tools }) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  // One count for the whole email, also in columns, so every block has a name of its own.
  const place = inOrder(tools.blocks).findIndex(({ id }) => id === block.id) + 1
  const label = text.blockAt(text.kinds[block.type], number(place))
  if (block.type === 'columns') return <ColumnsBlock block={block} label={label} tools={tools} />
  if (block.type !== 'line') {
    return <WrittenBlock block={block} label={label} tools={tools} />
  }
  return (
    <Frame block={block} label={label} tools={tools}>
      <div className="px-[25px] py-2.5">
        <div className="h-px bg-[#d9d9d9]" />
      </div>
    </Frame>
  )
}
