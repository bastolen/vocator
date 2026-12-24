import { PaperPlaneTiltIcon } from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Dialog,
  Field,
  FormErrors,
  goTo,
  Notice,
  Page,
  SelectField,
  Tabs,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useExplain, useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { inOrder, isColumns, isGroup, kindOf } from './blocks.ts'
import { Details } from './details.tsx'
import { useDraft, type Draft, type Email, type Problem, type Version } from './draft.ts'
import { EmailMenu } from './email-menu.tsx'
import { State } from './emails-page.tsx'
import { isDraft, Preview, useVersions } from './preview.tsx'
import { Versions } from './versions.tsx'
import { emailWords } from './words.ts'
import { Write } from './write.tsx'

type Tab = 'details' | 'editor' | 'preview' | 'versions'

interface Props {
  email: Email
  reload: () => void
  canEmail: boolean
}

export function EmailPage({ canEmail }: { canEmail: boolean }) {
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
  const props = { email: answer.data, reload: answer.reload, canEmail }
  return may('emails.edit') ? <EditEmail key={id} {...props} /> : <ReadEmail key={id} {...props} />
}

/** The tab and the version are in the address, so Back and a reload keep them. */
function useTab(first: Tab) {
  const [search, setSearch] = useSearchParams()
  const wanted = search.get('tab') as Tab | null
  const go = (tab: Tab, version?: string) =>
    setSearch({ tab, ...(version && { version }) }, { replace: true })
  return { tab: wanted ?? first, which: search.get('version') ?? 'draft', go }
}

/** For someone who may only look. */
function ReadEmail({ email }: Props) {
  const text = useWords(emailWords)
  const navigate = useNavigate()
  const { tab, which, go } = useTab('preview')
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
      <Tabs
        label={text.parts}
        value={tab === 'versions' ? 'versions' : 'preview'}
        onChange={(tab) => go(tab)}
        tabs={[
          { id: 'preview', title: text.preview },
          { id: 'versions', title: text.versions, count: versions.length },
        ]}
      >
        {tab === 'versions' ? (
          <Versions
            email={email}
            onOpen={(version) => go('preview', version)}
            onPutBack={async () => {}}
          />
        ) : (
          <Preview
            email={email}
            content={draft}
            revision={revision}
            which={which}
            onWhich={(version) => go('preview', version)}
          />
        )}
      </Tabs>
    </Page>
  )
}

function EditEmail({ email, reload, canEmail }: Props) {
  const text = useWords(emailWords)
  const { number } = useLanguage()
  const navigate = useNavigate()
  const { tab, which, go } = useTab('details')
  const { draft, state } = useDraft(email)
  const [open, setOpen] = useState<'publish' | 'test'>()
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: Problem[]; round: number }>()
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

  // The other tabs show what the server has.
  useEffect(() => {
    if (tab === 'preview' || tab === 'versions') void draft.flush()
  }, [tab, draft])

  async function publish() {
    if (!(await draft.flush())) return
    const { problems, revision } = draft.get()
    if (problems.length) {
      return setWanted((before) => ({ problems, round: (before?.round ?? 0) + 1 }))
    }
    if (revision === email.publishedRevision) {
      return void toast({ kind: 'info', title: text.nothingNew })
    }
    setOpen('publish')
  }

  const { content, problems } = state
  function say(problem: Problem) {
    const all = inOrder(content.blocks)
    const index = all.findIndex(({ id }) => problem.at === id || problem.at === `${id}-link`)
    const block = all[index]
    const name = block && text.blockAt(text.kinds[kindOf(block)], number(index + 1))
    if (name && (isColumns(block) || isGroup(block))) return text.nothingInside(name)
    return text.problem(problem, name)
  }
  // Nobody has to see what is missing before they want to publish. But a picture or a
  // pattern that someone deleted was there before, so nobody expects that.
  const shown = problems.filter(
    ({ at, problem }) =>
      ['gone', 'pattern'].includes(problem) || wanted?.problems.some((other) => other.at === at),
  )
  const errorOf = (at: string) => shown.filter((problem) => problem.at === at).map(say)[0]

  /** The field to go to. It can be on another tab, which has to be there first. */
  const [aim, setAim] = useState<string>()
  useEffect(() => {
    if (aim && goTo(aim)) setAim(undefined)
  }, [aim, tab])

  async function putBack(version: Version) {
    if (!(await draft.flush())) return
    const json = { revision: draft.get().revision, version: version.id }
    await api(`/emails/${id}/put-back`, { json })
    draft.reset(await api<Email>(`/emails/${id}`))
    setWanted(undefined)
    reload()
    toast({ title: text.putBackDone(number(version.number)) })
  }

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
        <>
          <EmailMenu
            id={id}
            name={state.name.trim() || email.name}
            draft={draft}
            onDeleted={() => {
              draft.forget()
              navigate('/emails')
            }}
          />
          <Button kind="second" icon={PaperPlaneTiltIcon} onClick={() => setOpen('test')}>
            {text.sendTest}
          </Button>
          <Button onClick={publish}>{text.publish}</Button>
        </>
      }
    >
      <NotSaved draft={draft} reload={reload} />
      {wanted && problems.length > 0 && (
        <FormErrors
          key={wanted.round}
          errors={wanted.problems.map((problem) => ({
            // The address of a button is in its settings, so this goes to the button.
            field: problem.at.replace(/-link$/, ''),
            text: say(problem),
          }))}
          onGo={(field) => {
            go(['subject', 'replyTo'].includes(field) ? 'details' : 'editor')
            setAim(field)
          }}
        />
      )}
      <Tabs
        label={text.parts}
        value={tab}
        onChange={(tab) => go(tab)}
        tabs={[
          { id: 'details', title: text.details },
          { id: 'editor', title: text.editor },
          { id: 'preview', title: text.preview },
          { id: 'versions', title: text.versions, count: versions.length },
        ]}
      >
        {tab === 'details' && (
          <Details draft={draft} name={state.name} content={content} errorOf={errorOf} />
        )}
        {tab === 'editor' && (
          <Write draft={draft} content={content} problems={problems} open={shown} say={say} />
        )}
        {tab === 'preview' && (
          <Preview
            email={email}
            content={state.content}
            revision={state.revision}
            which={which}
            onWhich={(version) => go('preview', version)}
          />
        )}
        {tab === 'versions' && (
          <Versions
            email={email}
            onOpen={(version) => go('preview', version)}
            onPutBack={putBack}
          />
        )}
      </Tabs>
      {open === 'publish' && (
        <Publish
          number={number((newest ?? 0) + 1)}
          onClose={() => setOpen(undefined)}
          onPublish={async (note) => {
            const { revision } = draft.get()
            const made = await api<{ number: number }>(`/emails/${id}/publish`, {
              json: { revision, note },
            })
            setOpen(undefined)
            setWanted(undefined)
            reload()
            toast({ title: text.published(number(made.number)) })
          }}
        />
      )}
      {open === 'test' && (
        <SendTest
          email={email}
          canEmail={canEmail}
          first={tab === 'preview' ? which : 'draft'}
          save={draft.flush}
          onClose={() => setOpen(undefined)}
          onSent={(to) => {
            setOpen(undefined)
            toast({ title: text.testSent(to) })
          }}
        />
      )}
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

function Publish({
  number,
  onClose,
  onPublish,
}: {
  number: string
  onClose: () => void
  onPublish: (note: string) => Promise<void>
}) {
  const text = useWords(emailWords)
  const own = useWords(words)
  const [note, setNote] = useState('')
  const { busy, run, problem } = useTask()
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => run(() => onPublish(note))}
      title={text.publishTitle(number)}
      intro={text.publishText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.publish}</Button>
        </>
      }
    >
      <Field
        label={text.whatIsNew}
        hint={text.whatIsNewHint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </Dialog>
  )
}

function SendTest({
  email,
  canEmail,
  first,
  save,
  onClose,
  onSent,
}: {
  email: Email
  canEmail: boolean
  /** What to send, unless someone chooses something else. */
  first: string
  save: () => Promise<boolean>
  onClose: () => void
  onSent: (to: string) => void
}) {
  const text = useWords(emailWords)
  const own = useWords(words)
  const me = useUser()
  const versions = useVersions(email)
  const [which, setWhich] = useState(first)
  const [to, setTo] = useState(me.email)
  const { busy, run, problem } = useTask()
  if (!canEmail) {
    return (
      <Dialog
        open
        onClose={onClose}
        title={text.sendTest}
        intro={text.cannotTest}
        actions={<Button onClick={onClose}>{own.done}</Button>}
      />
    )
  }
  const send = async () => {
    // Without a connection, the page behind this says so.
    if (isDraft(which) && !(await save())) return onClose()
    const json = { to, ...(!isDraft(which) && { version: which }) }
    if (await run(() => api(`/emails/${email.id}/test`, { json }))) onSent(to)
  }
  const { sample } = email.people
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={send}
      title={text.sendTest}
      intro={text.testText(`${sample.firstName} ${sample.lastName}`)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.sendIt}</Button>
        </>
      }
    >
      {email.versions.length > 0 && (
        <SelectField
          label={text.shown}
          options={versions}
          value={which}
          onChange={setWhich}
          height={44}
        />
      )}
      <Field
        label={text.sendTo}
        type="email"
        autoComplete="email"
        height={44}
        required
        value={to}
        error={problem}
        onChange={(event) => setTo(event.target.value)}
      />
    </Dialog>
  )
}
