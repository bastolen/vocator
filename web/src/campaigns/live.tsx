import { EyeIcon } from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Dialog,
  IconButton,
  List,
  ListItem,
  Notice,
  Radios,
  Stack,
  Status,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import type { CampaignState, RunCounts, VersionRow } from '../../../server/src/campaign-live.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { campaignWords } from './words.ts'

/** As the browser gets it. */
export type Version = Omit<VersionRow, 'liveAt'> & { liveAt: string }
export type State = Omit<CampaignState, 'liveAt' | 'stoppedAt'> & {
  liveAt: string | null
  stoppedAt: string | null
}

/** Not "now" or "today", because these stay in a sentence about when it began. */
export const moment = { dateStyle: 'long', timeStyle: 'short' } as const

export const useVersions = (id: string) => useApi<Version[]>(`/campaigns/${id}/versions`)

const statusTones = {
  live: 'live',
  paused: 'wait',
  stopped: 'quiet',
  planned: 'wait',
  draft: 'draft',
} as const

export function CampaignStatus({ status }: { status: State['status'] }) {
  const text = useWords(campaignWords)
  return <Status tone={statusTones[status]}>{text.statuses[status]}</Status>
}

type EndOrFinish = 'finish' | 'end'

/** Asks before the draft becomes the version that new people get. */
export function GoLive({
  id,
  state,
  revision,
  hasEmails,
  onClose,
  onDone,
}: {
  id: string
  state: State
  revision: string
  hasEmails: boolean
  onClose: () => void
  onDone: () => void
}) {
  const text = useWords(campaignWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const { may } = useUser()
  const { busy, run, problem } = useTask()
  const [older, setOlder] = useState<EndOrFinish>('finish')
  const next = number((state.version ?? 0) + 1)
  const { runsNow } = state.counts
  const cannotSend = hasEmails && !may('emails.send')
  async function save() {
    const json = { revision, endOlder: older === 'end' }
    if (!(await run(() => api(`/campaigns/${id}/live`, { json })))) return
    toast({ title: text.isLive(next) })
    onDone()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.goLiveTitle(next)}
      intro={text.goLiveText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy} disabled={cannotSend}>
            {text.goLive}
          </Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        {cannotSend && <Notice tone="wait">{text.needsSend}</Notice>}
        {runsNow > 0 && (
          <Radios
            label={text.whoIsIn(runsNow, number(runsNow))}
            options={[
              { value: 'finish', label: text.finish, detail: text.finishOld },
              { value: 'end', label: text.end, detail: text.endOld },
            ]}
            value={older}
            onChange={setOlder}
          />
        )}
      </Stack>
    </Dialog>
  )
}

/** Asks what happens to whoever is in it now. For a campaign that stopped, it only ends those. */
export function StopCampaign({
  id,
  state,
  onClose,
  onDone,
}: {
  id: string
  state: State
  onClose: () => void
  onDone: () => void
}) {
  const text = useWords(campaignWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const { busy, run, problem } = useTask()
  const isLive = state.status === 'live'
  const [now, setNow] = useState<EndOrFinish>(isLive ? 'finish' : 'end')
  const { runsNow } = state.counts
  async function save() {
    const json = { endRuns: now === 'end' }
    if (!(await run(() => api(`/campaigns/${id}/stop`, { json })))) return
    toast({ title: isLive ? text.isStopped : text.runsEnded })
    onDone()
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={isLive ? text.stopTitle : text.endTitle(runsNow, number(runsNow))}
      intro={isLive ? text.stopText : text.endNow}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{isLive ? text.stop : text.endRuns}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        {isLive && runsNow > 0 && (
          <Radios
            label={text.whoIsIn(runsNow, number(runsNow))}
            options={[
              { value: 'finish', label: text.finish, detail: text.finishStop },
              { value: 'end', label: text.end, detail: text.endNow },
            ]}
            value={now}
            onChange={setNow}
          />
        )}
      </Stack>
    </Dialog>
  )
}

/** Every version that was live, the newest first. */
export function VersionsDialog({
  id,
  onOpen,
  onClose,
}: {
  id: string
  onOpen: (version: Version) => void
  onClose: () => void
}) {
  const text = useWords(campaignWords)
  const own = useWords(words)
  const { someone } = text
  const { number, date } = useLanguage()
  const say = useSayCounts()
  const versions = useVersions(id)
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      title={text.versions}
      intro={text.versionsText}
      actions={
        <Button type="button" kind="second" onClick={onClose}>
          {own.close}
        </Button>
      }
    >
      <Content {...versions}>
        {(all) => (
          <List>
            {all.map((version) => {
              const { number: count, liveAt, liveBy, isLive } = version
              const title = text.version(number(count))
              return (
                <ListItem
                  key={count}
                  title={title}
                  detail={
                    <>
                      <span className="block text-body text-text">{say(version)}</span>
                      {text.liveBy(date(liveAt, moment), `\u2068${liveBy ?? someone}\u2069`)}
                    </>
                  }
                  after={
                    <span className="flex items-center gap-3">
                      {isLive && <CampaignStatus status="live" />}
                      <IconButton
                        icon={EyeIcon}
                        label={text.openVersion(title)}
                        onClick={() => onOpen(version)}
                      />
                    </span>
                  }
                />
              )
            })}
          </List>
        )}
      </Content>
    </Dialog>
  )
}

/** Says how many went through it, such as "12 runs by 10 people, 3 in progress". */
function useSayCounts() {
  const text = useWords(campaignWords)
  const { number } = useLanguage()
  return ({ runs, people, runsNow }: RunCounts) =>
    text.counts(
      [text.runs(runs, number(runs)), text.byPeople(people, number(people))].join(' '),
      text.inProgress(number(runsNow)),
    )
}

/** Below the canvas of a version: how many are in it. */
export function LiveNumbers({ counts }: { counts: RunCounts }) {
  const text = useWords(campaignWords)
  const { number } = useLanguage()
  const { runs, people, runsNow, failed } = counts
  const items = [
    { count: runs, said: text.runsBy(runs, text.byPeople(people, number(people))) },
    { count: runsNow, said: text.now },
    ...(failed ? [{ count: failed, said: text.failedNow(failed) }] : []),
  ]
  return (
    <dl className="flex flex-wrap gap-x-10 gap-y-3">
      {items.map(({ count, said }) => (
        <div key={said} className="flex flex-col-reverse">
          <dt className="text-small text-text-muted">{said}</dt>
          <dd className="font-display text-heading font-bold tabular-nums">{number(count)}</dd>
        </div>
      ))}
    </dl>
  )
}
