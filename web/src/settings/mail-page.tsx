import { api, ApiError, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Checkbox,
  Code as CodeBlock,
  Content,
  Details,
  Field,
  Form,
  Notice,
  Page,
  PasswordField,
  Radios,
  Section,
  Segmented,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { OpensWay } from '../../../server/src/email-following.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { DomainCheck } from './domain-check.tsx'

type Security = 'tls' | 'starttls'

interface Server {
  host: string
  port: number
  security: Security
  user: string
  hasPassword: boolean
  /** Whether it is on the same computer as Vocator. */
  local: boolean
}

/** A way to send email. Its texts come from the server, because a plugin can add one. */
interface Service {
  id: string
  title: string
  titles?: Titles
  description: string
  descriptions?: Titles
  /** What to fill in. Only SMTP has none, because it has its own form here. */
  fields?: {
    key: string
    title: string
    titles?: Titles
    hint?: string
    hints?: Titles
    secret?: boolean
  }[]
  /** What is set now, without anything secret. */
  saved?: Record<string, string> | Server
  /** What it is called in .env. */
  env: string[]
  /** How it tells later what happened to an email, when it can. */
  reports?: {
    steps?: string[]
    stepsIn?: Record<string, string[]>
    canTurnOn: boolean
    /** Only for who may change these settings. */
    address: string | null
    turnedOnAt: string | null
    heardAt: string | null
  }
}

type Titles = Record<string, string>

interface MailSettings {
  version: number
  /** Whether the service comes from .env, and whether the sender does. */
  inEnv: boolean
  senderInEnv: boolean
  /** The one that Vocator sends with. */
  service: string
  services: Service[]
  /** It belongs to a plugin that is not there now. */
  gone: boolean
  sender?: { name: string; address: string }
  /** Something is saved, but its password cannot be read any more. */
  broken: boolean
  /** Where the test email goes. */
  to: string
  pace: { perSecond: number; version: number; inEnv: boolean }
  following: {
    opens: OpensWay
    clicks: 'on' | 'off'
    versions: { opens: number; clicks: number }
    inEnv: { opens: boolean; clicks: boolean }
  }
}

/** The usual port for each. */
const ports = { tls: 465, starttls: 587 }

const findService = ({ services }: MailSettings, id: string) =>
  services.find((service) => service.id === id)
const savedServer = (data: MailSettings) => findService(data, 'smtp')?.saved as Server | undefined

export function MailPage({ reloadSession }: { reloadSession: () => void }) {
  const text = useWords(words)
  const { may } = useUser()
  const mail = useApi<MailSettings>('/mail')
  return (
    <Page title={text.mail} intro={text.mailIntro}>
      <Content {...mail}>
        {(data) => (
          <div className="flex max-w-[560px] flex-col gap-8">
            <State data={data} />
            {may('mail.edit') && !data.inEnv ? (
              <MailForm
                data={data}
                reload={() => {
                  mail.reload()
                  // Other screens only offer to send something when that is possible.
                  reloadSession()
                }}
              />
            ) : (
              <Overview data={data} />
            )}
            <DomainCheck key={`${data.version} ${data.service}`} />
            <Reports data={data} reload={mail.reload} />
            <Pace key={data.pace.version} pace={data.pace} reload={mail.reload} />
            <Following
              key={Object.values(data.following.versions).join()}
              following={data.following}
              reload={mail.reload}
            />
          </div>
        )}
      </Content>
    </Page>
  )
}

/** What someone has to know before they look at the settings themselves. */
function State({ data }: { data: MailSettings }) {
  const text = useWords(words)
  const { locale } = useLanguage()
  const { inEnv, broken, gone } = data
  const service = findService(data, data.service)
  if (inEnv) {
    const names = [...(service?.env ?? []), 'MAIL_FROM']
    return <Notice>{text.fromEnv(new Intl.ListFormat(locale).format(names))}</Notice>
  }
  if (gone) {
    return (
      <Notice tone="bad" title={text.mailGone}>
        {text.mailGoneText}
      </Notice>
    )
  }
  if (broken) {
    return (
      <Notice tone="bad" title={text.mailBroken}>
        {text.mailBrokenText}
      </Notice>
    )
  }
  if (service?.saved) return null
  return (
    <Notice tone="wait" title={text.noMail}>
      {text.noMailText}
    </Notice>
  )
}

/** How Vocator hears which emails came back. */
function Reports({ data, reload }: { data: MailSettings; reload: () => void }) {
  const text = useWords(words)
  const { date, language } = useLanguage()
  const { busy, run, problem } = useTask()
  const service = findService(data, data.service)
  if (!service?.saved || data.broken || data.gone) return null
  const { reports } = service
  const moment = (at: string) => date(at, { dateStyle: 'long', timeStyle: 'short' })
  const address = reports?.address
  const steps = reports?.stepsIn?.[language] ?? reports?.steps

  async function turnOn() {
    if (!(await run(() => api('/mail/reports', { method: 'POST', json: {} })))) return
    toast({ title: text.reportsDone })
    reload()
  }

  return (
    <div className="border-t border-line pt-7">
      <Section title={text.reports} intro={reports ? text.reportsText : text.reportsNone}>
        {reports && (
          <p>
            {reports.heardAt
              ? text.reportsHeard(moment(reports.heardAt))
              : reports.turnedOnAt
                ? text.reportsOn(moment(reports.turnedOnAt))
                : text.reportsNothing}
          </p>
        )}
        {address &&
          (address.startsWith('https:') ? (
            <>
              {problem && <Notice tone="bad" title={problem} />}
              {reports.canTurnOn ? (
                <div>
                  <Button
                    kind={reports.turnedOnAt ? 'second' : undefined}
                    busy={busy}
                    onClick={() => void turnOn()}
                  >
                    {reports.turnedOnAt ? text.reportsTurnOnAgain : text.reportsTurnOn}
                  </Button>
                  <p className="mt-2 text-small text-text-muted">{text.reportsTurnOnText}</p>
                </div>
              ) : (
                <div>
                  {steps && (
                    <>
                      <p>{text.reportsSteps}</p>
                      <ol className="my-3 flex list-decimal flex-col gap-2 ps-5">
                        {steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                    </>
                  )}
                  <p className="mb-2 font-semibold">{text.reportsAddress}</p>
                  <CodeBlock>{address}</CodeBlock>
                  <p className="mt-2 text-small text-text-muted">{text.reportsSecret}</p>
                </div>
              )}
            </>
          ) : (
            <Notice tone="wait">{text.reportsNeedHttps}</Notice>
          ))}
      </Section>
    </div>
  )
}

/** How fast emails to contacts go out. */
function Pace({ pace, reload }: { pace: MailSettings['pace']; reload: () => void }) {
  const text = useWords(words)
  const { number } = useLanguage()
  const { may } = useUser()
  const { perSecond, version, inEnv } = pace
  const [typed, setTyped] = useState(String(perSecond))
  const { busy, run, error, problem, clear } = useTask()

  async function save(event: FormEvent) {
    event.preventDefault()
    const json = { perSecond: typed, version }
    if (!(await run(() => api('/mail/pace', { method: 'PUT', json })))) return
    toast({ title: text.saved })
    reload()
  }

  return (
    <div className="border-t border-line pt-7">
      <Section title={text.mailPace} intro={text.mailPaceText}>
        {inEnv && <Notice>{text.fromEnv('MAIL_PER_SECOND')}</Notice>}
        {inEnv || !may('mail.edit') ? (
          <Details items={[{ name: text.perSecond, value: number(perSecond) }]} />
        ) : (
          <Form onSubmit={save}>
            {problem && error?.code !== 'bad-pace' && <Notice tone="bad" title={problem} />}
            <Field
              label={text.perSecond}
              hint={text.perSecondHint}
              error={error?.code === 'bad-pace' ? problem : undefined}
              name="per-second"
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              maxLength={4}
              required
              value={typed}
              onChange={({ target }) => {
                clear()
                setTyped(target.value)
              }}
            />
            <Button busy={busy} disabled={typed.trim() === String(perSecond)}>
              {text.save}
            </Button>
          </Form>
        )}
      </Section>
    </div>
  )
}

/** What Vocator counts when someone opens or clicks. */
function Following({
  following,
  reload,
}: {
  following: MailSettings['following']
  reload: () => void
}) {
  const text = useWords(words)
  const { may } = useUser()
  const { inEnv, versions } = following
  const [opens, setOpens] = useState(following.opens)
  const [clicks, setClicks] = useState(following.clicks)
  const { busy, run, problem } = useTask()
  const mayEdit = may('mail.edit')
  const names = [inEnv.opens && 'MAIL_OPENS', inEnv.clicks && 'MAIL_CLICKS'].filter(
    (name) => name !== false,
  )

  async function save(event: FormEvent) {
    event.preventDefault()
    const json = { opens, clicks, versions }
    if (!(await run(() => api('/mail/following', { method: 'PUT', json })))) return
    toast({ title: text.saved })
    reload()
  }

  const read = [
    ...(inEnv.opens || !mayEdit ? [{ name: text.opens, value: text.opensWays[opens][0] }] : []),
    ...(inEnv.clicks || !mayEdit
      ? [{ name: text.clicksInNew, value: clicks === 'on' ? text.isOn : text.isOff }]
      : []),
  ]
  return (
    <div className="border-t border-line pt-7">
      <Section title={text.following} intro={text.followingText}>
        {names.map((name) => (
          <Notice key={name}>{text.fromEnv(name)}</Notice>
        ))}
        {read.length > 0 && <Details items={read} />}
        {read.length < 2 && mayEdit && (
          <Form onSubmit={save}>
            {problem && <Notice tone="bad" title={problem} />}
            {!inEnv.opens && (
              <Radios
                label={text.opens}
                options={(['person', 'totals', 'off'] as const).map((value) => {
                  const [label, detail] = text.opensWays[value]
                  return { value, label, detail }
                })}
                value={opens}
                onChange={setOpens}
              />
            )}
            {!inEnv.clicks && (
              <Checkbox
                label={text.clicksInNew}
                hint={text.clicksInNewHint}
                checked={clicks === 'on'}
                onChange={({ target }) => setClicks(target.checked ? 'on' : 'off')}
              />
            )}
            <Button
              busy={busy}
              disabled={opens === following.opens && clicks === following.clicks}
            >
              {text.save}
            </Button>
          </Form>
        )}
      </Section>
    </div>
  )
}

const Code = ({ children }: { children: string | number }) => <bdi dir="ltr">{children}</bdi>

/** For who may only look, and for what is in .env. */
function Overview({ data }: { data: MailSettings }) {
  const text = useWords(words)
  const { language } = useLanguage()
  const { sender } = data
  const service = findService(data, data.service)
  if (!service?.saved) return null
  const { title, titles, fields, saved } = service
  return (
    <Details
      items={[
        { name: text.mailService, value: titles?.[language] ?? title },
        ...(fields
          ? fields.map(({ key, title, titles, secret }) => ({
              name: titles?.[language] ?? title,
              value: secret ? text.passwordSet : <Code>{(saved as Titles)[key]!}</Code>,
            }))
          : serverItems(saved as Server, text)),
        {
          name: text.sender,
          value: sender && (
            <>
              {sender.name && <bdi className="block">{sender.name}</bdi>}
              <Code>{sender.address}</Code>
            </>
          ),
        },
      ]}
    />
  )
}

const serverItems = (server: Server, text: (typeof words)['en']) => {
  const { host, port, security, user, hasPassword, local } = server
  return [
    { name: text.server, value: <Code>{host}</Code> },
    { name: text.port, value: <Code>{port}</Code> },
    { name: text.security, value: local ? text.serverLocal : <Code>{names[security]}</Code> },
    { name: text.username, value: user ? <Code>{user}</Code> : text.none },
    { name: text.password, value: hasPassword ? text.passwordSet : text.none },
  ]
}

const names = { tls: 'TLS', starttls: 'STARTTLS' }

const isLocal = (host: string) =>
  ['localhost', '::1', '[::1]'].includes(host) || /^127\.\d+\.\d+\.\d+$/.test(host)

function MailForm({ data, reload }: { data: MailSettings; reload: () => void }) {
  const text = useWords(words)
  const { language } = useLanguage()
  const { sender, senderInEnv, version, to } = data
  const server = savedServer(data)
  const saved = {
    service: data.gone ? 'smtp' : data.service,
    host: server?.host ?? '',
    // Only when it is an unusual one, so another choice for the security also changes it.
    port: server && server.port !== ports[server.security] ? String(server.port) : '',
    security: server?.security ?? ('tls' as Security),
    user: server?.user ?? '',
    password: '',
    url: '',
    name: sender?.name ?? '',
    address: sender?.address ?? '',
  }
  /** What is different from the saved settings. */
  const [changes, setChanges] = useState<Partial<typeof saved>>({})
  const [way, setWay] = useState<'fields' | 'url'>('fields')
  /** The same for the services with their own fields, by service. */
  const [typed, setTyped] = useState<Record<string, Titles>>({})
  /** Where the test email went, just after saving. */
  const [sentTo, setSentTo] = useState<string>()
  const [nothingNew, setNothingNew] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const { busy, run, error, problem, clear } = useTask()
  const form = { ...saved, ...changes }
  const service = findService(data, form.service)!
  const { id, fields } = service
  const own = { ...(fields && service.saved), ...typed[id] } as Titles

  // After saving, or when someone else did.
  useEffect(() => {
    setChanges({})
    setTyped({})
    setWay('fields')
  }, [version])

  function set(change: Partial<typeof saved>) {
    setChanges((before) => ({ ...before, ...change }))
    setSentTo(undefined)
    setNothingNew(false)
    clear()
  }

  function backToSaved() {
    setChanges({})
    setTyped({})
    setWay('fields')
    clear()
    // This button goes away.
    button.current?.focus()
  }

  /** Whether these fields are not what is saved. An empty one is the same as none. */
  const isTyped = (service: Service, texts: Titles) =>
    Object.entries(texts).some(
      ([key, text]) => text !== ((service.saved as Titles | undefined)?.[key] ?? ''),
    )
  const isChanged =
    way === 'url' ||
    data.services.some((service) => isTyped(service, typed[service.id] ?? {})) ||
    Object.entries(form).some(([key, value]) => value !== saved[key as keyof typeof saved])

  const port = form.port ? Number(form.port) : ports[form.security]
  const { host, security, user, password } = form
  const smtp = way === 'url' ? { url: form.url } : { host, port, security, user, password }
  const body = {
    service: id,
    typed: fields ? own : smtp,
    ...(!senderInEnv && { sender: { name: form.name, address: form.address } }),
  }
  const keepsPassword =
    server?.hasPassword &&
    server.host === host &&
    server.port === port &&
    server.security === security &&
    server.user === user

  const keepsSecrets =
    service.saved &&
    fields?.every(({ key, secret }) => secret || own[key] === (service.saved as Titles)[key])

  const save = () =>
    run(async () => {
      setSentTo(undefined)
      setNothingNew(false)
      if (findService(data, data.service)?.saved && !isChanged) return setNothingNew(true)
      const reason = { text: text.reasonMail, action: text.save }
      try {
        const json = { ...body, version }
        const { to } = await api<{ to?: string }>('/mail', { method: 'PUT', json, reason })
        setSentTo(to)
        if (!to) return setNothingNew(true)
      } catch (error) {
        const code = error instanceof ApiError ? error.code : undefined
        if (code === 'changed-meanwhile' || code === 'set-in-env') reload()
        throw error
      }
      reload()
    })

  /** Puts a mistake at the field that it is about. */
  const at = (code: string) => (error?.code === code ? problem : undefined)
  const notSent = error?.code?.startsWith('mail-') || error?.code === 'too-many-tests'
  /** The same for a field of a service, which is behind the code. */
  const [kind, field] = error?.code?.split(':') ?? []
  const atField = field || ['smtp-url', 'smtp-host', 'password-needed', 'bad-sender'].some(at)
  const technical = {
    dir: 'ltr',
    height: 44,
    autoComplete: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
  } as const

  return (
    <Form
      className="max-w-none gap-8!"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <Radios
        label={text.mailService}
        value={id}
        onChange={(service) => set({ service })}
        options={data.services.map(({ id, title, titles, description, descriptions }) => ({
          value: id,
          label: titles?.[language] ?? title,
          detail: descriptions?.[language] ?? description,
        }))}
      />

      <div className="w-full border-t border-line pt-7">
        {fields ? (
          <Section title={service.titles?.[language] ?? service.title}>
            {fields.map(({ key, title, titles, hint, hints, secret }) => {
              const FieldOf = secret ? PasswordField : Field
              const label = titles?.[language] ?? title
              return (
                <FieldOf
                  key={`${id} ${key}`}
                  {...technical}
                  autoComplete={secret ? 'new-password' : 'off'}
                  label={label}
                  hint={secret && keepsSecrets ? text.keepSecret : (hints?.[language] ?? hint)}
                  maxLength={1000}
                  required={!(secret && keepsSecrets)}
                  value={own[key] ?? ''}
                  error={field === key ? text.errors[kind!] : undefined}
                  onChange={(event) => {
                    const value = event.target.value.trim()
                    setTyped((all) => ({ ...all, [id]: { ...all[id], [key]: value } }))
                    set({})
                  }}
                />
              )
            })}
          </Section>
        ) : (
          <Section title={text.mailServer} intro={text.mailServerText}>
            <Segmented
              label={text.mailFillIn}
              value={way}
              onChange={(way) => {
                setWay(way)
                set({})
              }}
              options={[
                { value: 'fields', label: text.mailFields },
                { value: 'url', label: text.smtpUrl },
              ]}
            />
            {way === 'url' ? (
              <Field
                {...technical}
                label={text.smtpUrl}
                hint={<bdi>{text.smtpUrlHint}</bdi>}
                required
                value={form.url}
                error={at('smtp-url') ?? at('password-needed')}
                onChange={(event) => set({ url: event.target.value })}
              />
            ) : (
              <>
                <Field
                  {...technical}
                  label={text.server}
                  hint={isLocal(host) ? text.serverOwn : text.serverHint}
                  maxLength={253}
                  required
                  value={host}
                  error={at('smtp-host')}
                  onChange={(event) => set({ host: event.target.value.trim() })}
                />
                <Radios
                  label={text.security}
                  value={security}
                  onChange={(security) => set({ security })}
                  options={[
                    { value: 'tls', label: names.tls, detail: text.tlsText },
                    { value: 'starttls', label: names.starttls, detail: text.startTlsText },
                  ]}
                />
                <Field
                  {...technical}
                  label={text.port}
                  hint={text.portHint(ports[security])}
                  className="max-w-32"
                  type="number"
                  min={1}
                  max={65535}
                  value={form.port}
                  onChange={(event) => set({ port: event.target.value })}
                />
                <Field
                  {...technical}
                  label={text.username}
                  hint={text.usernameHint}
                  maxLength={500}
                  value={user}
                  onChange={(event) => set({ user: event.target.value.trim() })}
                />
                {user && (
                  <PasswordField
                    {...technical}
                    // So a browser does not fill in the password for Vocator itself.
                    autoComplete="new-password"
                    label={text.password}
                    hint={keepsPassword && text.keepPassword}
                    maxLength={1000}
                    required={!keepsPassword}
                    value={password}
                    error={at('password-needed')}
                    onChange={(event) => set({ password: event.target.value })}
                  />
                )}
              </>
            )}
          </Section>
        )}
      </div>

      <div className="w-full border-t border-line pt-7">
        <Section title={text.sender} intro={text.senderText}>
          {senderInEnv ? (
            <Field
              label={text.sender}
              hint={text.fromEnv('MAIL_FROM')}
              dir="auto"
              height={44}
              readOnly
              value={sender?.name ? `${sender.name} <${sender.address}>` : sender?.address}
            />
          ) : (
            <>
              <Field
                label={text.senderName}
                height={44}
                autoComplete="off"
                maxLength={100}
                value={form.name}
                onChange={(event) => set({ name: event.target.value })}
              />
              <Field
                {...technical}
                label={text.senderAddress}
                maxLength={320}
                required
                value={form.address}
                error={at('bad-sender')}
                onChange={(event) => set({ address: event.target.value.trim() })}
              />
            </>
          )}
        </Section>
      </div>

      <div className="flex w-full flex-col gap-4 border-t border-line pt-7">
        {problem && !atField && (
          <Notice tone="bad" title={notSent ? text.notSaved : problem}>
            {notSent && problem}
          </Notice>
        )}
        <div role="status" className="empty:hidden">
          {sentTo && (
            <Notice tone="good" title={`${text.saved}.`}>
              {text.testSent(isolate(sentTo))}
            </Notice>
          )}
          {nothingNew && <Notice title={text.nothingNew}>{text.noTest}</Notice>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button ref={button} busy={busy}>
            {text.save}
          </Button>
          {findService(data, data.service)?.saved && isChanged && (
            <Button type="button" kind="second" disabled={busy} onClick={backToSaved}>
              {text.backToSaved}
            </Button>
          )}
        </div>
        {!sentTo && <p className="text-text-muted">{text.testFirst(isolate(to))}</p>}
      </div>
    </Form>
  )
}

/** Keeps an address in one piece in a sentence, also from right to left. As `<bdi>` does. */
const isolate = (address: string) => `\u2066${address}\u2069`
