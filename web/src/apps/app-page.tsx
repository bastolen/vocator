import { DotsThreeIcon, KeyIcon, TrashIcon } from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Details,
  IconButton,
  Menu,
  Notice,
  Page,
  SaveBar,
  Section,
  Tabs,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useKeepTyped } from '../form-screen.tsx'
import type { Group } from '../settings/roles-page.tsx'
import { useTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import { AppFields, fieldErrors, isSameDraft, misses, toDraft, toJson } from './app-form.tsx'
import { AppRequests } from './app-requests.tsx'
import { useDay, useSummary, type App, type AppRole } from './apps.ts'
import { Marks } from './apps-page.tsx'
import { DeleteAppDialog, KeyDialog, NewKeyDialog } from './key-dialogs.tsx'
import { appWords } from './words.ts'

interface Answer {
  app: App
  groups: Group[]
  roles: AppRole[]
  today: string
}

/** One app: what it may do, its key and what it asked for. */
export function AppPage() {
  const text = useWords(appWords)
  const { id } = useParams()
  const navigate = useNavigate()
  const { may } = useUser()
  const [values, setValues] = useSearchParams()
  const answer = useApi<Answer>(`/apps/${id}`)
  const [open, setOpen] = useState<'key' | 'delete'>()
  const [key, setKey] = useState<string>()
  const app = answer.data?.app
  const tab = values.get('tab') === 'requests' ? 'requests' : 'settings'

  return (
    <Page
      title={app?.name ?? text.loading}
      back="/settings/api"
      count={app && <Marks app={app} />}
      actions={
        app && (
          <>
            {app.mayManage && (
              <Button kind="second" icon={KeyIcon} onClick={() => setOpen('key')}>
                {text.newKey}
              </Button>
            )}
            {may('apps.delete') && (
              <Menu
                align="end"
                trigger={(open) => (
                  <IconButton {...open} icon={DotsThreeIcon} label={text.moreFor(app.name)} />
                )}
                items={[
                  {
                    ...{ label: text.delete, icon: TrashIcon, danger: true },
                    onSelect: () => setOpen('delete'),
                  },
                ]}
              />
            )}
          </>
        )
      }
    >
      <Content {...answer}>
        {(data) => (
          <Tabs
            label={text.tabs}
            value={tab}
            onChange={(tab) =>
              setValues(tab === 'requests' ? { tab } : {}, { replace: true })
            }
            tabs={[
              { id: 'settings', title: text.settings },
              { id: 'requests', title: text.requests },
            ]}
          >
            {tab === 'requests' ? (
              <AppRequests id={data.app.id} />
            ) : (
              <Settings key={JSON.stringify(data.app)} {...data} reload={answer.reload} />
            )}
          </Tabs>
        )}
      </Content>
      {app && open === 'key' && (
        <NewKeyDialog
          app={app}
          onClose={() => setOpen(undefined)}
          onMade={(key) => {
            setOpen(undefined)
            setKey(key)
          }}
        />
      )}
      {app && key && (
        <KeyDialog
          name={app.name}
          value={key}
          onClose={() => {
            setKey(undefined)
            answer.reload()
          }}
        />
      )}
      {app && open === 'delete' && (
        <DeleteAppDialog
          app={app}
          onClose={() => setOpen(undefined)}
          onDeleted={() => {
            toast({ title: text.deleted(app.name) })
            navigate('/settings/api', { replace: true })
          }}
        />
      )}
    </Page>
  )
}

function Settings({ app, groups, roles, today, reload }: Answer & { reload: () => void }) {
  const text = useWords(appWords)
  const day = useDay()
  const { admin, may } = useUser()
  const saved = toDraft(app)
  const [draft, setDraft] = useState(saved)
  const [tried, setTried] = useState(false)
  const { busy, run, error, problem, clear } = useTask()
  const changed = !isSameDraft(draft, saved)
  const typed = useKeepTyped(changed)

  async function save() {
    setTried(true)
    if (misses(draft)) return
    const reason = { text: text.reasonChange(app.name), action: text.save }
    const json = toJson(draft, admin)
    if (!(await run(() => api(`/apps/${app.id}`, { method: 'PUT', json, reason })))) return
    toast({ title: text.saved })
    reload()
  }

  return (
    <div className="flex flex-col gap-8">
      {app.expired && app.lastDay && (
        <Notice tone="wait" title={text.expiredTitle}>
          {text.expiredText(day(app.lastDay))}
        </Notice>
      )}
      {app.mayManage ? (
        <>
          <KeyFacts app={app} />
          <AppFields {...{ draft, groups, roles, today, tried, error, problem }} onChange={setDraft} />
          {problem && !fieldErrors.includes(error?.code ?? '') && (
            <Notice tone="bad" title={problem} />
          )}
          <SaveBar
            changed={changed}
            busy={busy}
            onSave={save}
            onUndo={() => {
              setDraft(saved)
              setTried(false)
              clear()
            }}
          />
        </>
      ) : (
        <>
          <Notice title={may('apps.edit') ? text.locked : text.viewOnly}>
            {may('apps.edit') ? text.lockedText : text.viewOnlyText}
          </Notice>
          <KeyFacts app={app} />
          <Facts app={app} groups={groups} />
        </>
      )}
      {typed.question}
    </div>
  )
}

function KeyFacts({ app }: { app: App }) {
  const text = useWords(appWords)
  const when = useWhen()
  const { date } = useLanguage()
  return (
    <div className="max-w-[760px]">
      <Details
        items={[
          {
            name: text.about,
            value: (
              <code dir="ltr" className="font-mono text-small">
                {app.shortKey}
              </code>
            ),
          },
          ...(app.oldKeyStopsAt
            ? [
                {
                  name: text.oldKey,
                  value: text.oldKeyUntil(
                    date(app.oldKeyStopsAt, { dateStyle: 'long', timeStyle: 'short' }),
                  ),
                },
              ]
            : []),
          { name: text.lastUsed, value: app.lastUsedAt ? when.moment(app.lastUsedAt) : text.never },
          { name: text.madeBy, value: <bdi>{text.madeByOn(app.maker, date(app.createdAt))}</bdi> },
        ]}
      />
    </div>
  )
}

/** For someone who may look, and not change anything. */
function Facts({ app, groups }: { app: App; groups: Group[] }) {
  const text = useWords(appWords)
  const day = useDay()
  const { number, locale } = useLanguage()
  const list = new Intl.ListFormat(locale, { type: 'unit' })
  const summary = useSummary(groups)
  return (
    <Section title={text.permissions}>
      <div className="max-w-[760px]">
        <Details
          items={[
            {
              name: text.may,
              value: summary(app.permissions).map((line) => (
                <span key={line} className="block">
                    <bdi>{line}</bdi>
                  </span>
              )),
            },
            ...(app.roles.length
              ? [{ name: text.roles, value: list.format(app.roles.map(({ name }) => name)) }]
              : []),
            { name: text.perMinute, value: number(app.perMinute) },
            ...(app.lastDay ? [{ name: text.lastDay, value: day(app.lastDay) }] : []),
          ]}
        />
      </div>
    </Section>
  )
}
