import { useApi } from '@vocator/plugin-kit/screen'
import { useLanguage } from '@vocator/ui-kit'
import { useMemo } from 'react'
import type { FieldRules, Option } from '../../../server/src/field-types.ts'
import { readyFields } from '../../../server/src/ready-fields.ts'

/** A field that people added themselves. */
export interface ContactField extends FieldRules {
  id: string
  name: string
  title: string
  description: string
  /** The heading on the contact page. */
  section: string
  required: boolean
  isUnique: boolean
  searchable: boolean
  sensitive: boolean
  options: Option[]
  /** The type of a plugin on top of `type`, such as `hello:stars`. */
  pluginType: string | null
  /** The title of the plugin that added it. */
  pluginTitle: string | null
}

export interface DeletedField {
  id: string
  name: string
  title: string
  deletedAt: string
}

export function useFields() {
  const { data, ...answer } = useApi<{
    fields: ContactField[]
    deleted: DeletedField[]
    daysToRestore: number
  }>('/contact-fields')
  const fields = useTranslated(data?.fields)
  const deleted = useTranslated(data?.deleted)
  return { ...answer, data: data && { ...data, fields: fields!, deleted: deleted! } }
}

const dutch: Record<string, string> = {
  ...{ city: 'Woonplaats', country: 'Land', language: 'Taal', birthdate: 'Geboortedatum' },
}

/** Shows the fields that Vocator starts with in the language of whoever looks. */
export function useTranslated<Field extends { name: string; title: string; options?: Option[] }>(
  fields?: Field[],
) {
  const { language, locale } = useLanguage()
  return useMemo(
    () => fields?.map((field) => translate(field, language, locale)),
    [fields, language, locale],
  )
}

function translate<Field extends { name: string; title: string; options?: Option[] }>(
  field: Field,
  language: string,
  locale: string,
): Field {
  const ready = readyFields.find(({ name }) => name === field.name)
  if (!ready || language === 'en') return field
  const isSame = language === 'nl' && field.title === ready.title
  const title = (isSame && dutch[field.name]) || field.title
  if (!field.options?.length) return { ...field, title }
  const type = field.name === 'country' ? 'region' : 'language'
  const names = new Intl.DisplayNames(locale, { type })
  const labels = new Map(ready.options.map(({ value, label }) => [value, label]))
  const options = field.options.map(({ value, label }) => ({
    value,
    label: labels.get(value) === label ? (names.of(value) ?? label) : label,
  }))
  // From A to Z in this language too, unless people chose an order.
  const usual = ready.options.map(({ value }) => value)
  const places = field.options.map(({ value }) => usual.indexOf(value))
  const isUntouched = places.every((place, index) => place > (places[index - 1] ?? -1))
  if (isUntouched) options.sort((one, other) => one.label.localeCompare(other.label, locale))
  return { ...field, title, options }
}

/** The fields by their heading, in the order of the first field of each. */
export function bySection(fields: ContactField[]) {
  const sections = new Map<string, ContactField[]>()
  for (const field of fields) {
    sections.set(field.section, [...(sections.get(field.section) ?? []), field])
  }
  return [...sections]
}
