import { CopyIcon, DotsThreeIcon, TrashIcon } from '@phosphor-icons/react'
import { api, useUser } from '@vocator/plugin-kit/screen'
import { DeleteDialog, IconButton, Menu, toast, useWords, type MenuItem } from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuickTask, useTask } from '../use-task.ts'
import { words } from '../words.ts'
import { emailWords } from './words.ts'

/** Copying and deleting, for whoever may do that. */
export function EmailMenu({
  id,
  name,
  beforeCopy,
  onDeleted,
}: {
  id: string
  name: string
  /** Saves the draft, so the copy has everything. */
  beforeCopy?: () => Promise<boolean>
  onDeleted: () => void
}) {
  const text = useWords(emailWords)
  const own = useWords(words)
  const me = useUser()
  const navigate = useNavigate()
  const quickly = useQuickTask()
  const [deleting, setDeleting] = useState(false)
  const { busy, run, problem } = useTask()

  const copy = () =>
    quickly(async () => {
      if (beforeCopy && !(await beforeCopy())) return
      const json = { name: text.copyOf(name).slice(0, 200) }
      const made = await api<{ id: string }>(`/emails/${id}/copy`, { json })
      navigate(`/emails/${made.id}`)
      toast({ title: text.copied(json.name) })
    })

  async function remove() {
    if (!(await run(() => api(`/emails/${id}`, { method: 'DELETE' })))) return
    toast({ title: own.deleted(name) })
    onDeleted()
  }

  const items: MenuItem[] = []
  if (me.may('emails.edit')) items.push({ label: text.copy, icon: CopyIcon, onSelect: copy })
  if (me.may('emails.delete')) {
    if (items.length) items.push('divider')
    const onSelect = () => setDeleting(true)
    items.push({ label: own.delete, icon: TrashIcon, danger: true, onSelect })
  }
  if (!items.length) return null
  return (
    <>
      <Menu
        align="end"
        items={items}
        trigger={(open) => <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(name)} />}
      />
      {deleting && (
        <DeleteDialog
          open
          busy={busy}
          onClose={() => setDeleting(false)}
          onDelete={remove}
          title={own.deleteQuestion(name)}
          deleteLabel={text.deleteEmail}
        >
          {problem ?? text.deleteText}
        </DeleteDialog>
      )}
    </>
  )
}
