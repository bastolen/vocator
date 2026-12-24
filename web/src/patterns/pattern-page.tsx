import { api, MergeFieldsContext, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Dialog,
  FormErrors,
  goTo,
  Page,
  Segmented,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import type { Content as EmailContent, PatternContent } from '../../../server/src/email-content.ts'
import { useDraft, type Doc, type Draft, type Home, type Problem } from '../emails/draft.ts'
import { Editor } from '../emails/editor.tsx'
import { useMergeSources } from '../emails/merge-fields.ts'
import { NotSaved, useLeave, useSay } from '../emails/not-saved.tsx'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { Names, PatternMenu, type Uses } from './pattern-menu.tsx'
import { Kind } from './patterns-page.tsx'
import { patternWords, type PatternWords } from './words.ts'

interface Pattern {
  id: string
  name: string
  category: string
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
  const { isLoading, fields } = useMergeSources()
  if (!data || isLoading) {
    return (
      <Page title={own.patterns} back="/patterns">
        <Content {...answer} data={data} {...(data && { state: 'loading' })} kind="form">
          {() => null}
        </Content>
      </Page>
    )
  }
  const Pattern = may('patterns.edit') ? EditPattern : ReadPattern
  return (
    <MergeFieldsContext value={fields}>
      <Pattern key={id} pattern={data} reload={answer.reload} />
    </MergeFieldsContext>
  )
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
  const [which, setWhich] = useState<Version>(publishedRevision ? 'live' : 'draft')
  const published = publishedRevision !== null
  const changed = revision !== publishedRevision
  return (
    <Page
      title={name}
      back="/patterns"
      intro={<Kind {...{ synced, published, changed }} />}
      actions={
        <PatternMenu pattern={pattern} onRenamed={reload} onDeleted={() => navigate('/patterns')} />
      }
    >
      <Which published={published && changed} which={which} onWhich={setWhich}>
        {explain(text, { synced, published, changed, live: which === 'live' })}
      </Which>
      <Shown id={id} name={name} which={which} />
      <UsedIn pattern={pattern} />
    </Page>
  )
}

function EditPattern({ pattern, reload }: Props) {
  const text = useWords(patternWords)
  const own = useWords(words)
  const { may } = useUser()
  const navigate = useNavigate()
  const { draft, state } = useDraft(toDoc(pattern), home)
  const { id, name, synced, publishedRevision } = pattern
  const { content, problems, status } = state
  const [asking, setAsking] = useState<'publish' | 'discard' | 'uses'>()
  const [which, setWhich] = useState<Version>('draft')
  /** What was still missing when someone wanted to publish. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: Problem[]; round: number }>()
  const say = useSay(content.blocks)
  useLeave(draft)

  const published = publishedRevision !== null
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
    // Someone can fill in the rest of a normal one in each email.
    const missing = problems.filter(
      ({ at, problem }) => synced || at === 'blocks' || ['gone', 'pattern'].includes(problem),
    )
    if (missing.length) {
      setWhich('draft')
      return setWanted((before) => ({ problems: missing, round: (before?.round ?? 0) + 1 }))
    }
    if (revision === publishedRevision) {
      return void toast({ kind: 'info', title: text.nothingNew })
    }
    setAsking('publish')
  }

  return (
    <Page
      compact
      title={name}
      back="/patterns"
      intro={
        <span className="flex flex-wrap items-center gap-x-4 text-small">
          <Kind {...{ synced, published, changed }} />
          {status === 'saved' && (changed ? text.draftSaved : text.saved)}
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
          {published && changed && (
            <Button kind="second" onClick={() => setAsking('discard')}>
              {text.discard}
            </Button>
          )}
          {(!synced || may('emails.edit')) && <Button onClick={publish}>{text.publish}</Button>}
        </>
      }
    >
      <NotSaved draft={draft} reload={reload} own={text} />
      <Which
        published={published}
        which={which}
        onWhich={setWhich}
        onUses={synced ? () => setAsking('uses') : undefined}
      >
        {explain(text, { synced, published, changed, live: which === 'live' })}
      </Which>
      {synced && !may('emails.edit') && <p className="text-text-muted">{text.cannotPublish}</p>}
      {wanted && problems.length > 0 && (
        <FormErrors
          compact
          key={wanted.round}
          errors={wanted.problems.map((problem) => ({
            field: problem.at.replace(/-link$/, ''),
            text: say(problem),
          }))}
          onGo={goTo}
        />
      )}
      {which === 'live' ? (
        <Shown id={id} name={name} which="live" />
      ) : (
        <Editor
          content={content}
          onChange={(change) => draft.change({ content: { ...draft.get().content, ...change } })}
          problems={shown}
          say={say}
          inPattern={synced ? 'synced' : 'normal'}
        />
      )}
      {/* Not below the editor, which fills the window. */}
      {asking === 'uses' && (
        <Dialog
          width="medium"
          open
          onClose={() => setAsking(undefined)}
          title={text.whereUsed}
          actions={
            <Button type="button" onClick={() => setAsking(undefined)}>
              {own.done}
            </Button>
          }
        >
          <EmailsWith pattern={pattern} />
        </Dialog>
      )}
      {asking === 'discard' && (
        <Discard
          draft={draft}
          onClose={() => setAsking(undefined)}
          onDone={() => {
            setAsking(undefined)
            setWanted(undefined)
            setWhich('draft')
            reload()
          }}
        />
      )}
      {asking === 'publish' && (
        <Publish
          pattern={pattern}
          revision={state.revision}
          onClose={() => setAsking(undefined)}
          onDone={() => {
            setAsking(undefined)
            setWanted(undefined)
            reload()
          }}
        />
      )}
    </Page>
  )
}

type Version = 'draft' | 'live'

/** Says what this version means for emails. */
function explain(
  text: PatternWords,
  is: { synced: boolean; published: boolean; changed: boolean; live: boolean },
) {
  if (!is.published) return text.draftText
  if (is.live) return is.synced ? text.liveOnly : text.copyOnly
  if (is.changed) return is.synced ? text.newerText : text.copyNewer
  return is.synced ? text.liveText : text.copyLive
}

/** Says what emails have of this pattern. Someone can look at the draft and at the live version. */
function Which({
  published,
  which,
  onWhich,
  onUses,
  children,
}: {
  published: boolean
  which: Version
  onWhich: (which: Version) => void
  onUses?: () => void
  children: string
}) {
  const text = useWords(patternWords)
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
      {published && (
        <Segmented
          label={text.version}
          value={which}
          onChange={onWhich}
          options={[
            { value: 'draft', label: text.draft },
            { value: 'live', label: text.live },
          ]}
        />
      )}
      <p className="text-text-muted">{children}</p>
      {onUses && (
        <Button kind="quiet" onClick={onUses} className="ms-auto">
          {text.whereUsed}
        </Button>
      )}
    </div>
  )
}

function Shown({ id, name, which }: { id: string; name: string; which: Version }) {
  const text = useWords(patternWords)
  return (
    <div className="overflow-x-auto rounded-card bg-surface-strong p-3">
      <iframe
        title={text.previewOf(name)}
        src={`/auth/api/patterns/${id}/preview${which === 'live' ? '?version=live' : ''}`}
        sandbox=""
        className="block h-[480px] w-full min-w-[660px] rounded-control bg-white"
      />
    </div>
  )
}

function Discard({
  draft,
  onClose,
  onDone,
}: {
  draft: Draft
  onClose: () => void
  onDone: () => void
}) {
  const text = useWords(patternWords)
  const own = useWords(words)
  const { busy, run, problem } = useTask()
  const discard = () =>
    run(async () => {
      // The page says why when this does not work.
      if (!(await draft.flush())) return onClose()
      const json = { revision: draft.get().revision }
      await api(`${draft.path}/discard`, { json })
      draft.reset(await draft.load())
      toast({ title: text.discarded })
      onDone()
    })
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={discard}
      title={text.discardTitle}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button kind="danger" busy={busy}>
            {text.discard}
          </Button>
        </>
      }
    >
      <p>{text.discardText}</p>
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  )
}

/** Every pattern says where it is, or why nobody knows that. */
function UsedIn({ pattern }: { pattern: Pattern }) {
  const text = useWords(patternWords)
  return (
    <section aria-labelledby={`${pattern.id}-uses`} className="flex flex-col gap-2">
      <h2 id={`${pattern.id}-uses`} className="text-lg font-semibold">
        {text.usedIn}
      </h2>
      {pattern.synced ? (
        <EmailsWith pattern={pattern} />
      ) : (
        <p className="text-text-muted">{text.normalText}</p>
      )}
    </section>
  )
}

function EmailsWith({ pattern }: { pattern: Pattern }) {
  const text = useWords(patternWords)
  const { data } = useApi<Uses>(`/patterns/${pattern.id}/uses`)
  if (!data) return null
  return (
    <>
      <p className="text-text-muted">{data.emails.length ? text.usedText : text.usedNowhere}</p>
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
}

/** Says first which emails change. */
function Publish({
  pattern: { id, name, synced },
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
            <p>
              {synced
                ? text.publishText(changing.length, number(changing.length))
                : text.copyPublish}
            </p>
            <Names names={changing} />
          </div>
        )}
      </Content>
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  )
}
