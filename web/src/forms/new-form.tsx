import { api, useUser } from '@vocator/plugin-kit/screen'
import { Button, Field, NoAccess, Page, toast, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { FormScreen, useKeepTyped } from '../form-screen.tsx'
import { lastAddress } from '../list-address.ts'
import { useCloseOver } from '../over.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { formWords } from './words.ts'

/** At `/forms/new`. The questions come after it, in the builder. */
export function NewForm({ asPage }: { asPage?: boolean }) {
  const text = useWords(formWords)
  const own = useWords(words)
  const navigate = useNavigate()
  const back = lastAddress('/forms')
  const close = useCloseOver(back)
  const mayEdit = useUser().may('forms.edit')
  const [name, setName] = useState('')
  const typed = useKeepTyped(Boolean(name.trim()))
  const { busy, run, problem } = useTask()
  if (!mayEdit) {
    return (
      <Page title={text.newForm} back={back}>
        <NoAccess />
      </Page>
    )
  }
  const make = () =>
    run(async () => {
      const { id } = await api<{ id: string }>('/forms', { json: { name } })
      typed.saved()
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) })
      navigate(`/forms/${id}`, { replace: true })
    })
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newForm}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.makeForm}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        hint={text.nameHint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={({ target }) => setName(target.value)}
      />
    </FormScreen>
  )
}
