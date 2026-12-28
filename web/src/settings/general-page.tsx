import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import { PlusIcon, TrashIcon } from '@phosphor-icons/react'
import {
  Button,
  ChoiceField,
  Content,
  Details,
  Field,
  FieldFrame,
  Form,
  IconButton,
  Notice,
  Page,
  TextArea,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useRef, useState, type FormEvent } from 'react'
import { mostWebsites, readWebsite } from '../../../server/src/form-place.ts'
import { mostHosts, readHost } from '../../../server/src/host-names.ts'
import { LineText } from '../../../server/src/unsubscribe-text.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'

interface Setting {
  value: string
  version: number
  /** Whether it comes from .env. */
  inEnv: boolean
}
interface General {
  timeZone: Setting
  /** Empty for none. */
  country: Setting
  /** The names with a comma between them, or empty for every website. */
  formWebsites: Setting
  allowedHosts: Setting
  unsubscribeEn: Setting
  unsubscribeNl: Setting
  /** The codes of the countries with phone numbers. */
  countries: string[]
}

const lines = [
  { key: 'unsubscribeEn', language: 'en', env: 'UNSUBSCRIBE_LINE_EN' },
  { key: 'unsubscribeNl', language: 'nl', env: 'UNSUBSCRIBE_LINE_NL' },
] as const

const namesIn = (text: string) =>
  text
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter(Boolean)

const zoneName = (timeZone: string) => timeZone.replaceAll('_', ' ')

/** The name of a country in the language of whoever looks. */
function useCountryName() {
  const text = useWords(words)
  const { locale } = useLanguage()
  const names = new Intl.DisplayNames(locale, { type: 'region' })
  return (code: string) => (code ? (names.of(code) ?? code) : text.noCountry)
}

export function GeneralPage() {
  const text = useWords(words)
  const { may, admin } = useUser()
  const mayEdit = may('general.edit')
  const countryName = useCountryName()
  const general = useApi<General>('/general')
  return (
    <Page title={text.general}>
      <Content {...general} kind="form">
        {(data) => {
          const { timeZone, country, formWebsites, allowedHosts } = data
          const inEnv = [
            timeZone.inEnv && 'TIME_ZONE',
            country.inEnv && 'DEFAULT_COUNTRY',
            formWebsites.inEnv && 'FORM_WEBSITES',
            allowedHosts.inEnv && 'ALLOWED_HOSTS',
            ...lines.map(({ key, env }) => data[key].inEnv && env),
          ]
          const fixed = [
            ...(!mayEdit || timeZone.inEnv
              ? [{ name: text.timeZone, value: zoneName(timeZone.value) }]
              : []),
            ...(!mayEdit || country.inEnv
              ? [{ name: text.defaultCountry, value: countryName(country.value) }]
              : []),
            ...(!mayEdit || formWebsites.inEnv
              ? [
                  {
                    name: text.formWebsites,
                    value: namesIn(formWebsites.value).join(', ') || text.everyWebsite,
                  },
                ]
              : []),
            ...(!mayEdit || !admin || allowedHosts.inEnv
              ? [{ name: text.allowedHosts, value: namesIn(allowedHosts.value).join(', ') || text.noHosts }]
              : []),
            ...lines
              .filter(({ key }) => !mayEdit || data[key].inEnv)
              .map(({ key, language }) => ({
                name: text.unsubscribeLine[language],
                value: <span lang={language}>{data[key].value}</span>,
              })),
          ]
          return (
            <div className="flex max-w-[560px] flex-col gap-8">
              {inEnv.map((name) => name && <Notice key={name}>{text.fromEnv(name)}</Notice>)}
              {fixed.length > 0 && <Details items={fixed} />}
              {fixed.length < 6 && (
                <GeneralForm
                  key={[timeZone, country, formWebsites, allowedHosts, data.unsubscribeEn, data.unsubscribeNl]
                    .map(({ version }) => version)
                    .join(' ')}
                  data={data}
                  reload={general.reload}
                />
              )}
            </div>
          )
        }}
      </Content>
    </Page>
  )
}

/** Only what is not in .env. */
function GeneralForm({ data, reload }: { data: General; reload: () => void }) {
  const text = useWords(words)
  const { locale, number } = useLanguage()
  const countryName = useCountryName()
  const [timeZone, setTimeZone] = useState(data.timeZone.value)
  const [country, setCountry] = useState(data.country.value)
  const oldWebsites = namesIn(data.formWebsites.value).join('\n')
  const [websites, setWebsites] = useState(oldWebsites)
  const [websitesError, setWebsitesError] = useState<string>()
  const { admin } = useUser()
  const oldHosts = namesIn(data.allowedHosts.value)
  const [hosts, setHosts] = useState(oldHosts)
  const [badHosts, setBadHosts] = useState<number[]>([])
  const [texts, setTexts] = useState({
    unsubscribeEn: data.unsubscribeEn.value,
    unsubscribeNl: data.unsubscribeNl.value,
  })
  const [badLines, setBadLines] = useState<string[]>([])
  const { busy, run, problem, clear } = useTask()
  // The list of a browser has no UTC. Another name for a zone can be saved too.
  const zones = new Set(['UTC', data.timeZone.value, ...Intl.supportedValuesOf('timeZone')])
  const countries = data.countries
    .map((code) => ({ value: code, label: countryName(code) }))
    .toSorted((one, other) => one.label.localeCompare(other.label, locale))
  const newZone = timeZone !== data.timeZone.value
  const newCountry = country !== data.country.value
  const newWebsites = websites !== oldWebsites
  const typedHosts = hosts.map((host) => host.trim()).filter(Boolean)
  const newHosts = typedHosts.join() !== oldHosts.join()
  const newLines = lines.filter(({ key }) => texts[key].trim() !== data[key].value)

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const names = namesIn(websites)
    const wrong = names.filter((name) => !readWebsite(name))
    if (wrong.length) return setWebsitesError(text.notWebsites(wrong.join(', ')))
    if (names.length > mostWebsites) {
      return setWebsitesError(text.tooManyWebsites(number(mostWebsites)))
    }
    const wrongHosts = hosts.flatMap((host, index) => (host.trim() && !readHost(host) ? index : []))
    setBadHosts(wrongHosts)
    if (wrongHosts.length) return
    const bad = newLines.filter(({ key }) => !LineText.safeParse(texts[key]).success)
    setBadLines(bad.map(({ key }) => key))
    if (bad.length) return
    const json = {
      ...(newZone && { timeZone: { value: timeZone, version: data.timeZone.version } }),
      ...(newCountry && { country: { value: country, version: data.country.version } }),
      ...(newWebsites && {
        formWebsites: { value: websites, version: data.formWebsites.version },
      }),
      ...(newHosts && {
        allowedHosts: { value: typedHosts.join(','), version: data.allowedHosts.version },
      }),
      ...Object.fromEntries(
        newLines.map(({ key }) => [key, { value: texts[key], version: data[key].version }]),
      ),
    }
    if (!(await run(() => api('/general', { method: 'PUT', json })))) return
    toast({ title: text.saved })
    reload()
  }
  const change = (set: (value: string) => void) => (value: string) => {
    clear()
    set(value)
  }
  return (
    <Form onSubmit={save}>
      {problem && <Notice tone="bad" title={problem} />}
      {!data.timeZone.inEnv && (
        <ChoiceField
          label={text.timeZone}
          hint={text.timeZoneHint}
          value={timeZone}
          options={[...zones].map((zone) => ({ value: zone, label: zoneName(zone) }))}
          onChange={change(setTimeZone)}
        />
      )}
      {!data.country.inEnv && (
        <ChoiceField
          label={text.defaultCountry}
          hint={text.defaultCountryHint}
          value={country}
          options={[{ value: '', label: text.noCountry }, ...countries]}
          onChange={change(setCountry)}
        />
      )}
      {!data.formWebsites.inEnv && (
        <TextArea
          rows={3}
          dir="ltr"
          name="websites"
          autoComplete="off"
          spellCheck={false}
          label={text.formWebsites}
          hint={text.formWebsitesHint}
          error={websitesError}
          value={websites}
          onChange={({ target }) => {
            setWebsitesError(undefined)
            change(setWebsites)(target.value)
          }}
        />
      )}
      {admin && !data.allowedHosts.inEnv && (
        <HostRows
          rows={hosts}
          errors={badHosts}
          onChange={(rows) => {
            clear()
            setBadHosts([])
            setHosts(rows)
          }}
        />
      )}
      {lines
        .filter(({ key }) => !data[key].inEnv)
        .map(({ key, language }) => (
          <TextArea
            key={key}
            rows={2}
            lang={language}
            name={key}
            autoComplete="off"
            maxLength={500}
            label={text.unsubscribeLine[language]}
            hint={text.unsubscribeLineHint}
            error={badLines.includes(key) ? text.badUnsubscribeLine : undefined}
            value={texts[key]}
            onChange={({ target }) => {
              setBadLines((before) => before.filter((bad) => bad !== key))
              clear()
              setTexts((before) => ({ ...before, [key]: target.value }))
            }}
          />
        ))}
      <div>
        <Button
          busy={busy}
          disabled={!newZone && !newCountry && !newWebsites && !newHosts && !newLines.length}
        >
          {text.save}
        </Button>
      </div>
    </Form>
  )
}

/** The hosts that Vocator may send data to, each in a row of its own. */
function HostRows({
  rows,
  errors,
  onChange,
}: {
  rows: string[]
  /** The rows that are no host. */
  errors: number[]
  onChange: (rows: string[]) => void
}) {
  const text = useWords(words)
  const { number } = useLanguage()
  const place = useRef<HTMLDivElement>(null)
  /** Goes to a row, or to the button after the last one. */
  const focus = (index: number) =>
    requestAnimationFrame(() => {
      const inputs = place.current?.querySelectorAll('input')
      const last = place.current?.querySelector<HTMLElement>('[data-add]')
      ;(inputs?.[index] ?? last)?.focus()
    })
  const add = () => {
    onChange([...rows, ''])
    focus(rows.length)
  }
  return (
    <FieldFrame group label={text.allowedHosts} hint={text.allowedHostsHint}>
      {() => (
        <div ref={place} className="flex flex-col gap-2">
          {rows.length > 0 && (
            <ul className="flex flex-col gap-2">
              {rows.map((row, index) => (
                <li key={index} className="flex items-start gap-2">
                  <div className="min-w-0 grow">
                    <Field
                      hideLabel
                      dir="ltr"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={300}
                      label={text.host(number(index + 1))}
                      error={errors.includes(index) ? text.notHost : undefined}
                      value={row}
                      onChange={({ target }) => onChange(rows.with(index, target.value))}
                    />
                  </div>
                  <IconButton
                    type="button"
                    icon={TrashIcon}
                    label={text.removeHost(
                      row.trim() ? `\u2068${row.trim()}\u2069` : text.host(number(index + 1)),
                    )}
                    onClick={() => {
                      onChange(rows.toSpliced(index, 1))
                      focus(index)
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
          <Button
            type="button"
            kind="second"
            icon={PlusIcon}
            data-add
            className="self-start"
            disabled={rows.length >= mostHosts}
            onClick={add}
          >
            {text.addHost}
          </Button>
        </div>
      )}
    </FieldFrame>
  )
}
