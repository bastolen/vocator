import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  ChoiceField,
  Content,
  Details,
  Form,
  Notice,
  Page,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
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
  /** The codes of the countries with phone numbers. */
  countries: string[]
}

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
          const { timeZone, country } = data
          const inEnv = [timeZone.inEnv && 'TIME_ZONE', country.inEnv && 'DEFAULT_COUNTRY']
          const fixed = [
            ...(!mayEdit || timeZone.inEnv
              ? [{ name: text.timeZone, value: zoneName(timeZone.value) }]
              : []),
            ...(!mayEdit || country.inEnv
              ? [{ name: text.defaultCountry, value: countryName(country.value) }]
              : []),
          ]
          return (
            <div className="flex max-w-[560px] flex-col gap-8">
              {inEnv.map((name) => name && <Notice key={name}>{text.fromEnv(name)}</Notice>)}
              {fixed.length > 0 && <Details items={fixed} />}
              {fixed.length < 2 && (
                <GeneralForm
                  key={`${timeZone.version} ${country.version}`}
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
  const { locale } = useLanguage()
  const countryName = useCountryName()
  const [timeZone, setTimeZone] = useState(data.timeZone.value)
  const [country, setCountry] = useState(data.country.value)
  const { busy, run, problem, clear } = useTask()
  // The list of a browser has no UTC. Another name for a zone can be saved too.
  const zones = new Set(['UTC', data.timeZone.value, ...Intl.supportedValuesOf('timeZone')])
  const countries = data.countries
    .map((code) => ({ value: code, label: countryName(code) }))
    .toSorted((one, other) => one.label.localeCompare(other.label, locale))
  const newZone = timeZone !== data.timeZone.value
  const newCountry = country !== data.country.value

  const save = async () => {
    const json = {
      ...(newZone && { timeZone: { value: timeZone, version: data.timeZone.version } }),
      ...(newCountry && { country: { value: country, version: data.country.version } }),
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
      <div>
        <Button busy={busy} disabled={!newZone && !newCountry}>
          {text.save}
        </Button>
      </div>
    </Form>
  )
}
