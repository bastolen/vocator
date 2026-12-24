import { api, useUser } from '@vocator/plugin-kit/screen'
import { Button, Field, NoAccess, Page, toast, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { FormScreen, useKeepTyped } from '../form-screen.tsx'
import { lastAddress } from '../list-address.ts'
import { useCloseOver } from '../over.ts'
import { useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { segmentWords } from './words.ts'

/** At `/segments/new`. The rules come after it, on the page of the segment. */
export function NewSegment({ asPage }: { asPage?: boolean }) {
  const text = useWords(segmentWords)
  const own = useWords(words)
  const navigate = useNavigate()
  const back = lastAddress('/segments')
  const close = useCloseOver(back)
  const mayEdit = useUser().may('segments.edit')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const typed = useKeepTyped(Boolean(name.trim() || description.trim()))
  const { busy, run, problem } = useTask()
  if (!mayEdit) {
    return (
      <Page title={text.newSegment} back={back}>
        <NoAccess />
      </Page>
    )
  }
  const make = () =>
    run(async () => {
      const { id } = await api<{ id: string }>('/segments', { json: { name, description } })
      typed.saved()
      toast({ title: text.made(`\u2068${name.trim()}\u2069`) })
      navigate(`/segments/${id}`, { replace: true })
    })
  return (
    <FormScreen
      asPage={asPage}
      back={back}
      title={text.newSegment}
      question={typed.question}
      onClose={() => typed.close(close)}
      onSubmit={make}
      actions={
        <>
          <Button type="button" kind="second" onClick={() => typed.close(close)}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.make}</Button>
        </>
      }
    >
      <SegmentFields
        {...{ name, description, problem }}
        onName={setName}
        onDescription={setDescription}
      />
    </FormScreen>
  )
}

export function SegmentFields({
  name,
  description,
  problem,
  onName,
  onDescription,
}: {
  name: string
  description: string
  problem?: string
  onName: (name: string) => void
  onDescription: (description: string) => void
}) {
  const text = useWords(segmentWords)
  const shared = { height: 44 as const, autoComplete: 'off' }
  return (
    <>
      <Field
        {...shared}
        label={text.name}
        error={problem}
        maxLength={100}
        autoFocus
        required
        value={name}
        onChange={({ target }) => onName(target.value)}
      />
      <Field
        {...shared}
        label={text.description}
        hint={text.descriptionHint}
        maxLength={500}
        value={description}
        onChange={({ target }) => onDescription(target.value)}
      />
    </>
  )
}
