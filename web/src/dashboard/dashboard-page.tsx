import { UploadSimpleIcon, UserPlusIcon } from '@phosphor-icons/react'
import { useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  DailyDots,
  Page,
  peoplePerDot,
  Row,
  Surface,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import type { NewContacts } from '../../../server/src/dashboard-parts.ts'
import { contactWords } from '../contacts/words.ts'
import { Mark } from '../mark.tsx'
import { useOpenOver } from '../over.ts'
import { PartFrame, usePluginParts, type AddedPart } from '../plugin-parts.tsx'
import { useWide } from '../use-phone.ts'
import { words } from '../words.ts'
import { coreParts } from './core-parts.tsx'
import { NotUpdated, Part, Updated } from './part.tsx'
import { usePart } from './use-part.ts'
import { dashboardWords } from './words.ts'

/** The first page after signing in. The server says which parts this person sees. */
export function DashboardPage({ account }: { account: ReactNode }) {
  const own = useWords(words)
  const text = useWords(dashboardWords)
  const shown = useApi<{ bar: boolean; parts: string[] }>('/dashboard')
  const wide = useWide()
  const added = usePluginParts('dashboard.part')
  const partOf = (id: string) => {
    const Core = coreParts[id]
    if (Core) return <Core key={id} />
    const part = added.find((part) => part.id === id)
    return part && <PluginPart key={id} part={part} />
  }
  return (
    <>
      <div data-surface="wine">
        {/* On a phone, the menu at the bottom has no room for these. */}
        <div className="flex items-center justify-between px-4 pt-4 sm:hidden">
          <Link to="/" aria-label={own.home} className="rounded-control">
            <Mark />
          </Link>
          {account}
        </div>
        {shown.data?.bar ? <Bar /> : <Page title={useToday()} surface="wine" />}
      </div>
      <Surface className="px-14 py-9 max-lg:px-8 max-sm:px-4 max-sm:py-6">
        <Content {...shown}>
          {({ parts }) => {
            const found = parts.map(partOf).filter(Boolean)
            if (!found.length) return <p className="text-text-muted">{text.noParts}</p>
            // One after the other in the code too, so the keyboard goes the way that people read.
            const columns = wide
              ? [0, 1].map((side) => found.filter((_, index) => index % 2 === side))
              : [found]
            return (
              <div className="grid gap-x-18 lg:grid-cols-2">
                {columns.map((parts, index) => (
                  <div key={index} className="flex min-w-0 flex-col gap-10">
                    {parts}
                  </div>
                ))}
              </div>
            )
          }}
        </Content>
      </Surface>
    </>
  )
}

function PluginPart({ part }: { part: AddedPart<'dashboard.part'> }) {
  return (
    <Part<unknown> id={part.id} title={part.title}>
      {(data) => (
        <PartFrame part={part} retryOn={data}>
          {part.code && <part.code.Part data={data} />}
        </PartFrame>
      )}
    </Part>
  )
}

function useToday() {
  const { date, locale } = useLanguage()
  const today = date(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })
  return today[0]!.toLocaleUpperCase(locale) + today.slice(1)
}

/** The day, and who is new. It is the same for everyone who may see all contacts. */
function Bar() {
  const text = useWords(dashboardWords)
  const own = useWords(contactWords)
  const { number, date } = useLanguage()
  const { may } = useUser()
  const openOver = useOpenOver()
  const part = usePart<NewContacts>('new-contacts')
  const { data } = part
  const people = data?.days.map(({ contacts }) => contacts) ?? []
  const total = people.reduce((sum, one) => sum + one, 0)
  const perDot = peoplePerDot(people)
  const isNew = data && !data.some

  const add = (
    <Button icon={UserPlusIcon} onClick={() => openOver('/contacts/new')}>
      {own.newContact}
    </Button>
  )
  return (
    <Page
      title={useToday()}
      surface="wine"
      intro={
        data &&
        (isNew
          ? text.noContacts
          : `${text.newContacts(total, number(total))} ${text.perDot(perDot, number(perDot))}`)
      }
      actions={
        !isNew && (
          <div className="flex flex-col items-end gap-1.5 max-sm:w-full max-sm:items-stretch max-sm:[&>div]:justify-between">
            {may('contacts.edit') && <span className="max-sm:hidden">{add}</span>}
            <Updated part={part} title={text.graphTitle} />
          </div>
        )
      }
    >
      <NotUpdated part={part} />
      {isNew ? (
        may('contacts.edit') && (
          <Row>
            {add}
            <Button kind="second" icon={UploadSimpleIcon} to="/contacts/import">
              {text.importContacts}
            </Button>
          </Row>
        )
      ) : (
        <Content
          state={part.state}
          data={data}
          problem={text.notCounted}
          onRetry={() => void part.refresh()}
        >
          {({ days, imports, timeZone }) => {
            // As 2027-01-14, there and not on this device.
            const today = new Date().toLocaleDateString('sv', { timeZone })
            const placeOf = (day: string) => days.findIndex((one) => one.day === day)
            return (
              <DailyDots
                label={text.graph}
                title={text.graphTitle}
                days={days.map(({ day, contacts }) => ({
                  people: contacts,
                  label:
                    day === today ? text.today : date(day, { day: 'numeric', month: 'short' }),
                }))}
                perDot={perDot}
                ticks={[0, 7, 14, 21]}
                marks={imports.map(({ day, contacts }) => ({
                  ...{ day: placeOf(day), title: text.import },
                  detail: text.contacts(contacts, number(contacts)),
                }))}
                called
              />
            )
          }}
        </Content>
      )}
    </Page>
  )
}
