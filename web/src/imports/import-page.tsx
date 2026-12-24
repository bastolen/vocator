import { FileCsvIcon } from '@phosphor-icons/react'
import { api, ApiError } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Details,
  Empty,
  List,
  ListItem,
  Notice,
  Page,
  Progress,
  Row,
  Section,
  Stack,
  Steps,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { ImportCounts } from '../../../server/src/imports.ts'
import { useAboutContacts, type AboutContacts } from '../contacts/use-contacts.ts'
import { useTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'
import { DuplicatesOfImport } from './duplicates-of-import.tsx'
import { MatchColumns } from './match-columns.tsx'
import { SkippedRows } from './skipped-rows.tsx'
import { isWorking, useImport, useReason, type OneImport } from './use-imports.ts'
import { importWords } from './words.ts'

const stepOf = { ready: 1, checking: 2, checked: 2, running: 3, stopped: 3, done: 4 }

/** One import, from its columns to what happened. */
export function ImportPage() {
  const { id } = useParams()
  const text = useWords(importWords)
  const answer = useImport(id!)
  const about = useAboutContacts()
  const when = useWhen()
  const [changing, setChanging] = useState(false)
  const { data, error } = answer
  const isGone = error instanceof ApiError && [400, 404].includes(error.status)
  const step = data && (changing ? 1 : stepOf[data.status])
  const top = useRef<HTMLDivElement>(null)
  const before = useRef(step)
  useEffect(() => {
    // The button that someone pressed is gone, so the keyboard goes on at the top of the next step.
    if (before.current && before.current !== step) top.current?.focus()
    before.current = step
  }, [step])

  return (
    <Page
      title={data ? `\u2068${data.name}\u2069` : text.title}
      back="/contacts/import"
      intro={data && text.by(when.moment(data.createdAt), `\u2068${data.userName}\u2069`)}
    >
      {isGone ? (
        <Empty
          icon={FileCsvIcon}
          title={text.gone}
          action={<Button to="/contacts/import">{text.another}</Button>}
        >
          {text.goneText}
        </Empty>
      ) : (
        <Content
          state={answer.state === 'ready' ? about.state : answer.state}
          data={data && about.data && { one: data, about: about.data }}
          onRetry={() => {
            answer.onRetry()
            about.onRetry()
          }}
        >
          {({ one, about: known }) => (
            <Stack gap="large" className="max-w-[760px]">
              <Steps label={text.title} steps={text.steps} current={step!} />
              <div ref={top} tabIndex={-1} className="outline-none">
                {step === 1 && one.mayChange ? (
                  <MatchColumns
                    one={one}
                    about={known}
                    reloadFields={about.reload}
                    onChecked={() => {
                      setChanging(false)
                      answer.reload()
                    }}
                  />
                ) : (
                  <Status
                    {...{ one, about: known, reload: answer.reload }}
                    onChange={() => setChanging(true)}
                  />
                )}
              </div>
            </Stack>
          )}
        </Content>
      )}
    </Page>
  )
}

function Status({
  one,
  about,
  reload,
  onChange,
}: {
  one: OneImport
  about: AboutContacts
  reload: () => void
  onChange: () => void
}) {
  const text = useWords(importWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const navigate = useNavigate()
  const { busy, run, problem } = useTask()
  const duplicates = useRef<HTMLDivElement>(null)
  const { id, status, checked, result, hoursToFinish, mayChange, userName } = one
  const onlyOwner = !mayChange && text.onlyOwner(`\u2068${userName}\u2069`)
  const path = `/imports/${id}`
  const act = async (name: 'start' | 'stop') => {
    await run(() => api(`${path}/${name}`, { method: 'POST' }))
    reload()
  }
  const forget = async () => {
    if (!(await run(() => api(path, { method: 'DELETE' })))) return
    if (result) reload()
    else navigate('/contacts/import')
  }

  if (isWorking(one)) {
    const isChecking = status === 'checking'
    return (
      <Stack>
        {problem && <Notice tone="bad" title={problem} />}
        <Section
          title={isChecking ? text.checking : text.running}
          actions={
            mayChange && (
              <Button kind="second" busy={busy} onClick={() => act('stop')}>
                {text.stop}
              </Button>
            )
          }
        >
          <Stack>
            <p className="text-text-muted">{isChecking ? text.checkingText : text.runningText}</p>
            <Progress
              label={isChecking ? text.checking : text.running}
              value={one.done}
              max={Math.max(one.total, 1)}
              detail={text.rows}
            />
          </Stack>
        </Section>
      </Stack>
    )
  }

  // An import that did something shows that, also when someone is choosing other columns for the rest.
  if (!mayChange && !result) {
    return (
      <Notice tone="info" title={text.notStarted}>
        {onlyOwner}
      </Notice>
    )
  }

  if (status === 'checked' && mayChange) {
    const count = checked!.added + checked!.updated
    return (
      <Stack gap="large">
        {problem && <Notice tone="bad" title={problem} />}
        <Counts title={text.checkTitle} intro={text.checkText} counts={checked!} />
        <Reasons counts={checked!} about={about} />
        {!count && <Notice tone="wait">{text.nothingToDo}</Notice>}
        <p className="text-text-muted">{text.waits(number(hoursToFinish))}</p>
        <Row className="justify-end">
          <Button kind="quiet" onClick={forget}>
            {result ? text.leaveRest : text.forget}
          </Button>
          <Button kind="second" onClick={onChange}>
            {text.changeColumns}
          </Button>
          {count > 0 && (
            <Button busy={busy} onClick={() => act('start')}>
              {text.start(count, number(count))}
            </Button>
          )}
        </Row>
      </Stack>
    )
  }

  const isStopped = status !== 'done'
  const many = result!.added + result!.updated
  return (
    <Stack gap="large">
      {problem && <Notice tone="bad" title={problem} />}
      {isStopped && (
        <Notice tone="wait" title={text.stopped}>
          {one.problem && `${own.errors[one.problem] ?? one.problem} `}
          {text.stoppedText} {onlyOwner || text.waits(number(hoursToFinish))}
        </Notice>
      )}
      <Counts
        title={text.resultTitle}
        counts={result!}
        onDuplicates={() => {
          duplicates.current?.scrollIntoView({ block: 'start' })
          duplicates.current?.focus({ preventScroll: true })
        }}
        actions={
          many > 0 && (
            <>
              {result!.added > 0 && result!.added < many && (
                <Button kind="second" to={`/contacts?import=${id}&changes=added`}>
                  {text.seeAdded}
                </Button>
              )}
              <Button kind="second" to={`/contacts?import=${id}`}>
                {text.see}
              </Button>
            </>
          )
        }
      />
      {result!.skipped > 0 && <SkippedRows one={one} fields={about.fields} />}
      {result!.duplicates > 0 && (
        <div ref={duplicates} tabIndex={-1} className="scroll-mt-6 outline-none">
          <DuplicatesOfImport one={one} fields={about.fields} />
        </div>
      )}
      <Row className="justify-end">
        {isStopped && mayChange ? (
          <>
            <Button kind="quiet" onClick={forget}>
              {text.leaveRest}
            </Button>
            <Button kind="second" onClick={onChange}>
              {text.changeColumns}
            </Button>
            <Button busy={busy} onClick={() => act('start')}>
              {text.goOn}
            </Button>
          </>
        ) : (
          <Button kind="second" to="/contacts/import">
            {text.another}
          </Button>
        )}
      </Row>
    </Stack>
  )
}

function Counts({
  title,
  intro,
  counts,
  actions,
  onDuplicates,
}: {
  title: string
  intro?: string
  counts: ImportCounts
  actions?: ReactNode
  /** Goes to the list of them. A check has none yet. */
  onDuplicates?: () => void
}) {
  const text = useWords(importWords)
  const { number } = useLanguage()
  const { duplicates } = counts
  return (
    <Section title={title} actions={actions}>
      <Stack>
        {intro && <p className="text-text-muted">{intro}</p>}
        <Details
          items={[
            { name: text.added, value: number(counts.added) },
            { name: text.updated, value: number(counts.updated) },
            ...(counts.same ? [{ name: text.same, value: number(counts.same) }] : []),
            { name: text.skipped, value: number(counts.skipped) },
            ...(duplicates
              ? [
                  {
                    name: text.duplicates,
                    value: onDuplicates ? (
                      <span className="flex flex-wrap items-center gap-x-3">
                        {number(duplicates)}
                        <Button kind="quiet" size="small" onClick={onDuplicates}>
                          {text.seeDuplicates}
                        </Button>
                      </span>
                    ) : (
                      text.duplicatesText(number(duplicates))
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Stack>
    </Section>
  )
}

/** The reasons with how often each is there, because a list of all rows says less. */
function Reasons({ counts, about }: { counts: ImportCounts; about: AboutContacts }) {
  const text = useWords(importWords)
  const { number, locale } = useLanguage()
  const reasonOf = useReason(about.fields)
  if (!counts.reasons.length) return null
  const listed = new Intl.ListFormat(locale, { type: 'unit' })
  return (
    <Section title={text.why}>
      <List>
        {counts.reasons
          .toSorted((one, other) => other.count - one.count)
          .map((reason) => (
            <ListItem
              key={`${reason.problem} ${reason.field}`}
              title={reasonOf(reason)}
              detail={text.reasonRows(
                ...([
                  reason.count,
                  number(reason.count),
                  listed.format(reason.rows.map(String)),
                ] as const),
              )}
            />
          ))}
      </List>
    </Section>
  )
}
