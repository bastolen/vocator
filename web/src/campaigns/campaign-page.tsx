import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  FlowArrowIcon,
  ListIcon,
} from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  cx,
  FormErrors,
  IconButton,
  Page,
  Segmented,
  Status,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type {
  CampaignContent,
  CampaignProblem,
  SplitSettings,
} from '../../../server/src/campaign-content.ts'
import { allSteps } from '../../../server/src/campaign-paths.ts'
import type { CampaignChoices } from '../../../server/src/campaigns.ts'
import { useDraft, type Doc, type Home } from '../emails/draft.ts'
import { NotSaved, useLeave } from '../emails/not-saved.tsx'
import { lastAddress } from '../list-address.ts'
import { usePhone } from '../use-phone.ts'
import { words } from '../words.ts'
import { CampaignMenu } from './campaign-menu.tsx'
import { CampaignContext } from './context.ts'
import { CampaignEditor, type EditorHandle, type View } from './editor.tsx'
import { describe, useStepKinds } from './steps.tsx'
import { useChoices } from './use-choices.ts'
import { useSay } from './use-say.ts'
import { campaignWords } from './words.ts'

type Campaign = Doc<CampaignContent, CampaignProblem>

const home: Home<CampaignContent, CampaignProblem> = {
  path: '/campaigns',
  load: (id) => api<Campaign>(`/campaigns/${id}`),
  toSave: (_name, content) => ({ content }),
}

export function CampaignPage() {
  const own = useWords(words)
  const { id } = useParams()
  const campaign = useApi<Campaign>(`/campaigns/${id}`)
  const choices = useChoices()
  const missing = campaign.data ? choices : campaign
  if (!campaign.data || !choices.data) {
    return (
      <Page title={own.campaigns} back={lastAddress('/campaigns')}>
        <Content {...(missing as typeof campaign)} kind="form">
          {() => null}
        </Content>
      </Page>
    )
  }
  return (
    <OpenCampaign
      key={id}
      campaign={campaign.data}
      choices={choices.data}
      reload={campaign.reload}
    />
  )
}

function OpenCampaign({
  campaign,
  choices,
  reload,
}: {
  campaign: Campaign
  choices: CampaignChoices
  reload: () => void
}) {
  const text = useWords(campaignWords)
  const { number, language, locale } = useLanguage()
  const { may } = useUser()
  const mayEdit = may('campaigns.edit')
  const navigate = useNavigate()
  const phone = usePhone()
  const kinds = useStepKinds()
  const say = useSay()
  const { draft, state } = useDraft(campaign, home)
  const { content, problems, status } = state
  const [search, setSearch] = useSearchParams()
  const wantedView = search.get('view')
  // On a phone there is little room for a canvas, so it starts with the list.
  const view: View =
    wantedView === 'list' || wantedView === 'canvas' ? wantedView : phone ? 'list' : 'canvas'
  /** What was missing when someone asked. `round` makes the list come back. */
  const [wanted, setWanted] = useState<{ problems: CampaignProblem[]; round: number }>()
  const [can, setCan] = useState({ undo: false, redo: false })
  const editor = useRef<EditorHandle>(null)
  useLeave(draft)

  const { emails, forms, contact, timeZone } = choices
  const { id, name } = campaign
  const form = forms.find(({ id }) => id === content.start.form)
  const open = useMemo(
    () => ({
      ...{ id, timeZone, answers: form?.subjects ?? [] },
      tools: { language, locale, emails, fields: [...(form?.fields ?? []), ...contact] },
    }),
    [id, timeZone, language, locale, emails, form, contact],
  )

  // A new step is never finished, so what is missing in it only shows after someone asks. But nobody
  // expects that what they chose does not work any more.
  const shown = problems.filter(({ at, problem }) => {
    if (wanted?.problems.some((other) => other.at === at)) return true
    if (['form-gone', 'plugin', 'broken', 'after-leave'].includes(problem)) return true
    const { type, settings } = allSteps(content.steps).find((step) => step.id === at) ?? {}
    const isEmailGone = settings?.email && !emails.some(({ id }) => id === settings.email)
    // Everything was chosen, so something in it is gone or does not add up.
    const isSplitWrong =
      type === 'random' ||
      (type === 'split' &&
        (settings as unknown as SplitSettings).paths.every(({ rules }) => rules.rules.length))
    return problem === 'own' && Boolean(isEmailGone || settings?.field || isSplitWrong)
  })

  async function check() {
    if (mayEdit && !(await draft.flush())) return
    const { problems } = draft.get()
    if (!problems.length) {
      setWanted(undefined)
      return void toast({ title: text.complete })
    }
    setWanted((before) => ({ problems, round: (before?.round ?? 0) + 1 }))
  }
  function sayAt(problem: CampaignProblem) {
    const all = allSteps(content.steps)
    const place = all.findIndex((step) => step.id === problem.at)
    const step = all[place]
    if (!step) return problem.at === 'start' ? text.atStart(say(problem)) : say(problem)
    const { title } = describe(step, kinds, open.tools, text.email)
    return text.atStep(number(place + 1), `\u2068${title}\u2069`, say(problem))
  }

  return (
    <CampaignContext value={open}>
      {/* The dots of the canvas go on behind the title. */}
      <div
        className={cx(
          'contents',
          view === 'canvas' &&
            '[&>[data-page]]:bg-[radial-gradient(color-mix(in_srgb,var(--color-edge)_60%,transparent)_1px,transparent_1.2px)] [&>[data-page]]:bg-size-[22px_22px]',
        )}
      >
        <Page
          compact
          title={name}
          back={lastAddress('/campaigns')}
          intro={
            <span className="flex flex-wrap items-center gap-x-4 text-small">
              <Status tone="draft">{text.draft}</Status>
              {mayEdit && status === 'saved' && text.saved}
              {mayEdit && status === 'saving' && text.saving}
            </span>
          }
          actions={
            <>
              <Segmented
                label={text.view}
                options={[
                  { value: 'canvas', label: text.canvas, icon: phone ? undefined : FlowArrowIcon },
                  { value: 'list', label: text.list, icon: phone ? undefined : ListIcon },
                ]}
                value={view}
                onChange={(view) => setSearch({ view }, { replace: true })}
              />
              {/* On a phone, everything has to fit next to each other. */}
              <span className="flex max-sm:-mx-1.5">
                {mayEdit && (
                  <>
                    <IconButton
                      mirror
                      icon={ArrowCounterClockwiseIcon}
                      label={text.undo}
                      disabled={!can.undo}
                      onClick={() => editor.current?.undo()}
                    />
                    <IconButton
                      mirror
                      icon={ArrowClockwiseIcon}
                      label={text.redo}
                      disabled={!can.redo}
                      onClick={() => editor.current?.redo()}
                    />
                  </>
                )}
                <CampaignMenu
                  campaign={campaign}
                  form={content.start.form}
                  beforeCopy={() => draft.flush()}
                  onRenamed={reload}
                  onDeleted={() => {
                    draft.forget()
                    navigate(lastAddress('/campaigns'))
                  }}
                />
              </span>
              <Button kind="second" onClick={check}>
                {text.check}
              </Button>
            </>
          }
        >
          <NotSaved draft={draft} reload={reload} own={text} />
          {wanted && problems.length > 0 && (
            <FormErrors
              compact
              key={wanted.round}
              // What is solved in the meantime goes away.
              errors={problems
                .filter(({ at }) => wanted.problems.some((other) => other.at === at))
                .map((problem) => ({ field: problem.at, text: sayAt(problem) }))}
              onGo={(at) => editor.current?.go(at)}
            />
          )}
          <CampaignEditor
            {...{ content, mayEdit, view, forms }}
            problems={shown}
            handle={editor}
            onSteps={setCan}
            onChange={(content) => draft.change({ content })}
          />
        </Page>
      </div>
    </CampaignContext>
  )
}
