import {
  ClockCounterClockwiseIcon,
  PuzzlePieceIcon,
  TerminalWindowIcon,
  WarningIcon,
} from '@phosphor-icons/react'
import { api, useApi } from '@vocator/plugin-kit/screen'
import {
  Button,
  ChoiceField,
  Columns,
  Content,
  DateField,
  Empty,
  Notice,
  Page,
  SelectField,
  Stack,
  Timeline,
  useLanguage,
  useWords,
  type TimelineEvent,
} from '@vocator/ui-kit'
import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { activityWords } from '../activity-words.ts'
import { isStandard, useGroupTitle, useStandardTitle } from '../fields/groups.ts'
import { useRoleName } from '../use-role-name.ts'
import { useTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'
import type { Group } from './roles-page.tsx'

interface Entry {
  id: string
  at: string
  kind: string
  userId: string | null
  /** Empty for a command on the server, and for what happens without a person. */
  userName: string | null
  subjectName: string | null
  details: Record<string, unknown>
  address: string | null
}

interface Answer {
  entries: Entry[]
  /** Whether there are older ones. */
  more: boolean
}

/** What the page needs to know once. */
interface About {
  days: number
  /** Someone without an address is deleted. */
  people: { id: string; name: string; email?: string }[]
  kinds: string[]
  groups: Group[]
  plugins: { title: string; titles: Record<string, string>; kinds: PluginKind[] }[]
}

interface PluginKind {
  kind: string
  label: string
  labels: Record<string, string>
  sentence: string
  sentences: Record<string, string>
}

type Period = 'all' | 'today' | 'week' | 'days'

const everything = { person: '', kind: '', period: 'all' as Period, from: '', until: '' }
type Filter = typeof everything

/** Midnight at the start of a day, here and not on the server. */
function midnight(day: string | Date, more = 0) {
  const date = typeof day === 'string' ? new Date(`${day}T12:00:00`) : new Date(day)
  date.setDate(date.getDate() + more)
  date.setHours(0, 0, 0, 0)
  return date.toISOString()
}

function pathOf({ person, kind, period, from, until }: Filter) {
  const query = new URLSearchParams()
  if (person) query.set('person', person)
  if (kind) query.set('kind', kind)
  if (period === 'today') query.set('from', midnight(new Date()))
  if (period === 'week') query.set('from', midnight(new Date(), -6))
  if (period === 'days' && from) query.set('from', midnight(from))
  if (period === 'days' && until) query.set('until', midnight(until, 1))
  return `/activity?${query}`
}

/** Who signed in and who changed what, for administrators. Nobody can change it here. */
export function ActivityPage() {
  const text = useWords(words)
  const own = useWords(activityWords)
  const [filter, setFilter] = useState(everything)
  const path = pathOf(filter)
  const about = useApi<About>('/activity/about')
  const newest = useApi<Answer>(path)
  const filtered = path !== pathOf(everything)
  const { state, onRetry } = about.state === 'ready' ? newest : about
  const list = useRef<HTMLDivElement>(null)
  const isEmpty = state === 'ready' && newest.data?.entries.length === 0

  function clear() {
    // The button goes away, so the keyboard waits here for what comes.
    list.current?.focus()
    setFilter(everything)
  }

  return (
    <Page title={text.activity} intro={about.data && own.intro(about.data.days)}>
      {about.data && <Filters about={about.data} filter={filter} onChange={setFilter} />}
      <div ref={list} tabIndex={-1} className="min-w-0 rounded-control outline-offset-4">
        <Content
          state={isEmpty ? 'empty' : state}
          data={newest.data}
          onRetry={onRetry}
          empty={
            filtered ? (
              <Empty
                icon={ClockCounterClockwiseIcon}
                title={own.nothingFound}
                action={
                  <Button kind="second" onClick={clear}>
                    {own.clearFilters}
                  </Button>
                }
              >
                {own.nothingFoundText}
              </Empty>
            ) : (
              <Empty icon={ClockCounterClockwiseIcon} title={own.nothingYet}>
                {own.nothingYetText}
              </Empty>
            )
          }
        >
          {(answer) => <Entries key={path} path={path} newest={answer} about={about.data!} />}
        </Content>
      </div>
    </Page>
  )
}

function Filters({
  about,
  filter,
  onChange,
}: {
  about: About
  filter: Filter
  onChange: (filter: Filter) => void
}) {
  const own = useWords(activityWords)
  const { language } = useLanguage()
  const set = (change: Partial<Filter>) => onChange({ ...filter, ...change })
  const periods: Period[] = ['all', 'today', 'week', 'days']
  return (
    <Columns min={220} className="max-w-[860px] gap-4!">
      <ChoiceField
        label={own.person}
        value={filter.person}
        onChange={(person) => set({ person })}
        options={[
          { value: '', label: own.everyone },
          ...about.people.map(({ id, name, email }) => ({
            value: id,
            label: name,
            detail: email ?? own.deletedPerson,
          })),
        ]}
      />
      <ChoiceField
        label={own.kind}
        value={filter.kind}
        onChange={(kind) => set({ kind })}
        options={[
          { value: '', label: own.everything },
          ...about.kinds.map((kind) => ({
            value: kind,
            label: own.kinds[kind]?.label ?? kind,
            group: own.groups[kind.split('.')[0]!],
          })),
          ...about.plugins.flatMap(({ title, titles, kinds }) =>
            kinds.map(({ kind, label, labels }) => ({
              value: kind,
              label: labels[language] ?? label,
              group: titles[language] ?? title,
            })),
          ),
        ]}
      />
      <SelectField
        label={own.period}
        value={filter.period}
        onChange={(period) => set({ period: period as Period })}
        options={periods.map((period) => ({ value: period, label: own.periods[period] }))}
      />
      {filter.period === 'days' && (
        <>
          <DateField label={own.from} value={filter.from} onChange={(from) => set({ from })} />
          <DateField
            label={own.until}
            value={filter.until}
            min={filter.from}
            onChange={(until) => set({ until })}
          />
        </>
      )}
    </Columns>
  )
}

function Entries({ path, newest, about }: { path: string; newest: Answer; about: About }) {
  const own = useWords(activityWords)
  const { number } = useLanguage()
  const when = useWhen()
  const toEvent = useEvent(about)
  const [older, setOlder] = useState<Answer>()
  const { busy, run, problem } = useTask()
  const end = useRef<HTMLParagraphElement>(null)
  const entries = [...newest.entries, ...(older?.entries ?? [])]
  const { more } = older ?? newest

  const showOlder = () =>
    run(async () => {
      const next = await api<Answer>(`${path}&before=${entries.at(-1)!.id}`)
      flushSync(() =>
        setOlder({ entries: [...(older?.entries ?? []), ...next.entries], more: next.more }),
      )
      // The button is gone then, so the keyboard goes to what is in its place.
      if (!next.more) end.current?.focus()
    })

  const days = Map.groupBy(entries, ({ at }) => when.heading(new Date(at)))
  return (
    <Stack gap="large" className="max-w-[860px]">
      <p role="status" className="sr-only">
        {own.shown(entries.length, number(entries.length))}
      </p>
      <Timeline
        heading="h2"
        days={[...days].map(([title, entries]) => ({ title, events: entries.map(toEvent) }))}
      />
      {problem && <Notice tone="bad" title={problem} />}
      {more ? (
        <Button kind="second" busy={busy} onClick={showOlder} className="self-start">
          {own.showOlder}
        </Button>
      ) : (
        <p ref={end} tabIndex={-1} className="rounded-control text-text-muted">
          {own.noOlder}
        </p>
      )}
    </Stack>
  )
}

/** Keeps a name from mixing up the direction of the sentence around it, as `<bdi>` does. */
const isolate = (name: string) => `\u2068${name}\u2069`

/** Turns an entry into a sentence in the language of the reader. */
function useEvent(about: About) {
  const own = useWords(activityWords)
  const common = useWords(words)
  const { date, language } = useLanguage()
  const lines = useLines(about)
  const standardTitle = useStandardTitle()
  const groupTitle = useGroupTitle()
  const plugins = about.plugins.flatMap(({ kinds }) => kinds)

  function sentenceOf({ kind, userName, subjectName, details }: Entry) {
    const { app } = details
    const byApp = !userName && typeof app === 'string'
    const who = byApp ? common.theApp(isolate(app)) : isolate(userName ?? own.onServer)
    const isBuiltIn = kind === 'field.moved' && subjectName !== null && isStandard(subjectName)
    // The first group has no name of its own until someone gives it one.
    const isFirstGroup = kind === 'field-group.deleted' && subjectName === ''
    const name = isBuiltIn
      ? standardTitle(subjectName)
      : isFirstGroup
        ? groupTitle({ title: '' })
        : subjectName
    const what = name === null ? '' : isolate(name)
    const known = own.kinds[kind]
    if (known) return known.sentence(who, what, details)
    const plugin = plugins.find((plugin) => plugin.kind === kind)
    // A plugin that was removed took its words along.
    if (!plugin) return [userName, kind, subjectName].filter(Boolean).join(', ')
    const places: Record<string, string> = { who: userName ? who : 'Vocator', what }
    const sentence = plugin.sentences[language] ?? plugin.sentence
    return sentence.replace(/\{(who|what)\}/g, (_, place: string) => places[place]!)
  }

  return (entry: Entry): TimelineEvent => ({
    id: entry.id,
    // In its own direction, because words that are not translated are English.
    title: <bdi>{sentenceOf(entry)}</bdi>,
    detail: lines(entry).map((line) => (
      <span key={line} className="block">
        <bdi>{line}</bdi>
      </span>
    )),
    time: date(entry.at, { timeStyle: 'short' }),
    person: entry.userName ?? undefined,
    icon: iconOf(entry.kind),
  })
}

function iconOf(kind: string) {
  if (kind === 'login.failed' || kind === 'password.asked') return WarningIcon
  return kind.startsWith('plugin.') || kind.includes(':') ? PuzzlePieceIcon : TerminalWindowIcon
}

/** The lines under a sentence: what changed, and where it came from. */
function useLines(about: About) {
  const text = useWords(words)
  const own = useWords(activityWords)
  const { language, number, date } = useLanguage()
  const roleName = useRoleName()
  const permissions = new Map(
    about.groups.flatMap(({ title, titles, permissions }) =>
      permissions.map((permission) => {
        const { plugin } = permission
        const own = permission.titles[language] ?? permission.title
        const name = plugin ? text.fromPlugin(own, plugin.titles[language] ?? plugin.title) : own
        return [permission.key, { ...permission, name: `${titles[language] ?? title}, ${name}` }]
      }),
    ),
  )

  function say(key: string, value: unknown) {
    // Without a value, a role did not have this permission.
    if (key.includes('.')) {
      if (!value) return text.reach.none
      const owned = permissions.get(key)?.owned
      return value === 'all' && !owned ? text.yes : (text.reach[value as 'all'] ?? String(value))
    }
    if (value === null || value === '') return own.nothing
    if (key === 'source' && value === 'connection') return text.sources.connection
    if (key === 'lastDay') return date(String(value), { dateStyle: 'long', timeZone: 'UTC' })
    if (key === 'step') return own.steps[String(value)] ?? String(value)
    if (typeof value === 'boolean') return value ? own.yes : own.no
    if (typeof value === 'number') return number(value)
    if (typeof value === 'string') return isolate(value)
    if (typeof value === 'object' && 'name' in value && 'admin' in value)
      return isolate(roleName(value as { name: string; admin: boolean }))
    return isolate(JSON.stringify(value))
  }

  return ({ kind, details, address }: Entry) => {
    const facts = Object.entries(details)
      // The sentence says these already, or there is nothing to say.
      .filter(([key, value]) => !(kind === 'login.failed' && (key === 'attempts' || !value)))
      .filter(
        ([key]) => !(/^contact\.(deleted|imported|exported)$/.test(kind) && key === 'contacts'),
      )
      // The sentence starts with the app that did it.
      .filter(([key]) => key !== 'app')
      .filter(() => kind !== 'field.moved')
      .map(([key, value]) => {
        const field = own.fields[key] ?? permissions.get(key)?.name ?? key
        return Array.isArray(value) && value.length === 2
          ? own.changed(field, say(key, value[0]), say(key, value[1]))
          : own.fact(field, say(key, value))
      })
    return address ? [...facts, own.address(address)] : facts
  }
}
