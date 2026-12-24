import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Dialog,
  FormErrors,
  goTo,
  Page,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { Content as EmailContent, PatternContent } from '../../../server/src/email-content.ts'
import { useDraft, type Doc, type Home, type Problem } from '../emails/draft.ts'
import { Editor } from '../emails/editor.tsx'
import { NotSaved, useLeave, useSay } from '../emails/not-saved.tsx'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { Names, PatternMenu, type Uses } from './pattern-menu.tsx'
import { Kind } from './patterns-page.tsx'
import { patternWords } from './words.ts'

interface Pattern {
  id: string
  name: string
  synced: boolean
  draft: PatternContent
  /** That of a new email, to show the pattern in. */
  look: Pick<EmailContent, 'theme' | 'style'>
  revision: string
  publishedRevision: string | null
  problems: Problem[]
}

/** As a part of an email, so it has the same editor. */
const toDoc = ({ draft, look, ...pattern }: Pattern): Doc => ({
  ...pattern,
  draft: { ...look, ...draft, subject: [], preview: [] },
})

const home: Home = {
  path: '/patterns',
  load: async (id) => toDoc(await api<Pattern>(`/patterns/${id}`)),
  toSave: (_name, { format, blocks }) => ({ content: { format, blocks } }),
}

export function PatternPage() {
  const own = useWords(words)
  const { may } = useUser()
  const { id } = useParams()
  const { data, ...answer } = useApi<Pattern>(`/patterns/${id}`)
  if (!data) {
    return (
      <Page title={own.patterns} back="/patterns">
        <Content {...answer} data={data} kind="form">
          {() => null}
        </Content>
      </Page>
    )
  }
  const Shown = may('patterns.edit') ? EditPattern : ReadPattern
  return <Shown key={id} pattern={data} reload={answer.reload} />
}

interface Props {
  pattern: Pattern
  reload: () => void
}

/** For someone who may only look. */
function ReadPattern({ pattern, reload }: Props) {
  const text = useWords(patternWords)
  const navigate = useNavigate()
  const { id, name, synced, revision, publishedRevision } = pattern
  return (
    <Page
      title={name}
      back="/patterns"
      intro={
        <Kind
          synced={synced}
          published={publishedRevision !== null}
          changed={revision !== publishedRevision}
        />
      }
      actions={
        <PatternMenu pattern={pattern} onRenamed={reload} onDeleted={() => navigate('/patterns')} />
      }
    >
      <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
        <iframe
          title={text.previewOf(name)}
          src={`/auth/api/patterns/${id}/preview`}
          sandbox=""
          className="block h-[480px] w-full min-w-[660px] rounded-control bg-white"
        />
      </div>
      <UsedIn pattern={pattern} />
    </Page>
  )
}

function EditPattern({ pattern, reload }: Props) {
  const text = useWords(patternWords)
  const { may } = useUser()
  const navigate = useNavigate()
  const { draft, state } = useDraft(toDoc(pattern), home)
  const { name, synced, publishedRevision } = pattern
  const { content, problems, status } = state
  const [publishing, setPublishing] = useState(false)
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: Problem[]; round: number }>()
  const say = useSay(content.blocks)
  useLeave(draft)

  // While something is not saved, the revision is still the one before it.
  const changed = state.revision !== publishedRevision || !draft.isSaved()

  // Nobody expects that something was deleted, so that is there right away.
  const shown = problems.filter(
    ({ at, problem }) =>
      ['gone', 'pattern'].includes(problem) || wanted?.problems.some((other) => other.at === at),
  )

  async function publish() {
    if (!(await draft.flush())) return
    const { problems, revision } = draft.get()
    if (problems.length) {
      return setWanted((before) => ({ problems, round: (before?.round ?? 0) + 1 }))
    }
    if (revision === publishedRevision) {
      return void toast({ kind: 'info', title: text.nothingNew })
    }
    setPublishing(true)
  }

  return (
    <Page
      title={name}
      back="/patterns"
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <Kind synced={synced} published={publishedRevision !== null} changed={changed} />
          {status === 'saved' && (synced && changed ? text.draftSaved : text.saved)}
          {status === 'saving' && text.saving}
        </span>
      }
      actions={
        <>
          <PatternMenu
            pattern={pattern}
            onRenamed={reload}
            onDeleted={() => {
              draft.forget()
              navigate('/patterns')
            }}
          />
          {synced && may('emails.edit') && <Button onClick={publish}>{text.publish}</Button>}
        </>
      }
    >
      <NotSaved draft={draft} reload={reload} own={text} />
      {synced && !may('emails.edit') && <p className="text-text-muted">{text.cannotPublish}</p>}
      {wanted && problems.length > 0 && (
        <FormErrors
          key={wanted.round}
          errors={wanted.problems.map((problem) => ({
            field: problem.at.replace(/-link$/, ''),
            text: say(problem),
          }))}
          onGo={goTo}
        />
      )}
      <Editor
        content={content}
        onChange={(change) => draft.change({ content: { ...draft.get().content, ...change } })}
        problems={shown}
        say={say}
        inPattern={synced ? 'synced' : 'normal'}
      />
      <UsedIn pattern={pattern} />
      {publishing && (
        <Publish
          pattern={pattern}
          revision={state.revision}
          onClose={() => setPublishing(false)}
          onDone={() => {
            setPublishing(false)
            setWanted(undefined)
            reload()
          }}
        />
      )}
    </Page>
  )
}

/** Every pattern says where it is, or why nobody knows that. */
function UsedIn({ pattern: { id, synced } }: { pattern: Pattern }) {
  const text = useWords(patternWords)
  const { data } = useApi<Uses>(`/patterns/${id}/uses`)
  return (
    <section aria-labelledby={`${id}-uses`} className="flex flex-col gap-2">
      <h2 id={`${id}-uses`} className="text-lg font-semibold">
        {text.usedIn}
      </h2>
      {!synced ? (
        <p className="text-text-muted">{text.normalText}</p>
      ) : (
        data && (
          <>
            <p className="text-text-muted">
              {data.emails.length ? text.usedText : text.usedNowhere}
            </p>
            <ul>
              {data.emails.map(({ id, name }) => (
                <li key={id} className="py-1">
                  <TextLink to={`/emails/${id}`}>
                    <bdi>{name}</bdi>
                  </TextLink>
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </section>
  )
}

/** Says first which emails change. */
function Publish({
  pattern: { id, name },
  revision,
  onClose,
  onDone,
}: {
  pattern: Pattern
  revision: string
  onClose: () => void
  onDone: () => void
}) {
  const text = useWords(patternWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const uses = useApi<Uses>(`/patterns/${id}/uses`)
  const { busy, run, problem } = useTask()
  const publish = () =>
    run(async () => {
      const json = { revision }
      const { emails } = await api<{ emails: number }>(`/patterns/${id}/publish`, { json })
      toast({ title: text.published(emails, number(emails)) })
      onDone()
    })
  const changing = uses.data?.emails.filter(({ version }) => version !== null) ?? []
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={publish}
      title={text.publishTitle(name)}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={!uses.data}>
            {text.publish}
          </Button>
        </>
      }
    >
      <Content {...uses} kind="form">
        {() => (
          <div>
            <p>{text.publishText(changing.length, number(changing.length))}</p>
            <Names names={changing} />
          </div>
        )}
      </Content>
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  )
}
