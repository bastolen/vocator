import {
  ArrowsMergeIcon,
  ArrowsSplitIcon,
  CaretDownIcon,
  DotsThreeIcon,
  FileArrowDownIcon,
  FunnelSimpleIcon,
  NoteIcon,
  PencilSimpleIcon,
  PuzzlePieceIcon,
  TagIcon,
  TrashIcon,
  UserCircleIcon,
  UserPlusIcon,
} from '@phosphor-icons/react'
import { useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Glyph,
  IconButton,
  Menu,
  Section,
  Stack,
  TextLink,
  Timeline,
  useLanguage,
  useWords,
  type TimelineEvent,
} from '@vocator/ui-kit'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Match } from '../../../server/src/contact-events.ts'
import type { FieldValue } from '../../../server/src/field-types.ts'
import { ShownValue } from '../fields/field-value.tsx'
import type { ContactField } from '../fields/use-fields.ts'
import { useContactEventTypes } from '../plugin-parts.tsx'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'
import { DeleteNote, NoteForm } from './note-dialogs.tsx'
import { timelineWords } from './timeline-words.ts'
import type { OneContact } from './use-contacts.ts'
import { useTimeline, type ContactEvent, type Only } from './use-timeline.ts'
import { contactWords } from './words.ts'

/** Everything that happened with a contact, newest first, with the notes of colleagues. */
export function ContactTimeline({
  contact,
  fields,
}: {
  contact: OneContact
  /** Empty until they are loaded. */
  fields?: ContactField[]
}) {
  const text = useWords(timelineWords)
  const { number } = useLanguage()
  const when = useWhen()
  const plugins = useContactEventTypes()
  const { may } = useUser()
  const [only, setOnly] = useState<Only>('')
  const [open, setOpen] = useState<{ kind: 'write' | 'edit' | 'delete'; event?: ContactEvent }>()
  const timeline = useTimeline(contact, only)
  const toEvent = useEvent(fields ?? [], (kind, event) => setOpen({ kind, event }))
  const list = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLParagraphElement>(null)
  /** Whether someone just asked for older events, so the keyboard can go on when that was all. */
  const wantsOlder = useRef(false)
  const { data, waiting } = timeline

  useEffect(() => {
    if (waiting || !wantsOlder.current) return
    wantsOlder.current = false
    if (!data?.more) end.current?.focus()
  }, [waiting, data])

  const choices: Only[] = [
    ...(['', 'notes', 'changes'] as const),
    ...(may('segments.view') ? ['segments' as const] : []),
    ...(plugins.length ? ['plugins' as const] : []),
  ]
  const close = () => setOpen(undefined)
  const dialog = { contactId: contact.id, onClose: close }
  return (
    <Section
      title={text.timeline}
      actions={
        <>
          <Menu
            align="end"
            items={choices.map((choice) => ({
              ...{ label: text.only[choice], checked: choice === only },
              onSelect: () => {
                timeline.restart()
                setOnly(choice)
              },
            }))}
            trigger={(open) => (
              // The heading stays level with the one beside it.
              <Button {...open} kind="second" className="-my-1.5" aria-label={`${text.show}: ${text.only[only]}`}>
                {text.only[only]}
                <Glyph icon={CaretDownIcon} size={12} />
              </Button>
            )}
          />
          {contact.mayEdit && (
            <Button
              kind="second"
              icon={NoteIcon}
              className="-my-1.5"
              onClick={() => setOpen({ kind: 'write' })}
            >
              {text.writeNote}
            </Button>
          )}
        </>
      }
    >
      <div ref={list} tabIndex={-1} className="min-w-0 rounded-control outline-offset-4">
        <Content state={timeline.state} data={data} onRetry={timeline.onRetry}>
          {({ events, more }) => (
            <Stack gap="large">
              <p role="status" className="sr-only">
                {text.shown(events.length, number(events.length))}
              </p>
              {events.length ? (
                <Timeline
                  days={[...Map.groupBy(events, ({ at }) => when.heading(new Date(at)))].map(
                    ([title, events]) => ({ title, events: events.map(toEvent) }),
                  )}
                />
              ) : (
                <p className="text-text-muted">{text.nothing}</p>
              )}
              {more ? (
                <Button
                  kind="second"
                  busy={waiting}
                  className="self-start"
                  onClick={() => {
                    wantsOlder.current = true
                    timeline.showOlder()
                  }}
                >
                  {text.showOlder}
                </Button>
              ) : (
                events.length > 0 && (
                  <p ref={end} tabIndex={-1} className="rounded-control text-text-muted">
                    {text.noOlder}
                  </p>
                )
              )}
            </Stack>
          )}
        </Content>
      </div>
      {(open?.kind === 'write' || open?.kind === 'edit') && (
        <NoteForm
          {...dialog}
          note={open.event}
          onDone={() => {
            close()
            // Otherwise the new note is not there to see.
            if (only !== 'notes') setOnly('')
            timeline.reload()
          }}
        />
      )}
      {open?.kind === 'delete' && (
        <DeleteNote
          {...dialog}
          noteId={open.event!.id}
          onDone={() => {
            close()
            timeline.reload()
            // The menu of the note goes away, so the keyboard waits here.
            setTimeout(() => list.current?.focus())
          }}
        />
      )}
    </Section>
  )
}

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
const isolate = (name: string) => `\u2068${name}\u2069`

/** Turns what happened into a sentence in the language of the reader. */
function useEvent(
  fields: ContactField[],
  onOpen: (kind: 'edit' | 'delete', event: ContactEvent) => void,
) {
  const text = useWords(timelineWords)
  const own = useWords(words)
  const { date, number } = useLanguage()
  const linesOf = useLines(fields)
  const plugins = useContactEventTypes()
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' })

  function shape(event: ContactEvent): Pick<TimelineEvent, 'title' | 'detail' | 'icon'> {
    const { kind, details, note, changedAt } = event
    const by = event.userName ?? details.plugin
    const who = by ? isolate(by) : ''
    const other = isolate(event.other || details.merged || text.anotherContact)
    const { id, name } = details.import ?? {}
    const file = <bdi className="wrap-anywhere">{name}</bdi>
    const itsImport = id ? <TextLink to={`/contacts/import/${id}`}>{file}</TextLink> : file
    if (details.import && kind.startsWith('contact.')) {
      const isNew = kind === 'contact.added'
      const lines = linesOf(event)
      return {
        title: (
          <>
            {isNew ? text.addedByImport : text.changedByImport}
            {itsImport}
          </>
        ),
        ...(lines.length > 0 && { detail: <Long>{lines}</Long> }),
        icon: isNew ? UserPlusIcon : PencilSimpleIcon,
      }
    }
    if (kind === 'contact.added') {
      return {
        ...{ title: text.added(who), icon: UserPlusIcon },
        ...(details.match && { detail: <Long>{linesOf(event)}</Long> }),
      }
    }
    if (kind === 'note') {
      return {
        ...{ title: text.wroteNote(who), icon: NoteIcon },
        detail: (
          <>
            <Long>
              <bdi className="whitespace-pre-line">{note}</bdi>
            </Long>
            {changedAt && <span className="block">{text.edited(moment(changedAt))}</span>}
          </>
        ),
      }
    }
    if (kind === 'contact.merged') {
      const detail = <Long>{linesOf(event)}</Long>
      return { title: text.merged(who, other), detail, icon: ArrowsMergeIcon }
    }
    if (kind === 'contact.different') {
      return details.different
        ? { title: text.different(who, other), icon: ArrowsSplitIcon }
        : { title: text.sameAfterAll(who, other), icon: ArrowsMergeIcon }
    }
    if (kind === 'contact.exported') {
      const { exported = 1 } = details
      return {
        ...{ title: text.exported(who), icon: FileArrowDownIcon },
        detail: text.inFile(exported, number(exported)),
      }
    }
    if (kind === 'contact.changed') {
      const detail = <Long>{linesOf(event)}</Long>
      const { main = {}, fields = {}, owner } = details
      if (Object.keys(main).length || Object.keys(fields).length) {
        return { title: text.changedDetails(who), detail, icon: PencilSimpleIcon }
      }
      return owner
        ? { title: text.changedOwner(who), detail, icon: UserCircleIcon }
        : { title: text.changedTags(who), detail, icon: TagIcon }
    }
    if (kind === 'segment.joined' || kind === 'segment.left') {
      const { segment = '', cause } = details
      const move = kind === 'segment.joined' ? 'joined' : 'left'
      return {
        ...{ title: text[move](isolate(segment)), icon: FunnelSimpleIcon },
        detail:
          cause === 'import' ? (
            <>
              {text.addedByImport}
              {itsImport}
            </>
          ) : (
            cause && <bdi>{text.causes[cause][move](who)}</bdi>
          ),
      }
    }
    const { what = '', detail } = details
    const plugin = plugins.find(({ id }) => id === kind)
    const places: Record<string, string> = {
      who: who || (plugin?.pluginName ?? ''),
      what: what && isolate(what),
    }
    return {
      // A plugin that was removed took its words along.
      title: plugin
        ? plugin.title.replace(/\{(who|what)\}/g, (_, place: string) => places[place]!)
        : text.pluginGone,
      detail: (
        <Long>
          {!plugin && what && (
            <span className="block">
              <bdi>{what}</bdi>
            </span>
          )}
          {detail && <bdi className="whitespace-pre-line">{detail}</bdi>}
        </Long>
      ),
      icon: PuzzlePieceIcon,
    }
  }

  return (event: ContactEvent): TimelineEvent => {
    const { title, ...rest } = shape(event)
    const items = [
      ...(event.mayEdit
        ? [{ label: text.editNote, icon: PencilSimpleIcon, onSelect: () => onOpen('edit', event) }]
        : []),
      ...(event.mayDelete
        ? [
            {
              ...{ label: text.deleteNote, icon: TrashIcon, danger: true },
              onSelect: () => onOpen('delete', event),
            },
          ]
        : []),
    ]
    return {
      ...rest,
      id: event.id,
      title: <bdi>{title}</bdi>,
      time: date(event.at, { timeStyle: 'short' }),
      actions: items.length > 0 && (
        <Menu
          align="end"
          items={items}
          trigger={(open) => (
            <IconButton
              {...open}
              icon={DotsThreeIcon}
              label={own.moreFor(text.noteOf(moment(event.at)))}
            />
          )}
        />
      ),
    }
  }
}

/** The lines under a change: what it was and what it became. */
function useLines(fields: ContactField[]) {
  const text = useWords(timelineWords)
  const contact = useWords(contactWords)
  const own = useWords(words)
  const { locale, number } = useLanguage()
  const main: Record<string, string> = {
    ...{ firstName: contact.firstName, lastName: contact.lastName, email: own.email },
    ...{ phone: contact.phone, externalId: contact.externalId },
  }
  const listOf = (tags: string[]) =>
    new Intl.ListFormat(locale, { type: 'unit' }).format(tags.map(isolate))

  function change(name: string, [from, to]: readonly [ReactNode, ReactNode]) {
    return from === null
      ? [`${isolate(name)}: `, to]
      : text.change(isolate(name), from, to ?? text.empty)
  }

  const showMain = (name: string, value: string | null) =>
    value && <bdi dir={name === 'firstName' || name === 'lastName' ? undefined : 'ltr'}>{value}</bdi>

  /** Why it was this contact, or why another one was added. */
  function matchText(isAdded: boolean, { by, fields: names = [] }: Match) {
    const inRule: Record<string, string> = {
      ...{ first_name: contact.firstName, last_name: contact.lastName },
      ...{ email: own.email, phone: contact.phone },
    }
    const titles = names.map(
      (name) => inRule[name] ?? fields.find((field) => field.name === name)?.title ?? text.deletedField,
    )
    const sentence = { ...text.matched, ...(isAdded && text.looksLike) }[by]
    return typeof sentence === 'string' ? sentence : sentence(titles.map(isolate).join(' + '))
  }

  return ({ kind, details }: ContactEvent) => {
    const lines: ReactNode[][] = []
    for (const [name, [from, to]] of Object.entries(details.main ?? {})) {
      lines.push(change(main[name] ?? name, [showMain(name, from), showMain(name, to)]))
    }
    for (const [name, values] of Object.entries(details.fields ?? {})) {
      const field = fields.find((field) => field.name === name)
      if (!field || !values) {
        lines.push([text.onlyChanged(field ? isolate(field.title) : text.deletedField)])
        continue
      }
      const [from, to] = values.map((value) =>
        value === null ? null : <ShownValue field={field} value={value as FieldValue} />,
      )
      lines.push(change(field.title, [from, to]))
    }
    if (details.owner) {
      const [from, to] = details.owner.map((name) => name && <bdi>{name}</bdi>)
      lines.push(change(contact.owner, [from, to]))
    }
    if (details.addedTags?.length) lines.push([text.addedTags(listOf(details.addedTags))])
    if (details.removedTags?.length) lines.push([text.removedTags(listOf(details.removedTags))])
    const { notKept, match } = details
    for (const [name, value] of Object.entries(notKept?.main ?? {})) {
      lines.push(text.notKept(main[name] ?? name, showMain(name, value)))
    }
    for (const [name, value] of Object.entries(notKept?.fields ?? {})) {
      const field = fields.find((field) => field.name === name)
      lines.push(
        field && value !== null
          ? text.notKept(isolate(field.title), <ShownValue field={field} value={value as FieldValue} />)
          : [text.notKeptHidden(field ? isolate(field.title) : text.deletedField)],
      )
    }
    if (notKept?.owner) lines.push(text.notKept(contact.owner, <bdi>{notKept.owner}</bdi>))
    if (details.bulk) lines.push([text.bulk(number(details.bulk))])
    if (details.reason) lines.push([text.reasons[details.reason]])
    if (match) lines.push([matchText(kind === 'contact.added', match)])
    return lines.map((parts, line) => (
      <span key={line} className="block">
        <bdi>
          {parts.map((part, index) => (
            <Fragment key={index}>{part}</Fragment>
          ))}
        </bdi>
      </span>
    ))
  }
}

/** Shows the start of a long text, with a button for the rest. */
function Long({ children }: { children: ReactNode }) {
  const text = useWords(timelineWords)
  const box = useRef<HTMLDivElement>(null)
  const [isLong, setIsLong] = useState(false)
  const [all, setAll] = useState(false)

  useLayoutEffect(() => {
    if (all) return
    const measure = () => setIsLong(box.current!.scrollHeight > box.current!.clientHeight + 1)
    const observer = new ResizeObserver(measure)
    observer.observe(box.current!)
    measure()
    return () => observer.disconnect()
  }, [all, children])

  return (
    <>
      <div ref={box} className={all ? undefined : 'max-h-[9lh] overflow-hidden'}>
        {children}
      </div>
      {isLong && (
        <Button
          kind="quiet"
          size="small"
          className="-ms-[11px]"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? text.showLess : text.showAll}
        </Button>
      )}
    </>
  )
}
