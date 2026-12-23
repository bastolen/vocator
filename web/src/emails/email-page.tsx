import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import { Button, Content, Notice, Page, Row, toast, useWords } from '@vocator/ui-kit'
import { useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { useExplain, useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { Details } from './details.tsx'
import { useDraft, type Draft, type Email } from './draft.ts'
import { EmailMenu } from './email-menu.tsx'
import { State } from './emails-page.tsx'
import { Inbox } from './preview.tsx'
import { emailWords } from './words.ts'

interface Props {
  email: Email
  reload: () => void
}

export function EmailPage() {
  const own = useWords(words)
  const { may } = useUser()
  const { id } = useParams()
  const answer = useApi<Email>(`/emails/${id}`)
  if (!answer.data) {
    return (
      <Page title={own.emails} back="/emails">
        <Content {...answer} kind="form">
          {() => null}
        </Content>
      </Page>
    )
  }
  const props = { email: answer.data, reload: answer.reload }
  return may('emails.edit') ? <EditEmail key={id} {...props} /> : <ReadEmail key={id} {...props} />
}

/** For someone who may only look. */
function ReadEmail({ email }: Props) {
  const navigate = useNavigate()
  const { id, name, draft, revision, publishedRevision, versions } = email
  return (
    <Page
      title={name}
      back="/emails"
      intro={
        <State version={versions[0]?.number ?? null} changed={revision !== publishedRevision} />
      }
      actions={<EmailMenu id={id} name={name} onDeleted={() => navigate('/emails')} />}
    >
      <Inbox {...draft} />
    </Page>
  )
}

function EditEmail({ email, reload }: Props) {
  const text = useWords(emailWords)
  const navigate = useNavigate()
  const { draft, state } = useDraft(email)
  const { id, versions } = email
  const newest = versions[0]?.number ?? null
  // While something is not saved, the revision is still the one before it.
  const changed = state.revision !== email.publishedRevision || !draft.isSaved()

  // What could not be saved when someone goes to another page. It is kept until they come back.
  const left = useRef(() => {})
  left.current = () =>
    void draft.flush().then((saved) => {
      if (saved) return
      toast({
        kind: 'failed',
        title: text.leftUnsaved(draft.get().name),
        action: { label: text.goBack, onClick: () => navigate(`/emails/${id}`) },
      })
    })
  useEffect(() => () => left.current(), [])

  return (
    <Page
      title={state.name.trim() || email.name}
      back="/emails"
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <State version={newest} changed={changed} />
          {state.status === 'saved' && text.saved}
          {state.status === 'saving' && text.saving}
        </span>
      }
      actions={
        <EmailMenu
          id={id}
          name={state.name.trim() || email.name}
          beforeCopy={draft.flush}
          onDeleted={() => {
            draft.forget()
            navigate('/emails')
          }}
        />
      }
    >
      <NotSaved draft={draft} reload={reload} />
      <Details draft={draft} name={state.name} content={state.content} />
    </Page>
  )
}

/** Says why the draft is not saved, and what to do about it. */
function NotSaved({ draft, reload }: { draft: Draft; reload: () => void }) {
  const text = useWords(emailWords)
  const explain = useExplain()
  const { status, error } = draft.get()
  if (status === 'offline') {
    return <Notice tone="wait" title={text.notSaved} children={text.noConnection} />
  }
  if (status === 'refused') {
    return <Notice tone="bad" title={text.notSaved} children={explain(error)} />
  }
  return status === 'conflict' && <Conflict draft={draft} reload={reload} />
}

/** Someone else saved while this person was writing, so they choose what stays. */
function Conflict({ draft, reload }: { draft: Draft; reload: () => void }) {
  const text = useWords(emailWords)
  const me = useUser()
  const { busy, run, problem } = useTask()
  const other = useApi<Email>(`/emails/${draft.id}`).data
  return (
    <Notice tone="bad" stacked title={text.otherChange}>
      <p>
        {other?.changedById === me.id
          ? text.changedByYou
          : text.changedByOther(`\u2068${other?.changedBy ?? text.someone}\u2069`)}
      </p>
      {problem && <p>{problem}</p>}
      <span
        data-surface="white"
        className="mt-3 flex w-fit flex-wrap gap-2 rounded-control bg-transparent!"
      >
        <Button kind="second" size="small" busy={busy} onClick={() => run(draft.keepMine)}>
          {text.keepMine}
        </Button>
        <Button
          kind="second"
          size="small"
          onClick={() =>
            run(async () => {
              draft.reset(await api<Email>(`/emails/${draft.id}`))
              reload()
            })
          }
        >
          {text.takeTheirs}
        </Button>
      </span>
    </Notice>
  )
}
