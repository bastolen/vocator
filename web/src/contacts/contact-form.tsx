import { api, type Contact } from '@vocator/plugin-kit/screen'
import { Button, Columns, Field, FormErrors, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { FormScreen, useKeepTyped } from '../form-screen.tsx'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { contactWords } from './words.ts'

const names = ['firstName', 'lastName', 'email', 'phone', 'externalId'] as const
type Values = Record<(typeof names)[number], string>

const isEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

/** The main fields, for a new contact or for one that is there. */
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
  const [values, setValues] = useState(
    () => Object.fromEntries(names.map((name) => [name, contact?.[name] ?? ''])) as Values,
  )
  const [wrong, setWrong] = useState<{ round: number; errors: Partial<Values> }>()
  const { busy, run, error, problem, clear } = useTask()
  const different = names.filter((name) => values[name] !== (contact?.[name] ?? ''))
  const typed = useKeepTyped(different.some((name) => values[name].trim() || contact?.[name]))
  const close = () => typed.close(onClose)

  function check() {
    const errors: Partial<Values> = {}
    if (values.email.trim() && !isEmail(values.email)) errors.email = text.badEmail
    else if (!values.email.trim() && !values.externalId.trim()) {
      // An anonymous visitor can get a name without becoming a known contact.
      if (!contact || contact.email || contact.externalId) errors.email = text.needed
    }
    if (values.phone.trim() && !/\d/.test(values.phone)) errors.phone = text.badPhone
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
    const json = Object.fromEntries(different.map((name) => [name, values[name]]))
    let id = contact?.id
    const work = async () => {
      if (id) await api(`/contacts/${id}`, { method: 'PATCH', json })
      else id = (await api<{ id: string }>('/contacts', { json })).id
    }
    if (!(await run(work))) return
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
          <Button busy={busy}>{contact ? own.save : text.add}</Button>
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
    </FormScreen>
  )
}
