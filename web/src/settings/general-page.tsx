import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  ChoiceField,
  Content,
  Details,
  Form,
  Notice,
  Page,
  TextArea,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState, type FormEvent } from 'react'
import { mostWebsites, readWebsite } from '../../../server/src/form-place.ts'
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
  /** The codes of the countries with phone numbers. */
  countries: string[]
}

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
  const mayEdit = useUser().may('general.edit')
  const countryName = useCountryName()
  const general = useApi<General>('/general')
  return (
    <Page title={text.general}>
      <Content {...general} kind="form">
        {(data) => {
          const { timeZone, country, formWebsites } = data
          const inEnv = [
            timeZone.inEnv && 'TIME_ZONE',
            country.inEnv && 'DEFAULT_COUNTRY',
            formWebsites.inEnv && 'FORM_WEBSITES',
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
          ]
          return (
            <div className="flex max-w-[560px] flex-col gap-8">
              {inEnv.map((name) => name && <Notice key={name}>{text.fromEnv(name)}</Notice>)}
              {fixed.length > 0 && <Details items={fixed} />}
              {fixed.length < 3 && (
                <GeneralForm
                  key={`${timeZone.version} ${country.version} ${formWebsites.version}`}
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
  const { busy, run, problem, clear } = useTask()
  // The list of a browser has no UTC. Another name for a zone can be saved too.
  const zones = new Set(['UTC', data.timeZone.value, ...Intl.supportedValuesOf('timeZone')])
  const countries = data.countries
    .map((code) => ({ value: code, label: countryName(code) }))
    .toSorted((one, other) => one.label.localeCompare(other.label, locale))
  const newZone = timeZone !== data.timeZone.value
  const newCountry = country !== data.country.value
  const newWebsites = websites !== oldWebsites

  const save = async (event: FormEvent) => {
    event.preventDefault()
    const names = namesIn(websites)
    const wrong = names.filter((name) => !readWebsite(name))
    if (wrong.length) return setWebsitesError(text.notWebsites(wrong.join(', ')))
    if (names.length > mostWebsites) {
      return setWebsitesError(text.tooManyWebsites(number(mostWebsites)))
    }
    const json = {
      ...(newZone && { timeZone: { value: timeZone, version: data.timeZone.version } }),
      ...(newCountry && { country: { value: country, version: data.country.version } }),
      ...(newWebsites && {
        formWebsites: { value: websites, version: data.formWebsites.version },
      }),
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
      <div>
        <Button busy={busy} disabled={!newZone && !newCountry && !newWebsites}>
          {text.save}
        </Button>
      </div>
    </Form>
  )
}
