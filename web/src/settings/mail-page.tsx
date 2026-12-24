import { api, ApiError, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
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
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState } from 'react'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'

type Security = 'tls' | 'starttls'

interface MailSettings {
  version: number
  /** Whether the mail server comes from .env, and whether the sender does. */
  inEnv: boolean
  senderInEnv: boolean
  /** Empty when nothing is set. */
  server?: {
    host: string
    port: number
    security: Security
    user: string
    hasPassword: boolean
    /** Whether it is on the same computer as Vocator. */
    local: boolean
  }
  sender?: { name: string; address: string }
  /** Something is saved, but its password cannot be read any more. */
  broken: boolean
  /** Where the test email goes. */
  to: string
}

/** The usual port for each. */
const ports = { tls: 465, starttls: 587 }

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
          </div>
        )}
      </Content>
    </Page>
  )
}

/** What someone has to know before they look at the settings themselves. */
function State({ data: { inEnv, server, broken } }: { data: MailSettings }) {
  const text = useWords(words)
  const { locale } = useLanguage()
  if (inEnv) {
    const names = new Intl.ListFormat(locale).format(['SMTP_URL', 'MAIL_FROM'])
    return <Notice>{text.fromEnv(names)}</Notice>
  }
  if (broken) {
    return (
      <Notice tone="bad" title={text.mailBroken}>
        {text.mailBrokenText}
      </Notice>
    )
  }
  if (server) return null
  return (
    <Notice tone="wait" title={text.noMail}>
      {text.noMailText}
    </Notice>
  )
}

const Code = ({ children }: { children: string | number }) => <bdi dir="ltr">{children}</bdi>

/** For who may only look, and for what is in .env. */
function Overview({ data: { server, sender } }: { data: MailSettings }) {
  const text = useWords(words)
  if (!server) return null
  const { host, port, security, user, hasPassword, local } = server
  return (
    <Details
      items={[
        { name: text.server, value: <Code>{host}</Code> },
        { name: text.port, value: <Code>{port}</Code> },
        { name: text.security, value: local ? text.serverLocal : <Code>{names[security]}</Code> },
        { name: text.username, value: user ? <Code>{user}</Code> : text.none },
        { name: text.password, value: hasPassword ? text.passwordSet : text.none },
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

const names = { tls: 'TLS', starttls: 'STARTTLS' }

const isLocal = (host: string) =>
  ['localhost', '::1', '[::1]'].includes(host) || /^127\.\d+\.\d+\.\d+$/.test(host)

function MailForm({ data, reload }: { data: MailSettings; reload: () => void }) {
  const text = useWords(words)
  const { server, sender, senderInEnv, version, to } = data
  const saved = {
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
  /** Where the test email went, just after saving. */
  const [sentTo, setSentTo] = useState<string>()
  const [nothingNew, setNothingNew] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const { busy, run, error, problem, clear } = useTask()
  const form = { ...saved, ...changes }

  // After saving, or when someone else did.
  useEffect(() => {
    setChanges({})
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
    setWay('fields')
    clear()
    // This button goes away.
    button.current?.focus()
  }

  const isChanged =
    way === 'url' ||
    Object.entries(form).some(([key, value]) => value !== saved[key as keyof typeof saved])

  const port = form.port ? Number(form.port) : ports[form.security]
  const { host, security, user, password } = form
  const body = {
    service: 'smtp',
    typed: way === 'url' ? { url: form.url } : { host, port, security, user, password },
    ...(!senderInEnv && { sender: { name: form.name, address: form.address } }),
  }
  const keepsPassword =
    server?.hasPassword &&
    server.host === host &&
    server.port === port &&
    server.security === security &&
    server.user === user

  const save = () =>
    run(async () => {
      setSentTo(undefined)
      setNothingNew(false)
      if (server && !isChanged) return setNothingNew(true)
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
  const atField = ['smtp-url', 'smtp-host', 'password-needed', 'bad-sender'].some(at)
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
      <div className="w-full">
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
          {server && isChanged && (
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
