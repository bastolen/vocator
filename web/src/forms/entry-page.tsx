import { TrashIcon } from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  DeleteDialog,
  Details,
  Notice,
  Page,
  Section,
  Stack,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState, type ReactNode } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { ShownAnswer as Answer } from '../../../server/src/form-entries.ts'
import { lastAddress } from '../list-address.ts'
import { useSpamChecks } from '../plugin-parts.tsx'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { entryWords } from './entry-words.ts'
import { ShownAnswer, useTitleOf } from './shown-answer.tsx'

interface Entry {
  id: string
  createdAt: string
  form: { id: string; name: string }
  answers: Answer[]
  /** Why it looks like spam, or nothing when it does not. */
  spam: string[] | null
  problem: string | null
  address: string | null
  page: string | null
  utm: Record<string, string>
  hasContact: boolean
  /** Only for who may open it. */
  contact: { id: string; name: string } | null
}

/** Everything that someone sent with a form, and where it went. */
export function EntryPage() {
  const text = useWords(entryWords)
  const { id, entry } = useParams()
  const found = useApi<Entry>(`/forms/${id}/entries/${entry}`)
  const { date } = useLanguage()
  const { may } = useUser()
  const navigate = useNavigate()
  const { run, busy, problem } = useTask()
  const deleting = useTask()
  const [asks, setAsks] = useState(false)
  const path = `/forms/${id}/entries/${entry}`
  const back = lastAddress(`/forms/${id}/entries`)
  const { data } = found

  const notSpam = () =>
    run(async () => {
      await api(`${path}/not-spam`, { method: 'POST' })
      toast({ title: text.notSpamDone })
      found.reload()
    })
  const remove = () =>
    deleting.run(async () => {
      await api(path, { method: 'DELETE' })
      toast({ title: text.deleted })
      navigate(back)
    })

  return (
    <Page
      title={
        data
          ? text.entry(date(data.createdAt, { dateStyle: 'long', timeStyle: 'short' }))
          : text.entries
      }
      back={back}
      actions={
        data &&
        may('entries.delete') && (
          <Button kind="second" icon={TrashIcon} onClick={() => setAsks(true)}>
            {text.deleteEntry}
          </Button>
        )
      }
    >
      <Content {...found} kind="form">
        {(entry) => (
          <Stack gap="large">
            {entry.spam && (
              <Notice
                tone="wait"
                title={text.suspected}
                action={
                  may('entries.edit') && (
                    <Button kind="second" busy={busy} onClick={notSpam}>
                      {text.notSpam}
                    </Button>
                  )
                }
              >
                <Reasons spam={entry.spam} />
                <p>{text.suspectedText}</p>
                {problem && <p className="text-danger">{problem}</p>}
              </Notice>
            )}
            {entry.problem && (
              <Notice tone="bad" title={text.problem}>
                <Problem code={entry.problem} />
              </Notice>
            )}
            <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
              <Section title={text.answers}>
                <Answers answers={entry.answers} />
              </Section>
              <Section title={text.about}>
                <About entry={entry} />
              </Section>
            </div>
          </Stack>
        )}
      </Content>
      {asks && (
        <DeleteDialog
          open
          busy={deleting.busy}
          onClose={() => setAsks(false)}
          onDelete={remove}
          title={text.deleteQuestion}
          deleteLabel={text.deleteEntry}
        >
          {deleting.problem ? (
            <span className="text-danger">{deleting.problem}</span>
          ) : (
            text.deleteText
          )}
        </DeleteDialog>
      )}
    </Page>
  )
}

function Reasons({ spam }: { spam: string[] }) {
  const text = useWords(entryWords)
  const checks = useSpamChecks()
  return (
    <ul>
      {spam.map((reason) => (
        // The plugin of a check can be gone.
        <li key={reason}>
          {text.reasons[reason] ?? text.byPlugin(`\u2068${checks.get(reason) ?? reason}\u2069`)}
        </li>
      ))}
    </ul>
  )
}

function Problem({ code }: { code: string }) {
  const { errors } = useWords(words)
  const { problemText } = useWords(entryWords)
  return <p>{errors[code] ?? problemText}</p>
}

function Answers({ answers }: { answers: Answer[] }) {
  const text = useWords(entryWords)
  const titleOf = useTitleOf()
  if (!answers.length) return <p className="text-text-muted">{text.noAnswer}</p>
  return (
    <Details
      items={answers.map((answer) => ({
        name: titleOf(answer),
        value: (
          <Lines>
            <ShownAnswer answer={answer} />
            {answer.value === null && <Quiet>{text.hiddenText}</Quiet>}
            {answer.consent && <Consent {...answer.consent} />}
            {answer.notKept && <Quiet>{text.notKept}</Quiet>}
          </Lines>
        ),
      }))}
    />
  )
}

/** The words that someone agreed to, because those can be others by now. */
function Consent({ text: words, checked, linkText, link }: NonNullable<Answer['consent']>) {
  const text = useWords(entryWords)
  return (
    <>
      <Quiet>
        {text.agreedTo(`\u2068${words}\u2069`)}
        {linkText && (
          <>
            {' '}
            <bdi>{linkText}</bdi> (<bdi dir="ltr">{link}</bdi>)
          </>
        )}
      </Quiet>
      {checked && <Quiet>{text.wasTicked}</Quiet>}
    </>
  )
}

function About({ entry }: { entry: Entry }) {
  const text = useWords(entryWords)
  const { form, contact, hasContact, spam, problem, page, utm, address } = entry
  const plain = (value: string | null) =>
    value ? (
      <bdi dir="ltr" className="wrap-anywhere">
        {value}
      </bdi>
    ) : (
      <Quiet>{text.unknown}</Quiet>
    )
  return (
    <Details
      items={[
        {
          name: text.form,
          value: (
            <TextLink to={`/forms/${form.id}`}>
              <bdi>{form.name}</bdi>
            </TextLink>
          ),
        },
        {
          name: text.contact,
          value: contact ? (
            <TextLink to={`/contacts/${contact.id}`}>
              <bdi>{contact.name}</bdi>
            </TextLink>
          ) : (
            <Lines>
              <Quiet>{hasContact ? text.otherContact : text.noContact}</Quiet>
              {!hasContact && !spam && !problem && <Quiet>{text.whyNoContact}</Quiet>}
            </Lines>
          ),
        },
        { name: text.page, value: plain(page) },
        ...Object.entries(utm).map(([name, value]) => ({ name, value: plain(value) })),
        { name: text.address, value: plain(address) },
      ]}
    />
  )
}

const Lines = ({ children }: { children: ReactNode }) => (
  <span className="flex flex-col gap-1">{children}</span>
)
const Quiet = ({ children }: { children: ReactNode }) => (
  <span className="text-small text-text-muted wrap-anywhere">{children}</span>
)
