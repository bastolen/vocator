import { ClipboardIcon, TextboxIcon } from '@phosphor-icons/react'
import {
  cx,
  Glyph,
  Menu,
  StepCard,
  StepChoice,
  StepPlus,
  StepTile,
  toast,
  useLanguage,
  useWords,
  type Icon,
  type MenuItem,
} from '@vocator/ui-kit'
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { flushSync } from 'react-dom'
import {
  campaignLimits,
  type CampaignContent,
  type CampaignProblem,
  type CampaignStart,
  type CampaignStep,
} from '../../../server/src/campaign-content.ts'
import type { CampaignChoices } from '../../../server/src/campaigns.ts'
import { stepOf, useHistory } from '../editor/history.ts'
import { DragShown } from '../editor/parts.tsx'
import type { Node, Place } from '../editor/tree.ts'
import { useDrag } from '../emails/use-drag.ts'
import { usePhone } from '../use-phone.ts'
import { useRoom } from '../use-room.ts'
import { useCampaign } from './context.ts'
import { again, insert, isFull, keepStep, keptStep, moveTo, newStep } from './editing.ts'
import { lookAlong } from './look-along.ts'
import { StartPanel, StepPanel } from './step-panel.tsx'
import { describe, useStepKinds, type StepKind } from './steps.tsx'
import { sayWhen } from './timing.ts'
import { useSay } from './use-say.ts'
import { campaignWords } from './words.ts'

export type View = 'canvas' | 'list'
/** What Undo can change. */
type Made = { start: CampaignStart; blocks: CampaignStep[] }

export interface EditorHandle {
  /** Goes to the step with this id, to the start or to the place for a new step. */
  go: (at: string) => void
  undo: () => void
  redo: () => void
}

interface Props {
  content: CampaignContent
  onChange: (content: CampaignContent) => void
  /** Without this, someone only looks. */
  mayEdit: boolean
  view: View
  /** What someone has to see now. */
  problems: CampaignProblem[]
  forms: CampaignChoices['forms']
  handle: RefObject<EditorHandle | null>
  /** Whether Undo and Redo can do something. */
  onSteps: (can: { undo: boolean; redo: boolean }) => void
}

/** One line in the canvas or the list: the start, or a step. */
interface Shown {
  id: string
  icon: Icon
  kind: string
  title: string
  when?: string
  tile?: boolean
  problem?: string
}

const startId = 'start'
const isolate = (name: string) => `\u2068${name}\u2069`
const elementOf = (id: string) => document.querySelector<HTMLElement>(`[data-step="${id}"]`)

export function CampaignEditor({
  content,
  onChange,
  mayEdit,
  view,
  problems,
  forms,
  handle,
  onSteps,
}: Props) {
  const text = useWords(campaignWords)
  const { number, language, locale } = useLanguage()
  const { tools } = useCampaign()
  const phone = usePhone()
  const kinds = useStepKinds()
  const say = useSay()
  const [selected, setSelected] = useState<string>()
  /** The step that Tab goes to. The arrow keys go to the others. */
  const [focused, setFocused] = useState(startId)
  const [news, setNews] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const { start, steps } = content
  const history = useHistory<CampaignStep, Made>({ start, blocks: steps }, ({ start, blocks }) =>
    onChange({ format: 1, start, steps: blocks }),
  )
  const { canUndo, canRedo } = history
  useEffect(() => onSteps({ undo: canUndo, redo: canRedo }), [canUndo, canRedo])

  const describeStep = (step: CampaignStep) => describe(step, kinds, tools, text.chooseEmail)
  const nameOf = (step: CampaignStep) => isolate(describeStep(step).title)
  const problemsOf = (id: string) => problems.filter(({ at }) => at === id).map(say)
  const all: Shown[] = [
    {
      ...{ id: startId, icon: TextboxIcon, kind: text.formSent },
      title: forms.find(({ id }) => id === start.form)?.name ?? text.chooseForm,
      problem: problemsOf(startId).join(' ') || undefined,
    },
    ...steps.map((step): Shown => {
      const { detail, ...shown } = describeStep(step)
      return {
        ...{ id: step.id, ...shown },
        when: step.type === 'wait' ? detail : sayWhen({ language, locale }, step.when),
        problem: problemsOf(step.id).join(' ') || undefined,
      }
    }),
  ]
  const isThere = (id?: string) => all.some((one) => one.id === id)
  const open = isThere(selected) ? selected : undefined
  const tabbable = isThere(focused) ? focused : startId
  const places = steps.findIndex(({ id }) => id === open)

  const focus = (id: string) => {
    const element = elementOf(id)
    element?.focus({ preventScroll: true })
    element?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  /** Shows the settings, and goes there when someone uses the keyboard. */
  function show(id: string, inside: boolean) {
    flushSync(() => {
      setSelected(id)
      setFocused(id)
    })
    elementOf(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (inside) {
      document
        .querySelector<HTMLElement>('[data-fields] :is(input, button, select, textarea, a)')
        ?.focus()
    }
  }
  function close() {
    const id = open
    flushSync(() => setSelected(undefined))
    if (id) focus(id)
  }

  function put(next: CampaignStep[]) {
    flushSync(() => history.set(next))
  }
  function add(step: CampaignStep, index: number, inside = false) {
    const { current } = history.now
    if (isFull(current)) {
      return void toast({ kind: 'info', title: text.full(number(campaignLimits.steps)) })
    }
    put(insert(current, index, step))
    setNews(text.added(nameOf(step), number(index + 1)))
    show(step.id, inside)
    if (!inside && !phone) focus(step.id)
  }
  function move(id: string, index: number) {
    const next = moveTo(history.now.current, id, index)
    if (next === history.now.current) return
    put(next)
    const place = next.findIndex((step) => step.id === id)
    setNews(text.moved(nameOf(next[place]!), number(place + 1), number(next.length)))
    if (!phone) focus(id)
  }
  function remove(id: string) {
    const { current } = history.now
    const index = current.findIndex((step) => step.id === id)
    if (index < 0) return
    put(current.toSpliced(index, 1))
    const next = history.now.current[index] ?? history.now.current[index - 1]
    flushSync(() => {
      setSelected(undefined)
      setFocused(next?.id ?? startId)
    })
    focus(next?.id ?? startId)
    toast({
      title: text.removed(nameOf(current[index]!)),
      action: {
        label: text.undo,
        // Something else can have changed since then.
        onClick: () => {
          if (!history.now.current.some((step) => step.id === id)) add(current[index]!, index)
        },
      },
    })
  }
  function copy(step: CampaignStep) {
    if (keepStep(step)) toast({ title: text.stepCopied })
  }
  function takeStep(way: 'undo' | 'redo') {
    let done = false
    flushSync(() => (done = history[way]()))
    if (!done) return
    setNews(way === 'undo' ? text.undone : text.redone)
    // The step that had the focus can be gone.
    if (document.activeElement === document.body) focus(isThere(focused) ? focused : startId)
  }

  useImperativeHandle(handle, () => ({
    go(at) {
      if (at === 'steps') document.querySelector<HTMLElement>('[data-name="steps"]')?.focus()
      else if (isThere(at)) show(at, true)
    },
    undo: () => takeStep('undo'),
    redo: () => takeStep('redo'),
  }))

  const fromNowhere = useRef(takeStep)
  fromNowhere.current = takeStep
  useEffect(() => {
    if (!mayEdit) return
    function press(event: globalThis.KeyboardEvent) {
      const way = event.target === document.body && stepOf(event)
      if (!way) return
      event.preventDefault()
      fromNowhere.current(way)
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [mayEdit])

  function keys(event: KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement
    const way = mayEdit && stepOf(event)
    if (way) {
      event.preventDefault()
      return target.closest('[popover]') ? undefined : takeStep(way)
    }
    const { step: id } = target.dataset
    if (!id) {
      // From the settings back to the step. A list or a calendar that is open closes first.
      if (event.key === 'Escape' && target.closest('aside') && !target.closest('[popover]')) {
        close()
      }
      return
    }
    const index = all.findIndex((one) => one.id === id)
    const step = steps[index - 1]
    const rtl = getComputedStyle(target).direction === 'rtl'
    const forward =
      event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowUp'
          ? -1
          : event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')
            ? 1
            : event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')
              ? -1
              : 0
    if (event.metaKey || event.ctrlKey) {
      if (event.shiftKey || event.altKey || !mayEdit) return
      const key = event.key.toLowerCase()
      if (key === 'c' && step) copy(step)
      else if (key === 'v') {
        const kept = keptStep()
        if (kept) add(again(kept), index)
      } else if (key === 'd' && step) add(again(step), index)
      else return
      return event.preventDefault()
    }
    if (forward && event.altKey) {
      if (step && mayEdit) move(id, forward > 0 ? index + 1 : index - 2)
    } else if (forward) {
      const next = all[index + forward]
      if (next) go(next.id)
    } else if (event.key === 'Home') go(startId)
    else if (event.key === 'End') go(all.at(-1)!.id)
    else if ((event.key === 'Delete' || event.key === 'Backspace') && step && mayEdit) remove(id)
    else if (event.key === 'Escape' && open) setSelected(undefined)
    else return
    event.preventDefault()
  }
  const go = (id: string) => {
    flushSync(() => setFocused(id))
    focus(id)
  }

  const { grab, shown } = useDrag<StepKind>({
    ...{ canvas: scroller, scroller, blocks: steps as unknown as Node[] },
    ...{ lookAt: lookAlong, sideways: true },
    onDrop(what, to) {
      const { index } = to as Place
      if ('id' in what) move(what.id, index)
      else if ('type' in what) add(newStep(what.type), index)
    },
  })

  /** Everything that can come at this place. */
  const choicesAt = (index: number): MenuItem[] => {
    const kept = keptStep()
    return [
      ...kinds.choices.map((kind) => ({
        ...{ label: kind.title, icon: kind.icon },
        onSelect: () => add(newStep(kind), index, true),
      })),
      ...(kept
        ? ([
            'divider',
            {
              ...{ label: text.paste, icon: ClipboardIcon },
              onSelect: () => add(again(kept), index),
            },
          ] satisfies MenuItem[])
        : []),
    ]
  }
  const plus = (index: number) => {
    const isLast = index === steps.length
    return (
      <Menu
        items={choicesAt(index)}
        trigger={(open) => (
          <StepPlus
            {...open}
            between={!isLast}
            // Only the one after the step that has the focus, so Tab does not stop at all of them.
            tabIndex={isLast || all[index]?.id === tabbable ? 0 : -1}
            data-name={isLast ? 'steps' : undefined}
            aria-label={isLast ? text.addEnd : text.addAt(number(index + 1))}
          />
        )}
      />
    )
  }

  const step = steps[places]
  const isWide = view === 'canvas'
  const common = { mayEdit, onClose: close, problems: open ? problemsOf(open) : [] }
  const panel = (className: string) =>
    open === startId ? (
      <StartPanel
        {...{ ...common, className, start, forms }}
        onChange={(start) => history.save({ start }, '')}
      />
    ) : (
      step && (
        <StepPanel
          key={step.id}
          {...{ ...common, className, step }}
          title={kinds.find(step)?.title ?? (step.kind || step.type)}
          icon={describeStep(step).icon}
          usual={describeStep({ ...step, name: undefined }).title}
          onChange={(change, typing) =>
            history.set(
              history.now.current.map((one) => (one.id === step.id ? { ...one, ...change } : one)),
              typing && `${step.id}:${typing}`,
            )
          }
          onMove={{
            ...(places > 0 && { earlier: () => move(step.id, places - 1) }),
            ...(places < steps.length - 1 && { later: () => move(step.id, places + 2) }),
          }}
          onDuplicate={isFull(steps) ? undefined : () => add(again(step), places + 1)}
          onCopy={() => copy(step)}
          onRemove={() => remove(step.id)}
        />
      )
    )

  const props = ({ id, title, problem }: Shown, index: number) => ({
    ...{ problem, selected: id === open, 'data-step': id },
    tabIndex: id === tabbable ? 0 : -1,
    'aria-describedby': id === tabbable ? 'campaign-help' : undefined,
    onFocus: () => setFocused(id),
    // Enter and the space bar also click, and then the keyboard goes on in the settings.
    onClick: ({ detail }: { detail: number }) => show(id, detail === 0),
    onPointerDown: (event: React.PointerEvent) => {
      // A finger scrolls the canvas. It moves a step with the menu.
      if (index && mayEdit && isWide && event.pointerType !== 'touch') grab(event, { id }, title)
    },
  })

  const help = (
    <p id="campaign-help" className="sr-only">
      {mayEdit && text.help}
    </p>
  )
  const live = (
    <p role="status" className="sr-only">
      {news}
    </p>
  )

  if (!isWide) {
    return (
      <div onKeyDown={keys} className="flex items-start gap-6">
        {help}
        {live}
        <ol aria-label={text.steps} className="flex max-w-[640px] min-w-0 grow flex-col">
          {all.map((one, index) => (
            <li key={one.id} className="flex flex-col">
              <ListStep {...one} {...props(one, index)} place={index && number(index)} />
              {(mayEdit || index < steps.length) && (
                <span className="group/line relative ms-7 grid h-10 w-px place-items-center">
                  <span aria-hidden className="absolute inset-y-0 w-0.5 bg-control-border/60" />
                  {mayEdit && (
                    <span className="absolute start-0 -translate-x-1/2 rtl:translate-x-1/2">
                      {plus(index)}
                    </span>
                  )}
                </span>
              )}
            </li>
          ))}
        </ol>
        {panel('sticky top-20 max-h-[calc(100dvh-6rem)] shrink-0')}
      </div>
    )
  }

  return (
    <Room onKeyDown={keys}>
      {(fills) => (
        <>
          {help}
          {live}
          <div
            ref={scroller}
            className={cx(
              '-mx-14 flex min-h-0 grow overflow-auto px-14 max-lg:-mx-8 max-lg:px-8 max-sm:-mx-4 max-sm:px-4',
              // So the last step can come out from under the settings.
              open && fills && 'scroll-pe-[420px] pe-[420px]! max-lg:pe-[396px]!',
            )}
          >
            <ol
              aria-label={text.steps}
              className={cx(
                'm-auto ms-0 flex w-max shrink-0 items-center py-6',
                mayEdit && fills && 'pb-44',
              )}
            >
              {all.map((one, index) => (
                <li key={one.id} className="flex items-center">
                  {index > 0 && (
                    <span className="group/line relative grid h-14 w-11 place-items-center">
                      <span aria-hidden className="absolute inset-x-0 h-0.5 bg-control-border/60" />
                      {mayEdit && plus(index - 1)}
                    </span>
                  )}
                  {one.tile ? (
                    <StepTile {...picked(one)} {...props(one, index)} />
                  ) : (
                    <StepCard {...picked(one)} {...props(one, index)} />
                  )}
                </li>
              ))}
              {mayEdit && (
                <li className="flex items-center">
                  <span aria-hidden className="h-0.5 w-8 bg-control-border/60" />
                  {plus(steps.length)}
                </li>
              )}
            </ol>
          </div>
          {mayEdit && (
            <Shelf
              kinds={kinds.choices}
              className={fills ? 'absolute start-0 bottom-0 z-10' : 'mt-4'}
              onAdd={(kind) => {
                const after = all.findIndex(({ id }) => id === open)
                add(newStep(kind), after < 0 ? steps.length : after)
              }}
              onGrab={(event, kind) => grab(event, { type: kind }, kind.title)}
            />
          )}
          {panel(fills ? 'absolute end-0 top-0 bottom-0 z-10' : 'mt-4')}
          <DragShown shown={shown} newColumn="" />
        </>
      )}
    </Room>
  )
}

/** As high as what is left of the window, unless that is too little. */
function Room({
  onKeyDown,
  children,
}: {
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  children: (fills: boolean) => ReactNode
}) {
  const { element, room } = useRoom({ least: 440 })
  return (
    <div
      ref={element}
      onKeyDown={onKeyDown}
      className="relative flex min-h-[440px] flex-col"
      style={{ height: room }}
    >
      {children(room !== undefined)}
    </div>
  )
}

const picked = ({ icon, kind, title, when }: Shown) => ({ icon, kind, title, when })

/** The steps that someone can add. A click adds one after the step that is open, or at the end. */
function Shelf({
  kinds,
  className,
  onAdd,
  onGrab,
}: {
  kinds: StepKind[]
  className: string
  onAdd: (kind: StepKind) => void
  onGrab: (event: React.PointerEvent, kind: StepKind) => void
}) {
  const text = useWords(campaignWords)
  return (
    <section
      aria-label={text.add}
      data-surface="white"
      className={cx(
        'w-fit max-w-full rounded-float bg-float p-3.5 shadow-panel forced-colors:border',
        className,
      )}
    >
      <header className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 px-1">
        <h2 className="font-semibold">{text.add}</h2>
        <p className="text-small text-text-muted">{text.addHint}</p>
      </header>
      <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
        {kinds.map((kind) => (
          <StepChoice
            key={kind.type}
            icon={kind.icon}
            title={kind.title}
            style={{ touchAction: 'none' }}
            onClick={() => onAdd(kind)}
            onPointerDown={(event) => onGrab(event, kind)}
          />
        ))}
      </div>
    </section>
  )
}

/** A step in the list. It says the same as on the canvas. */
function ListStep({
  icon,
  kind,
  title,
  when,
  problem,
  selected,
  place,
  id: _id,
  tile: _tile,
  ...props
}: Shown & { selected: boolean; place: string | number } & Omit<
    React.ComponentProps<'button'>,
    'title' | 'id'
  >) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      {...props}
      className={cx(
        'flex min-h-[58px] w-full items-center gap-3.5 rounded-card bg-float px-4 py-3 text-start',
        selected
          ? 'shadow-[0_0_0_2px_var(--color-link)] forced-colors:border-2'
          : problem
            ? 'shadow-[0_0_0_2px_var(--color-danger)] forced-colors:border-2'
            : 'shadow-[0_0_0_1px_var(--color-edge)] forced-colors:border',
      )}
    >
      <Glyph icon={icon} size={20} className="shrink-0 text-link" />
      <span className="min-w-0 grow wrap-anywhere">
        <span className="block font-semibold">
          <bdi>{title}</bdi>
        </span>
        <span className="block text-small text-text-muted">
          {[kind, when].filter(Boolean).join(' · ')}
        </span>
        {problem && <span className="block text-small text-danger">{problem}</span>}
      </span>
      {Boolean(place) && <span className="text-small text-text-muted">{place}</span>}
    </button>
  )
}
