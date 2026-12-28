import { TextboxIcon } from '@phosphor-icons/react'
import { api, useUser } from '@vocator/plugin-kit/screen'
import { Button, Field, Glyph, NoAccess, Page, Stack, toast, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { FormScreen, useKeepTyped } from '../form-screen.tsx'
import { lastAddress } from '../list-address.ts'
import { useCloseOver } from '../over.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { FormChoice } from './step-panel.tsx'
import { useChoices } from './use-choices.ts'
import { campaignWords } from './words.ts'

/** At `/campaigns/new`. The steps come after it, on the canvas. */
export function NewCampaign({ asPage }: { asPage?: boolean }) {
  const text = useWords(campaignWords)
  const own = useWords(words)
  const navigate = useNavigate()
  const back = lastAddress('/campaigns')
  const close = useCloseOver(back)
  const mayEdit = useUser().may('campaigns.edit')
  const [name, setName] = useState('')
  const [form, setForm] = useState('')
  const typed = useKeepTyped(Boolean(name.trim() || form))
  const { busy, run, problem } = useTask()
  if (!mayEdit) {
    return (
      <Page title={text.newCampaign} back={back}>
        <NoAccess />
      </Page>
    )
  }
  const make = () =>
    run(async () => {
      const json = { name, start: { type: 'form', ...(form && { form }) } }
      const { id } = await api<{ id: string }>('/campaigns', { json })
      typed.saved()
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) })
      navigate(`/campaigns/${id}`, { replace: true })
    })
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newCampaign}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.makeCampaign}</Button>
        </>
      }
    >
      <Fields {...{ name, setName, form, setForm, problem }} />
    </FormScreen>
  )
}

function Fields({
  name,
  setName,
  form,
  setForm,
  problem,
}: {
  name: string
  setName: (name: string) => void
  form: string
  setForm: (form: string) => void
  problem?: string
}) {
  const text = useWords(campaignWords)
  const forms = useChoices().data?.forms ?? []
  return (
    <Stack className="gap-5!">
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
      <section className="flex flex-col gap-4 border-t border-line pt-5">
        <h2 className="text-base font-semibold">{text.startsWith}</h2>
        <p className="flex items-center gap-2.5 font-medium">
          <Glyph icon={TextboxIcon} size={20} className="text-link" />
          {text.formStart}
        </p>
        <FormChoice
          forms={forms}
          hint={text.startHint}
          later={text.startLater}
          value={form}
          onChange={setForm}
        />
      </section>
    </Stack>
  )
}
