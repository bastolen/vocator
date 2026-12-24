import { api, type Contact } from '@vocator/plugin-kit/screen'
import { Button, Columns, Field, FormErrors, Notice, useLanguage, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import type { FieldValue } from '../../../server/src/field-types.ts'
import { ValueField } from '../fields/field-value.tsx'
import { bySection } from '../fields/use-fields.ts'
import { fieldWords } from '../fields/words.ts'
import { FormScreen, useKeepTyped } from '../form-screen.tsx'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { useAboutContacts } from './use-contacts.ts'
import { contactWords } from './words.ts'

const names = ['firstName', 'lastName', 'email', 'phone', 'externalId'] as const
type Values = Record<(typeof names)[number], string>

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

/** The main fields and the custom ones, for a new contact or for one that is there. */
export function ContactForm({
  contact,
  asPage,
  back,
  onClose,
  onSaved,
}: {
  contact?: Contact
  /** Instead of a dialog. */
  asPage?: boolean
  back?: string
  onClose: () => void
  onSaved: (id: string, values: Values) => void
}) {
  const text = useWords(contactWords)
  const own = useWords(words)
  const fields = useWords(fieldWords)
  const [values, setValues] = useState(
    () => Object.fromEntries(names.map((name) => [name, contact?.[name] ?? ''])) as Values,
  )
  const about = useAboutContacts().data
  const custom = about?.fields.filter(({ sensitive }) => !sensitive || about.maySeeSensitive) ?? []
  const [filled, setFilled] = useState<Record<string, FieldValue | null>>({})
  const [wrong, setWrong] = useState<{ round: number; errors: Record<string, string> }>()
  /** The values that another contact has too, as they were when someone tried to save. */
  const [used, setUsed] = useState<{ names: string[]; values: string }>()
  const { locale } = useLanguage()
  const { busy, run, error, problem, clear } = useTask()
  const different = names.filter((name) => values[name] !== (contact?.[name] ?? ''))
  const valueOf = (name: string) =>
    name in filled ? filled[name]! : (contact?.fields[name] ?? null)
  const changed = Object.keys(filled).filter(
    (name) => JSON.stringify(filled[name]) !== JSON.stringify(contact?.fields[name] ?? null),
  )
  const unique = custom.filter(({ name, isUnique }) => isUnique && changed.includes(name))
  const uniqueValues = Object.fromEntries(
    unique.flatMap(({ name }) => (filled[name] === null ? [] : [[name, filled[name]]])),
  )
  const isWarned = used?.values === JSON.stringify(uniqueValues)
  const typed = useKeepTyped(
    different.some((name) => values[name].trim() || contact?.[name]) || changed.length > 0,
  )
  const close = () => typed.close(onClose)

  function check() {
    const errors: Record<string, string> = {}
    if (values.email.trim() && !isEmail(values.email)) errors.email = text.badEmail
    else if (!values.email.trim() && !values.externalId.trim()) {
      // An anonymous visitor can get a name without becoming a known contact.
      if (!contact || contact.email || contact.externalId) errors.email = text.needed
    }
    if (values.phone.trim() && !/\d/.test(values.phone)) errors.phone = text.badPhone
    for (const { name, required } of custom) {
      const empty = valueOf(name) === null || valueOf(name) === ''
      // A contact from before the field was required can stay as it is.
      if (required && empty && (!contact || changed.includes(name))) {
        errors[`field:${name}`] = fields.isRequired
      }
    }
    return errors
  }

  async function save() {
    clear()
    const errors = check()
    if (Object.keys(errors).length) {
      return setWrong((before) => ({ round: (before?.round ?? 0) + 1, errors }))
    }
    setWrong(undefined)
    // Only what is different, so it does not undo what a colleague changed in the meantime.
    const json = {
      ...Object.fromEntries(different.map((name) => [name, values[name]])),
      ...(changed.length && {
        fields: Object.fromEntries(changed.map((name) => [name, filled[name]])),
      }),
    }
    let id = contact?.id
    let mustAsk = false
    const work = async () => {
      // They get the warning once, and can then save it anyway.
      if (Object.keys(uniqueValues).length && !isWarned) {
        const json = { id, fields: uniqueValues }
        const answer = await api<{ used: string[] }>('/contacts/used-values', { json })
        mustAsk = answer.used.length > 0
        if (mustAsk) {
          return setUsed({ names: answer.used, values: JSON.stringify(uniqueValues) })
        }
      }
      if (id) await api(`/contacts/${id}`, { method: 'PATCH', json })
      else id = (await api<{ id: string }>('/contacts', { json })).id
    }
    if (!(await run(work)) || mustAsk) return
    typed.saved()
    onSaved(id!, values)
  }

  const taken = { 'contact-email-taken': 'email', 'external-id-taken': 'externalId' }[
    error?.code ?? ''
  ]
  const field = (name: keyof Values, label: string) => ({
    ...{ name, label, value: values[name], height: 44 as const, autoComplete: 'off' },
    error: wrong?.errors[name] ?? (taken === name ? problem : undefined),
    onChange: (event: { target: { value: string } }) =>
      setValues((before) => ({ ...before, [name]: event.target.value })),
  })
  const errors = Object.entries(wrong?.errors ?? {}).map(([field, text]) => ({ field, text }))
  if (problem) errors.push({ field: taken ?? 'email', text: problem })
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      question={typed.question}
      onClose={close}
      onSubmit={save}
      title={contact ? text.editContact : text.newContact}
      intro={text.needed}
      actions={
        <>
          <Button type="button" kind="second" onClick={close}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{isWarned ? text.saveAnyway : contact ? own.save : text.add}</Button>
        </>
      }
    >
      <FormErrors key={`${wrong?.round} ${problem}`} errors={errors} />
      <Columns min={200} className="gap-5!">
        <Field {...field('firstName', text.firstName)} maxLength={200} autoFocus />
        <Field {...field('lastName', text.lastName)} maxLength={200} />
      </Columns>
      <Field
        {...field('email', own.email)}
        dir="ltr"
        inputMode="email"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={254}
      />
      <Field {...field('phone', text.phone)} type="tel" maxLength={50} />
      <Field
        {...field('externalId', text.externalId)}
        hint={text.externalIdHint}
        dir="ltr"
        maxLength={200}
      />
      {bySection(custom).map(([section, inSection]) => (
        <fieldset key={section} className="flex min-w-0 flex-col gap-5">
          {section && <legend className="mb-3 text-base font-semibold">{section}</legend>}
          {inSection.map((one) => (
            <ValueField
              key={one.id}
              field={one}
              value={valueOf(one.name)}
              error={wrong?.errors[`field:${one.name}`]}
              onChange={(value) => setFilled((before) => ({ ...before, [one.name]: value }))}
            />
          ))}
        </fieldset>
      ))}
      <div role="alert" ref={(box) => void (isWarned && box?.scrollIntoView({ block: 'nearest' }))}>
        {isWarned && (
          <Notice tone="wait" title={text.usedTitle}>
            {text.usedText(
              new Intl.ListFormat(locale).format(
                custom.filter(({ name }) => used!.names.includes(name)).map(({ title }) => title),
              ),
            )}
          </Notice>
        )}
      </div>
    </FormScreen>
  )
}
